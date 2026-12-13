import React, { useState } from "react";
import { FolderOpen, RefreshCcw, Image, Clapperboard } from "lucide-react";
import { api, Btn, Modal, useUI } from "./common";
import { custom, preset, imageProtocolError } from "./profiles.cjs";

const errorText = (e) =>
  String(e.message || e).replace(
    /^Error invoking remote method .*?: Error: /,
    "",
  );
export default function SettingsPanel() {
  const { config, setConfig, toast, close } = useUI();
  const [cfg, set] = useState(config),
    [busy, wait] = useState(false),
    [errors, report] = useState({}),
    [manual, edit] = useState({});
  const hl = cfg.provider === "huanling";
  function change(key, value) {
    const next = { ...cfg, [key]: value };
    if (
      key === "imageProtocol" &&
      (cfg.imageProtocol === "gemini") !== (value === "gemini")
    ) {
      next.catalog = { ...cfg.catalog, image: undefined };
      next.image = "";
      report({ ...errors, image: "" });
      edit({ ...manual, image: false });
    }
    if (["base", "videoBase", "key", "videoKey"].includes(key)) {
      const kind = key === "key" || key === "base" ? "image" : "video";
      next.catalog = { ...next.catalog, [kind]: undefined };
      report({ ...errors, [kind]: "" });
    }
    set(next);
  }
  const field = (key, label, password = false, placeholder = "") => {
    const host = key === "key" ? "base" : "videoBase";
    const saved =
      cfg[key === "key" ? "hasKey" : "hasVideoKey"] &&
      config[host] === cfg[host];
    return (
      <label>
        {label}
        <input
          type={password ? "password" : "text"}
          autoComplete="off"
          value={cfg[key] || ""}
          placeholder={password && saved ? "已加密保存，留空保留" : placeholder}
          onChange={(e) => change(key, e.target.value)}
        />
      </label>
    );
  };
  const section = (kind) => {
    const video = kind === "video",
      list = cfg.catalog?.[kind],
      id = cfg[kind];
    const missing = list?.length && !list.some((m) => m.id === id);
    const title = video ? "视频" : "生图",
      Icon = video ? Clapperboard : Image;
    return (
      <section className="modelGroup">
        <div className="row">
          <Icon size={16} />
          <strong>{title}分组</strong>
          <i />
          <small>
            {list
              ? `${list.length} 个模型`
              : hl
                ? video
                  ? "编号提交与续查"
                  : "文生图与参考图"
                : "自定义接口"}
          </small>
        </div>
        {!hl &&
          field(
            video ? "videoBase" : "base",
            video ? "视频根地址" : "主根地址",
            false,
            video ? "留空使用主渠道" : "HTTPS 地址，含版本路径",
          )}
        {field(
          video ? "videoKey" : "key",
          title + " API Key",
          true,
          hl
            ? `粘贴${title}分组的密钥`
            : video
              ? "独立视频渠道使用"
              : "主渠道密钥",
        )}
        {hl && !video && (
          <label>
            生图协议
            <select
              value={cfg.imageProtocol}
              onChange={(e) => change("imageProtocol", e.target.value)}
            >
              <option value="standard">通用生图（含 MJ）</option>
              <option value="async">GPT / Grok 异步</option>
              <option value="gemini">Gemini 原生异步</option>
            </select>
          </label>
        )}
        {list?.length && !manual[kind] ? (
          <label>
            {title}模型
            <select
              value={id}
              onChange={(e) =>
                e.target.value === "__edit"
                  ? edit({ ...manual, [kind]: true })
                  : change(kind, e.target.value)
              }
            >
              {missing ? (
                <option value={id}>{id || "请选择模型"}（未在目录中）</option>
              ) : null}
              {list.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
              <option value="__edit">手动输入模型 ID…</option>
            </select>
          </label>
        ) : (
          field(kind, title + "模型", false, "模型 ID")
        )}
        {errors[kind] ? (
          <p role="alert">{errors[kind]}</p>
        ) : !video && imageProtocolError(cfg) ? (
          <p role="alert">{imageProtocolError(cfg)}</p>
        ) : list?.length === 0 ? (
          <p role="alert">此分组暂无可用模型，请检查分组权限。</p>
        ) : missing && !manual[kind] ? (
          <p role="alert">预填型号不在此分组，请从目录选择后保存。</p>
        ) : !video && hl && cfg.imageProtocol !== "standard" ? (
          <small>收到任务号后，重启可在「任务」中用原密钥继续查询。</small>
        ) : null}
      </section>
    );
  };
  async function save(fetchModels = false, clear = false) {
    if (
      !clear &&
      cfg.provider !== config.provider &&
      (config.hasKey || config.hasVideoKey) &&
      !confirm("切换渠道将清除旧渠道的密钥，是否继续？")
    )
      return;
    wait(true);
    report({});
    try {
      const c = await api.settings({ ...cfg, clear });
      setConfig(c);
      set(c);
      if (!fetchModels) {
        toast(clear ? "已清除密钥" : "设置已保存");
        if (!clear) close();
        return;
      }
      const kinds = [];
      if (c.hasKey) kinds.push("image");
      if (c.videoBase ? c.hasVideoKey : c.hasKey) kinds.push("video");
      if (!kinds.length) return toast("请先填写需要使用的分组密钥");
      const catalog = { ...c.catalog },
        problems = {};
      await Promise.all(
        kinds.map(async (kind) => {
          try {
            catalog[kind] = await api.models(kind);
          } catch (e) {
            problems[kind] = errorText(e);
          }
        }),
      );
      const updated = { ...c, catalog };
      setConfig(updated);
      set(updated);
      report(problems);
      edit({});
      toast(
        Object.keys(problems).length
          ? "设置已保存，请检查分组提示"
          : "已获取模型目录，选择型号后点保存设置",
      );
    } catch (e) {
      report({ general: errorText(e) });
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title="模型与存储">
      <fieldset disabled={busy} className="modelSettings">
        <label>
          接口方案
          <select
            value={cfg.provider}
            onChange={(e) => {
              const target = e.target.value;
              set(
                target === config.provider
                  ? config
                  : target === "huanling"
                    ? preset
                    : custom,
              );
              report({});
              edit({});
            }}
          >
            <option value="huanling">幻灵 AI · 通用协议</option>
            <option value="custom">自定义兼容接口</option>
          </select>
        </label>
        {hl && <small className="endpoint">{preset.base}</small>}
        {section("image")}
        {section("video")}
        {!hl && (
          <section className="modelGroup">
            <label>
              视频协议
              <select
                value={cfg.format}
                onChange={(e) => change("format", e.target.value)}
              >
                <option value="form">Videos · 单首帧</option>
                <option value="json">JSON · 首尾帧</option>
              </select>
            </label>
            {field("submit", "提交路径")}
            {field("query", "查询路径")}
          </section>
        )}
        <div className="row discover">
          <small>只获取已填分组的目录，不提交生成任务。</small>
          <i />
          <Btn icon={RefreshCcw} onClick={() => save(true)}>
            {busy ? "正在保存…" : "保存并获取模型"}
          </Btn>
        </div>
        <details>
          <summary>AI 助手（可选）</summary>
          {field("chat", "助手模型", false, "支持对话的模型 ID")}
          <small>
            助手使用{hl ? "生图分组" : "主渠道"}的密钥，需要另有对话权限。
          </small>
        </details>
        {errors.general && <p role="alert">{errors.general}</p>}
        <div className="row settingsActions">
          <Btn icon={FolderOpen} onClick={() => api.locate()}>
            素材目录
          </Btn>
          <i />
          <Btn
            disabled={!config.hasKey && !config.hasVideoKey}
            onClick={() => confirm("清空已保存的密钥？") && save(false, true)}
          >
            清除密钥
          </Btn>
          <Btn className="primary" onClick={() => save()}>
            保存设置
          </Btn>
        </div>
      </fieldset>
    </Modal>
  );
}
