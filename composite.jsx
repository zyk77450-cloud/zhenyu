import React, { useRef, useLayoutEffect } from "react";
import { api } from "./common";
import { audioTimeline } from "./groups.cjs";
import { stack } from "./motion.cjs";
import { painter, surface } from "./optics";

export function Preview({ clips, time, assets }) {
  const canvas = useRef(null),
    pool = useRef([]);
  const memo = React.useMemo(() => new Map(), [clips, assets]);
  useLayoutEffect(() => {
    const root = canvas.current.parentElement;
    function draw() {
      const frame = Math.floor(time * 30 + 1e-6),
        when = frame / 30;
      const el = canvas.current;
      if (memo.has(frame)) {
        const cached = memo.get(frame);
        memo.delete(frame);
        memo.set(frame, cached);
        el.getContext("2d").drawImage(cached, 0, 0);
        el.dataset.cache = "hit";
        return;
      }
      el.dataset.cache = "miss";
      let ready = true;
      let index = 0;
      function visit(layers, at, container) {
        const i = index++;
        const paint = (pool.current[i] ??= painter(
          i === 0
            ? canvas.current.getContext("2d", {
                alpha: false,
                willReadFrequently: true,
              })
            : surface(true, 960),
          i > 0,
        ));
        const active = stack(layers).filter(
          (c) => !c.hidden && at >= c.start && at < c.start + c.len,
        );
        return paint(layers, active, at, (c) => {
          const el = container.querySelector(
            `:scope > [data-media="${CSS.escape(c.id)}"]`,
          );
          if (!el) {
            ready = false;
            return null;
          }
          if (c.group) return visit(c.group, at - c.start, el);
          if (el.tagName === "VIDEO" ? el.readyState < 2 : !el.naturalWidth) {
            ready = false;
            return null;
          }
          if (
            el.tagName === "VIDEO" &&
            (el.seeking ||
              !el.paused ||
              Math.abs(el.currentTime - (c.offset + (at - c.start) * c.speed)) >
                0.001)
          )
            ready = false;
          return el;
        });
      }
      visit(clips, when, root);
      pool.current.length = index;
      // Recycle at most 30 half-resolution frames (about 60 MiB of pixels).
      if (ready) {
        const oldest = memo.size >= 30 ? memo.keys().next().value : null;
        const copy =
          oldest === null ? surface(false, 960).canvas : memo.get(oldest);
        memo.delete(oldest);
        copy.getContext("2d").drawImage(el, 0, 0);
        memo.set(frame, copy);
      }
    }
    draw();
    const events = ["load", "seeked", "loadeddata"];
    events.forEach((e) => root.addEventListener(e, draw, true));
    return () => events.forEach((e) => root.removeEventListener(e, draw, true));
  }, [clips, time, memo]);
  return (
    <canvas className="compositeView" ref={canvas} width="960" height="540" />
  );
}
function waitFor(el, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(fail, 20000);
    function cleanup() {
      clearTimeout(timer);
      el.removeEventListener(event, done);
      el.removeEventListener("error", fail);
    }
    function done() {
      cleanup();
      resolve();
    }
    function fail() {
      cleanup();
      reject(Error("视频解码失败，请先转为 H.264 MP4"));
    }
    el.addEventListener(event, done);
    el.addEventListener("error", fail);
  });
}
async function source(c, a, label) {
  if (c.track === 2) return label(c);
  if (a.kind === "image") {
    const im = new Image();
    im.src = a.url;
    await im.decode();
    return im;
  }
  const el = document.createElement("video");
  el.muted = true;
  el.preload = "auto";
  const ready = waitFor(el, "loadeddata");
  el.src = a.url;
  await ready;
  return el;
}
function scene(clips, assets, label, ctx, transparent = false) {
  const cache = new Map(),
    layers = stack(clips.filter((c) => !c.hidden));
  const paint = painter(ctx, transparent);
  let active = [];
  async function prepare(time) {
    active = [];
    for (const c of layers) {
      if (time < c.start || time >= c.start + c.len) {
        cache.delete(c.id);
        continue;
      }
      active.push(c);
      if (c.grade || c.model || c.particles) continue;
      if (c.group) {
        if (!cache.has(c.id))
          cache.set(c.id, scene(c.group, assets, label, surface(true), true));
        await cache.get(c.id).prepare(time - c.start);
        continue;
      }
      if (!cache.has(c.id))
        cache.set(c.id, await source(c, assets[c.asset], label));
      const el = cache.get(c.id);
      if (el.tagName === "VIDEO") {
        const t = Math.min(
          el.duration - 0.001,
          c.offset + (time - c.start) * c.speed,
        );
        if (Math.abs(el.currentTime - t) > 0.0001) {
          const ready = waitFor(el, "seeked");
          el.currentTime = Math.max(0, t);
          await ready;
        }
      }
    }
  }
  function draw(at) {
    return paint(clips, active, at, (c) => {
      const item = cache.get(c.id);
      return c.group ? item.draw(at - c.start) : item;
    });
  }
  return { prepare, draw };
}
// Decode once per output frame; only layer transforms and opacity are sub-sampled.
export async function composite(clips, assets, label, progress, shutter = 0) {
  const media = audioTimeline(clips);
  if (!media.length) throw Error("合成中没有可导出的素材");
  const output = surface(),
    canvas = output.canvas;
  const samples = shutter ? 4 : 1,
    ctx = shutter ? surface() : output;
  const renderer = scene(clips, assets, label, ctx);
  const frames = Math.ceil(
    Math.max(...media.map((c) => c.start + c.len)) * 30 - 1e-7,
  );
  const id = await api.beginFrames(media);
  if (!id) return "";
  try {
    for (let i = 0; i < frames; i++) {
      const time = i / 30;
      await renderer.prepare(time);
      for (let s = 0; s < samples; s++) {
        renderer.draw(
          time + (((s + 0.5) / samples - 0.5) * shutter) / 360 / 30,
        );
        if (samples > 1) {
          output.globalAlpha = 1 / (s + 1);
          output.drawImage(ctx.canvas, 0, 0);
        }
      }
      // Don't wait for the window's idle scheduler when resized or minimized.
      const jpeg = canvas.toDataURL("image/jpeg", 0.97);
      await api.sendFrame(id, jpeg.slice(jpeg.indexOf(",") + 1));
      if (i % 5 === 0) progress(`${Math.round(((i + 1) * 100) / frames)}%`);
    }
    return await api.endFrames(id, true);
  } catch (e) {
    await api.endFrames(id, false);
    throw e;
  }
}
