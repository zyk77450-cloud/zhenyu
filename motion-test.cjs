const {
  world,
  reparent,
  canLink,
  changePose,
  sample,
} = require("./motion.cjs");
const assert = require("node:assert/strict");
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const {
  pin,
  bezier,
  timing,
  opacity,
  easing,
  phase,
  stack,
} = require("./motion.cjs");
const orig = {
  start: 0,
  len: 8,
  id: "media",
  track: 1,
  x: 0,
  y: 0,
  scale: 100,
  alpha: 100,
  rotation: 0,
  fade: 0,
};
const pinned = pin(orig, -50, 0, 0);
const zoomed = { ...orig, ...pinned, scale: 200 };
near(world([zoomed], zoomed, 0).x, 50);
near(world([], { ...zoomed, ...pin(zoomed, 50, 50, 0) }, 0).x, 50);
near(bezier(0.5, [0.3, 0.15, 0.7, 0.85]), 0.5);
assert(bezier(0.5, [0.05, 0.9, 0.1, 1]) > 0.95);
assert(easing(0.14, "elastic") > 1);
assert(easing(0.5, "bounce") < 1);
const keyed = {
  ...orig,
  keys: [
    { ...orig, t: 0, alpha: 0 },
    { ...orig, t: 1, x: 40 },
    { ...orig, t: 2, x: 60 },
  ],
};
const curve = [0.1, 0.65, 0.3, 1];
const { copyAnimation, fitAnimation } = require("./motion.cjs");
const animation = copyAnimation({
  ...keyed,
  mask: {},
  parent: "test",
  ease: "smooth",
});
const fitted = fitAnimation(animation, 1);
assert.equal(fitted.channels.x[2].t, 1);
assert.equal(animation.channels.x[2].t, 2);
assert.equal(fitted.ease, "smooth");
assert(
  !("parent" in fitted || "mask" in fitted || "id" in fitted.channels.x[0]),
);
const segment = { ...keyed, ...timing(keyed, curve, 0), loop: "ping" };
assert(sample(segment, 0.5).x > 30);
near(sample(segment, 1.5).x, 50);
near(sample(segment, 2.5).x, 50);
near(phase({ ...segment, loop: "cycle" }, 2.5), 0.5);
near(opacity(segment, 0.5), bezier(0.5, curve));
assert.deepEqual(changePose(segment, 0, { x: 4 }).channels.x[0].curve, curve);
assert(!timing(segment, "bounce").channels.x[0].curve);
assert.equal(
  stack([{ track: 1, z: 4 }, { track: -1 }, { track: 2, z: 3 }])[0].track,
  2,
);
console.log(
  "PASS: bezier, segment timing, opacity, spring, bounce, loop, pivot, stack",
);
let root = {
  id: "root",
  track: -1,
  start: 0,
  len: 10,
  x: 10,
  y: 20,
  scale: 150,
  rotation: 30,
};
let ctl = { ...root, id: "ctl", x: 0, y: 0, rotation: 0, scale: 100 };
let leaf = { ...ctl, id: "leaf", track: 1, x: 9 };
const all = [root, ctl, leaf];
Object.assign(ctl, reparent(all, ctl, "root", 0));
Object.assign(leaf, reparent(all, leaf, "ctl", 0));
assert(!canLink(all, root, "leaf"));
near(world(all, leaf, 0).x, 9);
Object.assign(ctl, changePose(ctl, 0, {}, true));
Object.assign(ctl, changePose(ctl, 4, { rotation: 90, scale: 200 }));
near(sample(ctl, 2).rotation, 45);
near(world(all, leaf, 4).y, 32);
near(world(all, leaf, 4).x, 0);
const unbound = reparent(all, leaf, "", 4);
near(world(all, unbound, 0).y, 32);
near(world(all, unbound, 0).scale, 200);
console.log(
  "PASS: nested links, cycle prevention, aspect correction, binding offset, interpolation",
);
const { precompose, replaceGroup, audioTimeline } = require("./groups.cjs");
assert.throws(() => precompose(all, ["leaf"], "sub", "子合成"), /父级/);
const child = precompose(
  all,
  all.map((v) => v.id),
  "sub",
  "子合成",
);
child[0].start = 2;
const master = precompose(child, ["sub"], "top", "主合成");
master[0].start = 3;
const changed = replaceGroup(
  master,
  ["top", "sub"],
  [{ ...orig, start: 4, len: 3 }],
);
assert.equal(changed[0].len, 9);
assert.equal(audioTimeline(changed).at(-1).start, 9);
assert.equal(audioTimeline([{ ...changed[0], hidden: true }]).length, 0);
console.log("PASS: parent integrity, nested group duration and audio offsets");
const { computed, keysOf, read, ordered } = require("./motion.cjs");
const layer = { ...orig, name: "一号", id: "a" };
Object.assign(layer, changePose(layer, 0, {}, true, "x"));
Object.assign(layer, changePose(layer, 2, { x: 20, rotation: 45 }));
assert.equal(keysOf(layer, "rotation").length, 0);
near(read(layer, "rotation", 0), 45);
near(read(layer, "x", 1), 10);
Object.assign(layer, changePose(layer, 1, {}, true, "amount"));
Object.assign(layer, changePose(layer, 3, { amount: 120 }));
near(read(layer, "amount", 2), 85);
near(read(layer, "x", 1), 10);
layer.expressions = { x: 'loopOut("pingpong")', rotation: "value+time*90" };
near(read(layer, "x", 3), 10);
near(read(layer, "rotation", 2), 225);
const second = {
  ...orig,
  id: "b",
  expressions: { alpha: 'thisComp.layer("一号").transform.rotation / 3' },
};
near(computed(second, "alpha", 2, [layer, second]), 75);
for (const s of [
  "1/0",
  "layer(1).alpha",
  "window.location",
  "unknown(value)",
]) {
  second.expressions.alpha = s;
  assert.throws(() => computed(second, "alpha", 1, [second]));
  near(read(second, "alpha", 1, [second]), 100);
}
assert.deepEqual(
  ordered([
    { z: 2, track: 4 },
    { z: 1, track: 2 },
    { z: 3, track: -1 },
  ]).map((c) => c.track),
  [2, 4, -1],
);
console.log(
  "PASS: old animation conversion, independent properties, cross-layer expressions, cycles, fallback, unified ordering",
);
const { pathAt, setPath, canSample } = require("./masks.cjs");
const path = [
  [0, 0, 0, 0],
  [150, 200, 0, 0],
  [60, 75, 5, 8],
];
const pen = { ...layer, ...setPath(layer, 0, path, true) };
Object.assign(
  pen,
  setPath(
    pen,
    2,
    path.map((p) => p.map((a) => a + 10)),
  ),
);
assert.deepEqual(pathAt(pen, 1)[2], [65, 80, 10, 13]);
near(read(pen, "x", 1), 10);
const ref = { ...orig, id: "ref", mapId: "a" },
  target = { ...second, matteId: "ref" };
