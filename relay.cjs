const fs = require("node:fs/promises");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const { custom: defaults } = require("./profiles.cjs");
function root(url) {
  if (!URL.canParse(url)) throw Error("请填写渠道提供的完整 HTTPS 根地址");
  const u = new URL(url.trim());
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash)
    throw Error("接口地址必须为 HTTPS 地址，不要包含密钥或参数");
  return u.href.replace(/\/+$/, "");
}
function channel(config, video) {
  const separate = video && config.videoBase,
    base = root(separate ? config.videoBase : config.base),
    key = separate ? config.videoKey : config.key;
  if (!key) throw Error("请在设置中保存此渠道的 API Key");
  return async (path, body, raw = false) => {
    const url = new URL(base + "/" + path.replace(/^\//, ""));
    if (url.origin !== new URL(base).origin)
      throw Error("路径必须属于当前渠道");
    const headers = { Authorization: `Bearer ${key}` };
    if (body && !(body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    const r = await fetch(url, {
      headers,
      body,
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(300000),
    });
    if (!r.ok)
      throw Error(
        `渠道返回 HTTP ${r.status}，请检查接口、模型权限、余额和参数`,
      );
    if (raw) return Buffer.from(await r.arrayBuffer());
    const result = await r.json().catch(() => {
      throw Error("接口没有返回 JSON，请检查地址和协议");
    });
    if (result.error) throw Error("渠道返回错误，请检查模型和参数");
    return result;
  };
}
async function download(url) {
  if (!url || !/^https:\/\//i.test(url))
    throw Error("未收到可用的 HTTPS 媒体地址");
  const r = await fetch(url, { signal: AbortSignal.timeout(300000) });
  if (!r.ok) throw Error("下载生成结果失败 " + r.status);
  return Buffer.from(await r.arrayBuffer());
}
async function generate(cfg, job, files, onTask) {
  const { kind, prompt, seconds, ratio } = job,
    call = channel(cfg, kind === "video"),
    model = cfg[kind];
  if (!model) throw Error("请先配置对应的模型 ID");
  if (kind === "chat") {
    const r = await call("chat/completions", {
      model,
      messages: job.messages,
      stream: false,
    });
    const reply = r.choices?.[0]?.message?.content;
    if (typeof reply !== "string") throw Error("对话返回格式不支持");
    return reply;
  }
  const refs = await Promise.all(
    files.map(
      async (file) =>
        new Blob([await fs.readFile(file.path)], { type: file.mime }),
    ),
  );
  if (kind === "image") {
    const size =
      ratio === "1:1"
        ? "1024x1024"
        : ratio === "2:3" || ratio === "9:16"
          ? "1024x1536"
          : "1536x1024";
    const params = { prompt, model, size, n: 1 };
    let body = params;
    if (refs.length) {
      body = new FormData();
      for (const [k, v] of Object.entries(params)) body.set(k, v);
      refs.forEach((b, i) =>
        body.append(refs.length > 1 ? "image[]" : "image", b, files[i].name),
      );
    }
    const r = await call(
        refs.length ? "images/edits" : "images/generations",
        body,
      ),
      item = r.data?.[0];
    return item?.b64_json
      ? Buffer.from(item.b64_json, "base64")
      : download(item?.url);
  }
  const size =
    ratio === "9:16" ? "720x1280" : ratio === "1:1" ? "1024x1024" : "1280x720";
  let body = { model, prompt, size, seconds: String(seconds) };
  if (cfg.format === "form") {
    if (refs.length > 1)
      throw Error("首尾帧需要配置支持首尾帧的 JSON 视频接口");
    const form = new FormData();
    for (const [k, v] of Object.entries(body)) form.append(k, v);
    if (refs[0]) form.append("input_reference", refs[0], files[0].name);
    body = form;
  } else {
    body = { model, prompt, duration: Number(seconds), aspect_ratio: ratio };
    for (let i = 0; i < refs.length; i++)
      body[i ? "end_image_url" : "image_url"] =
        `data:${refs[i].type};base64,${Buffer.from(await refs[i].arrayBuffer()).toString("base64")}`;
  }
  let r = job.remote ? { id: job.remote } : await call(cfg.submit, body);
  const id = r.id || r.task_id || r.data?.id || r.data?.task_id;
  const path = cfg.query.replace("{id}", encodeURIComponent(id));
  if (id) onTask(id);
  for (let i = 0; i < 360; i++) {
    const data = r.data ?? r,
      status = data.status || r.status;
    if (["failed", "error", "cancelled", "canceled"].includes(status))
      throw Error("视频任务失败或被取消");
    const url =
      data.video_url ||
      data.url ||
      data.output?.url ||
      data[0]?.url ||
      data.result?.url ||
      r.video_url;
    if (url) return download(url);
    if (!id) throw Error("无法识别视频返回格式，未重复提交");
    if (["completed", "succeeded", "success"].includes(status))
      return call(path + "/content", null, true);
    await wait(5000);
    r = await call(path);
  }
  throw Error("等待超时，可继续查询原任务");
}
module.exports = { defaults, root, generate, channel };
