// Public protocol settings only. Credentials stay in Electron's main process.
const base = "https://api.huanling.icu/v1";
const custom = {
  provider: "custom",
  base: "",
  videoBase: "",
  chat: "",
  image: "",
  video: "",
  submit: "videos",
  query: "videos/{id}",
  format: "form",
};
const preset = {
  ...custom,
  provider: "huanling",
  base,
  videoBase: base,
  image: "gpt-image-2",
  imageProtocol: "standard",
  video: "seedance-2.5-job-h",
  format: "huanling",
  submit: "videos/requests/{request_id}",
};
function migrate(saved) {
  if (
    !saved ||
    (!saved.provider &&
      !saved.base &&
      !saved.videoBase &&
      !saved.key &&
      !saved.videoKey)
  )
    return { ...preset };
  // Never move an existing custom key to a new provider on upgrade.
  return { ...(saved.provider === "huanling" ? preset : custom), ...saved };
}
const isMJ = (model) => /(^|-)midjourney(-|$)/i.test(model);
function imageProtocolError(cfg) {
  if (cfg.provider !== "huanling" || !cfg.image) return "";
  const { image, imageProtocol } = cfg;
  if (imageProtocol !== "standard" && isMJ(image))
    return "MJ 请使用通用生图协议，支持按原编号恢复。";
  if (imageProtocol === "gemini" && /^(gpt-|grok-)/i.test(image))
    return "请选择 Gemini 图片模型，或切换到 GPT / Grok 异步协议。";
  if (imageProtocol !== "gemini" && /^(models\/)?gemini-/i.test(image))
    return "Gemini 图片模型请使用 Gemini 原生异步协议。";
  return "";
}
function options(config, kind) {
  const model = config[kind],
    hl = config.provider === "huanling";
  const spec = config.catalog?.[kind]?.find((m) => m.id === model) || {};
  const mj = hl && kind === "image" && isMJ(model);
  const gemini = hl && kind === "image" && config.imageProtocol === "gemini";
  const grok =
    hl &&
    kind === "image" &&
    config.imageProtocol === "async" &&
    /grok/i.test(model);
  const ratios = gemini
    ? ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"]
    : kind === "image"
      ? mj
        ? [
            "1:1",
            "3:2",
            "2:3",
            "16:9",
            "9:16",
            "4:3",
            "3:4",
            ...(model.startsWith("castor-") ? ["21:9"] : []),
          ]
        : ["3:2", "2:3", "1:1"]
      : ["16:9", "9:16", "1:1"];
  const resolutions = !hl
    ? []
    : gemini
      ? ["1K"]
      : kind === "video"
        ? ["720p", "1080p", "auto"]
        : mj
          ? model.endsWith("v8.2")
            ? ["2K", "1K"]
            : ["1K"]
          : [];
  return {
    spec,
    mj,
    ratios: spec.aspect_ratios?.length ? spec.aspect_ratios : ratios,
    resolutions: spec.resolutions?.length ? spec.resolutions : resolutions,
    durations: spec.durations?.length ? spec.durations : [4, 5, 6, 8, 10, 12],
    maxRefs: grok
      ? Math.min(5, spec.max_references ?? 5)
      : (spec.max_references ??
        (mj ? (model.startsWith("castor-") ? 1 : 4) : undefined)),
  };
}
function parameters(cfg, data) {
  const { spec, ratios, resolutions, durations } = options(cfg, data.kind);
  const pick = (values, ...prefs) =>
    prefs.find((x) => values.includes(x)) ?? values[0];
  return {
    ratio: pick(ratios, data.ratio),
    seconds: pick(durations, data.seconds, 5),
    resolution: pick(
      resolutions,
      data.resolution,
      spec.default_resolution,
      "720p",
    ),
    mode: data.mode || "frames",
    generateAudio: spec.generate_audio?.includes(data.generateAudio)
      ? data.generateAudio
      : undefined,
    taskType: spec.task_types?.includes(data.taskType)
      ? data.taskType
      : undefined,
  };
}
module.exports = {
  custom,
  preset,
  migrate,
  isMJ,
  imageProtocolError,
  options,
  parameters,
};
