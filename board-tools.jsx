import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  useReactFlow,
  useViewport,
  Panel,
  NodeToolbar,
  Position,
  getBezierPath,
} from "@xyflow/react";
import {
  Image,
  Video,
  Type,
  Import,
  Copy,
  PencilLine,
  Trash2,
  Hand,
  MousePointer2,
  Undo2,
  Redo2,
  Scan,
  Search,
  Minus,
  Plus,
  X,
  Folder,
  ArrowRight,
  Keyboard,
} from "lucide-react";
import { Btn, clamp, useUI, unique, Modal } from "./common";

export const typing = (target) =>
  !!target?.closest?.("input,textarea,select,[contenteditable=true]");
const kinds = { image: Image, video: Video, text: Type, file: Folder };

export function NodeName({ value, editing, begin, finish }) {
  const input = useRef(null);
  useLayoutEffect(() => {
    if (editing) {
      input.current.focus({ preventScroll: true });
      input.current.select();
    }
  }, [editing]);
  if (!editing)
    return (
      <span
        className="nodeName"
        title={`${value} · 拖动移动，双击改名`}
        onDoubleClick={(e) => {
          e.stopPropagation();
          begin();
        }}
      >
        {value || "未命名节点"}
      </span>
    );
  return (
    <input
      className="nodrag nokey"
      ref={input}
      defaultValue={value}
      aria-label="节点名称"
      onBlur={(e) => finish(e.target.value.trim() || value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.target.value = value;
          e.target.blur();
        }
        if (e.key === "Enter") e.target.blur();
      }}
    />
  );
}

// Only user edits go into history. Never restore project media, tasks, viewport or the editor.
export function useBoardHistory() {
  const { p, patch, jobs } = useUI();
  const live = useRef(p),
    last = useRef(null),
    past = useRef([]),
    future = useRef([]);
  live.current = p;
  const snapshot = () => ({
    nodes: live.current.nodes,
    edges: live.current.edges,
  });
  const record = (key) => {
    if (key && key === last.current) return;
    last.current = key;
    past.current.push(snapshot());
    if (past.current.length > 60) past.current.shift();
    future.current = [];
  };
  function step(from, to) {
    if (!from.length) return;
    last.current = null;
    to.push(snapshot());
    const { nodes, edges } = from.pop();
    patch((v) => {
      const current = new Map(v.nodes.map((n) => [n.id, n.data]));
      return {
        edges,
        nodes: nodes.map((n) => {
          if (n.type !== "studio") return n;
          // A batch may have finished since the checkpoint, even while the node was deleted.
          const now = current.get(n.id);
          const extra =
            now?.versions ??
            jobs
              .filter((j) => j.node === n.id && j.status === "done")
              .flatMap((j) => j.assets.map((a) => a.id))
              .reverse()
              .filter((id) => v.assets[id]);
          const versions = unique([...n.data.versions, ...extra]);
          const active =
            versions.length > n.data.versions.length
              ? now?.active || versions.at(-1)
              : n.data.active;
          return {
            ...n,
            dragging: false,
            data: { ...n.data, versions, active },
          };
        }),
      };
    });
  }
  return {
    record,
    end: () => {
      last.current = null;
    },
    undo: () => step(past.current, future.current),
    redo: () => step(future.current, past.current),
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
  };
}

const createOptions = [
  ["image", "图片生成", Image, "I"],
  ["video", "视频生成", Video, "V"],
  ["text", "文本", Type, "T"],
  ["file", "导入素材", Import, "U"],
];
const editOptions = [
  ["rename", "重命名", PencilLine, "F2"],
  ["duplicate", "复制节点", Copy, "Ctrl+D"],
  ["remove", "删除节点", Trash2, "Del"],
];
export function BoardMenu({ menu, act, close }) {
  const ref = useRef(null);
  const [index, setIndex] = useState(0);
  const options = menu.edit
    ? editOptions
    : menu.source
      ? createOptions.slice(0, 2)
      : menu.target
        ? createOptions.filter(([k]) => k !== "video" || menu.video)
        : createOptions;
  const title = menu.edit
    ? "节点操作"
    : menu.source
      ? menu.sources
        ? `将 ${menu.sources.length} 个节点连接到`
        : "连接到新节点"
      : menu.target
        ? "添加上游节点"
        : "新建节点";
  useLayoutEffect(() => {
    const el = ref.current,
      board = el.parentElement;
    const place = () => {
      el.style.left = `${clamp(menu.x + 6, 8, board.clientWidth - el.offsetWidth - 8)}px`;
      el.style.top = `${clamp(menu.y + 6, 8, board.clientHeight - el.offsetHeight - 8)}px`;
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(board);
    el.focus({ preventScroll: true });
    return () => resize.disconnect();
  }, [menu]);
  useEffect(() => {
    const dismiss = (e) => {
      if (!ref.current?.contains(e.target)) close();
    };
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("wheel", dismiss, true);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("wheel", dismiss, true);
      window.removeEventListener("blur", close);
    };
  }, [close]);
  return (
    <div
      ref={ref}
      className="boardMenu nokey"
      role="menu"
      aria-label={title}
      tabIndex={-1}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (e.key === "Escape" || e.key === "Tab") return close();
        if (e.key === "ArrowDown" || e.key === "ArrowUp")
          return setIndex(
            (index + (e.key === "ArrowDown" ? 1 : -1) + options.length) %
              options.length,
          );
        const choice =
          e.key === "Enter"
            ? options[index]
            : options.find(
                (o) =>
                  o[3].toLowerCase() ===
                  (e.ctrlKey ? "ctrl+" : "") +
                    e.key.toLowerCase().replace("delete", "del"),
              );
        if (choice) act(choice[0]);
      }}
    >
      <small>{title}</small>
      {options.map(([key, label, Icon, shortcut], i) => (
        <Btn
          key={key}
          role="menuitem"
          icon={Icon}
          className={(i === index ? "highlight " : "") + key}
          onMouseEnter={() => setIndex(i)}
          onClick={() => act(key)}
        >
          {label}
          <i />
          <kbd>{shortcut}</kbd>
        </Btn>
      ))}
    </div>
  );
}

