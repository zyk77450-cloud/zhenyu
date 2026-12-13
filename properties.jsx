import React, { useState } from "react";
import {
  Timer,
  Diamond,
  ChevronLeft,
  ChevronRight,
  SquareFunction,
  Power,
  Trash2,
  Check,
  ChevronDown,
} from "lucide-react";
import { Btn, clamp } from "./common";
import { PathChannel } from "./pen";
import {
  fields,
  fieldList,
  transformFields,
  extraGroups,
  filters,
  turbulent,
  channels,
  writeChannels,
  keysOf,
  computed,
  raw,
  limit,
  changePose,
} from "./motion.cjs";

function Expression({ c, k, save, error }) {
  const source = c.expressions[k],
    off = c.disabledExpressions?.[k];
  const [text, set] = useState(source);
  function commit(s) {
    save({ expressions: { ...c.expressions, [k]: s.trim() || undefined } });
  }
  return (
    <div className="exprRow">
      <div className="row">
        <Btn
          title={off ? "启用表达式" : "停用表达式"}
          icon={Power}
          className={off ? "" : "activeProp"}
          onClick={() =>
            save({
              disabledExpressions: { ...c.disabledExpressions, [k]: !off },
            })
          }
        />
        <input
          aria-label={"表达式 · " + fields[k][0]}
          maxLength={512}
          spellCheck={false}
          value={text}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit(text);
            if (e.key === "Escape") set(source);
          }}
        />
        <select
          title="表达式预设"
          value=""
          onChange={(e) => {
            set(e.target.value);
            commit(e.target.value);
          }}
        >
          <option value="" disabled>
            预设
          </option>
          {[
            "time * 90",
            "value + Math.sin(time * 3) * 10",
            "wiggle(3, 8)",
            'loopOut("cycle")',
            'loopOut("pingpong")',
            "ease(time, 0, 2, 0, 100)",
            "thisComp.layer(1).rotation",
            "let a = 8; value + a * Math.cos(time * 2)",
            "numKeys > 0 ? key(1).value : value",
            "valueAtTime(time - framesToTime(6))",
          ].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <Btn title="应用表达式" icon={Check} onClick={() => commit(text)} />
        <Btn title="移除表达式" icon={Trash2} onClick={() => commit("")} />
      </div>
      {error && (
        <div className="exprError" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
function Channel({
  c,
  k,
  clips,
  prop,
  focus,
  time,
  zoom,
  save,
  seek,
  loc,
  retime,
}) {
  const [label, , , , unit] = fields[k],
    keys = keysOf(c, k),
    t = clamp(time - c.start, 0, c.len);
  const hit = keys.find((a) => Math.abs(a.t - t) < 1 / 60),
    prev = keys.findLast((a) => a.t < t - 1 / 60),
    next = keys.find((a) => a.t > t + 1 / 60);
  const expr = c.expressions?.[k],
    base = raw(c, k, time);
  let v = base,
    error;
  try {
    v = computed(c, k, time, clips);
  } catch (e) {
    error = e.message;
  }
  const toggle = () => save(changePose(c, time, {}, true, k));
  const [collapsed, collapse] = useState(false);
  const expression = () => {
    if (expr) return collapse(!collapsed);
    collapse(false);
    save({
      expressions: { ...c.expressions, [k]: "value" },
      disabledExpressions: { ...c.disabledExpressions, [k]: false },
    });
  };
  function clock(e) {
    if (e.altKey) return expression();
    if (!keys.length) return toggle();
    save({ ...writeChannels({ ...channels(c), [k]: [] }), [k]: base });
  }
  return (
    <div
      data-prop={k}
      className={"channel" + (prop === k ? " currentProp" : "")}
      onPointerDown={() => focus(k)}
    >
      <div className="track">
        <div className="trackName">
          <Btn
            icon={Timer}
            className={keys.length ? "activeProp" : ""}
            title={"动画 · " + label + " (Alt 点击表达式)"}
            onClick={clock}
          />
          <button className="propName" title={k} onClick={() => focus(k)}>
            {label}
          </button>
          <Btn
            icon={SquareFunction}
            title={"表达式 · " + label}
            aria-label={"切换表达式 · " + label}
            className={expr ? "activeProp" : ""}
            onClick={expression}
          />
          <input
            aria-label={"数值 · " + label}
            title={expr ? "表达式结果" : label}
            type="number"
            key={`${v}-${time}`}
            defaultValue={+v.toFixed(3)}
            readOnly={!!expr && !c.disabledExpressions?.[k]}
            step="any"
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onBlur={(e) => {
              const num = e.target.valueAsNumber;
              if (Number.isFinite(num) && num !== +v.toFixed(3))
                save(changePose(c, time, { [k]: limit(k, num) }));
              else e.target.value = +v.toFixed(3);
            }}
          />
          <small>{unit}</small>
          <Btn
            icon={ChevronLeft}
            title={"上一个 · " + label}
            disabled={!prev}
            onClick={() => seek(c.start + prev.t)}
          />
          <Btn
            icon={Diamond}
            title={(hit ? "删除帧 · " : "加帧 · ") + label}
            className={hit ? "keyOn" : ""}
            onClick={toggle}
          />
          <Btn
            icon={ChevronRight}
            title={"下一个 · " + label}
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
          {keys
            .filter((a) => a.t >= 0 && a.t <= c.len)
            .map((a) => (
              <button
                key={a.t}
                className={"marker" + (hit === a ? " onFrame" : "")}
                style={{ left: Math.max(7, (c.start + a.t) * zoom) }}
                title={`${label} · ${(c.start + a.t).toFixed(3)} s · ${+a.value.toFixed(2)}${unit}`}
                onPointerDown={(e) => {
                  focus(k);
                  retime(e, c, a, k);
                }}
                onClick={(e) => {
                  if (!e.detail) seek(c.start + a.t);
                }}
              >
                <Diamond size={12} />
              </button>
            ))}
        </div>
      </div>
      {expr && !collapsed && (
        <Expression key={expr} {...{ c, k, save, error }} />
      )}
    </div>
  );
}
export function Properties({ mode, ...props }) {
  const { c } = props;
  const [fold, set] = useState({});
  const groups =
    mode === "all"
      ? [
          [c.camera ? "摄像机选项" : "变换", transformFields(c)],
          ...extraGroups(c),
          ["湍流置换", c.turbulent ? turbulent : []],
          ["效果", c.track >= 0 && c.track < 3 ? filters : []],
        ]
      : [
          [
            null,
            fieldList(c).filter((k) =>
              mode === "animated"
                ? keysOf(c, k).length || c.expressions?.[k]
                : mode.includes(k),
            ),
          ],
        ];
  return (
    <>
      {c.mask?.kind === "path" &&
        (mode === "all" ||
          (mode === "animated" && keysOf(c, "path").length) ||
          mode.includes("feather")) && <PathChannel {...props} />}
      {groups.map(([name, keys]) => {
        if (!keys.length) return null;
        const closed = fold[name] ?? name === "效果";
        return (
          <React.Fragment key={name ?? "subset"}>
            {name && (
              <div className="track propGroup">
                <div className="trackName">
                  <Btn
                    icon={closed ? ChevronRight : ChevronDown}
                    onClick={() => set({ ...fold, [name]: !closed })}
                  >
                    {name}
                  </Btn>
                </div>
                <div className="lane" />
              </div>
            )}
            {!closed && keys.map((k) => <Channel key={k} k={k} {...props} />)}
          </React.Fragment>
        );
      })}
    </>
  );
}
