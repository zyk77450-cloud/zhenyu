import React, { useState, useRef, useContext, useEffect } from "react";
import {
  ReactFlow,
  Handle,
  Position,
  addEdge,
  getBezierPath,
  applyNodeChanges,
  applyEdgeChanges,
  Background,
  SelectionMode,
  MiniMap,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Type,
  Image,
  Video,
  Film,
  PanelRight,
  Plus,
  Download,
  Folder,
  Import,
  Trash2,
  Bookmark,
  Group,
  Ungroup,
  Workflow,
  Sparkles,
  Camera,
  Scan,
  Copy,
  ArrowUp,
  Files,
  Play,
  NotebookText,
  SplitSquareHorizontal,
  ImagePlus,
  Clapperboard,
  SlidersHorizontal,
  AtSign,
} from "lucide-react";
import { canvasNeighbors } from "./vendor/graph-index";
import { options, parameters, imageProtocolError } from "./profiles.cjs";
import { captureVideoFrame } from "./vendor/canvas-video-frame";
import {
  api,
  Btn,
  useUI,
  Media,
  node,
  Modal,
  link,
  uid,
  unique,
  Toggle,
} from "./common";
import {
  NodeName,
  BoardMenu,
  BoardDock,
  BoardKeys,
  MultiLink,
  BoardSearch,
  ReferencePicker,
  useBoardHistory,
  typing,
} from "./board-tools";
const panButtons = [1, 2],
  handButtons = [0, 1, 2];
