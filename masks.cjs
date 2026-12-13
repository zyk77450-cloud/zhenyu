const { channels, writeChannels, keysOf, easing } = require("./motion.cjs");
const local = (c, time) => Math.max(0, Math.min(c.len, time - c.start));
function pathAt(c, time) {
  const keys = keysOf(c, "path"),
    t = local(c, time);
  if (!keys.length) return c.mask?.points || [];
  const i = keys.findIndex((a) => a.t >= t);
  if (i <= 0) return (i === 0 ? keys[0] : keys.at(-1)).points;
  const a = keys[i - 1],
    b = keys[i];
  if (a.points.length !== b.points.length) return t < b.t ? a.points : b.points;
  const f = easing((t - a.t) / (b.t - a.t), a.curve ?? c.ease, c);
  return a.points.map((p, j) => p.map((x, k) => x + (b.points[j][k] - x) * f));
}
function setPath(c, time, points, toggle = false, clear = false) {
  const keys = keysOf(c, "path"),
    t = local(c, time),
    hit = keys.find((a) => Math.abs(a.t - t) < 1 / 60);
  const next = clear ? [] : keys.filter((a) => a !== hit);
  if (!clear && (toggle ? !hit : keys.length))
    next.push({ ...hit, t: hit?.t ?? t, points });
  return {
    mask: { ...c.mask, kind: "path", points },
    ...writeChannels({ ...channels(c), path: next.sort((a, b) => a.t - b.t) }),
  };
}
function pathD(points, closed = true) {
  if (!points.length) return "";
  let str = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length + (closed ? 1 : 0); i++) {
    const [x, y, dx, dy] = points[i - 1],
      [u, v, a, b] = points[i % points.length];
    str += ` C ${x + dx} ${y + dy} ${u - a} ${v - b} ${u} ${v}`;
  }
  return str + (closed ? " Z" : "");
}
function canSample(clips, c, id) {
  if (!id) return true;
  const pending = [id],
    seen = new Set();
  while (pending.length) {
    const k = pending.pop();
    if (k === c.id) return false;
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const v = clips.find((a) => a.id === k);
    if (!v || v.track < 0 || v.track > 2 || v.grade) return false;
    pending.push(v.matteId, v.mapId);
  }
  return true;
}
module.exports = { pathAt, pathD, setPath, canSample };
