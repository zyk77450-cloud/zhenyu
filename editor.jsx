import React, { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  StepBack,
  StepForward,
  FolderOpen,
  Film,
  Music,
  Type,
  Mic,
  Scissors,
  Trash2,
  Magnet,
  Undo2,
  Redo2,
  Plus,
  Minus,
  Image,
  Diamond,
  RefreshCcw,
  TextCursor,
  Clapperboard,
  SquareDashed,
  Link2,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  Move,
  Crosshair,
  CopyPlus,
  ArrowUp,
  ArrowDown,
  Shapes,
  SlidersHorizontal,
  Blend,
  Box,
  Video,
  ChevronDown,
  Waves,
  WandSparkles,
  PenTool,
  ChartSpline,
  Sun,
  Orbit,
  Sparkles,
} from "lucide-react";
import {
  sample,
  keysOf,
  world,
  canLink,
  reparent,
  changePose,
  opacity,
  effects,
  compose,
  inverse,
  parentPose,
  timing,
  stack,
  clipPath,
  maskDefaults,
  adjustment,
  ordered,
  indexed,
  read,
  channels,
  writeChannels,
  fieldList,
  transformFields,
  fields,
  filters,
  turbulent,
  extraGroups,
} from "./motion.cjs";
import { Pen } from "./pen";
import { Graph } from "./graph";
import { Extras, ModelImport } from "./extras";
import { Flow, Motion } from "./panels";
import { composite, Preview } from "./composite";
import { advanced, activeCamera } from "./optics";
import { Properties } from "./properties";
import { precompose, replaceGroup } from "./groups.cjs";
import { Layers, CornerLeftUp, FolderOpenDot } from "lucide-react";
import { api, Btn, useUI, Media, Toggle, uid, clamp } from "./common";
import { getRulerConfig, formatRulerLabel } from "./vendor/ruler-utils";
import { resolveTimelineSnap } from "./vendor/resolve";
const kindName = (c, a) =>
  c.model
    ? "模型"
    : c.particles
      ? "粒子"
      : c.lamp
        ? "灯光"
        : c.camera
          ? "摄像机"
          : c.group
            ? "预合成"
            : c.shape
              ? "形状"
              : c.grade
                ? "调整层"
                : c.track === 2
                  ? "文本"
                  : c.track < 0
                    ? "空对象"
                    : a?.kind === "image"
                      ? "图片"
                      : c.track >= 3
                        ? "音频"
                        : "视频";
