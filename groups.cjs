const { ordered } = require("./motion.cjs");
const duration = (clips) =>
  Math.max(0, ...clips.filter((c) => c.track >= 0).map((c) => c.start + c.len));

function precompose(clips, ids, id, name) {
  const group = clips.filter((c) => ids.includes(c.id));
  const len = duration(group);
  if (!len) throw Error("至少选择一个有时长的图层");
  if (
    clips.some((c) =>
      [c.matteId, c.mapId].some(
        (id) => id && ids.includes(id) !== ids.includes(c.id),
      ),
    )
  )
    throw Error("遮罩与置换图源需要和目标层一起选择");
  if (
    clips.some((c) => c.parent && ids.includes(c.id) !== ids.includes(c.parent))
  )
    throw Error("父级与子层需要一起选择");
  const order = ordered(clips).map((c) => c.id);
  const index = order.findLastIndex((k) => ids.includes(k));
  order.splice(index < 0 ? order.length : index + 1, 0, id);
  const comp = {
    id,
    name,
    group,
    track: 1,
    start: 0,
    len,
    offset: 0,
    speed: 1,
    alpha: 100,
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
    fx: "none",
    volume: 100,
    fade: 0,
  };
  return [...clips.filter((c) => !ids.includes(c.id)), comp].map((c) =>
    order.includes(c.id) ? { ...c, z: order.indexOf(c.id) + 1 } : c,
  );
}

// A child composition always spans its content. Its parent stores no second copy of the media.
function replaceGroup(clips, path, next) {
  if (!path.length) return next;
  const [id, ...rest] = path;
  return clips.map((c) => {
    if (c.id !== id) return c;
    const group = replaceGroup(c.group, rest, next);
    return { ...c, group, len: duration(group) || 4 };
  });
}
function audioTimeline(clips, offset = 0) {
  return clips.flatMap((c) => {
    if (c.hidden || c.track < 0) return [];
    const start = offset + c.start;
    if (c.group)
      return [
        { ...c, group: undefined, start },
        ...audioTimeline(c.group, start),
      ];
    return [{ ...c, start }];
  });
}
module.exports = { precompose, replaceGroup, audioTimeline };
