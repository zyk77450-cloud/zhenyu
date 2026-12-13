const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  safeStorage,
  shell,
} = require("electron");
const { DatabaseSync } = require("node:sqlite"),
  fs = require("node:fs"),
  path = require("node:path");
const { randomUUID, createHash } = require("node:crypto"),
  { pathToFileURL } = require("node:url");
const relay = require("./relay.cjs"),
  { pipeline } = require("node:stream/promises"),
  { preset, custom, migrate } = require("./profiles.cjs"),
  hl = require("./huanling.cjs"),
  render = require("./render.cjs");
let db, win, dir, conf, ffmpeg;
const get = (k) =>
  JSON.parse(
    db.prepare("SELECT value FROM kv WHERE id=?").get(k)?.value || "null",
  );
const put = (k, v) =>
  db
    .prepare("INSERT OR REPLACE INTO kv VALUES (?,?)")
    .run(k, JSON.stringify(v));
const asset = (id) => get("a:" + id);
const extMap = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
};
function publicConfig() {
  const { key, videoKey, ...rest } = conf;
  return { ...rest, hasKey: !!key, hasVideoKey: !!videoKey };
}
function configure(input) {
  const builtIn = input.provider === "huanling";
  const c = builtIn ? { ...preset } : { ...custom };
  for (const k of builtIn ? ["image", "video", "chat"] : Object.keys(c))
    c[k] = (input[k] ?? c[k]).trim();
  if (builtIn && ["async", "gemini"].includes(input.imageProtocol))
    c.imageProtocol = input.imageProtocol;
  if (c.imageProtocol === "gemini") c.image = c.image.replace(/^models\//, "");
  c.catalog = {};
  if (c.base) c.base = relay.root(c.base);
  if (!input.clear && input.key?.trim() && !c.base)
    throw Error("请先填写主渠道地址");
  if (!input.clear && input.videoKey?.trim() && !c.videoBase)
    throw Error("请先填写独立视频地址");
  if (c.videoBase) c.videoBase = relay.root(c.videoBase);
  for (const [k, host] of [
    ["key", "base"],
    ["videoKey", "videoBase"],
  ]) {
    if (input.clear) continue;
    const secret = input[k]?.trim();
    if (secret) {
      if (/\s/.test(secret))
        throw Error("请仅填写 Key，不含 Bearer 前缀和空格");
      c[k] = safeStorage.encryptString(secret).toString("base64");
    } else if (conf.provider === c.provider && conf[host] === c[host]) {
      c[k] = conf[k];
      const kind = k === "key" ? "image" : "video";
      if (
        kind === "image" &&
        (conf.imageProtocol === "gemini") !== (c.imageProtocol === "gemini")
      )
        continue;
      if (conf.catalog?.[kind]) c.catalog[kind] = conf.catalog[kind];
    }
  }
  put("config", c);
  conf = c;
  return publicConfig();
}
function privateConfig() {
  const cfg = { ...conf };
  for (const k of ["key", "videoKey"])
    if (cfg[k])
      cfg[k] = safeStorage.decryptString(Buffer.from(cfg[k], "base64"));
  return cfg;
}
async function store(name, source) {
  const ext = path.extname(name).slice(1).toLowerCase(),
    mime = extMap[ext],
    id = randomUUID();
  if (!mime) throw Error("不支持此格式");
  const file = path.join(dir, id + "." + ext);
  if (source instanceof Response) {
    const partial = file + ".part";
    try {
      await pipeline(
        source.body,
        fs.createWriteStream(partial, { flags: "wx" }),
      );
      const length = source.headers.get("content-length");
      if (
        length &&
        !source.headers.has("content-encoding") &&
        fs.statSync(partial).size !== Number(length)
      )
        throw Error("视频下载不完整，请继续查询原单");
      const head = Buffer.alloc(12),
        fd = fs.openSync(partial, "r");
      try {
        fs.readSync(fd, head);
      } finally {
        fs.closeSync(fd);
      }
      if (head.toString("ascii", 4, 8) !== "ftyp")
        throw Error("下载内容不是有效 MP4，请核对原任务");
      await fs.promises.rename(partial, file);
    } finally {
      await fs.promises.rm(partial, { force: true });
    }
  } else if (typeof source === "string")
    await fs.promises.copyFile(source, file);
  else await fs.promises.writeFile(file, source);
  const meta = await render.inspect(ffmpeg, file);
  const a = {
    ...meta,
    id,
    name,
    path: file,
    url: pathToFileURL(file).href,
    mime,
    kind: mime.split("/")[0],
  };
  if (a.kind === "audio" ? !meta.audio : !meta.visual) {
    await fs.promises.rm(file, { force: true });
    throw Error("未识别到有效素材：" + name);
  }
  put("a:" + id, a);
  return a;
}
function record(job) {
  put("j:" + job.id, job);
}
function jobs() {
  return db
    .prepare("SELECT value FROM kv WHERE id LIKE 'j:%' ORDER BY rowid DESC")
    .all()
    .map((r) => JSON.parse(r.value));
}
function apiKey(cfg, kind) {
  return kind === "video" && cfg.videoBase ? cfg.videoKey : cfg.key;
}
function keyTag(cfg, kind) {
  const key = apiKey(cfg, kind);
  if (!key) throw Error("请先在设置中保存对应分组的 API Key");
  return createHash("sha256").update(key).digest("hex");
}
async function run(job, cfg) {
  job.status = "running";
  job.phase = job.submitted ? "正在恢复原任务" : "正在准备";
  delete job.error;
  record(job);
  try {
    const save = async (bytes, index) => {
      const ext = job.kind === "video" ? "mp4" : hl.imageExtension(bytes);
      const a = await store(
        `${job.title}-${job.id.slice(0, 6)}-${index + 1}.${ext}`,
        bytes,
      );
      job.outputs ||= {};
      job.outputs[index] = a;
      record(job);
    };
    const files = job.refs.map(asset);
    if (job.provider === "huanling")
      await hl.run(cfg, job, files, record, save);
    else {
      const bytes = await relay.generate(cfg, job, files, (remote) => {
        job.remote = remote;
        record(job);
      });
      await save(bytes, 0);
    }
    job.status = "done";
  } catch (e) {
    job.status = "failed";
    job.error =
      hl.clean(e.message, apiKey(cfg, job.kind)) ||
      "渠道请求失败，请核对原任务";
  }
  record(job);
}
function setup() {
  const handle = (key, fn) => ipcMain.handle(key, (_, ...args) => fn(...args));
  handle("open", () => ({ doc: get("doc"), config: publicConfig() }));
  handle("settings", configure);
  handle("models", async (kind) => {
    if (!["image", "video"].includes(kind)) throw Error("请指定模型分组");
    const current = conf,
      cfg = privateConfig();
    let list;
    if (cfg.provider === "huanling") list = await hl.models(cfg, kind);
    else {
      const r = await relay.channel(cfg, kind === "video")("models");
      list = (r.data || r).map((m) => ({ id: m.id || m }));
    }
    if (current !== conf) throw Error("配置已改变，请重新获取目录");
    conf.catalog[kind] = list;
    put("config", conf);
    return list;
  });
  handle("save", (doc) => put("doc", doc));
  ipcMain.on("flush", (e, doc) => {
    put("doc", doc);
    e.returnValue = true;
  });
  handle("choose", async () => {
    const { filePaths } = await dialog.showOpenDialog(win, {
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "图片、视频与音频", extensions: Object.keys(extMap) }],
    });
    const result = [];
    for (const file of filePaths)
      result.push(await store(path.basename(file), file));
    return result;
  });
  handle("dropFile", async (file) => {
    if (
      !path.isAbsolute(file) ||
      !Object.hasOwn(extMap, path.extname(file).slice(1).toLowerCase()) ||
      !(await fs.promises.stat(file)).isFile()
    )
      throw Error("请拖入支持的图片、视频或音频文件");
    return store(path.basename(file), file);
  });
  handle("frame", (buf) =>
    store("画面-" + Date.now() + ".png", Buffer.from(buf)),
  );
  handle("assetSave", async (id) => {
    const a = asset(id);
    const { filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.basename(a.path),
    });
    if (filePath) await fs.promises.copyFile(a.path, filePath);
  });
  handle("locate", () => shell.openPath(dir));
  handle("generate", (job) => {
    const cfg = privateConfig();
    if (job.kind === "chat") return relay.generate(cfg, job, []);
    if (!["image", "video"].includes(job.kind)) throw Error("无效类型");
    const {
      kind,
      project,
      node,
      title,
      prompt,
      refs,
      seconds,
      ratio,
      resolution,
      mode,
      generateAudio,
      taskType,
    } = job;
    const j = {
      kind,
      project,
      node,
      title,
      prompt,
      refs,
      seconds,
      ratio,
      resolution,
      mode,
      generateAudio,
      taskType,
      id: randomUUID(),
      created: Date.now(),
      provider: cfg.provider,
      channel: kind === "video" ? cfg.videoBase || cfg.base : cfg.base,
      model: cfg[kind],
      imageProtocol: kind === "image" ? cfg.imageProtocol : undefined,
      keyTag: keyTag(cfg, kind),
    };
    void run(j, cfg);
    return j.id;
  });
  handle("jobs", () =>
    jobs().map((j) => {
      const { keyTag, params, signature, outputs, asset, ...rest } = j;
      return {
        ...rest,
        assets: outputs ? Object.values(outputs) : asset ? [asset] : [],
        canResume: hl.resumable(j),
      };
    }),
  );
  handle("resume", (id) => {
    const j = get("j:" + id);
    const cfg = privateConfig();
    if (!j || !hl.resumable(j)) throw Error("不能继续此任务");
    if (
      (j.provider || "custom") !== cfg.provider ||
      j.channel !==
        (j.kind === "video" ? cfg.videoBase || cfg.base : cfg.base) ||
      (j.keyTag && j.keyTag !== keyTag(cfg, j.kind))
    )
      throw Error("请恢复提交时的渠道和原分组密钥再继续查询");
    void run(j, cfg);
  });
  let active;
  async function outputPath() {
    const { filePath } = await dialog.showSaveDialog(win, {
      defaultPath: "成片.mp4",
      filters: [{ name: "1080p H.264", extensions: ["mp4"] }],
    });
    if (!filePath) return "";
    if (path.extname(filePath).toLowerCase() !== ".mp4")
      throw Error("请保存为 MP4 文件");
    if (
      !path.relative(dir, filePath).startsWith("..") &&
      !path.isAbsolute(path.relative(dir, filePath))
    )
      throw Error("请导出到素材目录之外，避免覆盖项目素材");
    return filePath;
  }
  handle("beginFrames", async (clips) => {
    if (active) throw Error("正在导出其他合成");
    const filePath = await outputPath();
    if (!filePath) return "";
    const temp = await fs.promises.mkdtemp(
      path.join(app.getPath("temp"), "fg-"),
    );
    const draft = path.join(path.dirname(filePath), `.${randomUUID()}.mp4`);
    const s = (active = { temp, filePath, draft, id: randomUUID() });
    win.webContents.setBackgroundThrottling(false);
    const items = clips.map((c) => ({ ...c, file: asset(c.asset) }));
    s.done = render.movie(ffmpeg, items, draft, temp, s).catch((e) => {
      s.error = e;
    });
    return s.id;
  });
  handle("sendFrame", async (id, bytes) => {
    const s = active;
    if (!s || id !== s.id) throw Error("合成已结束");
    if (s.error) throw s.error;
    if (!s.proc?.stdin.writable) throw Error("编码器已关闭");
    await new Promise((ok, fail) =>
      s.proc.stdin.write(Buffer.from(bytes, "base64"), (err) =>
        err ? fail(err) : ok(),
      ),
    );
  });
  handle("endFrames", async (id, commit) => {
    const s = active;
    if (!s || s.id !== id) return;
    try {
      if (!commit) s.proc?.kill();
      else s.proc?.stdin.end();
      await s.done;
      if (!commit) return;
      if (s.error) throw s.error;
      await fs.promises.rename(s.draft, s.filePath);
      return s.filePath;
    } finally {
      active = null;
      if (!win.isDestroyed()) win.webContents.setBackgroundThrottling(true);
      await fs.promises.rm(s.draft, { force: true });
      await fs.promises.rm(s.temp, { recursive: true, force: true });
    }
  });
  app.on("before-quit", () => active?.proc?.kill());
  handle("exportMovie", async (clips, labels) => {
    const filePath = await outputPath();
    if (!filePath) return "";
    const temp = await fs.promises.mkdtemp(
      path.join(app.getPath("temp"), "fg-"),
    );
    try {
      const items = clips.map((c, i) => {
        if (c.track === 2) {
          const file = path.join(temp, `${i}.png`);
          fs.writeFileSync(file, Buffer.from(labels[c.id]));
          return { ...c, file: { kind: "image", path: file } };
        }
        return { ...c, file: asset(c.asset) };
      });
      await render.movie(ffmpeg, items, filePath, temp);
      return filePath;
    } finally {
      await fs.promises.rm(temp, { recursive: true, force: true });
    }
  });
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    win?.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    const data = app.getPath("userData");
    dir = path.join(data, "Media");
    fs.mkdirSync(dir, { recursive: true });
    db = new DatabaseSync(path.join(data, "studio.sqlite"));
    db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS kv(id TEXT PRIMARY KEY,value TEXT NOT NULL)",
    );
    conf = { catalog: {}, ...migrate(get("config")) };
    ffmpeg = app.isPackaged
      ? path.join(process.resourcesPath, "ffmpeg.exe")
      : path.join(
          __dirname,
          "node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe",
        );
    for (const j of jobs())
      if (j.status === "running")
        record({
          ...j,
          status: "failed",
          error: hl.resumable({ ...j, status: "failed" })
            ? "上次退出时任务尚未完成，可恢复原任务。"
            : "上次退出时未确认结果，请先核对用量，避免重复提交。",
        });
    setup();
    win = new BrowserWindow({
      icon: path.join(__dirname, "ui/studio.ico"),
      width: 1520,
      height: 945,
      minWidth: 1060,
      minHeight: 690,
      backgroundColor: "#141617",
      autoHideMenuBar: true,
      webPreferences: {
        webgl:
          !process.argv.includes("--disable-webgl") &&
          !app.commandLine.hasSwitch("disable-webgl"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        preload: path.join(__dirname, "preload.cjs"),
      },
    });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.loadFile(path.join(__dirname, "ui/index.html"));
  });
  app.on("window-all-closed", () => app.quit());
}