const lengthOf = (clips) => Math.max(0, ...clips.map((c) => c.start + c.len));
function label(c) {
  const el = document.createElement("canvas");
  el.width = 1920;
  el.height = 1080;
  const g = el.getContext("2d");
  if (c.shape) {
    const { kind, w, h, r, stroke, outline } = c.shape;
    g.fillStyle = c.color;
    g.strokeStyle = outline;
    g.lineWidth = stroke;
    g.beginPath();
    if (kind === "circle") g.ellipse(960, 540, w / 2, h / 2, 0, 0, 2 * Math.PI);
    else if (kind === "triangle") {
      g.moveTo(960, 540 - h / 2);
      g.lineTo(960 + w / 2, 540 + h / 2);
      g.lineTo(960 - w / 2, 540 + h / 2);
      g.closePath();
    } else g.roundRect(960 - w / 2, 540 - h / 2, w, h, r);
    g.fill();
    if (stroke) g.stroke();
    return el;
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = `600 ${c.font}px Microsoft YaHei, sans-serif`;
  g.fillStyle = c.color;
  g.strokeStyle = "#000b";
  g.lineWidth = 5;
  g.lineJoin = "round";
  const lines = c.text.split("\n");
  lines.forEach((s, i) => {
    const y = 540 + (i - (lines.length - 1) / 2) * c.font * 1.25;
    g.strokeText(s, 960, y, 1800);
    g.fillText(s, 960, y, 1800);
  });
  return el;
}
function Layer({ c, time, playing, a, clips }) {
  const {
    p: { assets },
  } = useUI();
  const media = useRef(),
    t = time - c.start,
    source = c.offset + t * c.speed,
    fade = Math.min(c.fade, c.len / 2),
    f = fade ? Math.min(1, t / fade, (c.len - t) / fade) : 1;
  const url = React.useMemo(
    () =>
      c.track === 2 && !c.grade && !c.model && !c.particles
        ? label(c).toDataURL()
        : a?.url,
    [
      c.text,
      c.font,
      c.color,
      c.track,
      c.shape,
      !!c.grade,
      c.model,
      c.particles,
      a,
    ],
  );
  useEffect(() => {
    const el = media.current;
    if (!el) return;
    el.volume = clamp((c.volume * f) / 100, 0, 1);
    el.playbackRate = c.speed;
    if (Math.abs(el.currentTime - source) > (playing ? 0.15 : 0.015))
      el.currentTime = source;
    if (playing && el.paused) el.play().catch(() => {});
    if (!playing) el.pause();
  }, [time, playing, source, c, f]);
  if (c.model || c.particles) return null;
  if (c.grade)
    return (
      <div
        className="adjustment"
        style={{
          backdropFilter: adjustment(c.grade),
          opacity: opacity(c, time, clips),
        }}
      />
    );
  const m = world(clips, c, time);
  const style = {
    opacity: opacity(c, time, clips),
    transform: `translate(${m.x}%,${m.y}%) rotate(${m.rotation}deg) scale(${m.scale / 100})`,
    filter: effects[c.fx],
    clipPath: clipPath(c.mask),
    mixBlendMode: c.blend || "normal",
  };
  if (c.group)
    return (
      <div className="nestedPicture" data-media={c.id} style={style}>
        {[...stack(c.group), ...c.group.filter((v) => v.track >= 3)]
          .filter((v) => !v.hidden && t >= v.start && t < v.start + v.len)
          .map((v) => (
            <Layer
              key={v.id}
              c={v}
              a={assets[v.asset]}
              time={t}
              playing={playing}
              clips={c.group}
            />
          ))}
      </div>
    );
  return c.track > 2 ? (
    <audio ref={media} src={url} />
  ) : a?.kind === "video" ? (
    <video data-media={c.id} ref={media} src={url} style={style} />
  ) : (
    <img data-media={c.id} src={url} style={style} />
  );
}
function Slider({ name, value, set, min, max, step = 1 }) {
  return (
    <label>
      {name}
      <input
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => set(+e.target.value)}
      />
      <output>{Number(value.toFixed(2))}</output>
    </label>
  );
}
function Inspector({
  c,
  a,
  update,
  time,
  seek,
  title,
  parentMenu,
  clips,
  edit,
  clipboard,
  prop,
  focus,
  reveal,
  drawPath,
}) {
  const [panel, setPanel] = useState(0);
  const [bounds, setBounds] = useState({ x: 50, y: 50 });
  useEffect(() => {
    if (!c || panel !== 2) return;
    if (c.shape) {
      setBounds({ x: c.shape.w / 38.4, y: c.shape.h / 21.6 });
      return;
    }
    if (c.particles || c.model) return;
    if (c.track === 2) {
      const g = label(c).getContext("2d"),
        lines = c.text.split("\n");
      setBounds({
        x:
          Math.min(
            1800,
            Math.max(...lines.map((s) => g.measureText(s).width)),
          ) / 38.4,
        y: (c.font * (1.25 * lines.length - 0.25)) / 21.6,
      });
      return;
    }
    const el = document.querySelector(`[data-media="${c.id}"]`);
    if (!el) return;
    function size() {
      const w = el.videoWidth || el.naturalWidth,
        h = el.videoHeight || el.naturalHeight;
      if (w && h)
        setBounds({
          x: 50 * Math.min(1, ((w / h) * 9) / 16),
          y: 50 * Math.min(1, ((h / w) * 16) / 9),
        });
    }
    size();
    el.addEventListener("load", size);
    el.addEventListener("loadedmetadata", size);
    return () => {
      el.removeEventListener("load", size);
      el.removeEventListener("loadedmetadata", size);
    };
  }, [panel, c?.id, c?.asset, c?.text, c?.font, c?.shape]);
  if (!c)
    return (
      <aside className="inspector">
        <strong>项目属性</strong>
        <p>1920 × 1080　·　30 fps</p>
        <p>H.264　/　AAC</p>
      </aside>
    );
  const max =
    a?.duration && a.kind !== "image" ? (a.duration - c.offset) / c.speed : 120;
  const keys = keysOf(c, prop),
    pose = Object.fromEntries(
      fieldList(c).map((k) => [k, read(c, k, time, clips)]),
    ),
    local = clamp(time - c.start, 0, c.len);
  const hit = keys.find((k) => Math.abs(k.t - local) < 1 / 60),
    prev = keys.findLast((k) => k.t < local - 1 / 60),
    next = keys.find((k) => k.t > local + 1 / 60);
  const numeric = (k, name, min, max) => (
    <label className="numberField">
      {name}
      <input
        aria-label={name}
        onFocus={() => focus(k)}
        readOnly={!!c.expressions?.[k] && !c.disabledExpressions?.[k]}
        type="number"
        min={min}
        max={max}
        step="any"
        key={`${c.id}-${k}-${local}-${pose[k]}`}
        defaultValue={+pose[k].toFixed(2)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const v = e.target.valueAsNumber;
          if (Number.isFinite(v) && v !== +pose[k].toFixed(2))
            update(changePose(c, time, { [k]: clamp(v, min, max) }));
          else e.target.value = +pose[k].toFixed(2);
        }}
      />
    </label>
  );
  const slide = (k, name, min, max, step) => (
    <Slider
      name={name}
      value={c[k] ?? 0}
      {...{ min, max, step }}
      set={(v) => update({ [k]: v })}
    />
  );
  return (
    <aside className="inspector">
      {c.track < 3 && (
        <div className="panelTabs">
          <Toggle
            value={panel}
            set={(v) => {
              document.querySelector(".inspector").scrollTop = 0;
              setPanel(v);
            }}
            items={
              c.camera || c.grade || c.lamp
                ? ["属性", "Flow"]
                : ["属性", "Flow", "Motion"]
            }
          />
        </div>
      )}
      {panel === 1 ? (
        <Flow key={prop} {...{ c, update, time, seek, prop, focus }} />
      ) : panel === 2 ? (
        <Motion
          {...{ c, update, time, seek, clips, edit, bounds, clipboard }}
        />
      ) : (
        <>
          <div className="row layerTitle">
            <strong>{kindName(c, a)}</strong>
            <input
              title="图层名称"
              value={c.name ?? title(c)}
              onChange={(e) => update({ name: e.target.value })}
            />
          </div>
          {c.grade && (
            <Slider
              name="强度"
              min={0}
              max={100}
              value={pose.alpha}
              set={(alpha) => update(changePose(c, time, { alpha }))}
            />
          )}
          {c.track < 3 && !c.grade && (
            <>
              <label>父级{parentMenu(c)}</label>
              {c.track < 0 && !c.camera && !c.lamp && (
                <small>
                  已连接 {clips.filter((v) => v.parent === c.id).length} 个子层
                </small>
              )}
              <div className="row poseHeader">
                <strong>{c.camera ? "镜头" : "变换"}</strong>
                <select
                  className="poseTarget"
                  title="当前属性"
                  value={prop}
                  onChange={(e) => focus(e.target.value)}
                >
                  {fieldList(c).map((k) => (
                    <option key={k} value={k}>
                      {fields[k][0]}
                    </option>
                  ))}
                </select>
                <i />
                <Btn
                  title="上一关键帧"
                  icon={ChevronLeft}
                  disabled={!prev}
                  onClick={() => seek(c.start + prev.t)}
                />
                <Btn
                  title={hit ? "删除关键帧" : "添加关键帧"}
                  icon={Diamond}
                  className={hit ? "keyOn" : ""}
                  onClick={() => {
                    update(changePose(c, time, {}, true, prop));
                    reveal("all");
                  }}
                />
                <Btn
                  title="下一关键帧"
                  icon={ChevronRight}
                  disabled={!next}
                  onClick={() => seek(c.start + next.t)}
                />
              </div>
              <div className="numericGrid">
                {numeric("x", "X %", -1000, 1000)}
                {numeric("y", "Y %", -1000, 1000)}
                {(c.spatial || c.camera || c.lamp) &&
                  numeric("depth", "Z px", -50000, 50000)}
                {!c.lamp &&
                  (c.camera
                    ? numeric("focal", "焦距 mm", 5, 300)
                    : numeric("scale", "缩放 %", 0.01, 1000))}
                {(c.spatial || c.camera) &&
                  numeric("rx", "X 旋转 °", -36000, 36000)}
                {(c.spatial || c.camera) &&
                  numeric("ry", "Y 旋转 °", -36000, 36000)}
                {!c.lamp &&
                  numeric(
                    "rotation",
                    c.camera || c.spatial ? "Z 旋转 °" : "旋转 °",
                    -36000,
                    36000,
                  )}
              </div>
              <label>
                插值
                <select
                  title="关键帧插值"
                  value={
                    keys.some((k) => k.curve) || Array.isArray(c.ease)
                      ? "custom"
                      : c.ease || "linear"
                  }
                  onChange={(e) => update(timing(c, e.target.value, -1, prop))}
                >
                  <option value="custom" disabled>
                    分段 / Flow
                  </option>
                  <option value="linear">线性</option>
                  <option value="smooth">缓入缓出</option>
                  <option value="hold">保持</option>
                  <option value="elastic">弹性</option>
                  <option value="bounce">回弹</option>
                </select>
              </label>
            </>
          )}
          {c.track < 3 && (
            <Extras
              {...{ c, clips, title, update, focus, numeric, reveal, drawPath }}
            />
          )}
          {c.track >= 0 && (
            <>
              {c.track < 3 && (
                <>
                  <div className="row effectButtons">
                    <Btn
                      icon={Waves}
                      className={c.turbulent ? "mint" : ""}
                      title="湍流置换"
                      onClick={() => {
                        update({ turbulent: !c.turbulent });
                        if (!c.turbulent) {
                          focus("amount");
                          reveal(turbulent);
                        } else reveal("all");
                      }}
                    >
                      湍流置换
                    </Btn>
                    <Btn
                      icon={WandSparkles}
                      title="展开效果参数"
                      onClick={() => reveal(filters)}
                    >
                      效果
                    </Btn>
                  </div>
                  {c.turbulent && (
                    <div className="numericGrid">
                      {turbulent.map((k) => (
                        <React.Fragment key={k}>
                          {numeric(k, fields[k][0], fields[k][2], fields[k][3])}
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                  <details open={!!c.grade} className="fxDetails">
                    <summary>模糊、发光与颜色</summary>
                    {filters.map((k) => (
                      <Slider
                        key={k}
                        name={fields[k][0]}
                        min={fields[k][2]}
                        max={k === "hue" ? 360 : fields[k][3]}
                        value={pose[k]}
                        set={(v) => {
                          focus(k);
                          update(changePose(c, time, { [k]: v }));
                        }}
                      />
                    ))}
                  </details>
                </>
              )}
              {c.shape && (
                <>
                  <label>
                    形状
                    <select
                      title="形状类型"
                      value={c.shape.kind}
                      onChange={(e) =>
                        update({ shape: { ...c.shape, kind: e.target.value } })
                      }
                    >
                      <option value="rect">矩形</option>
                      <option value="circle">椭圆</option>
                      <option value="triangle">三角形</option>
                    </select>
                  </label>
                  <label>
                    填充
                    <input
                      type="color"
                      value={c.color}
                      onChange={(e) => update({ color: e.target.value })}
                    />
                  </label>
                  {Object.entries({
                    w: ["宽度", 1, 1920],
                    h: ["高度", 1, 1080],
                    r: ["圆角", 0, 540],
                    stroke: ["描边", 0, 100],
                  }).map(([k, [name, min, max]]) =>
                    k === "r" && c.shape.kind !== "rect" ? null : (
                      <Slider
                        key={k}
                        {...{ name, min, max }}
                        value={c.shape[k]}
                        set={(v) => update({ shape: { ...c.shape, [k]: v } })}
                      />
                    ),
                  )}
                  <label>
                    边色
                    <input
                      type="color"
                      value={c.shape.outline}
                      onChange={(e) =>
                        update({
                          shape: { ...c.shape, outline: e.target.value },
                        })
                      }
                    />
                  </label>
                </>
              )}
              {c.track === 2 &&
                !c.shape &&
                !c.grade &&
                !c.particles &&
                !c.model && (
                  <>
                    <textarea
                      value={c.text}
                      onChange={(e) => update({ text: e.target.value })}
                    />
                    <label>
                      字色
                      <input
                        type="color"
                        value={c.color}
                        onChange={(e) => update({ color: e.target.value })}
                      />
                    </label>
                    {slide("font", "字号", 22, 170)}
                  </>
                )}
              {c.track < 3 && !c.grade && (
                <>
                  <Slider
                    name="透明度"
                    value={pose.alpha}
                    min={0}
                    max={100}
                    set={(alpha) => update(changePose(c, time, { alpha }))}
                  />
                  <label>
                    混合
                    <select
                      title="混合模式"
                      value={c.blend || ""}
                      onChange={(e) => update({ blend: e.target.value })}
                    >
                      {Object.entries({
                        "": "正常",
                        multiply: "正片叠底",
                        screen: "滤色",
                        overlay: "叠加",
                        "soft-light": "柔光",
                        "hard-light": "强光",
                        difference: "差值",
                        lighten: "变亮",
                        darken: "变暗",
                      }).map(([v, n]) => (
                        <option key={v} value={v}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    蒙版
                    <select
                      title="蒙版形状"
                      value={c.mask?.kind || ""}
                      onChange={(e) =>
                        e.target.value === "path"
                          ? drawPath()
                          : update({
                              ...writeChannels({ ...channels(c), path: [] }),
                              mask: e.target.value
                                ? {
                                    ...maskDefaults,
                                    ...(c.mask?.kind === "path" ? {} : c.mask),
                                    kind: e.target.value,
                                  }
                                : null,
                            })
                      }
                    >
                      <option value="">无</option>
                      <option value="rect">矩形</option>
                      <option value="ellipse">椭圆</option>
                      <option value="path" disabled={!!c.spatial}>
                        钢笔路径
                      </option>
                    </select>
                  </label>
                  {c.mask &&
                    c.mask.kind !== "path" &&
                    Object.entries({
                      x: "中心 X",
                      y: "中心 Y",
                      w: "宽度 %",
                      h: "高度 %",
                    }).map(([k, n]) => (
                      <Slider
                        key={k}
                        name={n}
                        min={k === "x" || k === "y" ? 0 : 1}
                        max={k === "x" || k === "y" ? 100 : 200}
                        value={c.mask[k]}
                        set={(v) => update({ mask: { ...c.mask, [k]: v } })}
                      />
                    ))}
                  <label>
                    特效
                    <select
                      value={c.fx}
                      onChange={(e) => update({ fx: e.target.value })}
                    >
                      <option value="none">原始</option>
                      <option value="mono">黑白</option>
                      <option value="warm">暖调</option>
                      <option value="contrast">高对比</option>
                    </select>
                  </label>
                </>
              )}
              {!c.group && (
                <>
                  <h4>时间与转场</h4>
                  <Slider
                    name="时长"
                    value={c.len}
                    min={0.05}
                    max={max}
                    step={0.05}
                    set={(v) => update({ len: v })}
                  />
                  {a && a.kind !== "image" && (
                    <>
                      <Slider
                        name="入点"
                        min={0}
                        max={a.duration - 0.05}
                        value={c.offset}
                        step={0.01}
                        set={(v) =>
                          update({
                            offset: v,
                            len: Math.min(c.len, (a.duration - v) / c.speed),
                          })
                        }
                      />
                      <Slider
                        name="倍速"
                        min={0.5}
                        max={2}
                        step={0.1}
                        value={c.speed}
                        set={(v) =>
                          update({ speed: v, len: (c.len * c.speed) / v })
                        }
                      />
                    </>
                  )}
                  {a?.audio && slide("volume", "音量", 0, 100)}
                  {slide("fade", "淡入出", 0, Math.min(5, c.len / 2), 0.05)}
                </>
              )}
            </>
          )}
        </>
      )}
    </aside>
  );
}
export default function Editor() {
  const { p, patch } = useUI();
  const path = p.groupPath || [];
  let clips = p.clips,
    group;
  for (const id of path) {
    group = clips.find((v) => v.id === id);
    clips = group.group;
  }
  function update(part) {
    if (typeof part === "function" || !path.length) return patch(part);
    const next = { ...part };
    if (part.clips) next.clips = replaceGroup(p.clips, path, part.clips);
    patch(next);
  }
  function enter(v) {
    patch({
      groupPath: [...path, v.id],
      time: clamp(p.time - v.start, 0, v.len),
    });
  }
  function back() {
    patch({ groupPath: path.slice(0, -1), time: p.time + group.start });
  }
  return (
    <Timeline
      key={path.join("/")}
      {...{ clips, enter, back, group }}
      patch={update}
    />
  );
}
function Timeline({ clips, patch, enter, back, group }) {
  const { p, toast, setBusy, exportRef } = useUI(),
    { time, zoom, assets } = p;
  const [checked, check] = useState(null);
  const [pen, setPen] = useState(""),
    [graph, setGraph] = useState(false),
    [curveDraft, setCurveDraft] = useState(null);
  const [playing, play] = useState(false),
    [tab, change] = useState(p.picks.length ? 1 : 0),
    [selected, select] = useState(""),
    [snap, toggle] = useState(true);
  const past = useRef([]),
    clipboard = useRef(null),
    future = useRef([]),
    duration = lengthOf(clips.filter((v) => v.track >= 0)),
    c = clips.find((a) => a.id === selected),
    scroller = useRef(),
    drag = useRef();
  const nullLength = Math.max(
    4,
    duration,
    ...clips.filter((v) => v.track < 0).map((v) => v.len),
  );
  const layers = React.useMemo(
    () => clips.map((v) => (v.track < 0 ? { ...v, len: nullLength } : v)),
    [clips, nullLength],
  );
  const order = ordered(layers),
    camera = activeCamera(layers, time),
    composited = layers.some(advanced);
  const expanded = p.expanded || {},
    targets = p.targets || {};
  const focus = (k, id = selected) => {
    if (targets[id] !== k)
      patch((prev) => ({ targets: { ...prev.targets, [id]: k } }));
  };
  const reveal = (mode, id = selected) =>
    patch((prev) => ({ expanded: { ...prev.expanded, [id]: mode } }));
  const propFor = (v) =>
    fieldList(v).includes(targets[v.id])
      ? targets[v.id]
      : fieldList(v).find((k) => keysOf(v, k).length) || fieldList(v)[0];
  const prop = c && propFor(c);
  const canPen =
    c && c.track >= 0 && c.track < 3 && !c.spatial && !c.grade && !c.hidden;
  const penOpen = canPen && pen === selected;
  // Keep transient strokes and curve drags out of autosave, export and undo.
  const draft =
    graph && c && curveDraft?.layer === c && curveDraft.prop === prop
      ? curveDraft.keys
      : null;
  const previewLayers = React.useMemo(() => {
    if (!draft && !(penOpen && c.mask)) return layers;
    return layers.map((v) =>
      v.id !== selected
        ? v
        : {
            ...v,
            ...(penOpen ? { mask: null } : {}),
            ...(draft ? writeChannels({ ...channels(v), [prop]: draft }) : {}),
          },
    );
  }, [layers, draft, penOpen, c, prop, selected]);
  const visual = stack(previewLayers);
  useEffect(() => setCurveDraft(null), [graph, c, prop]);
  useEffect(() => {
    setPen("");
    setGraph(false);
  }, [selected]);
  useEffect(() => {
    if (playing || !canPen) setPen("");
  }, [playing, canPen]);
  function drawPath() {
    if (!canPen) return;
    if (time < c.start || time >= c.start + c.len) seek(c.start);
    play(false);
    setPen(penOpen ? "" : selected);
  }
  function changeLayer(row, values) {
    edit(clips.map((v) => (v.id === row.id ? { ...v, ...values } : v)));
  }
  const control =
    c?.track < 3 && !c.grade && !c.camera && !c.lamp && !c.spatial
      ? compose(world(layers, c, time), {
          x: c.anchor?.x || 0,
          y: c.anchor?.y || 0,
          scale: 100,
          rotation: 0,
        })
      : null;
  const title = (v) =>
    v.name ||
    (v.track === 2 ? v.text : assets[v.asset]?.name) ||
    kindName(v, assets[v.asset]);
  function link(child, id) {
    if (!canLink(layers, child, id))
      return toast("不能连接到自身、子级或音频层");
    edit(
      clips.map((v) => (v.id === child.id ? reparent(layers, v, id, time) : v)),
    );
  }
  function parentMenu(v) {
    return (
      <select
        title="选择父级"
        value={v.parent || ""}
        onChange={(e) => link(v, e.target.value)}
      >
        <option value="">无</option>
        {layers
          .filter((u) => u.track < 3 && canLink(layers, v, u.id))
          .map((u) => (
            <option key={u.id} value={u.id}>
              {title(u)}
            </option>
          ))}
      </select>
    );
  }
  function remove() {
    if (!c) return;
    edit(
      clips
        .filter((v) => v !== c)
        .map((v) => {
          if (v.parent === c.id) v = reparent(layers, v, "", time);
          if (v.matteId === c.id) v = { ...v, matteId: "" };
          if (v.mapId === c.id) v = { ...v, mapId: "" };
          return v;
        }),
    );
    select("");
  }
  function addNull(isCamera = false) {
    const camera = isCamera === true,
      lamp = isCamera === "lamp",
      name = lamp ? "灯光" : camera ? "摄像机" : "空对象";
    const id = uid();
    let i = 1;
    while (clips.some((v) => v.name === `${name} ${i}`)) i++;
    edit(
      indexed([
        ...order,
        {
          id,
          name: `${name} ${i}`,
          camera,
          depth: camera ? -1920 : lamp ? -850 : 0,
          focal: 36,
          track: -1,
          start: 0,
          len: nullLength,
          scale: 100,
          rotation: 0,
          x: 0,
          y: 0,
          ...(lamp
            ? { lamp: true, x: -32, y: -55, color: "#fff1d8", shadow: true }
            : {}),
        },
      ]),
    );
    if (camera || lamp) reveal("all", id);
    select(id);
    play(false);
  }
  function edit(next) {
    past.current = [...past.current.slice(-80), clips];
    future.current = [];
    patch({
      clips: next.map((v) =>
        v.track < 0 ? { ...v, len: Math.max(v.len, nullLength) } : v,
      ),
    });
  }
  function undo(rev) {
    const a = rev ? future : past,
      b = rev ? past : future;
    if (!a.current.length) return;
    b.current.push(clips);
    patch({ clips: a.current.pop() });
  }
  function update(values) {
    edit(clips.map((item) => (item === c ? { ...c, ...values } : item)));
  }
  function duplicate() {
    if (!c) return;
    const copy = { ...c, id: uid(), name: title(c) + " · 副本" };
    const list = ordered(clips);
    list.splice(z + 1, 0, copy);
    edit(indexed(list));
    select(copy.id);
  }
  const z = order.findIndex((v) => v.id === selected);
  function reorder(step) {
    const list = order.map((v) => v.id);
    if (z < 0 || !list[z + step]) return;
    [list[z], list[z + step]] = [list[z + step], list[z]];
    edit(
      clips.map((v) =>
        list.includes(v.id) ? { ...v, z: list.indexOf(v.id) + 1 } : v,
      ),
    );
  }
  function seek(t) {
    play(false);
    patch({ time: Math.max(0, t) });
  }
  function start() {
    if (!duration) return;
    if (time >= duration) patch({ time: 0 });
    play(!playing);
  }
  useEffect(() => {
    if (!playing) return;
    const anchor = performance.now(),
      base = time;
    let frame;
    function tick() {
      const t = base + (performance.now() - anchor) / 1000;
      patch({ time: Math.min(t, duration) });
      if (t >= duration) play(false);
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration]);
  function split() {
    if (c && clips.some((v) => v.matteId === c.id || v.mapId === c.id))
      return toast("分割前请先解除遮罩或置换图引用");
    if (c?.group) return toast("双击预合成，在内部对素材进行分割");
    if (c?.track < 0 || clips.some((v) => v.parent === c?.id && c))
      return toast("请先解除子层绑定，空对象不参与分割");
    if (!c || time - c.start < 0.05 || c.start + c.len - time < 0.05)
      return toast("请把播放头移到选中片段内部");
    const left = time - c.start,
      right = {
        ...c,
        id: uid(),
        start: time,
        len: c.len - left,
        offset: c.offset + left * c.speed,
        motionOffset: (c.motionOffset || 0) + left,
      };
    Object.assign(
      right,
      writeChannels(
        Object.fromEntries(
          Object.entries(channels(c)).map(([k, keys]) => [
            k,
            keys.map((a) => ({ ...a, t: a.t - left })),
          ]),
        ),
      ),
    );
    const parts = ordered(clips);
    parts.splice(
      z,
      1,
      { ...c, ...writeChannels(channels(c)), len: left },
      right,
    );
    edit(indexed(parts));
    select(right.id);
  }
  useEffect(() => {
    function key(e) {
      if (
        e.target.closest("input,textarea,select,.modal") ||
        document.querySelector(".modal")
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        start();
      }
      if (e.code === "Escape") {
        setGraph(false);
        setPen("");
      }
      if (e.code === "KeyG" && !e.ctrlKey && !e.altKey) drawPath();
      if (e.code === "F3" && prop) {
        e.preventDefault();
        setGraph(!graph);
      }
      if (e.ctrlKey && e.shiftKey && e.code === "KeyC") {
        e.preventDefault();
        openGroup();
      }
      if (e.key === "Delete" && c) remove();
      if (e.ctrlKey && e.altKey && e.code === "KeyY") addNull();
      if (e.ctrlKey && e.key === "z") undo(false);
      if (e.ctrlKey && e.key === "b") split();
      if (e.ctrlKey && e.code === "KeyD") {
        e.preventDefault();
        duplicate();
      }
      if (e.ctrlKey && e.altKey && e.code === "KeyC") {
        e.preventDefault();
        addNull(true);
      }
      if (c && c.track < 3 && !e.ctrlKey && !e.altKey) {
        const mode = {
          KeyP: ["x", "y", "depth"],
          KeyS: ["scale"],
          KeyR: ["rx", "ry", "rotation"],
          KeyT: ["alpha"],
          KeyU: "animated",
          KeyE: [
            ...turbulent,
            ...filters,
            ...extraGroups(c).flatMap(([, k]) => k),
          ],
        }[e.code];
        if (mode) {
          e.preventDefault();
          reveal(mode);
          const first = fieldList(c).find((k) =>
            mode === "animated" ? keysOf(c, k).length : mode.includes(k),
          );
          if (first) focus(first);
        }
      }
      if (e.key === "F9" && c?.track < 3) {
        e.preventDefault();
        update(timing(c, "smooth", -1, prop));
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  async function choose() {
    const list = await api.choose();
    patch((v) => ({
      assets: {
        ...v.assets,
        ...Object.fromEntries(list.map((a) => [a.id, a])),
      },
      local: [...v.local, ...list.map((a) => a.id)],
    }));
    change(0);
  }
  function add(
    a,
    track = a?.kind === "audio" ? 4 : 1,
    start = time,
    options = {},
    above,
  ) {
    const item = {
      id: uid(),
      asset: a?.id,
      track,
      start: Math.max(0, start),
      offset: 0,
      len: a?.duration || 4,
      volume: 100,
      alpha: 100,
      rotation: 0,
      scale: 100,
      x: 0,
      y: 0,
      fx: "none",
      fade: 0,
      speed: 1,
      text: "输入字幕",
      font: 64,
      name: a?.name,
      color: "#ffffff",
      ...options,
    };
    const list = ordered(clips);
    list.splice(
      above ? list.findIndex((v) => v.id === above) + 1 : list.length,
      0,
      item,
    );
    edit(indexed(list));
    select(item.id);
    seek(item.start);
  }
  async function exportMovie() {
    if (!duration) return toast("时间线为空");
    play(false);
    setBusy(true);
    try {
      if (
        p.shutter ||
        layers.some(
          (v) =>
            v.track < 0 ||
            v.bind ||
            v.keys?.length ||
            v.channels ||
            v.expressions ||
            advanced(v) ||
            v.hidden ||
            v.z ||
            v.anchor ||
            v.wiggle ||
            v.spin ||
            v.blend ||
            v.mask ||
            v.group ||
            v.grade ||
            v.shape ||
            Math.abs(v.x) > 100 ||
            Math.abs(v.y) > 100 ||
            v.scale > 300 ||
            v.scale < 5 ||
            Math.abs(v.rotation) > 180,
        )
      ) {
        const path = await composite(layers, assets, label, setBusy, p.shutter);
        if (path) toast("已导出：" + path);
        return;
      }
      const labels = {};
      for (const item of clips.filter((a) => a.track === 2))
        labels[item.id] = await (
          await new Promise((r) => label(item).toBlob(r))
        ).arrayBuffer();
      const path = await api.exportMovie(clips, labels);
      if (path) toast("已导出：" + path);
    } finally {
      setBusy(false);
    }
  }
  exportRef.current = exportMovie;
  const { labelIntervalSeconds: every, tickIntervalSeconds: tick } =
      getRulerConfig({ zoomLevel: zoom, fps: 30 }),
    width = Math.max(1400, (nullLength + 12) * zoom);
  const loc = (e) =>
    Math.max(
      0,
      (e.clientX - e.currentTarget.getBoundingClientRect().left) / zoom,
    );
  function snapped(t, id) {
    if (!snap) return Math.max(0, t);
    return Math.max(
      0,
      resolveTimelineSnap({
        targetTime: t,
        snapPoints: [
          0,
          time,
          ...clips
            .filter((a) => a.id !== id)
            .flatMap((a) => [a.start, a.start + a.len]),
        ].map((time) => ({ time })),
        maxSnapDistance: 8 / zoom,
      }).snappedTime,
    );
  }
  function drop(e, row) {
    e.preventDefault();
    e.stopPropagation();
    const id = e.dataTransfer.getData("text/plain"),
      a = assets[id];
    if (a) return add(a, undefined, snapped(loc(e)), {}, row?.id);
    const item = clips.find((v) => v.id === id);
    if (!item || item.track < 0) return;
    changeLayer(item, { start: snapped(loc(e) - drag.current, id) });
  }
  function sortLayer(e, row) {
    e.preventDefault();
    const id = e.dataTransfer.getData("layer"),
      from = order.findIndex((v) => v.id === id),
      to = order.indexOf(row);
    if (from < 0 || from === to) return;
    const next = [...order];
    next.splice(to, 0, ...next.splice(from, 1));
    edit(indexed(next));
    select(id);
  }
  function openGroup() {
    if (!clips.length) return toast("时间线为空");
    play(false);
    check(clips.filter((v) => v.track < 3).map((v) => v.id));
  }
  function pack(e) {
    e.preventDefault();
    try {
      const id = uid();
      edit(
        precompose(
          layers,
          checked,
          id,
          e.currentTarget.elements.groupName.value.trim() || "预合成",
        ),
      );
      select(id);
      check(null);
    } catch (err) {
      toast(err.message);
    }
  }
  const list = (tab === 0 ? p.local : p.picks).map((id) => assets[id]);
  const rows = [...order].reverse().map((v) => ({ v }));
  function retime(e, row, k, prop) {
    e.preventDefault();
    e.stopPropagation();
    play(false);
    select(row.id);
    seek(row.start + k.t);
    const keys = keysOf(row, prop),
      index = keys.findIndex((v) => v.t === k.t),
      x = e.clientX;
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - x) < 3) return;
      const t = clamp(
        Math.round((k.t + (ev.clientX - x) / zoom) * 30) / 30,
        0,
        row.len,
      );
      if (keys.some((v, i) => i !== index && Math.abs(v.t - t) < 1 / 60))
        return;
      const next = clips.map((v) =>
        v.id !== row.id
          ? v
          : {
              ...row,
              ...writeChannels({
                ...channels(row),
                [prop]: keys
                  .map((a, i) => (i === index ? { ...a, t } : a))
                  .sort((a, b) => a.t - b.t),
              }),
            },
      );
      if (!moved) edit(next);
      else patch({ clips: next });
      moved = true;
      seek(row.start + t);
    };
    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }
  const [wire, setWire] = useState(null);
  function whip(e, child) {
    e.preventDefault();
    play(false);
    const origin = { x: e.clientX, y: e.clientY };
    const target = (ev) =>
      document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-layer]")
        ?.dataset.layer;
    const move = (ev) =>
      setWire({
        ...origin,
        endX: ev.clientX,
        endY: ev.clientY,
        target: target(ev),
      });
    function stop(ev) {
      const id = target(ev);
      setWire(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (ev.type === "pointerup" && id && id !== child.id) link(child, id);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }
  function moveStart(e) {
    e.preventDefault();
    play(false);
    const box = e.currentTarget.parentElement.getBoundingClientRect(),
      origin = { x: e.clientX, y: e.clientY },
      inv = inverse(parentPose(layers, c, time));
    let moved = false;
    const move = (ev) => {
      const target = compose(inv, {
        ...control,
        x: control.x + ((ev.clientX - origin.x) * 100) / box.width,
        y: control.y + ((ev.clientY - origin.y) * 100) / box.height,
      });
      const start = compose(inv, control),
        raw = sample(c, time);
      const pose = changePose(c, time, {
        x: raw.x + target.x - start.x,
        y: raw.y + target.y - start.y,
      });
      const next = clips.map((v) => (v === c ? { ...v, ...pose } : v));
      if (!moved) edit(next);
      else patch({ clips: next });
      moved = true;
    };
    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }
  return (
    <div className="editor">
      {checked && (
        <div className="cover">
          <form
            className="modal compDialog"
            onSubmit={pack}
            onKeyDown={(e) => {
              if (e.key === "Escape") check(null);
            }}
          >
            <div className="row">
              <Layers size={18} />
              <strong>预合成</strong>
              <i />
              <Btn
                onClick={() =>
                  check(
                    checked.length === clips.length
                      ? []
                      : clips.map((v) => v.id),
                  )
                }
              >
                {checked.length === clips.length ? "全不选" : "全选"}
              </Btn>
            </div>
            <input
              autoFocus
              name="groupName"
              aria-label="合成名称"
              defaultValue={
                "预合成 " + (1 + clips.filter((v) => v.group).length)
              }
              maxLength={50}
            />
            <section>
              {rows
                .filter((r) => r.v)
                .map(({ v }) => (
                  <label key={v.id}>
                    <input
                      type="checkbox"
                      checked={checked.includes(v.id)}
                      onChange={(e) =>
                        check(
                          e.target.checked
                            ? [...checked, v.id]
                            : checked.filter((id) => id !== v.id),
                        )
                      }
                    />
                    {title(v)}
                  </label>
                ))}
            </section>
            <div className="row">
              <small>已选 {checked.length} 层</small>
              <i />
              <Btn onClick={() => check(null)}>取消</Btn>
              <button
                type="submit"
                className="primary"
                disabled={!checked.length}
              >
                建立合成
              </button>
            </div>
          </form>
        </div>
      )}
      {wire && (
        <svg
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 99,
            pointerEvents: "none",
          }}
          width="100%"
          height="100%"
        >
          <line
            x1={wire.x}
            y1={wire.y}
            x2={wire.endX}
            y2={wire.endY}
            stroke="var(--mint)"
            strokeWidth="2"
          />
        </svg>
      )}
      <div className="upper">
        <aside className="bin">
          <Toggle value={tab} set={change} items={["本地素材", "AI 精选"]} />
          <div className="row">
            <Btn icon={FolderOpen} onClick={choose}>
              导入
            </Btn>
            <Btn icon={Type} onClick={() => add(null, 2, time)}>
              添加字幕
            </Btn>
          </div>
          <div className="sceneTools row">
            <Btn icon={Sun} title="新建灯光" onClick={() => addNull("lamp")}>
              灯光
            </Btn>
            <Btn
              icon={Orbit}
              title="新建三维模型"
              onClick={() =>
                add(null, 2, time, {
                  name: "三维模型",
                  model: "knot",
                  spatial: true,
                  rx: 22,
                  ry: 18,
                  color: "#a6c9fa",
                })
              }
            >
              模型
            </Btn>
            <ModelImport addModel={(options) => add(null, 2, time, options)} />
            <Btn
              icon={Sparkles}
              title="新建粒子"
              onClick={() =>
                add(null, 2, time, {
                  name: "粒子",
                  particles: true,
                  color: "#ffdd97",
                })
              }
            >
              粒子
            </Btn>
          </div>
          {!list.length && <p>{tab ? "暂无精选素材" : "暂无本地素材"}</p>}
          <div className="tiles">
            {list.map((a) => (
              <div
                key={a.id}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", a.id)}
                onDoubleClick={() => add(a)}
                title={a.name}
              >
                <Media a={a} />
                <span>{a.name}</span>
                <Btn title="追加到时间线" icon={Plus} onClick={() => add(a)} />
                {c &&
                  !c.group &&
                  c.track >= 0 &&
                  c.track < 2 &&
                  a.kind !== "audio" && (
                    <Btn
                      title="替换选中镜头"
                      icon={RefreshCcw}
                      onClick={() =>
                        update({
                          asset: a.id,
                          offset: 0,
                          len: Math.min(a.duration || c.len, c.len),
                          speed: 1,
                        })
                      }
                    />
                  )}
              </div>
            ))}
          </div>
        </aside>
        <div className="monitor">
          <div className="screen">
            <div className={"picture" + (composited ? " rendered" : "")}>
              {[...visual, ...layers.filter((v) => v.track >= 3)]
                .filter(
                  (c) =>
                    c.track >= 0 &&
                    !c.hidden &&
                    time >= c.start &&
                    time < c.start + c.len,
                )
                .map((v) => (
                  <Layer
                    key={v.id}
                    a={assets[v.asset]}
                    c={v}
                    clips={previewLayers}
                    time={time}
                    playing={playing}
                  />
                ))}
              {composited && (
                <Preview clips={previewLayers} time={time} assets={assets} />
              )}
              {penOpen && (
                <Pen
                  key={selected + ":" + time}
                  c={c}
                  time={time}
                  clips={layers}
                  fresh={c.mask?.kind !== "path"}
                  save={(v) => {
                    update(v);
                    reveal(["feather"]);
                  }}
                  close={() => setPen("")}
                />
              )}
              {!penOpen &&
                control &&
                !playing &&
                !c.hidden &&
                (c.track < 0 ||
                  (time >= c.start && time < c.start + c.len)) && (
                  <button
                    title="拖动图层位置"
                    className={
                      "moveHandle " + (c.track < 0 ? "controller" : "")
                    }
                    style={{
                      left: `${50 + control.x}%`,
                      top: `${50 + control.y}%`,
                      transform: `translate(-50%,-50%) rotate(${control.rotation}deg)`,
                    }}
                    onPointerDown={moveStart}
                  >
                    <Crosshair size={16} />
                  </button>
                )}
            </div>
          </div>
          <div className="transport row">
            <small>
              {time.toFixed(2)} / {duration.toFixed(2)} s
            </small>
            <i />
            <Btn
              icon={StepBack}
              title="上一帧"
              onClick={() => seek(time - 1 / 30)}
            />
            <Btn
              title={playing ? "暂停" : "播放"}
              icon={playing ? Pause : Play}
              onClick={start}
            />
            <Btn
              icon={StepForward}
              title="下一帧"
              onClick={() => seek(time + 1 / 30)}
            />
            <i />
            <small className="cameraName">
              {camera?.name || "合成"}　1080p
            </small>
          </div>
        </div>
        <Inspector
          {...{ prop, focus, reveal, drawPath }}
          clipboard={clipboard}
          key={c?.id}
          c={layers.find((v) => v.id === selected)}
          a={assets[c?.asset]}
          update={update}
          time={time}
          seek={seek}
          title={title}
          parentMenu={parentMenu}
          clips={layers}
          edit={edit}
        />
      </div>
      <div className="row tools">
        {group && (
          <Btn
            title={"返回上级 · " + group.name}
            className="mint backGroup"
            icon={CornerLeftUp}
            onClick={back}
          >
            {group.name}
          </Btn>
        )}
        <Btn
          title="预合成 (Ctrl+Shift+C)"
          icon={Layers}
          disabled={!clips.length}
          onClick={openGroup}
        >
          预合成
        </Btn>
        {c?.group && (
          <Btn
            title="进入预合成"
            icon={FolderOpenDot}
            onClick={() => enter(c)}
          />
        )}
        <Btn
          icon={SquareDashed}
          onClick={addNull}
          title="新建空对象 (Ctrl+Alt+Y)"
        >
          空对象
        </Btn>
        <Btn
          title="新建摄像机 (Ctrl+Alt+C)"
          icon={Video}
          onClick={() => addNull(true)}
        >
          摄像机
        </Btn>
        <Btn
          title="新建形状层"
          icon={Shapes}
          onClick={() =>
            add(null, 2, time, {
              name: "形状层",
              y: 0,
              shape: {
                w: 420,
                h: 200,
                r: 24,
                kind: "rect",
                stroke: 0,
                outline: "#151516",
              },
              color: "#e7f7b6",
            })
          }
        >
          形状
        </Btn>
        <Btn
          title="新建调整层"
          icon={SlidersHorizontal}
          onClick={() =>
            add(null, 2, time, {
              name: "调整层",
              y: 0,
              len: duration > time ? Math.max(0.1, duration - time) : 4,
              grade: { light: 100, contrast: 100, saturation: 100, hue: 0 },
            })
          }
        >
          调整层
        </Btn>
        <Btn
          title="钢笔蒙版 (G)"
          icon={PenTool}
          className={penOpen ? "mint" : ""}
          disabled={!canPen}
          onClick={drawPath}
        />
        <Btn
          title="图表编辑器 (F3)"
          icon={ChartSpline}
          className={graph ? "mint" : ""}
          disabled={!prop}
          onClick={() => {
            play(false);
            setGraph(!graph);
          }}
        />
        <Btn
          icon={Undo2}
          title="撤销"
          disabled={!past.current.length}
          onClick={() => undo(false)}
        />
        <Btn
          icon={Redo2}
          title="重做"
          disabled={!future.current.length}
          onClick={() => undo(true)}
        />
        <Btn icon={Scissors} onClick={split}>
          分割
        </Btn>
        <Btn title="删除" icon={Trash2} disabled={!c} onClick={remove} />
        <Btn
          title="复制图层 (Ctrl+D)"
          icon={CopyPlus}
          disabled={!c}
          onClick={duplicate}
        />
        <Btn
          title="图层上移"
          icon={ArrowUp}
          disabled={z < 0 || z === order.length - 1}
          onClick={() => reorder(1)}
        />
        <Btn
          title="图层下移"
          icon={ArrowDown}
          disabled={z <= 0}
          onClick={() => reorder(-1)}
        />
        <Btn
          className={snap ? "mint" : ""}
          title="吸附"
          icon={Magnet}
          onClick={() => toggle(!snap)}
        />
        <i />
        <label className="shutter">
          <Blend size={14} />
          <select
            title="导出变换运动模糊"
            value={p.shutter || 0}
            onChange={(e) => patch({ shutter: +e.target.value })}
          >
            <option value="0">运动模糊 · 关</option>
            <option value="90">快门 90°</option>
            <option value="180">快门 180°</option>
            <option value="360">快门 360°</option>
          </select>
        </label>
        <Minus size={14} />
        <input
          type="range"
          min="8"
          max="230"
          value={zoom}
          onChange={(e) => patch({ zoom: +e.target.value })}
        />
        <Plus size={14} />
      </div>
      {graph && prop && (
        <Graph
          key={selected + ":" + prop}
          {...{ prop, focus, time, seek, update, draft }}
          c={layers.find((v) => v.id === selected)}
          preview={(keys) => setCurveDraft(keys && { layer: c, prop, keys })}
          close={() => setGraph(false)}
        />
      )}
      <div
        className="timeline"
        ref={scroller}
        style={graph && prop ? { display: "none" } : undefined}
      >
        <div style={{ width: width + 390 }}>
          <div className="timelineHead">
            <div className="trackName columns">
              <span>图层名称</span>
              <b>3D</b>
              <span>父级与链接</span>
            </div>
            <div
              className="ruler"
              style={{ width, backgroundSize: `${tick * zoom}px 6px` }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                seek(loc(e));
              }}
              onPointerMove={(e) => e.buttons === 1 && seek(loc(e))}
            >
              {Array.from(
                { length: Math.ceil(width / (every * zoom)) },
                (_, i) => (
                  <span key={i} style={{ left: i * every * zoom }}>
                    {formatRulerLabel({ timeInSeconds: i * every, fps: 30 })}
                  </span>
                ),
              )}
            </div>
          </div>
          {rows.map(({ v: row }, index) => {
            const i = row.track,
              Icon = row.lamp
                ? Sun
                : row.model
                  ? Orbit
                  : row.particles
                    ? Sparkles
                    : row.camera
                      ? Video
                      : row.group
                        ? Layers
                        : row.grade
                          ? SlidersHorizontal
                          : row.shape
                            ? Shapes
                            : i < 0
                              ? SquareDashed
                              : i === 2
                                ? Type
                                : i >= 3
                                  ? Music
                                  : assets[row.asset]?.kind === "image"
                                    ? Image
                                    : Film;
            const mode = expanded[row.id],
              active = selected === row.id;
            const save = (values) => changeLayer(row, values);
            return (
              <React.Fragment key={row.id}>
                <div
                  className={"track layerRow " + (active ? "selectedRow" : "")}
                >
                  <div
                    className={
                      "trackName " +
                      (wire?.target === row.id ? "linkTarget" : "")
                    }
                    data-layer={row.id}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => sortLayer(e, row)}
                  >
                    <Btn
                      title={mode ? "折叠属性" : "展开属性"}
                      disabled={i >= 3}
                      icon={mode ? ChevronDown : ChevronRight}
                      onClick={() => {
                        select(row.id);
                        reveal(mode ? null : "all", row.id);
                      }}
                    />
                    <Btn
                      title={row.hidden ? "显示图层" : "隐藏图层"}
                      icon={row.hidden ? EyeOff : Eye}
                      onClick={() => save({ hidden: !row.hidden })}
                    />
                    <small>{index + 1}</small>
                    <button
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData("layer", row.id)
                      }
                      className="layerSelect"
                      onDoubleClick={() => row.group && enter(row)}
                      onClick={() => select(row.id)}
                      title={title(row)}
                    >
                      <Icon size={15} />
                      <span>{title(row)}</span>
                    </button>
                    {!row.camera &&
                    !row.grade &&
                    !row.model &&
                    !row.lamp &&
                    i < 3 ? (
                      <Btn
                        icon={Box}
                        className={row.spatial ? "activeProp" : "dim3d"}
                        title={row.spatial ? "关闭 3D 图层" : "开启 3D 图层"}
                        onClick={() => {
                          select(row.id);
                          save({ spatial: !row.spatial });
                          reveal("all", row.id);
                        }}
                      />
                    ) : (
                      <span className="indent" />
                    )}
                    {i < 3 && !row.grade ? (
                      <>
                        <button
                          className="whip"
                          title="拖到父级图层名称"
                          onPointerDown={(e) => whip(e, row)}
                        >
                          <Link2 size={15} />
                        </button>
                        {parentMenu(row)}
                      </>
                    ) : (
                      <span className="noParent" />
                    )}
                  </div>
                  <div
                    className="lane"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => drop(e, row)}
                    onClick={(e) => {
                      if (e.target === e.currentTarget) {
                        seek(loc(e));
                        select(row.id);
                      }
                    }}
                  >
                    <div
                      draggable={i >= 0}
                      onDoubleClick={() => row.group && enter(row)}
                      onDragStart={(e) => {
                        drag.current = loc(e);
                        e.dataTransfer.setData("text/plain", row.id);
                      }}
                      onClick={(e) => {
                        select(row.id);
                        seek(row.start + loc(e));
                      }}
                      className={`${i < 0 ? "nullClip" : "clip"} lane${i} ${row.camera ? "cameraClip" : ""} ${active ? "picked" : ""} ${row.hidden ? "muted" : ""}`}
                      style={{ left: row.start * zoom, width: row.len * zoom }}
                    >
                      {title(row)}
                    </div>
                  </div>
                </div>
                {mode && (
                  <Properties
                    {...{ mode, time, zoom, seek, loc, retime, save }}
                    c={row}
                    clips={layers}
                    prop={active ? prop : null}
                    focus={(k) => {
                      select(row.id);
                      focus(k, row.id);
                    }}
                  />
                )}
              </React.Fragment>
            );
          })}
          <div
            className="dropSpace"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => drop(e)}
            onClick={(e) => {
              seek(loc(e));
              select("");
            }}
          />
          <div className="head" style={{ left: 390 + time * zoom }} />
        </div>
      </div>
    </div>
  );
}