// A single handle for the entire selection. Draw the drag preview outside the zoomed viewport.
export function MultiLink({ ids, drop }) {
  const start = useRef(null),
    line = useRef(null);
  const cancel = () => {
    start.current = null;
    line.current?.removeAttribute("d");
  };
  return (
    <>
      <NodeToolbar nodeId={ids} position={Position.Right} isVisible offset={18}>
        <Btn
          className="multiLink nodrag nopan nokey"
          icon={Plus}
          title={"将 " + ids.length + " 个节点一起连接，拖到生成节点或空白处"}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            const box = e.currentTarget.getBoundingClientRect();
            start.current = {
              x: box.left + box.width / 2,
              y: box.top + box.height / 2,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            const rect = line.current.ownerSVGElement.getBoundingClientRect();
            const [d] = getBezierPath({
              sourceX: start.current.x - rect.left,
              sourceY: start.current.y - rect.top,
              targetX: e.clientX - rect.left,
              targetY: e.clientY - rect.top,
              sourcePosition: Position.Right,
              targetPosition: Position.Left,
            });
            line.current.setAttribute("d", d);
          }}
          onLostPointerCapture={cancel}
          onPointerUp={(e) => {
            if (!start.current) return;
            cancel();
            drop(e, ids);
          }}
          onClick={(e) => {
            if (e.detail === 0) drop(e, ids);
          }}
        >
          {ids.length}
        </Btn>
      </NodeToolbar>
      <svg className="pendingWire" aria-hidden="true">
        <path ref={line} />
      </svg>
    </>
  );
}

