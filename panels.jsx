import React, { useState, useRef } from "react";
import {
  BookmarkPlus,
  FlipHorizontal2,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowLeft,
  Scaling,
  RotateCw,
  Focus,
  Repeat2,
  Activity,
  ArrowDownWideNarrow,
  Undo2,
  Diamond,
} from "lucide-react";
import {
  Copy,
  ClipboardPaste,
  ArrowDown,
  ArrowRight,
  Minimize2,
  RotateCcw,
} from "lucide-react";
import { Btn, clamp, useUI, uid, Toggle } from "./common";
import {
  keysOf,
  fields,
  fieldList,
  channels,
  writeChannels,
  sample,
  timing,
  phase,
  easing,
  pin,
  copyAnimation,
  fitAnimation,
} from "./motion.cjs";
import "./panels.css";

const library = {
  线性: [0.33, 0.33, 0.67, 0.67],
  缓入: [0.46, 0, 0.96, 0.66],
  缓出: [0.1, 0.65, 0.3, 1],
  柔和: [0.42, 0, 0.58, 1],
  急停: [0.12, 0.94, 0.22, 1],
  冲刺: [0.86, 0, 0.12, 1],
  回拉: [0.55, -0.36, 0.8, 0.62],
  过冲: [0.22, 0.78, 0.32, 1.38],
};
const round = (n) => +n.toFixed(3);
function Curve({ points, onChange, mode, c, pos }) {
  const svg = useRef(),
    handle = useRef(null);
  const [x1, y1, x2, y2] = points;
  const X = (x) => 16 + 228 * x,
    Y = (y) => 143 - 100 * y;
  const path = `M16 143 C${X(x1)} ${Y(y1)} ${X(x2)} ${Y(y2)} 244 43`;
  const actual = ["bounce", "elastic", "hold"].includes(mode);
  const evalAt = (t) => easing(t, actual ? mode : points, c);
  function move(e) {
    if (handle.current === null) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.current.getScreenCTM().inverse(),
    );
    const val = [...points],
      i = handle.current;
    val[i] = round(clamp((p.x - 16) / 228, 0, 1));
    val[i + 1] = round(clamp((143 - p.y) / 100, -0.37, 1.37));
    onChange(val);
  }
  return (
    <svg
      className="curve"
      ref={svg}
      viewBox="0 0 260 186"
      onPointerMove={move}
      onLostPointerCapture={() => (handle.current = null)}
    >
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <path
          key={t}
          d={`M${X(t)} 7V179 M16 ${Y(t)}H244`}
          stroke={t === 0 || t === 1 ? "#353539" : "#252529"}
        />
      ))}
      <path d="M16 143L244 43" stroke="#505058" strokeDasharray="3 4" />
      {actual && (
        <polyline
          points={Array.from(
            { length: 181 },
            (_, i) => `${X(i / 180)},${Y(evalAt(i / 180))}`,
          ).join(" ")}
          fill="none"
          stroke="var(--mint)"
          strokeWidth="2"
        />
      )}
      <path
        d={path}
        stroke="var(--mint)"
        opacity={actual ? 0.25 : 1}
        fill="none"
        strokeWidth="2.4"
      />
      {[0, 2].map((i) => (
        <g key={i}>
          <line
            x1={X(i / 2)}
            y1={Y(i / 2)}
            x2={X(points[i])}
            y2={Y(points[i + 1])}
            stroke="#9599ac"
          />
          <circle cx={X(i / 2)} cy={Y(i / 2)} r="3.5" fill="var(--mint)" />
          <circle
            className="knob"
            cx={X(points[i])}
            cy={Y(points[i + 1])}
            r="5.4"
            fill="#171719"
            stroke="#c5caff"
            strokeWidth="2.5"
            onPointerDown={(e) => {
              handle.current = i;
              svg.current.setPointerCapture(e.pointerId);
            }}
          />
        </g>
      ))}
      {pos != null && (
        <g pointerEvents="none">
          <path d={`M${X(pos)} 7V179`} stroke="#ffad82" opacity=".6" />
          <circle
            cx={X(pos)}
            cy={Y(evalAt(pos))}
            r="4"
            fill="#ffad82"
            stroke="#161617"
          />
        </g>
      )}
    </svg>
  );
}
function Preset({ name, v, choose }) {
  return (
    <Btn title={name} onClick={() => choose(v)}>
      <svg viewBox="0 -6 30 32" width="30" height="25">
        <path
          d={`M1 20C${1 + 28 * v[0]} ${20 - 20 * v[1]} ${1 + 28 * v[2]} ${20 - 20 * v[3]} 29 0`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        />
      </svg>
      {name}
    </Btn>
  );
}
export function Flow({ c, update, time, seek, prop, focus }) {
  const { p, patch } = useUI(),
    custom = p.curves || [],
    keys = keysOf(c, prop),
    t = phase(c, time, prop);
  const [all, setAll] = useState(false),
    [draft, setDraft] = useState(null),
    [name, setName] = useState("");
  const index = clamp(
    keys.findLastIndex((k) => k.t <= t + 1e-7),
    0,
    Math.max(0, keys.length - 2),
  );
  const a = keys[index],
    b = keys[index + 1],
    mode = (all ? null : a?.curve) ?? c.ease ?? "linear";
  const value = Array.isArray(mode)
    ? mode
    : mode === "smooth"
      ? [1 / 3, 0, 2 / 3, 1]
      : library.线性;
  const points = draft || value,
    pos = b ? clamp((t - a.t) / (b.t - a.t), 0, 1) : null;
  function set(v) {
    if (!b) setDraft(v);
    else {
      setDraft(null);
      update(timing(c, v, all ? -1 : index, prop));
    }
  }
  function save() {
    patch({
      curves: [
        ...custom,
        { id: uid(), name: name.trim() || `曲线 ${custom.length + 1}`, points },
      ],
    });
    setName("");
  }
  return (
    <div className="panelBody">
      <label>
        属性
        <select
          title="曲线属性"
          value={prop}
          onChange={(e) => focus(e.target.value)}
        >
          {fieldList(c).map((k) => (
            <option key={k} value={k}>
              {fields[k][0]} · {keysOf(c, k).length} 帧
            </option>
          ))}
        </select>
      </label>
      <div className="row curveNav">
        <Btn
          title="上一段"
          icon={ChevronLeft}
          disabled={!index}
          onClick={() => seek(c.start + keys[index - 1].t)}
        />
        <span>
          {b
            ? `${(c.start + a.t).toFixed(2)} → ${(c.start + b.t).toFixed(2)} s`
            : "不足两个关键帧"}
        </span>
        <Btn
          title="下一段"
          icon={ChevronRight}
          disabled={index >= keys.length - 2}
          onClick={() => seek(c.start + b.t)}
        />
        <i />
        <select
          title="应用范围"
          value={+all}
          onChange={(e) => setAll(!!+e.target.value)}
        >
          <option value="0">本段</option>
          <option value="1">全段</option>
        </select>
      </div>
      <Curve
        points={points}
        onChange={setDraft}
        mode={draft ? "custom" : mode}
        c={c}
        pos={pos}
      />
      <div className="curveFields">
        {points.map((v, i) => (
          <input
            type="number"
            title={["X1", "Y1", "X2", "Y2"][i]}
            key={`${i}:${v}`}
            step="0.01"
            defaultValue={round(v)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.target.blur();
            }}
            onBlur={(e) => {
              const next = [...points],
                x = e.target.valueAsNumber;
              if (Number.isFinite(x)) {
                next[i] = round(clamp(x, i % 2 ? -0.37 : 0, i % 2 ? 1.37 : 1));
                if (next[i] !== round(v)) setDraft(next);
              }
              e.target.value = round(next[i]);
            }}
          />
        ))}
        <Btn
          icon={FlipHorizontal2}
          title="反转曲线"
          onClick={() =>
            setDraft(
              points
                .slice(2)
                .concat(points.slice(0, 2))
                .map((n) => round(1 - n)),
            )
          }
        />
      </div>
      <div className="row curveActions">
        <Btn
          title="还原草稿"
          icon={Undo2}
          disabled={!draft}
          onClick={() => setDraft(null)}
        />
        <Btn className="applyCurve" disabled={!b} onClick={() => set(points)}>
          应用曲线
        </Btn>
      </div>
      <div className="presets">
        {Object.entries(library).map(([name, v]) => (
          <Preset key={name} {...{ name, v }} choose={setDraft} />
        ))}
      </div>
      <div className="row saveCurve">
        <input
          maxLength={16}
          placeholder="项目曲线名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
          }}
        />
        <Btn title="保存曲线" icon={BookmarkPlus} onClick={save} />
      </div>
      {custom.map((v) => (
        <div className="row stored" key={v.id}>
          <Preset name={v.name} v={v.points} choose={setDraft} />
          <i />
          <Btn
            title="删除预设"
            icon={Trash2}
            onClick={() =>
              patch({ curves: custom.filter((x) => x.id !== v.id) })
            }
          />
        </div>
      ))}
    </div>
  );
}

