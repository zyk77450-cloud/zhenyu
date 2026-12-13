const { easeElasticOut, easeBounceOut } = require("d3-ease");
// Positions are percentages of the 16:9 frame, angles clockwise in degrees.
const identity = { x: 0, y: 0, rotation: 0, scale: 100 };
const properties = [...Object.keys(identity), "alpha"];
const localTime = (c, time) => Math.max(0, Math.min(c.len, time - c.start));
const base = (c, defaults = c) =>
  Object.fromEntries(
    properties.map((k) => [k, c[k] ?? defaults[k] ?? identity[k] ?? 100]),
  );
// Adapted from OpenCut Classic animation/bezier.ts. Solve time, not parameter t.
function bezier(u, [x1, y1, x2, y2]) {
  if (u <= 0 || u >= 1) return u;
  const point = (t, a, b) =>
    3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 26; i++) {
    const t = (lo + hi) / 2;
    if (point(t, x1, x2) < u) lo = t;
    else hi = t;
  }
  return point((lo + hi) / 2, y1, y2);
}
function easing(u, mode, c = {}) {
  if (u <= 0 || u >= 1) return u;
  if (Array.isArray(mode)) return bezier(u, mode);
  if (mode === "hold") return 0;
  if (mode === "smooth") return u * u * (3 - 2 * u);
  if (mode === "elastic")
    return easeElasticOut.amplitude(c.amplitude ?? 1).period(c.period ?? 0.35)(
      u,
    );
  if (mode === "bounce") return easeBounceOut(u);
  return u;
}
const { evaluate } = require("./expression.cjs");
const fields = {
  x: ["位置 X", 0, -1000, 1000, "%"],
  y: ["位置 Y", 0, -1000, 1000, "%"],
  depth: ["位置 Z", 0, -50000, 50000, "px"],
  scale: ["缩放", 100, 0.01, 1000, "%"],
  rx: ["X 旋转", 0, -36000, 36000, "°"],
  ry: ["Y 旋转", 0, -36000, 36000, "°"],
  rotation: ["旋转", 0, -36000, 36000, "°"],
  alpha: ["透明度", 100, 0, 100, "%"],
  focal: ["焦距", 36, 5, 300, "mm"],
  focusDistance: ["焦点距离", 1920, 10, 50000, "px"],
  aperture: ["光圈", 0, 0, 160, "px"],
  intensity: ["灯光强度", 120, 0, 800, "%"],
  feather: ["羽化", 0, 0, 300, "px"],
  noiseSize: ["杂色尺寸", 240, 10, 1800, "px"],
  octaves: ["杂色细节", 5, 1, 8, ""],
  noiseShift: ["杂色演化", 0, -1e6, 1e6, "°"],
  noiseMix: ["杂色混合", 100, 0, 100, "%"],
  sweep: ["扫光位置", 50, -100, 200, "%"],
  sweepWidth: ["扫光宽度", 220, 1, 1600, "px"],
  sweepAngle: ["扫光角度", 25, -360, 360, "°"],
  sweepPower: ["扫光强度", 80, 0, 200, "%"],
  mapX: ["水平置换", 60, -1000, 1000, "px"],
  mapY: ["垂直置换", 30, -1000, 1000, "px"],
  count: ["粒子数量", 220, 1, 2000, ""],
  radius: ["粒子半径", 5, 0.1, 80, "px"],
  velocity: ["发射速度", 340, 1, 2000, "px/s"],
  gravity: ["重力", 140, -1200, 1200, "px/s²"],
  lifetime: ["生命周期", 3, 0.1, 30, "s"],
  roughness: ["粗糙度", 40, 0, 100, "%"],
  metal: ["金属度", 12, 0, 100, "%"],
  amount: ["数量", 50, -500, 500, "px"],
  size: ["大小", 100, 5, 1500, "px"],
  complexity: ["复杂度", 3, 1, 7, ""],
  evolution: ["演化", 0, -1e6, 1e6, "°"],
  offsetX: ["偏移 X", 0, -50000, 50000, "px"],
  offsetY: ["偏移 Y", 0, -50000, 50000, "px"],
  blur: ["高斯模糊", 0, 0, 100, "px"],
  glow: ["发光", 0, 0, 200, "%"],
  light: ["亮度", 100, 0, 250, "%"],
  contrast: ["对比度", 100, 0, 300, "%"],
  saturation: ["饱和度", 100, 0, 300, "%"],
  hue: ["色相", 0, -36000, 36000, "°"],
};
const turbulent = [
  "amount",
  "size",
  "complexity",
  "evolution",
  "offsetX",
  "offsetY",
];
const filters = ["blur", "glow", "light", "contrast", "saturation", "hue"];
function extraGroups(c) {
  return [
    ["景深", c.camera && ["focusDistance", "aperture"]],
    ["灯光", c.lamp && ["intensity"]],
    ["材质", c.model && ["roughness", "metal"]],
    ["蒙版", c.mask && ["feather"]],
    [
      "分形杂色",
      c.fractal && ["noiseSize", "octaves", "noiseShift", "noiseMix"],
    ],
    ["扫光", c.sheen && ["sweep", "sweepWidth", "sweepAngle", "sweepPower"]],
    ["置换图", c.mapId && ["mapX", "mapY"]],
    [
      "粒子",
      c.particles && ["count", "radius", "velocity", "gravity", "lifetime"],
    ],
  ].filter(([, keys]) => keys);
}
function transformFields(c) {
  if (c.lamp) return ["x", "y", "depth"];
  if (c.camera) return ["x", "y", "depth", "rx", "ry", "rotation", "focal"];
  if (c.grade) return ["alpha"];
  if (c.track >= 3) return [];
  return [
    "x",
    "y",
    ...(c.spatial ? ["depth"] : []),
    "scale",
    ...(c.spatial ? ["rx", "ry"] : []),
    "rotation",
    ...(c.track < 0 ? [] : ["alpha"]),
  ];
}
function fieldList(c) {
  return [
    ...transformFields(c),
    ...extraGroups(c).flatMap(([, keys]) => keys),
    ...(c.turbulent ? turbulent : []),
    ...(c.track >= 0 && c.track < 3 ? filters : []),
  ];
}
const zIndex = (c) => c.z ?? [2, 1, 3][c.track] ?? (c.track < 0 ? 4 : 0);
const ordered = (clips) => [...clips].sort((a, b) => zIndex(a) - zIndex(b));
const indexed = (list) =>
  list.map((c, i) => (c.z === i + 1 ? c : { ...c, z: i + 1 }));