assert.equal(canSample([pen, ref, target], pen, "b"), false);
assert.equal(canSample([pen, ref, target], target, "a"), true);
assert.throws(
  () => precompose([pen, ref, target], ["ref", "a"], "comp", "测试"),
  /遮罩/,
);
for (const [s, v] of [
  ["let a = [2, 4]; const b = a*3; b[1]+1", 13],
  ["thisComp.width / 192 + thisComp.height/108 + thisComp.duration", 28],
  ["numKeys > 0 ? key(1).value + nearestKey(time+0.2).time : 0", 2],
  ["velocityAtTime(time) + speedAtTime(time)", 20],
  ["timeToFrames() * framesToTime(30)", 30],
  ["length([3,4]) + easeIn(0.5,0,4) + easeOut(0.5,0,4)", 9],
  ["0 && unknown(value)", 0],
  ["radiansToDegrees(degreesToRadians(35))", 35],
])
  near(computed({ ...layer, expressions: { x: s } }, "x", 1), v);
const follower = {
  ...second,
  expressions: { y: 'thisComp.layer("一号").position + [3,7]' },
};
near(computed(follower, "y", 1, [layer, follower]), 7);
for (const s of [
  "key(99).time",
  "[2,3][9]",
  "thisComp.foo",
  "a=4; a.constructor",
  "[1,2,3,4,5]",
])
  assert.throws(() => computed({ ...layer, expressions: { x: s } }, "x", 1));
console.log(
  "PASS: path animation, source dependency checks, vectors, composition and keyframe expressions",
);