const BoardContext = React.createContext(null);
// Keep the expensive node controls independent from XYFlow position updates.
function StudioNode({ id, data, selected }) {
  return <NodeCard id={id} d={data} selected={selected} />;
}
const NodeCard = React.memo(function NodeCard({ id, d, selected }) {
  const { assets, picks, config, jobs, counts, editing, actions } =
    useContext(BoardContext);
  const {
    update,
    remove,
    add,
    submit,
    inspect,
    savePrompt,
    rename,
    finishTyping,
    duplicateOne,
    openMenu,
    pickReference,
    pickAsset,
    show,
  } = actions;
  const a = assets[d.active],
    vid = useRef(),
    kind = d.kind,
    Icon = { image: Image, text: Type, file: Folder, video: Video }[kind],
    gen = ["image", "video"].includes(kind);
  const { mj, spec, ratios, durations, resolutions } = options(config, kind),
    params = parameters(config, d);
  const hlVideo = kind === "video" && config.provider === "huanling";
  const set = (values) => update(id, values),
    incoming = counts.get(id) || 0;
  const running = jobs.some((j) => j.node === id && j.status === "running"),
    picked = picks.includes(d.active);
  async function frame(pos) {
    const blob = await captureVideoFrame(
      a,
      pos,
      vid.current?.currentTime || 0,
      AbortSignal.timeout(20000),
    );
    const f = await api.frame(await blob.arrayBuffer());
    add("file", id, f);
  }
  return (
    <div className={"node " + (selected ? "chosen" : "")}>
      {gen && (
        <Handle
          type="target"
          position={Position.Left}
          title="点击或拖出新建参考节点"
          onClick={(e) => openMenu(e, { target: id, video: hlVideo })}
        >
          <Plus size={14} />
        </Handle>
      )}
      <Handle
        type="source"
        position={Position.Right}
        title="点击或拖出创建下游节点"
        onClick={(e) => openMenu(e, { source: id })}
      >
        <Plus size={14} />
      </Handle>
      <div className="nodeTitle row">
        <Icon size={16} />
        <NodeName
          value={d.title}
          editing={editing === id}
          begin={() => rename(id)}
          finish={(title) => {
            if (title !== d.title) set({ title });
            rename(null);
          }}
        />
        <Btn
          title="复制节点"
          icon={Copy}
          className="nodrag nokey"
          onClick={() => duplicateOne(id)}
        />
        <Btn
          className="nodrag nokey"
          icon={Trash2}
          title="移除节点"
          onClick={() => remove(id)}
        />
      </div>
      <section>
        {a && (
          <>
            <div
              className={
                "heroMedia" + (a.kind === "image" ? "" : " nodrag nokey")
              }
              onDoubleClick={(e) => {
                e.stopPropagation();
                inspect(id);
              }}
            >
              <Media a={a} vid={vid} controls />
            </div>
            <div className="row versions nodrag nokey">
              <select
                title="历史版本"
                value={d.active}
                onChange={(e) => set({ active: e.target.value })}
              >
                {d.versions.map((v, i) => (
                  <option key={v} value={v}>
                    V{String(i + 1).padStart(2, "0")}
                  </option>
                ))}
              </select>
              <Btn
                icon={d.versions.length > 1 ? SplitSquareHorizontal : Scan}
                title="预览与版本对比"
                onClick={() => inspect(id)}
              />
              <Btn
                icon={Download}
                title="另存为"
                onClick={() => api.assetSave(a.id)}
              />
              <i />
              <Btn
                icon={Film}
                className="mint"
                disabled={picked}
                onClick={() => pickAsset(a.id)}
              >
                {picked ? "已加入" : "加入剪辑素材库"}
              </Btn>
            </div>
            {a.kind === "video" && (
              <div className="row nodrag nokey">
                <Camera size={14} />
                {["首帧", "当前帧", "尾帧"].map((s, i) => (
                  <Btn
                    key={s}
                    onClick={() => frame(["first", "current", "last"][i])}
                  >
                    {s}
                  </Btn>
                ))}
              </div>
            )}
          </>
        )}
        {gen && !a && (
          <div className="placeholder">
            {kind === "video" ? (
              <Clapperboard size={31} />
            ) : (
              <ImagePlus size={31} />
            )}
            <small>
              {running
                ? "生成中…"
                : incoming
                  ? `${incoming} 个上游节点`
                  : "等待生成"}
            </small>
          </div>
        )}
        {kind !== "file" && (
          <>
            <textarea
              className={"nodrag nokey nowheel" + (gen ? " short" : "")}
              onBlur={finishTyping}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (gen && e.key === "@" && !e.ctrlKey && !e.altKey) {
                  e.preventDefault();
                  pickReference(id, e.target);
                  return;
                }
                if (e.key === "Escape") e.target.blur();
                if (
                  e.key === "Enter" &&
                  e.ctrlKey &&
                  gen &&
                  !running &&
                  !e.repeat
                ) {
                  e.preventDefault();
                  submit([id]);
                }
              }}
              value={d.prompt}
              placeholder={incoming ? "附加提示词（选填）" : "输入提示词…"}
              onChange={(e) => set({ prompt: e.target.value })}
            />
            {gen && (hlVideo || resolutions.length > 0 || mj) && (
              <div className="row modelOptions nodrag nokey">
                {resolutions.length > 0 && (
                  <select
                    title="分辨率"
                    value={params.resolution}
                    onChange={(e) => set({ resolution: e.target.value })}
                  >
                    {resolutions.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                )}
                {mj && <small>每次任务通常返回 4 张</small>}
                {hlVideo && (
                  <select
                    title="参考图用途"
                    value={params.mode}
                    onChange={(e) => set({ mode: e.target.value })}
                  >
                    <option value="frames">首帧 / 尾帧</option>
                    <option value="reference">多图参考</option>
                  </select>
                )}
                {hlVideo && !!spec.generate_audio?.length && (
                  <select
                    title="视频声音"
                    value={String(params.generateAudio ?? "")}
                    onChange={(e) =>
                      set({
                        generateAudio:
                          e.target.value === ""
                            ? undefined
                            : e.target.value === "true",
                      })
                    }
                  >
                    <option value="">默认音频</option>
                    {spec.generate_audio.map((v) => (
                      <option key={String(v)} value={String(v)}>
                        {v ? "生成音频" : "无音频"}
                      </option>
                    ))}
                  </select>
                )}
                {hlVideo && !!spec.task_types?.length && (
                  <select
                    title="参考任务"
                    value={params.taskType || ""}
                    onChange={(e) => set({ taskType: e.target.value })}
                  >
                    <option value="">默认任务</option>
                    {spec.task_types.map((v) => (
                      <option key={v} value={v}>
                        {{
                          auto: "自动",
                          reference: "参考",
                          extend: "续写",
                          edit: "编辑",
                        }[v] || v}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            <div className="row nodrag nokey">
              <Btn
                icon={Bookmark}
                title="收藏提示词"
                onClick={() => savePrompt(d.prompt)}
              />
              {gen && (
                <>
                  <Btn
                    title="引用画布节点 @"
                    icon={AtSign}
                    onClick={(e) =>
                      pickReference(
                        id,
                        e.currentTarget
                          .closest(".node")
                          .querySelector("textarea"),
                      )
                    }
                  />
                  <select
                    title="画面比例"
                    value={params.ratio}
                    onChange={(e) => set({ ratio: e.target.value })}
                  >
                    {ratios.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                  {kind === "video" && (
                    <select
                      title="秒数"
                      value={params.seconds}
                      onChange={(e) => set({ seconds: +e.target.value })}
                    >
                      {durations.map((s) => (
                        <option key={s} value={s}>
                          {s}s
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    title="提交任务次数"
                    value={d.count}
                    onChange={(e) => set({ count: +e.target.value })}
                  >
                    {[1, 2, 3, 4].map((s) => (
                      <option key={s} value={s}>
                        ×{s}
                      </option>
                    ))}
                  </select>
                  <i />
                  <Btn
                    disabled={running}
                    className="primary"
                    icon={Play}
                    onClick={() => submit([id])}
                  >
                    {running ? "生成中" : "生成"}
                  </Btn>
                </>
              )}
            </div>
          </>
        )}
        {!running && jobs.find((j) => j.node === id)?.error && (
          <Btn className="failed nodrag nokey" onClick={() => show("tasks")}>
            上次生成失败 · 查看任务
          </Btn>
        )}
        <div className="row derive nodrag nokey">
          <Btn icon={Plus} onClick={() => add("image", id)}>
            图片
          </Btn>
          <Btn icon={Plus} onClick={() => add("video", id)}>
            视频
          </Btn>
        </div>
      </section>
    </div>
  );
});
const nodeTypes = { studio: StudioNode };
export default function Board() {
  const { p, patch, config, toast, show, modal, close, jobs } = useUI(),
    flow = useRef(),
    initialFit = useRef(!p.viewport && !!p.nodes.length),
    submitting = useRef(false),
    [view, setView] = useState("");
  const board = useRef(null),
    pointer = useRef(null),
    previousView = useRef(null),
    clipboard = useRef(null),
    [menu, setMenu] = useState(null),
    [reference, setReference] = useState(null),
    [editing, rename] = useState(null),
    [search, setSearch] = useState(false),
    history = useBoardHistory();
  const by = (id) => p.nodes.find((n) => n.id === id),
    selected = p.nodes.filter((n) => n.selected && n.type === "studio");
  const position = (n) =>
    flow.current?.getInternalNode(n.id)?.internals.positionAbsolute ||
    n.position;
  const at = (e) =>
    flow.current.screenToFlowPosition({ x: e.clientX, y: e.clientY });
  function center() {
    const r = board.current.getBoundingClientRect();
    return flow.current.screenToFlowPosition({
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
    });
  }
  function toggleOverview() {
    const f = flow.current;
    if (!f || !p.nodes.length) return;
    if (previousView.current) {
      f.setViewport(previousView.current, { duration: 220 });
      previousView.current = null;
    } else {
      previousView.current = f.getViewport();
      f.fitView({ padding: 0.2, duration: 220, maxZoom: 1.15 });
    }
  }
  function select(ids) {
    patch((v) => ({
      nodes: v.nodes.map((n) => ({ ...n, selected: ids.includes(n.id) })),
      edges: v.edges.map((e) => ({ ...e, selected: false })),
    }));
  }
  function update(id, d) {
    history.record("prompt" in d ? "prompt-" + id : null);
    patch((v) => ({
      nodes: v.nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, ...d } } : n,
      ),
    }));
  }
  function remove(id) {
    const ids = new Set(id ? [id] : selected.map((n) => n.id));
    if (!ids.size && !p.edges.some((e) => e.selected)) return;
    history.record();
    patch((v) => ({
      nodes: v.nodes.filter((n) => !ids.has(n.id)),
      edges: v.edges.filter(
        (e) => !ids.has(e.target) && !ids.has(e.source) && (id || !e.selected),
      ),
    }));
  }
  const fit = () =>
    setTimeout(
      () =>
        flow.current?.fitView({ padding: 0.2, duration: 260, maxZoom: 1.15 }),
      100,
    );
  // Keep the user's zoom. Only pan when a toolbar-created node is outside the working area.
  function reveal(n) {
    const f = flow.current,
      bounds = board.current.getBoundingClientRect(),
      z = f.getZoom(),
      vp = f.getViewport();
    const point = f.flowToScreenPosition(n.position);
    const dx =
      Math.min(0, bounds.right - 22 - point.x - 334 * z) +
      Math.max(0, bounds.left + 76 - point.x);
    const dy =
      Math.min(0, bounds.bottom - 70 - point.y - nodeHeight(n.data.kind) * z) +
      Math.max(0, bounds.top + 64 - point.y);
    if (dx || dy)
      f.setViewport({ ...vp, x: vp.x + dx, y: vp.y + dy }, { duration: 180 });
  }
  const nodeHeight = (k) =>
    ({ text: 248, file: 320, image: 430, video: 469 })[k];
  function insert(nodes, edges = [], assets = []) {
    if (!nodes.length) return;
    history.record();
    patch((v) => {
      const ids = new Set([...v.nodes, ...nodes].map((n) => n.id));
      return {
        nodes: [
          ...v.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
          ...nodes.map((n) => ({ ...n, selected: true })),
        ],
        edges: [
          ...v.edges.map((e) => (e.selected ? { ...e, selected: false } : e)),
          ...edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
        ],
        assets: assets.length
          ? { ...v.assets, ...Object.fromEntries(assets.map((a) => [a.id, a])) }
          : v.assets,
      };
    });
  }
  function add(kind, parent, a, initial, point) {
    if (!board.current) return;
    const prev = by(parent),
      pos = prev ? position(prev) : point || center();
    const x = prev ? pos.x + 424 : pos.x - 167;
    let y = prev ? pos.y : pos.y - nodeHeight(kind) / 2;
    if (!point) {
      for (const n of p.nodes
        .filter((n) => n.type === "studio")
        .sort((a, b) => position(a).y - position(b).y)) {
        const other = position(n),
          bottom = other.y + (n.measured?.height || nodeHeight(n.data.kind));
        if (
          Math.abs(other.x - x) < 356 &&
          other.y < y + nodeHeight(kind) + 24 &&
          bottom > y - 24
        )
          y = bottom + 32;
      }
    }
    const next = node(
      kind,
      x,
      y,
      a ? { title: a.name, versions: [a.id], active: a.id } : initial,
    );
    insert([next], prev ? [link(prev, next)] : [], a ? [a] : []);
    if (!point) reveal(next);
  }
  function importMedia(assets, point, target) {
    if (!assets.length || !board.current) return;
    const pos = point || center();
    const nodes = assets.map((a, i) =>
      node(
        "file",
        pos.x - 167 + (i % 3) * 375,
        pos.y - 160 + Math.floor(i / 3) * 395,
        { title: a.name, versions: [a.id], active: a.id },
      ),
    );
    insert(
      nodes,
      target ? nodes.map((n) => link(n, { id: target })) : [],
      assets,
    );
  }
  async function choose(point, target) {
    const assets = await api.choose();
    importMedia(assets, point, target);
  }
  async function importFiles(files, point) {
    const assets = [];
    for (const file of files) {
      try {
        let a = await api.dropFile(file);
        if (!a && file.type === "image/png")
          a = await api.frame(await file.arrayBuffer());
        if (a) assets.push(a);
        else toast("请将素材保存到本地后再导入");
      } catch (e) {
        toast(e.message);
      }
    }
    importMedia(assets, point);
  }
  function copyGraph(list) {
    const ids = new Set(list.map((n) => n.id));
    return {
      nodes: list.map((n) => ({ ...n, position: position(n) })),
      edges: p.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
    };
  }
  function pasteGraph(graph, point) {
    const { nodes, edges } = graph;
    if (!nodes.length) return;
    const offset = point
      ? {
          x: point.x - Math.min(...nodes.map((n) => n.position.x)) - 167,
          y: point.y - Math.min(...nodes.map((n) => n.position.y)) - 100,
        }
      : { x: 46, y: 46 };
    const copies = nodes.map((n) =>
      node(
        n.data.kind,
        n.position.x + offset.x,
        n.position.y + offset.y,
        n.data,
      ),
    );
    const map = new Map(nodes.map((n, i) => [n.id, copies[i]]));
    insert(
      copies,
      edges.map((e) => link(map.get(e.source), map.get(e.target))),
    );
  }
  function duplicate(list) {
    pasteGraph(copyGraph(list));
  }
  function openMenu(e, context = {}) {
    e.preventDefault?.();
    const r = board.current.getBoundingClientRect();
    const x = e.clientX - r.left,
      y = e.clientY - r.top;
    const socketIds =
      context.sources || [context.source || context.target].filter(Boolean);
    const wire = socketIds
      .map((id) => {
        const n = by(id),
          pos = position(n);
        const socket = flow.current.flowToScreenPosition({
          x: pos.x + (context.source ? 334 : 0),
          y: pos.y + (n.measured?.height || nodeHeight(n.data.kind)) / 2,
        });
        const from = { x: socket.x - r.left, y: socket.y - r.top };
        const [a, b] = context.source ? [from, { x, y }] : [{ x, y }, from];
        return getBezierPath({
          sourceX: a.x,
          sourceY: a.y,
          sourcePosition: Position.Right,
          targetX: b.x,
          targetY: b.y,
          targetPosition: Position.Left,
        })[0];
      })
      .join(" ");
    setSearch(false);
    setMenu({ wire, point: at(e), x, y, ...context });
  }
  function cursorEvent() {
    const loc = pointer.current || flow.current.flowToScreenPosition(center());
    return { clientX: loc.x, clientY: loc.y };
  }
  function railMenu(e) {
    const b = e.currentTarget.getBoundingClientRect();
    openMenu({ clientX: b.right + 10, clientY: b.top - 6 }, { fromRail: true });
  }
  function pickReference(id, input) {
    setSearch(false);
    setMenu(null);
    setReference({ id, input });
  }
  function toggleReference(source) {
    const { id: target, input } = reference;
    if (source) {
      history.record();
      patch((v) => {
        const exists = v.edges.some(
          (e) => e.source === source && e.target === target,
        );
        return {
          edges: exists
            ? v.edges.filter((e) => e.source !== source || e.target !== target)
            : addEdge({ source, target }, v.edges),
        };
      });
    }
    setReference(null);
    input.focus({ preventScroll: true });
  }
  function connectMany(sources, target) {
    if (!["image", "video"].includes(by(target)?.data.kind)) return;
    const existing = new Set(
      p.edges.filter((e) => e.target === target).map((e) => e.source),
    );
    const edges = sources
      .filter((id) => id !== target && by(id) && !existing.has(id))
      .map((id) => link(by(id), by(target)));
    if (!edges.length) return;
    history.record();
    patch((v) => ({ edges: [...v.edges, ...edges] }));
  }
  function dropLink(e, sources, target) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || !board.current.contains(el)) return;
    const id = el.closest(".react-flow__node-studio")?.dataset.id;
    if (id)
      return target ? connectMany([id], target) : connectMany(sources, id);
    if (!el.closest(".react-flow__pane, .multiLink, .react-flow__node-group"))
      return;
    openMenu(
      e,
      target
        ? {
            target,
            video:
              by(target)?.data.kind === "video" &&
              config.provider === "huanling",
          }
        : {
            source: sources[0],
            sources: sources.length > 1 ? sources : undefined,
          },
    );
  }
  function connectEnd(e, state) {
    if (state.isValid || state.toHandle || !state.fromNode || !state.fromHandle)
      return;
    const id = state.fromNode.id;
    const point = e.changedTouches?.[0] || e;
    if (state.fromHandle.type === "source") dropLink(point, [id]);
    else dropLink(point, [], id);
  }
  function act(action) {
    const { point, source, target, edit, fromRail } = menu;
    const inputs = menu.sources || (source ? [source] : []);
    setMenu(null);
    if (edit) {
      if (!by(edit)) return;
      if (action === "remove") return remove(edit);
      if (action === "duplicate") return duplicate([by(edit)]);
      select([edit]);
      rename(edit);
      return;
    }
    if (fromRail) return action === "file" ? choose() : add(action);
    if (action === "file") return choose(point, target);
    const next = node(action, point.x - 167, point.y - nodeHeight(action) / 2);
    if (source)
      next.position.x = Math.max(
        point.x,
        ...inputs.map((id) => position(by(id)).x + 394),
      );
    if (target)
      next.position.x = Math.min(point.x - 334, position(by(target)).x - 394);
    insert(
      [next],
      source
        ? inputs.map((id) => link(by(id), next))
        : target
          ? [link(next, by(target))]
          : [],
    );
    if (source || target) reveal(next);
  }
  useEffect(() => {
    if (modal) {
      setMenu(null);
      setReference(null);
      setSearch(false);
      return;
    }
    const blocked = (e) =>
      e.isComposing ||
      typing(e.target) ||
      reference ||
      menu ||
      search ||
      editing ||
      !!e.target.closest?.(".assistant,.cover");
    function key(e) {
      if (blocked(e) || e.defaultPrevented || e.altKey) return;
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey;
      let fn;
      if (ctrl)
        fn = {
          z: e.shiftKey ? history.redo : history.undo,
          y: history.redo,
          d: () => duplicate(selected),
          a: () =>
            select(p.nodes.filter((n) => n.type === "studio").map((n) => n.id)),
          f: () => setSearch(true),
          j: toggleOverview,
          "=": () => flow.current.zoomIn({ duration: 140 }),
          "+": () => flow.current.zoomIn({ duration: 140 }),
          "-": () => flow.current.zoomOut({ duration: 140 }),
          g: group,
        }[k];
      else if (k === "f2" && selected.length === 1)
        fn = () => rename(selected[0].id);
      else if (k === "delete" || k === "backspace") fn = () => remove();
      else if (k === "escape") fn = () => select([]);
      else if (k === "?") fn = () => show("boardKeys");
      else if (!e.shiftKey)
        fn = {
          n: () => openMenu(cursorEvent()),
          f: () => setSearch(true),
          m: () => patch({ hand: !p.hand }),
          i: () => add("image", null, null, null, at(cursorEvent())),
          v: () => add("video", null, null, null, at(cursorEvent())),
          t: () => add("text", null, null, null, at(cursorEvent())),
          u: () => choose(at(cursorEvent())),
        }[k];
      if (fn) {
        e.preventDefault();
        if (!e.repeat) fn();
      }
    }
    function copy(e) {
      if (blocked(e) || !selected.length || window.getSelection()?.toString())
        return;
      e.preventDefault();
      const token = uid();
      clipboard.current = { token, graph: copyGraph(selected) };
      e.clipboardData.setData("application/x-framegrove", token);
      e.clipboardData.setData(
        "text/plain",
        selected.map((n) => n.data.prompt || n.data.title).join("\n"),
      );
    }
    function paste(e) {
      if (blocked(e)) return;
      const data = e.clipboardData,
        point = pointer.current
          ? flow.current.screenToFlowPosition(pointer.current)
          : center();
      const text = data.getData("text/plain");
      if (
        clipboard.current &&
        data.getData("application/x-framegrove") === clipboard.current.token
      )
        pasteGraph(clipboard.current.graph, point);
      else if (data.files.length) importFiles([...data.files], point);
      else if (text.trim()) add("text", null, null, { prompt: text }, point);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", key);
    window.addEventListener("copy", copy);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("copy", copy);
      window.removeEventListener("paste", paste);
    };
  });
  function group() {
    if (selected.some((n) => n.parentId)) {
      history.record();
      const ids = unique(selected.map((n) => n.parentId).filter(Boolean));
      patch({
        nodes: p.nodes
          .filter((n) => !ids.includes(n.id))
          .map((n) =>
            ids.includes(n.parentId)
              ? {
                  ...n,
                  parentId: undefined,
                  extent: undefined,
                  position: flow.current.getInternalNode(n.id).internals
                    .positionAbsolute,
                }
              : n,
          ),
      });
      return;
    }
    if (selected.length < 2) return toast("请按住 Shift 框选至少两个节点");
    history.record();
    const x = Math.min(...selected.map((n) => n.position.x)) - 32,
      y = Math.min(...selected.map((n) => n.position.y)) - 45,
      id = uid();
    const style = {
      width: Math.max(...selected.map((n) => n.position.x + 365)) - x,
      height:
        Math.max(
          ...selected.map(
            (n) => n.position.y + (n.measured?.height || 480) + 72,
          ),
        ) - y,
    };
    patch({
      nodes: [
        {
          type: "group",
          id,
          position: { x, y },
          style,
          deletable: false,
          data: {},
        },
        ...p.nodes.map((n) =>
          selected.includes(n)
            ? {
                ...n,
                parentId: id,
                position: { x: n.position.x - x, y: n.position.y - y },
              }
            : n,
        ),
      ],
    });
  }
  function savePrompt(text) {
    if (!text.trim()) return toast("提示词为空");
    patch({ library: unique([...p.library, text]) });
    toast("已收藏提示词");
  }
  function addShots(shots, text) {
    if (!shots) return add("text", null, null, { prompt: text });
    const start =
        Math.max(
          -520,
          ...p.nodes.map((n) => n.position.y + (n.style?.height || 0)),
        ) + 520,
      nodes = [],
      edges = [];
    shots.forEach((s, i) => {
      const a = node("image", 0, start + i * 600, {
          title: s.title,
          prompt: s.image,
        }),
        b = node("video", 445, start + i * 600, {
          title: s.title,
          prompt: s.video,
        });
      nodes.push(a, b);
      edges.push(link(a, b));
    });
    history.record();
    patch({ nodes: [...p.nodes, ...nodes], edges: [...p.edges, ...edges] });
    fit();
  }
  async function submit(ids) {
    if (submitting.current) return;
    if (!ids.length) return toast("当前没有可生成的节点");
    const pending = [],
      graph = {
        nodes: p.nodes,
        connections: p.edges.map((e) => ({
          fromNodeId: e.source,
          toNodeId: e.target,
        })),
      };
    for (const id of ids) {
      const data = by(id).data,
        { kind, title, prompt, count } = data;
      const params = parameters(config, data),
        { maxRefs } = options(config, kind);
      const hlVideo = config.provider === "huanling" && kind === "video";
      if (kind === "image" && imageProtocolError(config)) {
        show("settings");
        return toast(imageProtocolError(config));
      }
      if (!(
        config[kind] &&
        (kind === "video" && config.videoBase
          ? config.hasVideoKey
          : config.hasKey)
      ))
        return show("settings");
      if (jobs.some((j) => j.node === id && j.status === "running"))
        return toast(title + " 仍在运行");
      const inputs = canvasNeighbors(graph, id, "upstream", "connection").map(
        (n) => n.data,
      );
      if (
        inputs.some(
          (d) =>
            d.kind !== "text" &&
            (!p.assets[d.active] ||
              (!hlVideo && p.assets[d.active].kind !== "image")),
        )
      )
        return toast(
          hlVideo ? "上游节点还没有可用素材" : "上游需要选定图片，视频请先截帧",
        );
      const refs = inputs.filter((d) => d.active).map((d) => d.active),
        full = [
          ...inputs.filter((d) => d.kind === "text").map((d) => d.prompt),
          prompt,
        ]
          .filter(Boolean)
          .join("\n");
      if (!full.trim()) return toast(title + " 缺少提示词");
      if (kind === "image" && refs.length > maxRefs)
        return toast(`当前模型最多支持 ${maxRefs} 张参考图`);
      if (
        hlVideo &&
        params.mode === "frames" &&
        refs.filter((x) => p.assets[x].kind === "image").length > 2
      )
        return toast("首尾帧最多两张图片，请切换到多图参考");
      if (
        kind === "video" &&
        !hlVideo &&
        refs.length > (config.format === "form" ? 1 : 2)
      )
        return toast("当前协议不支持这么多参考图");
      for (let i = 0; i < count; i++)
        pending.push({
          node: id,
          project: p.id,
          kind,
          title,
          prompt: full,
          refs,
          ...params,
        });
    }
    if (!pending.length) return;
    submitting.current = true;
    try {
      const latest = (await api.jobs()).filter(
        (j) => j.project === p.id && ids.includes(j.node),
      );
      if (latest.some((j) => j.status === "running"))
        return toast("已有任务在运行，请查看任务面板");
      const unresolved = latest.some(
        (j) =>
          j.canResume || (j.status === "failed" && j.submitted && !j.terminal),
      );
      const note = unresolved
        ? "这些节点有尚未核实的历史任务。可在「任务」中查询原单，重新生成可能重复计费。\n"
        : "";
      if (
        !confirm(
          `${note}将提交 ${pending.length} 个付费任务至 ${config[pending[0].kind]}。${options(config, pending[0].kind).mj ? "每个任务通常返回 4 张图片。" : ""}\n提示词及已连接的参考素材将发送到配置的渠道，按实际用量计费。继续？`,
        )
      )
        return;
      await Promise.all(pending.map((job) => api.generate(job)));
      toast("已提交，进度见任务面板");
    } finally {
      submitting.current = false;
    }
  }
  function batch(kind) {
    const list = selected.length ? selected : p.nodes;
    submit(list.filter((n) => n.data.kind === kind).map((n) => n.id));
  }
  function template(t) {
    history.record();
    const ids = new Map(t.nodes.map((n) => [n.id, uid()])),
      off = Math.max(0, ...p.nodes.map((n) => n.position.x + 500));
    patch({
      nodes: [
        ...p.nodes,
        ...t.nodes.map((n) => ({
          ...n,
          id: ids.get(n.id),
          parentId: ids.get(n.parentId),
          position: n.parentId
            ? n.position
            : { ...n.position, x: n.position.x + off },
        })),
      ],
      edges: [
        ...p.edges,
        ...t.edges.map((e) => ({
          ...e,
          id: uid(),
          source: ids.get(e.source),
          target: ids.get(e.target),
        })),
      ],
    });
    close();
    fit();
  }
  // Event handlers need the current graph, even when a card skips a render.
  const latest = useRef();
  latest.current = {
    rename,
    openMenu,
    pickReference,
    finishTyping: history.end,
    show,
    duplicateOne: (id) => duplicate([by(id)]),
    update,
    add,
    remove,
    submit,
    savePrompt,
    pickAsset: (id) => {
      patch((v) => ({ picks: unique([...v.picks, id]) }));
      toast("已加入剪辑素材库");
    },
    inspect: (id) => {
      setView(id);
      show("compare");
    },
  };
  const actions = React.useMemo(
    () =>
      Object.fromEntries(
        Object.keys(latest.current).map((k) => [
          k,
          (...args) => latest.current[k](...args),
        ]),
      ),
    [],
  );
  const counts = React.useMemo(() => {
    const c = new Map();
    for (const edge of p.edges)
      c.set(edge.target, (c.get(edge.target) || 0) + 1);
    return c;
  }, [p.edges]);

  const context = React.useMemo(
    () => ({
      actions,
      editing,
      counts,
      jobs,
      assets: p.assets,
      picks: p.picks,
      config,
    }),
    [actions, editing, counts, jobs, p.assets, p.picks, config],
  );
  return (
    <BoardContext.Provider value={context}>
      <div className="workspace">
        <section
          className="board"
          ref={board}
          onPointerMove={(e) => {
            pointer.current = { x: e.clientX, y: e.clientY };
          }}
          onPointerLeave={() => (pointer.current = null)}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              e.currentTarget.classList.add("dropping");
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget))
              e.currentTarget.classList.remove("dropping");
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.currentTarget.classList.remove("dropping");
            importFiles([...e.dataTransfer.files], at(e));
          }}
        >
          <ReactFlow
            colorMode="dark"
            nodeTypes={nodeTypes}
            nodes={p.nodes}
            edges={p.edges}
            defaultViewport={p.viewport}
            fitView={initialFit.current}
            fitViewOptions={{ padding: 0.2, maxZoom: 1.12 }}
            minZoom={0.06}
            maxZoom={3}
            onInit={(f) => (flow.current = f)}
            onMoveStart={(e) => {
              if (e) previousView.current = null;
            }}
            onMoveEnd={(_, viewport) => patch({ viewport })}
            onNodesChange={(changes) => {
              if (changes.some((c) => c.type === "position"))
                history.record("moving");
              if (changes.some((c) => c.type === "position" && !c.dragging))
                history.end();
              patch((v) => ({ nodes: applyNodeChanges(changes, v.nodes) }));
            }}
            onEdgesChange={(changes) =>
              patch((v) => ({ edges: applyEdgeChanges(changes, v.edges) }))
            }
            onConnect={(e) => {
              const edges = addEdge(e, p.edges);
              if (edges.length !== p.edges.length) {
                history.record();
                patch({ edges });
              }
            }}
            onConnectEnd={connectEnd}
            connectionRadius={28}
            connectOnClick={false}
            connectionDragThreshold={4}
            isValidConnection={(e) => e.source !== e.target}
            deleteKeyCode={null}
            selectionKeyCode={p.hand ? "Shift" : null}
            multiSelectionKeyCode="Shift"
            selectionOnDrag={!p.hand}
            selectionMode={SelectionMode.Partial}
            panOnDrag={p.hand ? handButtons : panButtons}
            panOnScroll={!p.hand}
            zoomOnScroll={!!p.hand}
            zoomActivationKeyCode="Control"
            zoomOnDoubleClick={false}
            nodeDragThreshold={4}
            paneClickDistance={4}
            nodeClickDistance={4}
            onPaneContextMenu={(e) => openMenu(e)}
            onNodeContextMenu={(e, n) => {
              if (n.type === "studio" && !typing(e.target))
                openMenu(e, { edit: n.id });
            }}
            onDoubleClick={(e) => {
              if (
                e.target.classList.contains("react-flow__pane") &&
                !e.shiftKey
              )
                openMenu(e);
            }}
          >
            <Background gap={26} size={1.15} color="#292a2e" />
            <BoardDock
              history={history}
              hand={p.hand}
              toggle={(hand) => patch({ hand })}
              find={() => setSearch(true)}
              overview={toggleOverview}
              help={() => show("boardKeys")}
            />
            {selected.length > 1 && (
              <MultiLink ids={selected.map((n) => n.id)} drop={dropLink} />
            )}
            {p.nodes.length > 6 && (
              <MiniMap pannable zoomable nodeColor="#627774" />
            )}
          </ReactFlow>
          <div className="rail">
            <Btn
              className="railAdd"
              icon={Plus}
              title="新建节点 N"
              onClick={railMenu}
            />
            {[
              [Type, "文本", () => add("text")],
              [Image, "图片", () => add("image")],
              [Video, "视频", () => add("video")],
              [Import, "导入", () => choose()],
              [Files, "素材", () => show("assets")],
              [Workflow, "模板", () => show("templates")],
              [
                selected.some((n) => n.parentId) ? Ungroup : Group,
                selected.some((n) => n.parentId) ? "解组" : "分组",
                group,
              ],
            ].map(([icon, s, fn]) => (
              <Btn key={s} icon={icon} title={s} onClick={fn} />
            ))}
          </div>
          <div className="batch row">
            <Btn title="批量出图" icon={Image} onClick={() => batch("image")}>
              批量出图
            </Btn>
            <Btn title="批量视频" icon={Video} onClick={() => batch("video")}>
              批量视频
            </Btn>
            <Btn
              title="助手面板"
              icon={PanelRight}
              onClick={() => patch({ assistant: !p.assistant })}
            />
          </div>
          {!p.nodes.length && !menu && (
            <div className="boardEmpty">
              <Plus size={26} />
              <strong>双击画布，新建节点</strong>
              <small>也可以将图片或视频拖到这里</small>
            </div>
          )}
          {reference && (
            <ReferencePicker
              reference={reference}
              toggle={toggleReference}
              dismiss={() => setReference(null)}
            />
          )}
          {menu?.wire && (
            <svg className="pendingWire" aria-hidden="true">
              <path d={menu.wire} />
            </svg>
          )}
          {menu && (
            <BoardMenu menu={menu} act={act} close={() => setMenu(null)} />
          )}
          {search && (
            <BoardSearch
              close={() => setSearch(false)}
              openNode={(n) => {
                setSearch(false);
                select([n.id]);
                flow.current.fitView({
                  nodes: [n],
                  duration: 240,
                  padding: 0.2,
                  maxZoom: 1.1,
                });
              }}
            />
          )}
        </section>
        {p.assistant && <Assistant addShots={addShots} />}
      </div>
      {modal === "boardKeys" && <BoardKeys />}
      {modal === "compare" && by(view) && (
        <Compare d={by(view).data} add={add} />
      )}
      {modal === "assets" && (
        <Modal title="项目素材与历史">
          <div className="tiles">
            {Object.values(p.assets).map((a) => (
              <button
                key={a.id}
                onClick={() => {
                  add("file", null, a);
                  close();
                }}
              >
                <Media a={a} />
                <span>{a.name}</span>
              </button>
            ))}
            <Btn
              icon={Import}
              onClick={() => {
                close();
                choose();
              }}
            >
              导入素材
            </Btn>
          </div>
        </Modal>
      )}
      {modal === "templates" && (
        <Modal title="工作流与提示词">
          <div className="fields">
            <Btn
              icon={Plus}
              onClick={() => {
                close();
                addShots([
                  { title: "远景", image: "远景，交代环境", video: "缓慢推进" },
                  { title: "近景", image: "近景，主体细节", video: "向右平移" },
                ]);
              }}
            >
              双镜头分镜模板
            </Btn>
            <Btn
              icon={Bookmark}
              onClick={() =>
                patch({
                  workflows: [
                    ...p.workflows,
                    { nodes: p.nodes, edges: p.edges },
                  ],
                })
              }
            >
              保存当前工作流
            </Btn>
            {p.workflows.map((t, i) => (
              <Btn key={i} onClick={() => template(t)}>
                插入工作流 {i + 1} · {t.nodes.length} 节点
              </Btn>
            ))}
            <h4>提示词库</h4>
            {[
              "自然光，电影级构图，柔和高光，细腻胶片颗粒",
              "镜头缓慢推近，保持主体一致，背景平稳过渡",
              ...p.library,
            ].map((s, i) => (
              <Btn
                key={i}
                onClick={() => {
                  add("text", null, null, { prompt: s });
                  close();
                }}
              >
                {s}
              </Btn>
            ))}
          </div>
        </Modal>
      )}
    </BoardContext.Provider>
  );
}
function Assistant({ addShots }) {
  const { p, patch, show, toast, config } = useUI(),
    [mode, change] = useState(0),
    [text, set] = useState(""),
    [busy, wait] = useState(false),
    [count, num] = useState(6);
  const send = async () => {
    if (!text.trim() || busy) return;
    if (!config.hasKey || !config.chat) return show("settings");
    const input = text.trim();
    wait(true);
    const instruction = [
      "你是一位中文影视创意顾问。",
      "编写中文短片剧本，包含场景、人物、时长和台词。",
      `拆为${count}个连续分镜，仅返回 JSON 数组，每项含 title、image、video 三个字符串，分别为镜头标题、详细画面描述、运镜提示。`,
      "只返回润色后的中文文生图或视频提示词。",
    ][mode];
    try {
      const result = await api.generate({
        kind: "chat",
        messages: [
          { role: "system", content: instruction },
          ...p.messages
            .slice(-8)
            .map(({ role, content }) => ({ role, content })),
          { role: "user", content: input },
        ],
      });
      const message = { role: "assistant", content: result };
      if (mode === 2) {
        try {
          const shots = JSON.parse(
            result.slice(result.indexOf("["), result.lastIndexOf("]") + 1),
          );
          if (
            shots.length !== count ||
            !shots.every((o) =>
              ["image", "video", "title"].every(
                (k) => typeof o[k] === "string",
              ),
            )
          )
            throw Error();
          message.shots = shots;
          message.content = shots
            .map((s, i) => `${i + 1}. ${s.title}\n${s.image}\n${s.video}`)
            .join("\n\n");
        } catch {
          toast("分镜格式不完整，已保留原文");
        }
      }
      patch((v) => ({
        messages: [...v.messages, { role: "user", content: input }, message],
      }));
      set("");
    } finally {
      wait(false);
    }
  };
  const log = useRef();
  useEffect(() => {
    log.current.scrollTop = log.current.scrollHeight;
  }, [p.messages]);
  return (
    <aside className="assistant">
      <div className="row">
        <Sparkles size={18} />
        <strong>AI 创作助手</strong>
        <i />
        <Btn
          title="模型设置"
          icon={SlidersHorizontal}
          onClick={() => show("settings")}
        />
      </div>
      <Toggle
        items={["对话", "剧本", "分镜", "润色"]}
        value={mode}
        set={change}
      />
      <div className="chat" ref={log}>
        {!p.messages.length && (
          <>
            <h3>从一个想法开始</h3>
            {[
              "为产品写一段 30 秒广告剧本",
              "把旅行短片拆成连续分镜",
              "优化一段电影感运镜提示词",
            ].map((s, i) => (
              <Btn
                key={s}
                icon={[NotebookText, Clapperboard, Sparkles][i]}
                onClick={() => {
                  change(i + 1);
                  set(s + "：");
                }}
              >
                {s}
              </Btn>
            ))}
          </>
        )}
        {p.messages.map((m, i) => (
          <div key={i} className={m.role}>
            <p>{m.content}</p>
            {m.role === "assistant" && (
              <Btn icon={Plus} onClick={() => addShots(m.shots, m.content)}>
                {m.shots ? "建立分镜节点" : "放到画布"}
              </Btn>
            )}
          </div>
        ))}
        {busy && <p>正在生成…</p>}
      </div>
      <div className="compose">
        <textarea
          placeholder="输入创作想法…"
          value={text}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.ctrlKey && e.key === "Enter") send();
          }}
        />
        <div className="row">
          {mode === 2 ? (
            <select value={count} onChange={(e) => num(+e.target.value)}>
              {[2, 3, 4, 5, 6, 8, 10, 12].map((s) => (
                <option key={s} value={s}>
                  {s} 镜头
                </option>
              ))}
            </select>
          ) : (
            <small>{config.chat || "未设置模型"}</small>
          )}
          <i />
          <Btn
            title="发送"
            className="primary"
            icon={ArrowUp}
            disabled={busy || !text.trim()}
            onClick={send}
          />
        </div>
      </div>
    </aside>
  );
}
function Compare({ d, add }) {
  const { p, close } = useUI(),
    [light, lighten] = useState(100),
    [mono, tone] = useState(0),
    src = useRef();
  async function process() {
    const img = src.current,
      c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext("2d");
    g.filter = `brightness(${light}%) grayscale(${mono}%)`;
    g.drawImage(img, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r));
    add("file", null, await api.frame(await blob.arrayBuffer()));
    close();
  }
  return (
    <Modal title="版本对比与调整" wide>
      <div className="compare">
        {d.versions.map((v, i) => (
          <div key={v}>
            V{i + 1}
            {v === d.active && p.assets[v].kind === "image" ? (
              <img
                src={p.assets[v].url}
                ref={src}
                style={{ filter: `brightness(${light}%) grayscale(${mono}%)` }}
              />
            ) : (
              <Media a={p.assets[v]} controls />
            )}
          </div>
        ))}
      </div>
      {p.assets[d.active].kind === "image" && (
        <div className="row">
          亮度
          <input
            type="range"
            value={light}
            max="180"
            onChange={(e) => lighten(e.target.value)}
          />
          黑白
          <input
            type="range"
            value={mono}
            onChange={(e) => tone(e.target.value)}
          />
          <Btn className="primary" onClick={process}>
            生成调整副本
          </Btn>
        </div>
      )}
    </Modal>
  );
}