export function BoardKeys() {
  return (
    <Modal title="画布快捷键">
      <div className="boardKeys">
        {[
          ["新建节点菜单", "双击空白处 / N"],
          ["图片、视频、文本、导入", "I / V / T / U"],
          ["移动节点", "拖动标题或图片"],
          ["重命名", "双击标题 / F2"],
          ["引用已有节点", "在提示词中按 @"],
          ["连接多个参考节点", "框选后拖右侧 ＋"],
          ["复制副本、分组或解组", "Ctrl+D / Ctrl+G"],
          ["撤销、重做", "Ctrl+Z / Ctrl+Shift+Z"],
          ["平移画布", "空格 + 拖动"],
          ["切换选择与抓手", "M"],
          ["查找节点", "F / Ctrl+F"],
          ["缩放画布", "Ctrl + 滚轮或加减键"],
          ["总览与原视图切换", "Ctrl+J"],
          ["查看快捷键", "?"],
        ].map(([name, key]) => (
          <div className="row" key={name}>
            {name}
            <i />
            <kbd>{key}</kbd>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function BoardDock({ hand, toggle, history, find, overview, help }) {
  const { zoom } = useViewport(),
    f = useReactFlow();
  return (
    <Panel position="bottom-left" className="boardDock row">
      <Btn
        icon={MousePointer2}
        title="选择 · 拖动框选"
        aria-pressed={!hand}
        onClick={() => toggle(false)}
      />
      <Btn
        icon={Hand}
        title="抓手 · 按住空格临时平移"
        aria-pressed={!!hand}
        onClick={() => toggle(true)}
      />
      <span />
      <Btn
        icon={Undo2}
        title="撤销 Ctrl+Z"
        onClick={history.undo}
        disabled={!history.canUndo}
      />
      <Btn
        icon={Redo2}
        title="重做 Ctrl+Shift+Z"
        onClick={history.redo}
        disabled={!history.canRedo}
      />
      <span />
      <Btn
        icon={Minus}
        title="缩小"
        onClick={() => f.zoomOut({ duration: 140 })}
      />
      <Btn title="恢复 100%" onClick={() => f.zoomTo(1, { duration: 160 })}>
        {Math.round(zoom * 100)}%
      </Btn>
      <Btn
        icon={Plus}
        title="放大"
        onClick={() => f.zoomIn({ duration: 140 })}
      />
      <Btn title="总览与原视图切换 Ctrl+J" icon={Scan} onClick={overview} />
      <Btn title="查找节点 Ctrl+F" icon={Search} onClick={find} />
      <Btn title="画布快捷键 ?" icon={Keyboard} onClick={help} />
    </Panel>
  );
}

export function BoardSearch({ openNode, close }) {
  const { p } = useUI(),
    [q, set] = useState(""),
    [idx, pick] = useState(0);
  const matches = p.nodes.filter(
    (n) =>
      n.type === "studio" &&
      `${n.data.title}\n${n.data.prompt}`
        .toLowerCase()
        .includes(q.toLowerCase().trim()),
  );
  const ref = useRef();
  useLayoutEffect(() => {
    ref.current
      ?.querySelector(".highlight")
      ?.scrollIntoView({ block: "nearest" });
  }, [idx]);
  return (
    <div
      className="boardSearch"
      ref={ref}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") close();
        if (e.key === "Enter" && matches[idx]) openNode(matches[idx]);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          pick(
            clamp(
              idx + (e.key === "ArrowDown" ? 1 : -1),
              0,
              Math.max(0, matches.length - 1),
            ),
          );
        }
      }}
    >
      <div className="row">
        <Search size={16} />
        <input
          autoFocus
          placeholder="搜索节点名称或提示词"
          value={q}
          onChange={(e) => {
            set(e.target.value);
            pick(0);
          }}
        />
        <Btn icon={X} title="关闭搜索" onClick={close} />
      </div>
      <section>
        {matches.map((n, i) => (
          <Btn
            key={n.id}
            icon={kinds[n.data.kind]}
            className={i === idx ? "highlight" : ""}
            onClick={() => openNode(n)}
          >
            <span>
              {n.data.title}
              <small>{n.data.prompt}</small>
            </span>
            <i />
            <ArrowRight size={15} />
          </Btn>
        ))}
        {!matches.length && <small>没有匹配的节点</small>}
      </section>
    </div>
  );
}
export function ReferencePicker({ reference: { id, input }, toggle, dismiss }) {
  const { p, config } = useUI(),
    ref = useRef(),
    [q, query] = useState(""),
    [i, pick] = useState(0);
  const linked = new Set(
    p.edges.filter((e) => e.target === id).map((e) => e.source),
  );
  const allowMedia =
    config.provider === "huanling" &&
    p.nodes.find((n) => n.id === id)?.data.kind === "video";
  const list = p.nodes.filter((n) => {
    if (n.id === id || n.type !== "studio") return false;
    const d = n.data,
      file = p.assets[d.active];
    return (
      (linked.has(n.id) ||
        d.kind === "text" ||
        file?.kind === "image" ||
        (file && allowMedia)) &&
      `${d.title} ${d.prompt}`.toLowerCase().includes(q.trim().toLowerCase())
    );
  });
  useLayoutEffect(() => {
    const el = ref.current,
      board = el.parentElement;
    const place = () => {
      const box = board.getBoundingClientRect(),
        rect = input.getBoundingClientRect();
      el.style.left =
        clamp(rect.left - box.left, 8, box.width - el.offsetWidth - 8) + "px";
      const y =
        rect.bottom + 5 + el.offsetHeight > box.bottom
          ? rect.top - el.offsetHeight - 5
          : rect.bottom + 5;
      el.style.top =
        clamp(y - box.top, 8, box.height - el.offsetHeight - 8) + "px";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    observer.observe(board);
    return () => observer.disconnect();
  }, [input]);
  useEffect(() => {
    const outside = (e) => {
      if (!ref.current?.contains(e.target)) dismiss();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("wheel", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("wheel", outside, true);
    };
  }, [dismiss]);
  useLayoutEffect(() => {
    ref.current
      .querySelector(".highlight")
      ?.scrollIntoView({ block: "nearest" });
  }, [i]);
  return (
    <div
      className="boardSearch referencePicker"
      ref={ref}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") toggle();
        if (e.key === "Enter" && list[i]) toggle(list[i].id);
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          pick(
            clamp(
              i + (e.key === "ArrowUp" ? -1 : 1),
              0,
              Math.max(0, list.length - 1),
            ),
          );
        }
      }}
    >
      <div className="row">
        <Search size={15} />
        <input
          autoFocus
          placeholder="搜索可引用的画布节点"
          value={q}
          onChange={(e) => {
            query(e.target.value);
            pick(0);
          }}
        />
        <Btn title="关闭引用" icon={X} onClick={() => toggle()} />
      </div>
      <section>
        {list.map((n, j) => {
          const file = p.assets[n.data.active];
          const Icon = kinds[n.data.kind];
          return (
            <Btn
              key={n.id}
              className={j === i ? "highlight" : ""}
              onClick={() => toggle(n.id)}
            >
              {file?.kind === "image" ? (
                <img src={file.url} draggable={false} />
              ) : (
                <Icon size={20} />
              )}
              <span>
                {n.data.title}
                <small>{n.data.prompt}</small>
              </span>
              <i />
              <small>{linked.has(n.id) ? "移除引用" : "引用"}</small>
            </Btn>
          );
        })}
        {!list.length && (
          <small>
            {q ? "没有匹配的节点" : "请先在画布上添加图片或文本节点"}
          </small>
        )}
      </section>
    </div>
  );
}