function Range({ name, value, set, min, max, step = 1 }) {
  return (
    <label>
      {name}
      <input
        type="range"
        aria-label={name}
        {...{ value, min, max, step }}
        onChange={(e) => set(+e.target.value)}
      />
      <output>{round(value)}</output>
    </label>
  );
}
const entries = [
  ["上移", ArrowUp, { y: 12 }],
  ["滑入", ArrowLeft, { x: 22 }],
  ["弹入", Scaling, { scale: 0.58 }],
  ["旋入", RotateCw, { rotation: -24 }],
];
const exits = [
  ["下移", ArrowDown, { y: 12 }],
  ["滑出", ArrowRight, { x: 22 }],
  ["缩出", Minimize2, { scale: 0.58 }],
  ["旋出", RotateCcw, { rotation: -24 }],
];
export function Motion({
  c,
  time,
  update,
  seek,
  clips,
  edit,
  bounds,
  clipboard,
}) {
  const { toast } = useUI();
  const [gap, setGap] = useState(5),
    [frames, setFrames] = useState(24),
    [exit, setExit] = useState(0);
  const children = clips.filter((v) => v.parent === c.id && v.track >= 0);
  function stagger() {
    const start = Math.min(...children.map((v) => v.start));
    updateChildren(
      children.map((v, i) => ({ ...v, start: start + (i * gap) / 30 })),
    );
  }
  function updateChildren(list) {
    edit(clips.map((v) => list.find((a) => a.id === v.id) ?? v));
  }
  function animate(name, delta) {
    const t = clamp(time - c.start, 0, Math.max(0, c.len - 2 / 30)),
      end = Math.min(c.len, t + frames / 30),
      to = sample(c, c.start + t);
    const from = {
      ...to,
      x: to.x + (delta.x || 0),
      y: to.y + (delta.y || 0),
      rotation: to.rotation + (delta.rotation || 0),
      scale: to.scale * (delta.scale || 1),
      alpha: 0,
    };
    const tracks = { ...channels(c) };
    for (const k of Object.keys(from)) {
      if (from[k] === to[k]) continue;
      const keys = keysOf(c, k).filter(
        (k) => k.t < t - 1 / 60 || k.t > end + 1 / 60,
      );
      if (exit)
        keys.push(
          { value: to[k], t, curve: library.缓入 },
          { value: from[k], t: end },
        );
      else
        keys.push(
          {
            value: from[k],
            t,
            curve: name === "弹入" ? "elastic" : library.缓出,
          },
          { value: to[k], t: end },
        );
      tracks[k] = keys.sort((a, b) => a.t - b.t);
    }
    update(writeChannels(tracks));
    seek(c.start + t);
  }
  const slider = (k, name, min, max, step = 1, def = 0) => (
    <Range
      {...{ name, min, max, step }}
      value={c[k] ?? def}
      set={(v) => update({ [k]: v })}
    />
  );
  return (
    <div className="panelBody motionBody">
      <div className="row motionTop">
        <div className="anchorGrid">
          {Array.from({ length: 9 }, (_, i) => {
            const x = ((i % 3) - 1) * bounds.x,
              y = (Math.floor(i / 3) - 1) * bounds.y;
            return (
              <button
                key={i}
                title={
                  "锚点 · " +
                  [
                    "左上",
                    "上",
                    "右上",
                    "左",
                    "中心",
                    "右",
                    "左下",
                    "下",
                    "右下",
                  ][i]
                }
                className={
                  Math.abs((c.anchor?.x || 0) - x) < 0.001 &&
                  Math.abs((c.anchor?.y || 0) - y) < 0.001
                    ? "pinOn"
                    : ""
                }
                onClick={() => update(pin(c, x, y, time))}
              >
                <span />
              </button>
            );
          })}
        </div>
        <div className="anchorMeta">
          <strong>
            <Focus size={15} />
            锚点
          </strong>
          <small>X　{round(c.anchor?.x || 0)}%</small>
          <small>Y　{round(c.anchor?.y || 0)}%</small>
        </div>
      </div>
      <div className="row subTitle">
        <Diamond size={14} />
        <Toggle value={exit} set={setExit} items={["入场", "退场"]} />
        <i />
        <input
          title="动画帧数"
          type="number"
          min="2"
          max="300"
          defaultValue={frames}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.target.blur();
          }}
          onBlur={(e) => {
            const n = clamp(Math.round(+e.target.value), 2, 300);
            setFrames(n);
            e.target.value = n;
          }}
        />
        帧
      </div>
      <div className="motionActions">
        {(exit ? exits : entries).map(([name, icon, d]) => (
          <Btn
            key={name}
            icon={icon}
            title={name}
            onClick={() => animate(name, d)}
          >
            {name}
          </Btn>
        ))}
      </div>
      <div className="row keyCopy">
        <Btn
          icon={Copy}
          disabled={!keysOf(c).length}
          onClick={() => {
            clipboard.current = copyAnimation(c);
            toast("已复制变换关键帧与缓动");
          }}
        >
          复制动画
        </Btn>
        <Btn
          icon={ClipboardPaste}
          title="替换全层变换关键帧和缓动"
          disabled={!clipboard.current}
          onClick={() => update(fitAnimation(clipboard.current, c.len, c))}
        >
          粘贴动画
        </Btn>
      </div>
      <div className="row subTitle">
        <Activity size={15} />
        全层缓动
      </div>
      <div className="motionActions">
        {Object.entries({
          linear: "线性",
          smooth: "平滑",
          elastic: "弹性",
          bounce: "回弹",
        }).map(([v, name]) => (
          <Btn
            key={v}
            className={
              (c.ease ?? "linear") === v && !keysOf(c).some((k) => k.curve)
                ? "mint"
                : ""
            }
            onClick={() => update(timing(c, v))}
          >
            {name}
          </Btn>
        ))}
      </div>
      {(c.ease === "elastic" ||
        keysOf(c).some((k) => k.curve === "elastic")) && (
        <>
          {slider("amplitude", "弹力", 1, 3, 0.1, 1)}
          {slider("period", "周期", 0.12, 0.9, 0.01, 0.35)}
        </>
      )}
      <label>
        <Repeat2 size={15} />
        循环
        <select
          title="循环模式"
          value={c.loop || ""}
          onChange={(e) => update({ loop: e.target.value })}
        >
          <option value="">关闭</option>
          <option value="cycle">重复</option>
          <option value="ping">往返</option>
        </select>
      </label>
      {slider("wiggle", "摇摆 %", 0, 8, 0.1)}
      {slider("frequency", "频率 Hz", 0.1, 12, 0.1, 2)}
      {slider("spin", "旋转 °/s", -360, 360, 5)}
      {children.length > 1 && (
        <>
          <div className="row subTitle">
            <ArrowDownWideNarrow size={16} />
            直属子层 · {children.length}
          </div>
          <Range name="间隔帧" min={0} max={90} value={gap} set={setGap} />
          <Btn className="mint" onClick={stagger}>
            子层错峰
          </Btn>
        </>
      )}
    </div>
  );
}