function channels(c) {
  if (c.channels) return c.channels;
  const keys =
    c.keys ??
    (c.end
      ? [
          { ...base(c), t: 0 },
          { ...base(c), ...c.end, t: c.len },
        ]
      : []);
  return !keys.length
    ? {}
    : Object.fromEntries(
        properties.map((k) => [
          k,
          keys.map((key) => ({
            t: key.t,
            value: base(key, c)[k],
            curve: key.curve,
          })),
        ]),
      );
}
const writeChannels = (channels) => ({
  channels,
  keys: undefined,
  end: undefined,
});
function keysOf(c, k) {
  const tracks = channels(c);
  if (k) return tracks[k] || [];
  return Object.values(tracks)
    .flat()
    .sort((a, b) => a.t - b.t);
}
function timing(c, mode, index = -1, prop) {
  const tracks = { ...channels(c) };
  for (const k of prop ? [prop] : Object.keys(tracks)) {
    tracks[k] = keysOf(c, k).map((key, i) =>
      index < 0 || i === index
        ? { ...key, curve: prop || index >= 0 ? mode : undefined }
        : key,
    );
  }
  return {
    ...writeChannels(tracks),
    ...(!prop && index < 0 ? { ease: mode } : {}),
  };
}
function phase(c, time, k, mode = c.loop) {
  let t = localTime(c, time);
  if (!mode) return t;
  const keys = keysOf(c, k);
  if (keys.length > 1 && t > keys.at(-1).t) {
    const start = keys[0].t,
      d = keys.at(-1).t - start;
    if (d > 0) {
      const f = (t - start) / d;
      t =
        start +
        d *
          (mode === "ping" || mode === "pingpong"
            ? 1 - Math.abs((f % 2) - 1)
            : f % 1);
    }
  }
  return t;
}
function copyAnimation(c) {
  return {
    channels: Object.fromEntries(
      transformFields(c).map((k) => [k, keysOf(c, k)]),
    ),
    ease: c.ease,
    amplitude: c.amplitude,
    period: c.period,
  };
}
function fitAnimation(anim, len, c = {}) {
  const last = Math.max(len, ...keysOf(anim).map((k) => k.t));
  const tracks = { ...channels(c) };
  for (const [k, keys] of Object.entries(anim.channels))
    tracks[k] = keys.map((key) => ({ ...key, t: (key.t * len) / last }));
  return { ...anim, ...writeChannels(tracks) };
}
const limit = (k, v) => Math.min(fields[k][3], Math.max(fields[k][2], v));
function raw(c, k, time, loop = c.loop) {
  const keys = keysOf(c, k);
  if (!keys.length) return c[k] ?? c.grade?.[k] ?? fields[k][1];
  const t = phase(c, time, k, loop),
    i = keys.findIndex((a) => a.t >= t);
  if (i <= 0) return keys[i === 0 ? 0 : keys.length - 1].value;
  const a = keys[i - 1],
    b = keys[i];
  return limit(
    k,
    a.value +
      (b.value - a.value) *
        easing((t - a.t) / (b.t - a.t), a.curve ?? c.ease, c),
  );
}
function computed(
  c,
  k,
  time,
  clips = [c],
  seen = new Set(),
  budget = { left: 512 },
) {
  const value = raw(c, k, time),
    source = c.expressions?.[k];
  if (!source || c.disabledExpressions?.[k]) return value;
  const id = c.id + ":" + k;
  if (seen.has(id)) throw Error("循环引用：" + fields[k][0]);
  seen.add(id);
  try {
    const list = ordered(clips).reverse();
    return limit(
      k,
      evaluate(source, {
        comp: {
          width: 1920,
          height: 1080,
          frameDuration: 1 / 30,
          duration: Math.max(
            0,
            ...clips.filter((v) => v.track >= 0).map((v) => v.start + v.len),
          ),
        },
        component: { x: 0, y: 1, depth: 2, rx: 0, ry: 1, rotation: 2 }[k] ?? 0,
        key: (n, nearest) => {
          const keys = keysOf(c, k),
            i = nearest
              ? keys.reduce(
                  (best, a, j) =>
                    Math.abs(a.t + c.start - n) <
                    Math.abs(keys[best].t + c.start - n)
                      ? j
                      : best,
                  0,
                )
              : n - 1;
          const key = keys[i];
          if (!key) throw Error("关键帧不存在");
          return { time: key.t + c.start, value: key.value, index: i + 1 };
        },
        vars: {
          numKeys: keysOf(c, k).length,
          time,
          value,
          index: list.findIndex((v) => v.id === c.id) + 1,
          inPoint: c.start,
          outPoint: c.start + c.len,
          PI: Math.PI,
        },
        seed: [...id].reduce((a, b) => (a * 31 + b.charCodeAt(0)) | 0, 1),
        budget,
        loop: (mode) => {
          if (!["cycle", "pingpong", "ping"].includes(mode))
            throw Error("不支持的循环模式");
          return raw(c, k, time, mode);
        },
        at: (t) => {
          if (!Number.isFinite(t)) throw Error("时间无效");
          return raw(c, k, t);
        },
        read: (name, prop) => {
          const other =
            typeof name === "number"
              ? list[name - 1]
              : list.find((v) => v.name === name);
          if (!other) throw Error("图层不存在：" + name);
          if (prop === "position")
            return [
              "x",
              "y",
              ...(other.spatial || other.camera || other.lamp ? ["depth"] : []),
            ].map((p) => computed(other, p, time, clips, seen, budget));
          if (prop === "opacity") prop = "alpha";
          if (!fieldList(other).includes(prop))
            throw Error("属性不存在：" + prop);
          return computed(other, prop, time, clips, seen, budget);
        },
      }),
    );
  } finally {
    seen.delete(id);
  }
}
function read(c, k, time, clips) {
  try {
    return computed(c, k, time, clips);
  } catch {
    return raw(c, k, time);
  }
}
function sample(c, time, clips) {
  return Object.fromEntries(
    properties.map((k) => [k, read(c, k, time, clips)]),
  );
}
function changePose(c, time, patch, toggle = false, prop) {
  const tracks = { ...channels(c) },
    out = {},
    t = localTime(c, time);
  for (const k of toggle
    ? prop
      ? [prop]
      : transformFields(c)
    : Object.keys(patch)) {
    const keys = tracks[k] || [],
      value = patch[k] ?? raw(c, k, time);
    if (!toggle && !keys.length) {
      out[k] = value;
      continue;
    }
    const hit = keys.find((key) => Math.abs(key.t - t) < 1 / 60),
      next = keys.filter((key) => key !== hit);
    if (!toggle || !hit) next.push({ ...hit, t: hit?.t ?? t, value });
    if (!next.length) out[k] = value;
    tracks[k] = next.sort((a, b) => a.t - b.t);
  }
  return { ...out, ...writeChannels(tracks) };
}
function compose(parent, child) {
  const rad = (parent.rotation * Math.PI) / 180,
    a = (Math.cos(rad) * parent.scale) / 100,
    b = (Math.sin(rad) * parent.scale) / 100;
  return {
    x: parent.x + a * child.x - (b * child.y * 9) / 16,
    y: parent.y + (b * child.x * 16) / 9 + a * child.y,
    rotation: parent.rotation + child.rotation,
    scale: (parent.scale * child.scale) / 100,
  };
}
function inverse(m) {
  const inv = { x: 0, y: 0, scale: 10000 / m.scale, rotation: -m.rotation };
  const pos = compose(inv, { ...identity, x: -m.x, y: -m.y });
  return { ...inv, x: pos.x, y: pos.y };
}
function canLink(clips, c, id) {
  const seen = new Set([c.id]);
  while (id) {
    const parent = clips.find((v) => v.id === id);
    if (
      !parent ||
      parent.grade ||
      parent.lamp ||
      parent.track > 2 ||
      seen.has(id)
    )
      return false;
    seen.add(id);
    id = parent.parent;
  }
  return c.track <= 2 && !c.grade;
}
function localPose(c, time, clips) {
  const pose = sample(c, time, clips);
  const phase = localTime(c, time) + (c.motionOffset || 0);
  if (c.wiggle) {
    const t = phase * (c.frequency ?? 2) * 2 * Math.PI;
    pose.x += c.wiggle * (0.7 * Math.sin(t) + 0.3 * Math.sin(t * 1.73));
    pose.y +=
      ((c.wiggle * 16) / 9) *
      (0.65 * Math.sin(0.71 * t) + 0.35 * Math.sin(1.37 * t));
  }
  pose.rotation += phase * (c.spin || 0);
  const { x = 0, y = 0 } = c.anchor || {};
  if (!x && !y) return pose;
  // Rotate/scale around a pivot relative to its transform when pinned.
  const anchor = compose(c.anchor.ref, { ...identity, x, y });
  const moved = compose(pose, { ...identity, x, y });
  pose.x += anchor.x - c.anchor.ref.x - (moved.x - pose.x);
  pose.y += anchor.y - c.anchor.ref.y - (moved.y - pose.y);
  return pose;
}
function pin(c, x, y, time) {
  const current = localPose(c, time),
    raw = localPose({ ...c, anchor: null }, time);
  const dx = current.x - raw.x,
    dy = current.y - raw.y;
  const shift = (k) => ({ ...k, x: k.x + dx, y: k.y + dy });
  const tracks = { ...channels(c) };
  for (const k of ["x", "y"])
    tracks[k] = keysOf(c, k).map((a) => ({
      ...a,
      value: a.value + (k === "x" ? dx : dy),
    }));
  return {
    ...shift(base(c)),
    ...writeChannels(tracks),
    anchor: { x, y, ref: current },
  };
}
function parentPose(clips, c, time, seen = new Set()) {
  const p = clips.find((v) => v.id === c.parent);
  if (!p || seen.has(p.id)) return c.bind ?? identity;
  seen.add(p.id);
  return compose(
    compose(parentPose(clips, p, time, seen), localPose(p, time, clips)),
    c.bind ?? identity,
  );
}
const world = (clips, c, time) =>
  compose(parentPose(clips, c, time), localPose(c, time, clips));
