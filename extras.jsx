import React, { useRef } from "react";
import { PenTool, FileBox, Eclipse, Cloud, ScanLine } from "lucide-react";
import { Btn, useUI } from "./common";
import { extraGroups, fields, ordered } from "./motion.cjs";
import { canSample } from "./masks.cjs";
import { validateOBJ } from "./scene3d";

export function ModelImport({ addModel }) {
  const input = useRef(),
    { toast } = useUI(),
    latest = useRef();
  latest.current = addModel;
  async function load(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024 || !/\.obj$/i.test(file.name))
        throw Error("请选择 2 MiB 以内的 OBJ 模型");
      const obj = await file.text();
      validateOBJ(obj);
      if (input.current)
        latest.current({
          name: file.name,
          model: "obj",
          obj,
          spatial: true,
          color: "#daf1cf",
        });
    } catch (err) {
      toast(err.message);
    }
  }
  return (
    <>
      <input hidden ref={input} type="file" accept=".obj" onChange={load} />
      <Btn
        icon={FileBox}
        title="导入 OBJ 模型"
        onClick={() => input.current.click()}
      >
        OBJ
      </Btn>
    </>
  );
}
export function Extras({
  c,
  clips,
  title,
  update,
  focus,
  numeric,
  reveal,
  drawPath,
}) {
  const visual = c.track >= 0 && !c.grade;
  const options = visual
    ? ordered(clips)
        .reverse()
        .filter((v) => canSample(clips, c, v.id))
    : [];
  function source(k, name) {
    return (
      <label>
        {name}
        <select
          title={name + "来源"}
          value={c[k] || ""}
          onChange={(e) => {
            update({ [k]: e.target.value });
            if (k === "mapId" && e.target.value) {
              focus("mapX");
              reveal(["mapX", "mapY"]);
            }
          }}
        >
          <option value="">无</option>
          {options.map((v) => (
            <option key={v.id} value={v.id}>
              {title(v)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  function toggle(k, Icon, name, prop) {
    return (
      <Btn
        title={name}
        className={c[k] ? "mint" : ""}
        icon={Icon}
        onClick={() => {
          update({ [k]: !c[k] });
          if (!c[k]) {
            focus(prop);
            reveal(
              extraGroups({ ...c, [k]: true }).find(([, list]) =>
                list.includes(prop),
              )[1],
            );
          } else reveal("all");
        }}
      >
        {name}
      </Btn>
    );
  }
  return (
    <>
      {c.model && (
        <label>
          几何体
          <select
            title="几何体"
            value={c.model}
            onChange={(e) => update({ model: e.target.value })}
          >
            {c.obj && <option value="obj">OBJ</option>}
            <option value="knot">环结</option>
            <option value="box">立方体</option>
            <option value="sphere">球体</option>
            <option value="ring">圆环</option>
          </select>
        </label>
      )}
      {(c.model || c.lamp || c.particles) && (
        <label>
          {c.lamp ? "灯光颜色" : c.model ? "材质颜色" : "粒子颜色"}
          <input
            type="color"
            value={c.color}
            onChange={(e) => update({ color: e.target.value })}
          />
        </label>
      )}
      {c.lamp && (
        <label>
          投射阴影
          <input
            type="checkbox"
            checked={!!c.shadow}
            onChange={(e) => update({ shadow: e.target.checked })}
          />
        </label>
      )}
      {c.mask && (
        <div className="row effectButtons">
          {c.mask.kind === "path" && (
            <Btn
              icon={PenTool}
              title="编辑路径"
              disabled={c.spatial}
              onClick={drawPath}
            >
              编辑路径
            </Btn>
          )}
          <Btn
            icon={Eclipse}
            className={c.mask.inverted ? "mint" : ""}
            title="反向蒙版"
            onClick={() =>
              update({ mask: { ...c.mask, inverted: !c.mask.inverted } })
            }
          >
            反向蒙版
          </Btn>
        </div>
      )}
      {extraGroups(c).map(([group, keys]) => (
        <div className="extraGroup" key={group}>
          <button
            title={"展开参数 · " + group}
            onClick={() => {
              focus(keys[0]);
              reveal(keys);
            }}
          >
            {group}
          </button>
          <div className="numericGrid">
            {keys.map((k) => (
              <React.Fragment key={k}>
                {numeric(k, fields[k][0], fields[k][2], fields[k][3])}
              </React.Fragment>
            ))}
          </div>
        </div>
      ))}
      {visual && (
        <details className="fxDetails sources" open={!!(c.matteId || c.mapId)}>
          <summary>轨道遮罩与置换图</summary>
          {source("matteId", "轨道遮罩")}
          {c.matteId && (
            <label>
              遮罩模式
              <select
                title="遮罩模式"
                value={c.matteMode || "alpha"}
                onChange={(e) => update({ matteMode: e.target.value })}
              >
                <option value="alpha">Alpha</option>
                <option value="alphaInv">Alpha 反向</option>
                <option value="luma">亮度</option>
                <option value="lumaInv">亮度反向</option>
              </select>
            </label>
          )}
          {source("mapId", "置换图")}
        </details>
      )}
      {(visual || c.grade) && (
        <div className="row effectButtons">
          {toggle("fractal", Cloud, "分形杂色", "noiseSize")}
          {toggle("sheen", ScanLine, "扫光", "sweep")}
        </div>
      )}
    </>
  );
}
