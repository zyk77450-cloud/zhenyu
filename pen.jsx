import React, { useState, useRef } from "react";
import {
  PenTool,
  Check,
  Undo2,
  X,
  Timer,
  Diamond,
  ChevronRight,
  ChevronLeft,
} from "lucide-react";
import { Btn, clamp } from "./common";
import { pathD, pathAt, setPath } from "./masks.cjs";
import { keysOf, world } from "./motion.cjs";

export function Pen({ c, time, clips, save, close, fresh }) {
  const [points, set] = useState(() => (fresh ? [] : pathAt(c, time))),
    [history, remember] = useState([]);
  const drag = useRef(),
    m = world(clips, c, time),
    g = useRef();
  const fixed = keysOf(c, "path").length > 0;
  function pos(e) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      g.current.getScreenCTM().inverse(),
    );
    return [clamp(p.x, -4000, 6000), clamp(p.y, -4000, 6000)];
  }
  function finish() {
    if (points.length >= 3) {
      save(setPath(c, time, points));
      close();
    }
  }
  function start(e, i, sign = 0) {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0) return;
    if (i === undefined && (fixed || points.length >= 128)) return;
    remember((h) => [...h.slice(-63), points]);
    if (e.altKey && i !== undefined && !fixed && !sign) {
      set(points.filter((_, j) => j !== i));
      return;
    }
    const add = i === undefined;
    if (add) {
      i = points.length;
      set([...points, [...pos(e), 0, 0]]);
    }
    drag.current = { i, handle: add || e.shiftKey ? 1 : sign };
    g.current.ownerSVGElement.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag.current || !(e.buttons & 1)) return;
    const { i, handle } = drag.current,
      [x, y] = pos(e);
    set((list) =>
      list.map(([u, v, a, b], j) =>
        j !== i
          ? [u, v, a, b]
          : handle
            ? [u, v, handle * (x - u), handle * (y - v)]
            : [x, y, a, b],
      ),
    );
  }
  const scale = Math.max(0.2, m.scale / 100);
  return (
    <>
      <svg
        className="penOverlay"
        viewBox="0 0 1920 1080"
        onPointerDown={(e) => start(e)}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <g
          ref={g}
          transform={`translate(${960 + m.x * 19.2} ${540 + m.y * 10.8}) rotate(${m.rotation}) scale(${m.scale / 100}) translate(-960 -540)`}
        >
          <path
            d={pathD(points, points.length >= 3)}
            stroke="#daffa3"
            strokeWidth={3 / scale}
            fill="#d4fda90c"
            pointerEvents="none"
          />
          {points.map(([x, y, a, b], i) => (
            <g key={i}>
              {!!(a || b) && (
                <>
                  <line
                    x1={x - a}
                    x2={x + a}
                    y1={y - b}
                    y2={y + b}
                    stroke="#f5e8b8"
                    strokeWidth={2 / scale}
                  />
                  {[-1, 1].map((s) => (
                    <circle
                      key={s}
                      cx={x + s * a}
                      cy={y + s * b}
                      r={10 / scale}
                      fill="#ffa977"
                      onPointerDown={(e) => start(e, i, s)}
                    />
                  ))}
                </>
              )}
              <circle
                className="vertex"
                cx={x}
                cy={y}
                r={13 / scale}
                stroke="#142115"
                strokeWidth={3 / scale}
                fill={i ? "#edffd4" : "#ffbb78"}
                onPointerDown={(e) => start(e, i)}
              />
            </g>
          ))}
        </g>
      </svg>
      <div className="penTools row">
        <PenTool size={15} />
        {points.length}
        <Btn
          icon={Undo2}
          title="撤回路径编辑"
          disabled={!history.length}
          onClick={() => {
            set(history.at(-1));
            remember(history.slice(0, -1));
          }}
        />
        <Btn title="取消钢笔" icon={X} onClick={close} />
        <Btn
          className="mint"
          title="闭合并应用路径"
          disabled={points.length < 3}
          icon={Check}
          onClick={finish}
        />
      </div>
    </>
  );
}
export function PathChannel({ c, time, save, zoom, seek, loc, retime }) {
  const frames = keysOf(c, "path"),
    t = clamp(time - c.start, 0, c.len),
    hit = frames.find((a) => Math.abs(a.t - t) < 1 / 60),
    prev = frames.findLast((a) => a.t < t - 1 / 60),
    next = frames.find((a) => a.t > t + 1 / 60);
  const toggle = () => save(setPath(c, time, pathAt(c, time), true));
  return (
    <div className="channel" data-prop="path">
      <div className="track">
        <div className="trackName">
          <Btn
            icon={Timer}
            title="动画 · 蒙版路径"
            className={frames.length ? "activeProp" : ""}
            onClick={
              frames.length
                ? () => save(setPath(c, time, pathAt(c, time), false, true))
                : toggle
            }
          />
          <span>蒙版路径</span>
          <i />
          <small>{pathAt(c, time).length} 点</small>
          <Btn
            icon={ChevronLeft}
            title="上一个路径帧"
            disabled={!prev}
            onClick={() => seek(c.start + prev.t)}
          />
          <Btn
            icon={Diamond}
            title="切换路径帧"
            className={hit ? "keyOn" : ""}
            onClick={toggle}
          />
          <Btn
            icon={ChevronRight}
            title="下一个路径帧"
            disabled={!next}
            onClick={() => seek(c.start + next.t)}
          />
        </div>
        <div
          className="lane"
          onClick={(e) => {
            if (e.target === e.currentTarget) seek(loc(e));
          }}
        >
          {frames
            .filter((a) => a.t >= 0 && a.t <= c.len)
            .map((a) => (
              <button
                key={a.t}
                className={"marker" + (hit === a ? " onFrame" : "")}
                style={{ left: Math.max(7, (c.start + a.t) * zoom) }}
                title={`路径 · ${a.t.toFixed(2)}s`}
                onPointerDown={(e) => retime(e, c, a, "path")}
              >
                <Diamond size={12} />
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