// Store a binding offset instead of baking or overwriting the child's keyframes.
function reparent(clips, c, id, time) {
  if (!canLink(clips, c, id)) throw Error("父级不能指向自身或子级");
  const p = clips.find((v) => v.id === id);
  const bind = compose(
    inverse(p ? world(clips, p, time) : identity),
    parentPose(clips, c, time),
  );
  return { ...c, parent: id || "", bind };
}
function opacity(c, time, clips) {
  const f = Math.min(c.fade, c.len / 2),
    t = localTime(c, time);
  return (
    (read(c, "alpha", time, clips) / 100) *
    (f ? Math.min(1, t / f, (c.len - t) / f) : 1)
  );
}
const effects = {
  mono: "grayscale(1)",
  contrast: "contrast(1.3)",
  warm: "sepia(.35)",
  none: "none",
};
const stack = (clips) =>
  clips
    .filter((c) => c.track >= 0 && c.track < 3)
    .sort((a, b) => zIndex(a) - zIndex(b));
const maskDefaults = { x: 50, y: 50, w: 75, h: 75 };
const adjustment = (g) =>
  `brightness(${g.light}%) contrast(${g.contrast}%) saturate(${g.saturation}%) hue-rotate(${g.hue}deg)`;
function clipPath(mask) {
  if (!mask || mask.kind === "path") return "none";
  const { x, y, w, h } = mask;
  return mask.kind === "ellipse"
    ? `ellipse(${w / 2}% ${h / 2}% at ${x}% ${y}%)`
    : `inset(${y - h / 2}% ${100 - x - w / 2}% ${100 - y - h / 2}% ${x - w / 2}%)`;
}
function clipCanvas(ctx, mask) {
  if (!mask || mask.kind === "path") return;
  const x = (mask.x - 50) * 19.2,
    y = (mask.y - 50) * 10.8,
    w = mask.w * 19.2,
    h = mask.h * 10.8;
  ctx.beginPath();
  if (mask.kind === "ellipse")
    ctx.ellipse(x, y, w / 2, h / 2, 0, 0, 2 * Math.PI);
  else ctx.rect(x - w / 2, y - h / 2, w, h);
  ctx.clip();
}
module.exports = {
  extraGroups,
  fields,
  channels,
  writeChannels,
  fieldList,
  transformFields,
  turbulent,
  filters,
  indexed,
  ordered,
  raw,
  computed,
  read,
  limit,
  copyAnimation,
  fitAnimation,
  stack,
  clipPath,
  clipCanvas,
  maskDefaults,
  adjustment,
  bezier,
  easing,
  timing,
  phase,
  pin,
  localPose,
  keysOf,
  sample,
  changePose,
  canLink,
  parentPose,
  world,
  reparent,
  compose,
  inverse,
  opacity,
  effects,
};
