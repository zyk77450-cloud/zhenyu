import React from "react";
import { X, Music } from "lucide-react";
export const api = window.studio,
  uid = () => crypto.randomUUID(),
  unique = (a) => [...new Set(a)];
export const UI = React.createContext(null),
  useUI = () => React.useContext(UI);
export const clamp = (x, l, h) => Math.max(l, Math.min(h, x));
export function Btn({
  icon: Icon,
  title,
  children,
  onClick,
  className = "",
  ...props
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className={className}
      onClick={onClick}
      {...props}
    >
      {Icon && <Icon size={17} strokeWidth={1.75} />}
      {children}
    </button>
  );
}
export function Modal({ title, children, wide }) {
  const { close } = useUI();
  return (
    <div
      className="cover"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <article className={wide ? "modal wide" : "modal"}>
        <div className="row">
          <strong>{title}</strong>
          <i />
          <Btn title="关闭" icon={X} onClick={close} />
        </div>
        {children}
      </article>
    </div>
  );
}
export function Media({ a, controls = false, vid }) {
  if (!a) return null;
  return a.kind === "image" ? (
    <img draggable={false} src={a.url} alt={a.name} />
  ) : a.kind === "video" ? (
    <video
      ref={vid}
      playsInline
      preload="metadata"
      src={a.url}
      controls={controls}
    />
  ) : controls ? (
    <audio controls src={a.url} />
  ) : (
    <Music size={32} />
  );
}
export function Toggle({ value, set, items }) {
  return (
    <div className="toggle">
      {items.map((s, i) => (
        <Btn
          key={s}
          className={i === value ? "active" : ""}
          onClick={() => set(i)}
        >
          {s}
        </Btn>
      ))}
    </div>
  );
}
export function project(name) {
  return {
    id: uid(),
    name,
    tab: 0,
    nodes: [],
    edges: [],
    assets: {},
    local: [],
    picks: [],
    clips: [],
    time: 0,
    zoom: 72,
    messages: [],
    library: [],
    workflows: [],
    assistant: true,
  };
}
export const node = (kind, x, y, data = {}) => ({
  id: uid(),
  position: { x, y },
  type: "studio",
  data: {
    kind,
    title: {
      image: "图片生成",
      video: "视频生成",
      text: "提示词",
      file: "参考素材",
    }[kind],
    prompt: "",
    versions: [],
    ratio: kind === "image" ? "3:2" : "16:9",
    seconds: 5,
    count: 1,
    ...data,
  },
});
export const link = (a, b) => ({ id: uid(), source: a.id, target: b.id });
export async function starter() {
  const p = project("山海之间 · 示例"),
    c = document.createElement("canvas");
  c.width = 1920;
  c.height = 1080;
  const g = c.getContext("2d"),
    sky = g.createLinearGradient(0, 0, 0, 1080);
  ["#326f86", "#aad7d4", "#ffbe7a", "#c77b61"].forEach((s, i) =>
    sky.addColorStop(i / 3, s),
  );
  g.fillStyle = sky;
  g.fillRect(0, 0, 1920, 1080);
  g.fillStyle = "#fff3c5";
  g.beginPath();
  g.arc(1170, 420, 154, 0, Math.PI * 2);
  g.fill();
  let s = 56;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 8; i++) {
    g.beginPath();
    g.moveTo(0, 1080);
    let v = 0;
    for (let x = 0; x <= 1920; x += 2) {
      v = v * 0.96 + random() * 10 - 5;
      g.lineTo(
        x,
        530 +
          i * 67 +
          v +
          Math.cos(x / 290 + i * 2) * 99 +
          Math.sin(x / 57 + i) * 14 -
          Math.abs(x - 970) * 0.16,
      );
    }
    g.lineTo(1920, 1080);
    g.fillStyle = [
      "#cb9683",
      "#b67a69",
      "#916869",
      "#565c67",
      "#425360",
      "#284959",
      "#173647",
      "#102b35",
    ][i];
    g.fill();
  }
  let image = g.getImageData(0, 0, 1920, 1080);
  for (let i = 0; i < image.data.length; i += 4) {
    let d = random() * 18 - 9;
    for (let j = 0; j < 3; j++) image.data[i + j] += d;
  }
  g.putImageData(image, 0, 0);
  const a = await api.frame(
    await (await new Promise((r) => c.toBlob(r))).arrayBuffer(),
  );
  a.name = "山海之间 · 参考图.png";
  p.assets[a.id] = a;
  const ref = node("file", 0, 0, {
      title: "山海之间 · 参考图",
      versions: [a.id],
      active: a.id,
    }),
    txt = node("text", 0, 360, {
      title: "镜头描述",
      prompt:
        "夕阳越过层叠山脊，薄雾缓慢流动。镜头向前推进，保留纸张的细腻颗粒和暖色余晖。",
    }),
    vid = node("video", 430, 96, { title: "镜头 01 · 日落" });
  p.nodes = [ref, txt, vid];
  p.edges = [link(ref, vid), link(txt, vid)];
  return { current: p.id, projects: [p] };
}
