import React, { useRef, useState } from "react";
import { X, ChartSpline, Diamond } from "lucide-react";
import { Btn, Toggle, clamp } from "./common";
import {
  fields,
  keysOf,
  fieldList,
  channels,
  writeChannels,
  limit,
  changePose,
  raw,
} from "./motion.cjs";

const fmt = (n) => Number(n.toFixed(2));
export function Graph({
  c,
  prop,
  focus,
  time,
  seek,
  update,
  close,
  draft,
  preview,
}) {
  const [speed, mode] = useState(0),
    drag = useRef(),
    svg = useRef();
  const orig = keysOf(c, prop),
    keys = draft || orig,
    base = draft ? { ...c, channels: { ...channels(c), [prop]: keys } } : c;
  const duration = c.len,
    local = clamp(time - c.start, 0, duration),
    unit = fields[prop][4] + (speed ? "/s" : "");
  const x = (t) => 60 + (t / duration) * 905,
    val = (t) => raw(base, prop, c.start + t);
  const delta = Math.min(duration / 1000, 0.001);
  function sample(t) {
    if (!speed) return val(t);
    const a = Math.max(0, t - delta),
      b = Math.min(duration, t + delta);
    return (val(b) - val(a)) / (b - a);
  }
  const samples = Array.from({ length: 451 }, (_, i) =>
    sample((i * duration) / 450),
  );
  const range = Math.max(1, Math.max(...samples) - Math.min(...samples));
  const [lo, hi] = drag.current?.domain || [
    Math.min(...samples) - range * 0.21,
    Math.max(...samples) + range * 0.21,
  ];
  const y = (v) => 214 - ((v - lo) / (hi - lo)) * 190;
  function pos(e) {
    const r = svg.current.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * 1000) / r.width,
      ((e.clientY - r.top) * 245) / r.height,
    ];
  }
  function start(e, i, kind) {
    e.stopPropagation();
    svg.current.setPointerCapture(e.pointerId);
    drag.current = { i, kind, domain: [lo, hi] };
    if (kind === "key") seek(c.start + keys[i].t);
  }
  function move(e) {
    if (!drag.current) return;
    const { i, kind } = drag.current,
      [px, py] = pos(e),
      t = ((px - 60) / 905) * duration,
      v = lo + ((214 - py) * (hi - lo)) / 190;
    if (kind === "seek") {
      seek(c.start + clamp(t, 0, duration));
      return;
    }
    const next = [...orig],
      a = orig[i],
      b = orig[i + 1];
    if (kind === "key") {
      const min = Math.max(0, (orig[i - 1]?.t ?? -1) + 1 / 30),
        max = Math.min(duration, (b?.t ?? duration + 1) - 1 / 30);
      if (min > max) return;
      next[i] = {
        ...a,
        t: clamp(Math.round(t * 30) / 30, min, max),
        value: speed ? a.value : limit(prop, fmt(v)),
      };
      seek(c.start + next[i].t);
    } else {
      const curve = points(a),
        off = kind === "out" ? 0 : 2,
        dt = b.t - a.t,
        dv = b.value - a.value;
      curve[off] = clamp((t - a.t) / dt, 0.015, 0.985);
      curve[off + 1] = clamp(
        speed
          ? (off ? 1 : 0) + ((curve[off] - (off ? 1 : 0)) * v * dt) / dv
          : (v - a.value) / dv,
        -3,
        4,
      );
      next[i] = { ...a, curve };
    }
    preview(next);
  }
  function end() {
    if (draft) update(writeChannels({ ...channels(c), [prop]: draft }));
    drag.current = null;
    preview(null);
  }
  function points(a) {
    const m = a.curve ?? c.ease;
    return Array.isArray(m)
      ? [...m]
      : m === "smooth"
        ? [1 / 3, 0, 2 / 3, 1]
        : [1 / 3, 1 / 3, 2 / 3, 2 / 3];
  }
  return (
    <div className="graphEditor">
      <div className="row graphBar">
        <ChartSpline size={16} />
        <strong>{c.name || c.text}</strong>
        <select
          title="图表属性"
          value={prop}
          onChange={(e) => focus(e.target.value)}
        >
          {fieldList(c).map((k) => (
            <option key={k} value={k}>
              {fields[k][0]} · {keysOf(c, k).length} 帧
            </option>
          ))}
        </select>
        <Btn
          icon={Diamond}
          title="切换图表关键帧"
          onClick={() => update(changePose(c, time, {}, true, prop))}
        />
        <Toggle items={["数值图表", "速度图表"]} value={speed} set={mode} />
        <i />
        <output>
          {fmt(sample(local))} {unit}
        </output>
        <Btn icon={X} title="关闭图表" onClick={close} />
      </div>
      <svg
        className="graphPlot"
        ref={svg}
        viewBox="0 0 1000 245"
        preserveAspectRatio="none"
        onPointerDown={(e) => {
          start(e, -1, "seek");
          move(e);
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={() => {
          preview(null);
          drag.current = null;
        }}
      >
        {Array.from({ length: 9 }, (_, i) => (
          <g key={i}>
            <line
              className="gridline"
              x1={x((duration * i) / 8)}
              x2={x((duration * i) / 8)}
              y1="10"
              y2="214"
            />
            <text textAnchor="middle" x={x((duration * i) / 8)} y="234">
              {fmt((duration * i) / 8)}s
            </text>
          </g>
        ))}
        {Array.from({ length: 6 }, (_, i) => (
          <g key={i}>
            <line
              className="gridline"
              x1="60"
              x2="965"
              y1={24 + 38 * i}
              y2={24 + 38 * i}
            />
            <text textAnchor="end" x="52" y={28 + 38 * i}>
              {fmt(hi - ((hi - lo) * i) / 5)}
            </text>
          </g>
        ))}
        <polyline
          fill="none"
          stroke={speed ? "#8dcfff" : "#ddf59c"}
          strokeWidth="2"
          points={samples
            .map((v, i) => `${x((i * duration) / 450)},${y(v)}`)
            .join(" ")}
        />
        <line x1={x(local)} x2={x(local)} y1={10} y2={214} stroke="#ffab7d" />
        {keys.map((a, i) => {
          const b = keys[i + 1];
          if (!b || b.value === a.value || a.t < 0 || b.t > duration)
            return null;
          const curve = points(a),
            dv = b.value - a.value,
            dt = b.t - a.t;
          return [0, 2].map((h) => {
            const side = h ? 1 : 0,
              k = h ? b : a,
              px = x(a.t + curve[h] * dt),
              py = y(
                speed
                  ? ((dv / dt) * (curve[h + 1] - side)) /
                      (curve[h] - side || 0.001)
                  : a.value + curve[h + 1] * dv,
              );
            return (
              <g key={i + "-" + h}>
                <line
                  x1={x(k.t)}
                  y1={speed ? py : y(k.value)}
                  x2={px}
                  y2={py}
                  stroke="#ddb582"
                />
                <circle
                  className="tangent"
                  r="4.6"
                  fill="#202124"
                  stroke="#ffc384"
                  strokeWidth="1.6"
                  cx={px}
                  cy={clamp(py, 7, 216)}
                  onPointerDown={(e) => start(e, i, h ? "in" : "out")}
                />
              </g>
            );
          });
        })}
        {keys.map(
          (a, i) =>
            a.t >= 0 &&
            a.t <= duration && (
              <rect
                key={i}
                className="graphKey"
                width="9"
                height="9"
                fill="#eef8d0"
                x={x(a.t) - 4.5}
                y={y(sample(a.t)) - 4.5}
                onPointerDown={(e) => start(e, i, "key")}
              >
                <title>
                  {fmt(a.t)}s · {fmt(a.value)}
                </title>
              </rect>
            ),
        )}
      </svg>
    </div>
  );
}
