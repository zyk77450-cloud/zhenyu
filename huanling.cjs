const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { preset, options, isMJ, imageProtocolError } = require("./profiles.cjs");

const retryable = (e) =>
  e.network ||
  [408, 429].includes(e.status) ||
  (e.status >= 500 && e.status < 600);
function interval(value) {
  if (!value) return 0;
  return /^\d+$/.test(value)
    ? +value * 1000
    : Math.max(0, Date.parse(value) - Date.now()) || 0;
}
function https(value) {
  if (typeof value !== "string" || !URL.canParse(value))
    throw Error("未获得有效的媒体地址");
  const u = new URL(value);
  if (u.protocol !== "https:" || u.username || u.password)
    throw Error("只允许不含账户信息的 HTTPS 媒体地址");
  return u;
}
function clean(value, key) {
  if (typeof value !== "string") return "";
  return value
    .replaceAll(key, "[已隐藏]")
    .replace(/https?:\/\/\S+|Bearer\s+\S+|sk-[\w-]+/gi, "[已隐藏]")
    .slice(0, 240);
}
function identifier(id) {
  if (
    typeof id !== "string" ||
    !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,255}$/.test(id)
  )
    throw Error("渠道回执缺少有效编号，请核对原单");
  return id;
}
// Never forward a credential to a location supplied in an API response.
function taskFromPath(value) {
  if (typeof value !== "string") return;
  const origin = new URL(preset.base).origin;
  const path = value.startsWith(origin + "/")
    ? value.slice(origin.length)
    : value;
  return /^\/v1\/images\/tasks\/([a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,255})$/.exec(
    path,
  )?.[1];
}
function client(cfg, kind) {
  const video = kind === "video",
    key = video ? cfg.videoKey : cfg.key;
  if (!key)
    throw Error(`请在设置中填写${video ? "视频" : "生图"}分组的 API Key`);
  const message = (value) => clean(value?.message || value?.code || value, key);
  async function call(
    path,
    {
      method = "GET",
      body,
      headers = {},
      onHeaders,
      onLocation,
      timeout = 60000,
      raw = false,
    } = {},
  ) {
    const url = new URL(`${preset.base}/${path}`);
    if (!url.href.startsWith(preset.base + "/"))
      throw Error("幻灵接口路径有误");
    headers = { ...headers, Authorization: `Bearer ${key}` };
    if (body && !(body instanceof FormData) && !Buffer.isBuffer(body)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    let r;
    try {
      r = await fetch(url, {
        method,
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw Object.assign(Error("连接中断或超时，请核对原任务"), {
        network: true,
      });
    }
    if (raw) return r;
    if (onLocation && r.status === 202) {
      const id = taskFromPath(r.headers.get("location"));
      if (id) onLocation(id);
    }
    const task = r.headers.get("X-Image-Task-ID");
    if (task && onHeaders) onHeaders(identifier(task));
    const delay = interval(r.headers.get("Retry-After"));
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) {
      const hint = {
        401: "请核对 API Key",
        403: "请检查分组与模型权限",
        404: "未找到记录，请核对原 Key、编号和分组",
        409: "编号冲突，请核对原单",
        410: "结果已过期",
        429: "请求过于频繁，请稍后再查",
      }[r.status];
      const detail =
        message(data?.error) ||
        (r.ok ? "响应中断或格式异常" : "请检查渠道参数");
      throw Object.assign(
        Error(
          [`幻灵 HTTP ${r.status}`, hint, detail].filter(Boolean).join(" · "),
        ),
        {
          status: r.status,
          delay,
          network: r.ok && !data,
          rejected: data?.state === "rejected",
          remote:
            data?.error?.code === "submission_unconfirmed"
              ? data.error.data?.task_id
              : undefined,
        },
      );
    }
    return { data, delay, status: r.status };
  }
  return { call, message };
}

// Cache only the model fields used by the canvas, never entire provider responses.
async function models(cfg, kind) {
  const { call, message } = client(cfg, kind);
  const gemini = kind === "image" && cfg.imageProtocol === "gemini";
  const { data } = await call(gemini ? "models" : `${kind}s/models`, {
    timeout: 25000,
  });
  const list = data.data ?? data.models ?? data;
  if (!Array.isArray(list))
    throw Error(message(data.error) || "未收到模型目录");
  return list
    .map((item) => {
      const id = typeof item === "string" ? item : item?.id;
      if (typeof id !== "string" || !id) return null;
      const m = { id: gemini ? id.replace(/^models\//, "") : id },
        s = kind === "image" ? item.image_capability || {} : item;
      if (s.capabilities_known === false) return m;
      for (const k of [
        "resolutions",
        "aspect_ratios",
        "response_formats",
        "task_types",
      ])
        if (Array.isArray(s[k]))
          m[k] = s[k].filter((x) => typeof x === "string");
      if (Array.isArray(s.durations))
        m.durations = s.durations
          .map(Number)
          .filter((n) => Number.isInteger(n) && n > 0);
      if (Array.isArray(s.generate_audio))
        m.generate_audio = s.generate_audio.filter(
          (x) => typeof x === "boolean",
        );
      if (typeof s.default_resolution === "string")
        m.default_resolution = s.default_resolution;
      if (Number.isInteger(s.max_references))
        m.max_references = s.max_references;
      if (typeof s.text_to_video === "boolean")
        m.text_to_video = s.text_to_video;
      if (typeof s.size_parameter === "boolean")
        m.size_parameter = s.size_parameter;
      if (s.media) {
        m.media = {};
        for (const role of [
          "first_frame",
          "last_frame",
          "reference_image",
          "reference_audio",
          "reference_video",
        ]) {
          const rule = s.media[role];
          if (rule === false) m.media[role] = { max: 0 };
          else if (rule) m.media[role] = { min: rule.min, max: rule.max };
        }
      }
      return m;
    })
    .filter(Boolean);
}

// Only the relative /content API entry receives the key. Fetch each redirect afresh.
async function media(url, call, contentPath) {
  let r;
  if (contentPath && (!url || url === `/v1/${contentPath}`)) {
    r = await call(contentPath, { raw: true, timeout: 300000 });
  }
  for (let hops = 0; hops <= 5; hops++) {
    if (!r)
      r = await fetch(https(url), {
        redirect: "manual",
        credentials: "omit",
        signal: AbortSignal.timeout(300000),
      });
    if (r.status === 200 && r.body) return r;
    if (![301, 302, 303, 307, 308].includes(r.status))
      throw Error(`下载失败 HTTP ${r.status}，请重查原任务`);
    const location = r.headers.get("location");
    if (!location) throw Error("成片跳转地址为空");
    url = URL.canParse(location, r.url || undefined)
      ? new URL(location, r.url || undefined).href
      : location;
    await r.body?.cancel();
    r = null;
  }
  throw Error("下载跳转次数过多");
}

function polling(call, wait, asyncImage) {
  const end = Date.now() + (asyncImage ? 35 : 30) * 60 * 1000;
  return async (path, delay = 0) => {
    for (let attempt = 0; ; attempt++) {
      if (Date.now() + delay >= end)
        throw Error("本轮等待已结束，请继续查询原任务");
      if (delay) await wait(delay);
      try {
        return await call(path, asyncImage ? { timeout: 30000 } : undefined);
      } catch (e) {
        if (!retryable(e)) throw e;
        delay = e.delay || Math.min(60000, 5000 * 1.5 ** attempt);
      }
    }
  };
}
function imageExtension(bytes) {
  if (bytes[0] === 255 && bytes[1] === 216) return "jpg";
  if (
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  )
    return "webp";
  if (bytes.toString("hex", 0, 8) === "89504e470d0a1a0a") return "png";
  throw Error("请使用 PNG、JPEG 或 WebP 图片");
}
async function geminiBody(job, files) {
  const parts = [{ text: job.prompt }];
  for (const file of files) {
    const bytes = await fs.promises.readFile(file.path);
    const ext = imageExtension(bytes);
    parts.push({
      inlineData: {
        mimeType: ext === "jpg" ? "image/jpeg" : `image/${ext}`,
        data: bytes.toString("base64"),
      },
    });
  }
  return {
    model: job.model.replace(/^models\//, ""),
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
      imageConfig: {
        aspectRatio: job.ratio || "1:1",
        imageSize: job.resolution || "1K",
      },
    },
  };
}
async function imagesBody(job, files, opt) {
  const { model } = job,
    { mj } = opt;
  const format = mj || job.imageProtocol === "async" ? "url" : "b64_json",
    formats = opt.spec.response_formats;
  const params = {
    model,
    prompt: job.prompt,
    n: mj ? 4 : 1,
    response_format:
      formats?.length && !formats.includes(format) ? formats[0] : format,
  };
  if (mj || (opt.spec.resolutions?.length && opt.spec.aspect_ratios?.length)) {
    params.aspect_ratio = job.ratio;
    if (job.resolution) params.resolution = job.resolution;
  } else if (opt.spec.size_parameter !== false) {
    const size = {
      "1:1": "1024x1024",
      "2:3": "1024x1536",
      "3:2": "1536x1024",
      "16:9": "1536x864",
      "9:16": "864x1536",
      "4:3": "1536x1152",
      "3:4": "1152x1536",
    }[job.ratio];
    if (size) params.size = size;
  }
  const payload = job.params || params;
  let body = payload;
  const digest = mj
    ? createHash("sha256").update(JSON.stringify(payload))
    : null;
  if (files.length) {
    body = new FormData();
    for (const [k, v] of Object.entries(payload)) body.append(k, v);
    for (const f of files) {
      const bytes = await fs.promises.readFile(f.path);
      digest?.update(createHash("sha256").update(bytes).digest());
      body.append(
        files.length === 1 ? "image" : "image[]",
        new Blob([bytes], { type: f.mime }),
        f.name,
      );
    }
  }
  const signature = digest?.digest("hex");
  if (job.signature && job.signature !== signature)
    throw Error("原参考图已变更，停止恢复");
  return { body, replay: mj ? { params: payload, signature } : {} };
}
async function image(ctx) {
  const { cfg, job, files, call, message, poll, save, update, asyncImage } =
    ctx;
  const config = {
    ...cfg,
    image: job.model,
    imageProtocol: job.imageProtocol || "standard",
  };
  const opt = options(config, "image"),
    { mj } = opt;
  let result,
    delay = 0;
  const remember = (id) => {
    const remote = identifier(id);
    update({
      remote,
      phase: "等待出图",
      ...(asyncImage ? { pollPath: `/v1/images/tasks/${remote}` } : {}),
    });
  };
  if (!job.remote) {
    if (job.submitted && (!mj || asyncImage))
      throw Error("未取得任务号，请先核对用量，避免重复提交");
    const problem = imageProtocolError(config);
    if (problem) throw Error(problem);
    if (files.some((f) => f?.kind !== "image"))
      throw Error("生图参考素材必须是图片");
    if (files.length > opt.maxRefs)
      throw Error(`此模型最多支持 ${opt.maxRefs} 张参考图`);
    const { body, replay } =
      job.imageProtocol === "gemini"
        ? { body: await geminiBody(job, files) }
        : await imagesBody(job, files, opt);
    const headers = mj
      ? { Prefer: "respond-async", "Idempotency-Key": job.id }
      : {};
    // Only MJ offers idempotent replay. Never persist Gemini inline image bytes.
    update({ ...replay, submitted: true, phase: "提交图片" });
    const route = files.length ? "images/edits" : "images/generations";
    try {
      const r = await call(asyncImage ? `${route}/async` : route, {
        method: "POST",
        body,
        headers,
        ...(asyncImage ? { onLocation: remember } : { onHeaders: remember }),
        timeout: asyncImage ? 120000 : 1800000,
      });
      if (asyncImage) {
        if (r.status !== 202) throw Error("未确认受理，请先核对用量");
        remember(
          r.data.task_id ||
            r.data.id ||
            taskFromPath(r.data.poll_url) ||
            job.remote,
        );
      } else if (r.data.id && (r.status === 202 || r.data.status))
        remember(r.data.id);
      delay = r.delay || (asyncImage ? 3000 : 4000);
      result = r.data;
    } catch (e) {
      if (!job.remote) {
        if (!retryable(e)) update({ terminal: true });
        throw e;
      }
      delay = e.delay || 4000;
    }
  }
  while (true) {
    if (asyncImage && result) {
      if (
        Number.isSafeInteger(result.expires_at) &&
        result.expires_at > 0 &&
        result.expires_at !== job.expiresAt
      )
        update({ expiresAt: result.expires_at });
      if (result.status === "interrupted") {
        update({ terminal: true });
        throw Error(
          "图片任务已中断，请核对原任务与用量。" + message(result.error),
        );
      }
      if (result.error?.code === "IMAGE_TASK_DELIVERY_FAILED")
        throw Error("图片暂时无法交付，请继续查询原任务");
      if (
        result.status &&
        !["processing", "completed", "failed"].includes(result.status)
      )
        throw Error("图片任务状态未知，请核对原任务");
    }
    if (result?.status === "failed" || result?.error) {
      update({ terminal: true });
      throw Error(message(result.error) || "图片任务失败，请核对用量");
    }
    if (
      result?.status === "completed" ||
      (!asyncImage &&
        ((!result?.status && Array.isArray(result?.data)) ||
          result?.result?.data?.length))
    )
      break;
    if (!job.remote) throw Error("未收到图片或任务号，请先核对用量");
    const r = await poll("images/tasks/" + identifier(job.remote), delay);
    result = r.data;
    if (
      asyncImage &&
      (!result.status ||
        ((result.task_id || result.id) &&
          (result.task_id || result.id) !== job.remote))
    )
      throw Error("图片回执不匹配，请核对原任务");
    delay = r.delay || (asyncImage ? 3000 : 4000);
  }
  const data = result.result ?? result,
    items = data.data;
  if (!Array.isArray(items) || !items.length)
    throw Error("未交付图片，请核对原任务与计费");
  const warning = data.warning || result.warning;
  const warnings = [
    message(warning) || (warning ? "渠道返回交付警告，请核对原任务" : ""),
  ];
  if (mj && items.length !== 4)
    warnings.push(`本次返回 ${items.length} 张，请核对交付和计费`);
  const failed = [];
  for (const [i, item] of items.entries()) {
    if (job.outputs?.[i]) continue;
    update({ phase: `保存图片 ${i + 1}/${items.length}` });
    try {
      const b = item.b64_json
        ? Buffer.from(item.b64_json, "base64")
        : Buffer.from(await (await media(item.url)).arrayBuffer());
      await save(b, i);
    } catch {
      failed.push(i + 1);
    }
  }
  update({ warning: warnings.filter(Boolean).join(" · ") });
  if (failed.length)
    throw Error(
      `第 ${failed.join("、")} 张未能保存，已保留其余结果，请核对原任务`,
    );
}
const MiB = 1024 * 1024;
const limits = {
  "image/png": 20,
  "image/jpeg": 20,
  "image/webp": 20,
  "video/mp4": 100,
  "video/quicktime": 100,
  "video/webm": 100,
  "audio/mpeg": 50,
  "audio/wav": 50,
  "audio/mp4": 50,
};
async function upload(ctx, file, index) {
  const { call, wait, update } = ctx,
    { mime, path } = file;
  const bytes = (await fs.promises.stat(path)).size;
  if (!limits[mime] || !bytes || bytes > limits[mime] * MiB)
    throw Error(
      `参考素材不符合上传要求，图片限 20 MiB，视频限 100 MiB，音频限 50 MiB`,
    );
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(path)) hash.update(chunk);
  const meta = { sha256: hash.digest("hex"), bytes, mime };
  const handle = await fs.promises.open(path, "r");
  try {
    let session,
      attempts = 0;
    while (true) {
      try {
        if (!session)
          session = (
            await call("video-uploads", { method: "POST", body: meta })
          ).data;
        if (session.url) return https(session.url).href;
        const { offset, id, chunk_bytes } = session;
        if (
          !Number.isSafeInteger(offset) ||
          offset < 0 ||
          offset >= bytes ||
          !Number.isSafeInteger(chunk_bytes) ||
          chunk_bytes <= 0
        )
          throw Error("上传回执异常，请核对参考素材");
        const chunk = Buffer.alloc(
          Math.min(4 * MiB, chunk_bytes, bytes - offset),
        );
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, offset);
        if (bytesRead !== chunk.length)
          throw Error("素材读取不完整，已停止上传");
        update({
          phase: `上传素材 ${index + 1}/${ctx.files.length} · ${Math.floor((100 * offset) / bytes)}%`,
        });
        const { data } = await call(
          `video-uploads/${identifier(id)}/${offset}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream" },
            body: chunk,
            timeout: 120000,
          },
        );
        if (!data.url && !(data.offset > offset))
          throw Error("服务器未确认分块，已停止上传");
        session = { ...session, ...data };
        attempts = 0;
      } catch (e) {
        if ((!retryable(e) && e.status !== 409) || ++attempts > 4) throw e;
        if (e.status !== 409) await wait(e.delay || attempts * 2000);
        session = null; // Same hash, MIME and length recover the server's current offset.
      }
    }
  } finally {
    await handle.close();
  }
}
function rolesFor(job, files, spec) {
  if (files.length > 70) throw Error("视频参考素材最多 70 项");
  if (!files.length && spec.text_to_video === false)
    throw Error("此型号需要参考素材");
  let images = 0;
  const roles = files.map((f) => {
    if (!f || !limits[f.mime]) throw Error("参考素材缺失或格式不支持");
    if (f.kind === "image" && job.mode !== "reference") {
      if (++images > 2) throw Error("首尾帧最多使用两张图，请切换到多图参考");
      return images === 1 ? "first_frame" : "last_frame";
    }
    return "reference_" + f.kind;
  });
  for (const [role, rule] of Object.entries(spec.media || {})) {
    const n = roles.filter((r) => r === role).length;
    if (
      (rule.max != null && n > rule.max) ||
      (rule.min != null && n < rule.min)
    )
      throw Error(`请按模型规格调整 ${role} 的数量（当前 ${n}）`);
  }
  return roles;
}
async function video(ctx) {
  const { job, files, call, message, poll, save, update, cfg } = ctx;
  const receipt = `videos/requests/${identifier(job.id)}`;
  let delay = 0;
  const accepted = (data) => {
    if (data.state === "rejected" || (data.error && !data.state)) {
      update({ terminal: true, receiptState: "rejected" });
      throw Error(message(data.error) || "视频提交被拒绝，请检查参数");
    }
    update({
      receiptState: data.state || "unknown",
      phase: "等待视频回执",
      ...(data.remote_id ? { remote: identifier(data.remote_id) } : {}),
    });
  };
  if (!job.submitted && !job.remote) {
    const { spec } = options({ ...cfg, video: job.model }, "video");
    const body = {
      model: job.model,
      prompt: job.prompt,
      duration: Number(job.seconds),
      resolution: job.resolution || "720p",
      aspect_ratio: job.ratio,
    };
    if (!Number.isInteger(body.duration) || body.duration <= 0)
      throw Error("视频时长必须是正整数秒");
    if (spec.generate_audio?.includes(job.generateAudio))
      body.generate_audio = job.generateAudio;
    if (spec.task_types?.includes(job.taskType))
      body.omni_reference_task_type = job.taskType;
    const roles = rolesFor(job, files, spec);
    if (files.length) body.media = [];
    for (const [i, role] of roles.entries()) {
      const f = files[i],
        url = await upload(ctx, f, i);
      const entry = { role, url };
      if (role === "reference_video" && f.duration > 0)
        entry.duration = f.duration;
      body.media.push(entry);
    }
    if (Buffer.byteLength(JSON.stringify(body)) > MiB)
      throw Error("视频请求超过 1 MiB");
    // The UUID and local asset IDs are durable before POST. Never store a signed URL or replay a video POST.
    update({ submitted: true, phase: "提交视频", receiptState: "dispatching" });
    try {
      const r = await call(receipt, { method: "POST", body, timeout: 120000 });
      accepted(r.data);
      delay = r.delay;
    } catch (e) {
      if (e.remote) accepted({ remote_id: e.remote, state: "unconfirmed" });
      else if (!retryable(e) || e.rejected) {
        update({ terminal: true });
        throw e;
      } else {
        update({ phase: "提交待确认，正在查原回执", receiptState: "unknown" });
        delay = e.delay || 5000;
      }
    }
  }
  for (let n = 0; !job.remote; n++) {
    const r = await poll(receipt, delay || Math.min(30000, 5000 * 1.5 ** n));
    accepted(r.data);
    delay = r.delay;
  }
  const path = `videos/${identifier(job.remote)}`;
  for (let n = 0; ; n++) {
    const r = await poll(path, delay),
      task = r.data;
    if (task.status === "failed" || (!task.status && task.error)) {
      update({ terminal: true });
      throw Error(message(task.error) || "视频生成失败");
    }
    if (task.status === "completed") {
      const url = task.video_url || task.content_url;
      if (
        url ||
        (!("video_url" in task) &&
          !("content_url" in task) &&
          !task.delivery_error)
      ) {
        update({ phase: "正在下载成片" });
        const response = await media(url, call, `${path}/content`);
        await save(response, 0);
        return;
      }
      if (task.delivery_error === "invalid_delivery_source")
        throw Error("成片地址异常，请凭任务号联系渠道");
      update({ phase: "视频已生成，等待成片链接" });
    } else
      update({
        phase:
          task.status === "queued"
            ? "视频排队中"
            : task.status === "unknown"
              ? "等待确认"
              : `视频生成中${task.progress > 0 ? " · " + Number(task.progress) + "%" : ""}`,
      });
    delay =
      r.delay ||
      (task.poll_interval_seconds > 0
        ? task.poll_interval_seconds * 1000
        : Math.min(30000, 5000 * 1.5 ** n));
  }
}
function resumable(j) {
  if (j.status !== "failed" || j.terminal) return false;
  if (j.remote) return true;
  return (
    j.provider === "huanling" &&
    !!j.submitted &&
    (j.kind === "video" || (isMJ(j.model) && !!j.signature))
  );
}
async function run(cfg, job, files, record, save, wait = sleep) {
  const { call, message } = client(cfg, job.kind);
  const update = (values) => {
    Object.assign(job, values);
    record(job);
  };
  const asyncImage =
    job.kind === "image" && ["async", "gemini"].includes(job.imageProtocol);
  const ctx = {
    cfg,
    job,
    files,
    update,
    save,
    call,
    message,
    asyncImage,
    poll: polling(call, wait, asyncImage),
    wait,
  };
  if (!job.prompt?.trim()) throw Error("请填写提示词");
  if (!job.model) throw Error("请填写模型 ID");
  return job.kind === "video" ? video(ctx) : image(ctx);
}
module.exports = { run, models, resumable, clean, imageExtension };
