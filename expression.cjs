const jsep = require("jsep");
const cache = new Map();
const ops = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
  "%": (a, b) => a % b,
  "**": (a, b) => a ** b,
  ">": (a, b) => +(a > b),
  "<": (a, b) => +(a < b),
  ">=": (a, b) => +(a >= b),
  "<=": (a, b) => +(a <= b),
  "==": (a, b) => +(a === b),
  "!=": (a, b) => +(a !== b),
  "&&": (a, b) => a && b,
  "||": (a, b) => a || b,
};
const math = new Set(
  "sin cos tan asin acos atan atan2 floor ceil round abs min max pow sqrt exp log sign".split(
    " ",
  ),
);
function ramp(smooth, t, a, b, lo, hi) {
  if (hi === undefined && lo === undefined) return ramp(smooth, t, 0, 1, a, b);
  let u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  if (smooth) u = u * u * (3 - 2 * u);
  return lo + u * (hi - lo);
}
function evaluate(source, env) {
  if (source.length > 512) throw Error("表达式过长");
  if (!cache.has(source)) {
    if (cache.size >= 256) cache.clear();
    const statements = source
      .trim()
      .replace(/;$/, "")
      .split(/;(?=(?:[^"']|"[^"]*"|'[^']*')*$)/);
    cache.set(
      source,
      statements.map((s, i) => {
        if (i === statements.length - 1) return { ast: jsep(s) };
        const decl = s.match(
          /^\s*(?:(?:let|const|var)\s+)?([a-zA-Z_]\w*)\s*=(?!=)(.+)$/s,
        );
        if (!decl) throw Error("只支持局部变量赋值与末尾结果");
        return { name: decl[1], ast: jsep(decl[2]) };
      }),
    );
  }
  const locals = Object.create(null);
  const vector = (a) => (Array.isArray(a) ? a : [a]);
  function binary(op, a, b) {
    if (!Array.isArray(a) && !Array.isArray(b)) return ops[op](a, b);
    const n = Math.max(vector(a).length, vector(b).length);
    return Array.from({ length: n }, (_, i) =>
      ops[op](
        Array.isArray(a) ? (a[i] ?? 0) : a,
        Array.isArray(b) ? (b[i] ?? 0) : b,
      ),
    );
  }
  // Interpret scalar nodes only. No user code, objects or property lookups on host values.
  function run(n) {
    if (--env.budget.left < 0) throw Error("计算超出上限");
    if (!n) throw Error("参数不足");
    if (n.type === "ArrayExpression") {
      const result = n.elements.map(run);
      if (result.length > 4 || !result.every(Number.isFinite))
        throw Error("向量需要 1 至 4 个数字");
      return result;
    }
    if (n.type === "Identifier" && Object.hasOwn(locals, n.name))
      return locals[n.name];
    if (n.type === "MemberExpression" && n.computed) {
      const v = run(n.object),
        i = run(n.property);
      if (!Array.isArray(v) || !Number.isInteger(i) || i < 0 || i >= v.length)
        throw Error("向量索引无效");
      return v[i];
    }
    if (n.type === "Literal" && typeof n.value === "number") return n.value;
    if (n.type === "Identifier" && Object.hasOwn(env.vars, n.name))
      return env.vars[n.name];
    if (n.type === "ConditionalExpression")
      return run(n.test) ? run(n.consequent) : run(n.alternate);
    if (n.type === "UnaryExpression") {
      const a = run(n.argument);
      if (n.operator === "-") return -a;
      if (n.operator === "+") return a;
      if (n.operator === "!") return +!a;
    }
    if (n.type === "BinaryExpression" && Object.hasOwn(ops, n.operator)) {
      const a = run(n.left);
      if ((n.operator === "&&" && !a) || (n.operator === "||" && a)) return a;
      return binary(n.operator, a, run(n.right));
    }
    if (n.type === "MemberExpression" && !n.computed) {
      if (n.object.name === "Math" && n.property.name === "PI") return Math.PI;
      if (
        n.object.name === "thisComp" &&
        Object.hasOwn(env.comp, n.property.name)
      )
        return env.comp[n.property.name];
      if (
        n.object.type === "CallExpression" &&
        ["key", "nearestKey"].includes(n.object.callee.name)
      ) {
        const a = env.key(
          run(n.object.arguments[0]),
          n.object.callee.name === "nearestKey",
        );
        if (["value", "index", "time"].includes(n.property.name))
          return a[n.property.name];
      }
      let ref = n.object;
      if (ref.type === "MemberExpression" && ref.property.name === "transform")
        ref = ref.object;
      if (
        ref.type === "CallExpression" &&
        (ref.callee.name === "layer" ||
          (ref.callee.object?.name === "thisComp" &&
            ref.callee.property?.name === "layer"))
      ) {
        const id = ref.arguments[0];
        return env.read(
          typeof id?.value === "string" ? id.value : run(id),
          n.property.name,
        );
      }
    }
    if (n.type === "CallExpression") {
      const callee = n.callee;
      const name =
        callee.type === "Identifier"
          ? callee.name
          : callee.object?.name === "Math" && !callee.computed
            ? callee.property.name
            : "";
      if (name === "loopOut") return env.loop(n.arguments[0]?.value ?? "cycle");
      const args = n.arguments.map(run);
      if (name === "timeToFrames")
        return Math.floor((args[0] ?? env.vars.time) * (args[1] ?? 30) + 1e-8);
      if (name === "framesToTime") return args[0] / (args[1] ?? 30);
      if (name === "degreesToRadians") return (args[0] * Math.PI) / 180;
      if (name === "radiansToDegrees") return (args[0] * 180) / Math.PI;
      if (name === "length")
        return Math.hypot(...vector(binary("-", args[0], args[1] ?? 0)));
      if (name === "velocityAtTime" || name === "speedAtTime") {
        const t = args[0] ?? env.vars.time,
          d = (env.at(t + 1 / 600) - env.at(t - 1 / 600)) * 300;
        return name === "speedAtTime" ? Math.abs(d) : d;
      }
      if (name === "easeIn" || name === "easeOut") {
        const [t, a, b, from, to] =
          args.length === 3 ? [args[0], 0, 1, args[1], args[2]] : args;
        const u = ramp(false, t, a, b, 0, 1);
        return (
          from + (to - from) * (name === "easeIn" ? u * u : 1 - (1 - u) ** 2)
        );
      }
      if (math.has(name)) return Math[name](...args);
      if (name === "linear" || name === "ease")
        return ramp(name === "ease", ...args);
      if (name === "clamp")
        return Math.max(args[1], Math.min(args[2], args[0]));
      if (name === "valueAtTime") return env.at(args[0]);
      if (name === "wiggle") {
        const t = env.vars.time * args[0],
          i = Math.floor(t);
        const noise = (k) => {
          const v = Math.sin(k * 42.678 + env.seed) * 43758.5453;
          return (v - Math.floor(v)) * 2 - 1;
        };
        return (
          env.vars.value +
          args[1] * ramp(true, t, i, i + 1, noise(i), noise(i + 1))
        );
      }
      throw Error("未知函数：" + (name || "不支持此调用"));
    }
    throw Error("不支持的表达式：" + (n.name || n.type));
  }
  let result;
  for (const { ast, name } of cache.get(source)) {
    result = run(ast);
    if (name) locals[name] = result;
  }
  if (Array.isArray(result)) result = result[env.component];
  if (!Number.isFinite(result)) throw Error("结果不是有限数值");
  return result;
}
module.exports = { evaluate };
