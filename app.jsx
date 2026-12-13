import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  FolderOpen,
  Settings,
  Workflow,
  Film,
  Plus,
  ChevronDown,
  Layers,
  ArrowUpFromLine,
  Activity,
  Check,
} from "lucide-react";
import { api, UI, useUI, project, starter, Btn, Modal, unique } from "./common";
import Board from "./board";
import Editor from "./editor";
import "./theme.css";

import SettingsPanel from "./settings";
import { isMJ } from "./profiles.cjs";
function App({ initial, settings }) {
  const [doc, setDoc] = useState(initial),
    [config, setConfig] = useState(settings),
    [modal, show] = useState(""),
    [jobs, setJobs] = useState([]),
    [msg, say] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, mark] = useState(true);
  const ref = useRef(doc),
    timer = useRef(),
    exportRef = useRef(),
    p = doc.projects.find((v) => v.id === doc.current);
  function toast(text) {
    say(String(text).replace(/^Error invoking remote method .*?: Error: /, ""));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => say(""), 5200);
  }
  function patch(input, id = p.id) {
    setDoc((d) => ({
      ...d,
      projects: d.projects.map((v) =>
        v.id !== id
          ? v
          : { ...v, ...(typeof input === "function" ? input(v) : input) },
      ),
    }));
  }
  function close() {
    show("");
  }
  useEffect(() => {
    ref.current = doc;
    mark(false);
    const t = setTimeout(
      () =>
        api.save(doc).then(() => {
          if (ref.current === doc) mark(true);
        }),
      250,
    );
    return () => clearTimeout(t);
  }, [doc]);
  useEffect(() => {
    const flush = () => api.flush(ref.current),
      error = (e) => {
        toast(e.reason?.message || e.message);
        e.preventDefault();
      },
      esc = (e) => {
        if (e.key === "Escape") close();
      };
    window.addEventListener("beforeunload", flush);
    window.addEventListener("unhandledrejection", error);
    window.addEventListener("keydown", esc);
    async function sync() {
      const tasks = await api.jobs();
      setJobs((prev) =>
        JSON.stringify(prev) === JSON.stringify(tasks) ? prev : tasks,
      );
      for (const j of tasks.toReversed()) {
        const pr = ref.current.projects.find((v) => v.id === j.project);
        if (!pr) continue;
        const added = j.assets.filter((a) => !pr.assets[a.id]);
        if (!added.length) continue;
        const ids = added.map((a) => a.id);
        patch(
          (v) => ({
            assets: {
              ...v.assets,
              ...Object.fromEntries(added.map((a) => [a.id, a])),
            },
            nodes: v.nodes.map((n) =>
              n.id !== j.node
                ? n
                : {
                    ...n,
                    data: {
                      ...n.data,
                      active: j.assets.some((a) =>
                        n.data.versions.includes(a.id),
                      )
                        ? n.data.active
                        : ids[0],
                      versions: unique([...n.data.versions, ...ids]),
                    },
                  },
            ),
          }),
          j.project,
        );
        toast(
          `${j.title} · 已保存 ${j.assets.length} 个版本${j.warning ? "，请查看任务提示" : ""}`,
        );
      }
    }
    sync();
    const t = setInterval(sync, 1700);
    return () => {
      clearInterval(t);
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("unhandledrejection", error);
      window.removeEventListener("keydown", esc);
    };
  }, []);
  const switchProject = (v) => {
    setDoc((d) => ({
      ...d,
      current: v.id,
      projects: d.projects.some((a) => a.id === v.id)
        ? d.projects
        : [...d.projects, v],
    }));
    close();
  };
  const tasks = React.useMemo(
      () => jobs.filter((j) => j.project === p.id),
      [jobs, p.id],
    ),
    count = tasks.filter((j) => j.status === "running").length;
  return (
    <UI.Provider
      value={{
        p,
        patch,
        config,
        setConfig,
        show,
        close,
        toast,
        modal,
        jobs: tasks,
        busy,
        setBusy,
        exportRef,
      }}
    >
      <header>
        <div className="brand">
          <Layers size={23} />
          帧屿
        </div>
        <Btn className="project" onClick={() => show("projects")}>
          <span>{p.name}</span>
          <ChevronDown size={14} />
        </Btn>
        <small>
          {saved ? (
            <>
              <Check size={13} />
              已保存
            </>
          ) : (
            "保存中"
          )}
        </small>
        <nav>
          {["AI 创作画布", "视频剪辑"].map((s, i) => (
            <Btn
              key={s}
              icon={i ? Film : Workflow}
              className={p.tab === i ? "current" : ""}
              onClick={() => {
                close();
                const next = {
                  ...doc,
                  projects: doc.projects.map((v) =>
                    v === p ? { ...v, tab: i } : v,
                  ),
                };
                api.flush(next);
                setDoc(next);
              }}
            >
              {s}
            </Btn>
          ))}
        </nav>
        <i />
        <Btn icon={Activity} onClick={() => show("tasks")}>
          任务{count ? " · " + count : ""}
        </Btn>
        <Btn title="设置" icon={Settings} onClick={() => show("settings")} />
        {p.tab === 1 && (
          <Btn
            className="primary"
            icon={ArrowUpFromLine}
            disabled={busy}
            onClick={() => exportRef.current()}
          >
            {typeof busy === "string"
              ? `导出 ${busy}`
              : busy
                ? "导出中…"
                : "导出"}
          </Btn>
        )}
      </header>
      <main key={p.id}>{p.tab === 0 ? <Board /> : <Editor />}</main>
      {modal === "settings" && <SettingsPanel />}
      {modal === "projects" && (
        <Modal title="本地项目">
          <div className="fields">
            <label>
              当前项目
              <input
                value={p.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            {doc.projects.map((v) => (
              <Btn
                key={v.id}
                icon={v === p ? Check : FolderOpen}
                onClick={() => switchProject(v)}
              >
                {v.name || "未命名项目"}
              </Btn>
            ))}
            <Btn
              className="primary"
              icon={Plus}
              onClick={() =>
                switchProject(project("未命名项目 " + doc.projects.length))
              }
            >
              新建项目
            </Btn>
          </div>
        </Modal>
      )}
      {modal === "tasks" && (
        <Modal title="生成任务">
          {!tasks.length && <p>暂无生成任务</p>}
          {tasks.map((j) => (
            <section className="task" key={j.id}>
              <strong>
                {j.title} · {j.model}
              </strong>
              <p>{j.prompt}</p>
              <small>
                {j.error ||
                  (j.status === "done"
                    ? `已完成 · ${j.assets.length} 个版本`
                    : j.phase || "生成中")}{" "}
                · {new Date(j.created).toLocaleString()}
              </small>
              {j.warning && <p>{j.warning}</p>}
              {j.submitted && (j.kind === "video" || isMJ(j.model)) && (
                <small>提交编号 {j.id}</small>
              )}
              {j.remote && <small>任务号 {j.remote}</small>}
              {j.expiresAt && j.status !== "done" && (
                <small>
                  任务有效期至 {new Date(j.expiresAt * 1000).toLocaleString()}
                </small>
              )}
              {j.canResume && (
                <Btn className="mint" onClick={() => api.resume(j.id)}>
                  {j.kind === "image" && !j.remote
                    ? "按原编号恢复 MJ"
                    : "继续查询"}
                </Btn>
              )}
              {j.error && j.submitted && !j.canResume && (
                <small>请先核对原任务和用量，避免重复提交。</small>
              )}
            </section>
          ))}
        </Modal>
      )}
      {msg && (
        <div className="toast" onClick={() => say("")}>
          {msg}
        </div>
      )}
    </UI.Provider>
  );
}
async function start() {
  const { doc, config } = await api.open();
  const initial = doc || (await starter());
  createRoot(document.getElementById("root")).render(
    <App initial={initial} settings={config} />,
  );
}
start().catch((e) => (document.body.textContent = "启动失败：" + e.message));
