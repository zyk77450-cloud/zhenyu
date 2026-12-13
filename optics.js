import { PerspectiveCamera, Matrix3, Matrix4, Euler, Vector3 } from "three";
import { model } from "./scene3d";
import { pathD, pathAt } from "./masks.cjs";
import { world, read, ordered, filters, effects, opacity } from "./motion.cjs";

const rad = Math.PI / 180;
export const activeCamera = (clips, t) =>
  ordered(clips).findLast(
    (c) => c.camera && !c.hidden && t >= c.start && t < c.start + c.len,
  );
function scenePose(c, clips, t) {
  const m = world(clips, c, t);
  let depth = 0,
    rx = 0,
    ry = 0;
  const seen = new Set();
  while (c && !seen.has(c.id)) {
    seen.add(c.id);
    if (c.spatial || c.camera || c.lamp) {
      depth += read(c, "depth", t, clips);
      rx += read(c, "rx", t, clips);
      ry += read(c, "ry", t, clips);
    }
    c = clips.find((v) => v.id === c.parent);
  }
  return {
    ...m,
    depth,
    angles: new Euler(-rx * rad, ry * rad, -m.rotation * rad, "ZYX"),
  };
}
// A 36 mm film gate. Positive Z goes into the composition. Invert the projected
// plane once so every pixel can be sampled without tessellation seams.
function view(clips, t) {
  const cam = activeCamera(clips, t),
    lens = cam ? read(cam, "focal", t, clips) : 36;
  const camera = new PerspectiveCamera(
    (2 * Math.atan((540 * 36) / (1920 * lens))) / rad,
    16 / 9,
    1,
    200000,
  );
  camera.position.z = 1920;
  if (cam) {
    const p = scenePose(cam, clips, t);
    camera.position.set(p.x * 19.2, -p.y * 10.8, -p.depth);
    camera.rotation.copy(p.angles);
  }
  camera.updateMatrixWorld();
  return camera;
}
function plane(c, clips, t, camera) {
  const p = scenePose(c, clips, t),
    s = p.scale / 100;
  const model = new Matrix4()
    .makeRotationFromEuler(p.angles)
    .setPosition(p.x * 19.2, -p.y * 10.8, -p.depth);
  const m = camera.projectionMatrix
    .clone()
    .multiply(camera.matrixWorldInverse)
    .multiply(model).elements;
  return new Matrix3()
    .set(
      m[0] * s,
      -m[4] * s,
      m[12],
      m[1] * s,
      -m[5] * s,
      m[13],
      m[3] * s,
      -m[7] * s,
      m[15],
    )
    .invert().elements;
}
function hash(x, y, z) {
  let h =
    Math.imul(x, 374761393) +
    Math.imul(y, 668265263) +
    Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}
const mix = (a, b, u) => a + (b - a) * u,
  smooth = (u) => u * u * (3 - 2 * u);
function noise(x, y, z) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z),
    u = smooth(x - i),
    v = smooth(y - j);
  const slice = (h) =>
    mix(
      mix(hash(i, j, h), hash(i + 1, j, h), u),
      mix(hash(i, j + 1, h), hash(i + 1, j + 1, h), u),
      v,
    );
  return mix(slice(k), slice(k + 1), smooth(z - k));
}
// Displacement field in layer pixels, independent of preview resolution.
function turbulence(get) {
  const size = get("size"),
    step = Math.max(3, Math.min(12, size / 10)),
    width = Math.ceil(1920 / step) + 1,
    height = Math.ceil(1080 / step) + 1;
  const grid = new Float32Array(width * height * 2),
    ox = get("offsetX"),
    oy = get("offsetY"),
    e = get("evolution") / 180,
    complexity = get("complexity");
  let amount = get("amount"),
    frequency = 1 / size;
  for (let n = 0; n < complexity; n++) {
    const weight = amount * Math.min(1, complexity - n),
      z = e * (1 + n * 0.3) + n * 13;
    for (let j = 0, i = 0; j < height; j++)
      for (let l = 0; l < width; l++) {
        const x = (l * step - ox) * frequency,
          y = (j * step - oy) * frequency;
        grid[i++] += noise(x, y, z) * weight;
        grid[i++] += noise(x + 47, y + 11, z - 53) * weight;
      }
    frequency *= 2;
    amount *= 0.5;
  }
  return { grid, step, width };
}
function warp(src, dst, inv, field, map) {
  const w = src.canvas.width,
    h = src.canvas.height,
    r = w / 1920;
  const data = src.getImageData(0, 0, w, h).data,
    image = dst.createImageData(w, h),
    out = image.data;
  for (let y = 0, p = 0; y < h; y++) {
    const ny = 1 - ((y + 0.5) * 2) / h;
    for (let x = 0; x < w; x++, p += 4) {
      let u = (x + 0.5) / r,
        v = (y + 0.5) / r;
      if (inv) {
        const nx = ((x + 0.5) * 2) / w - 1,
          d = nx * inv[2] + ny * inv[5] + inv[8];
        if (d <= 0 || d > 1) continue;
        u = 960 + (nx * inv[0] + ny * inv[3] + inv[6]) / d;
        v = 540 + (nx * inv[1] + ny * inv[4] + inv[7]) / d;
        if (u < 0 || u >= 1920 || v < 0 || v >= 1080) continue;
      }
      if (field) {
        const { grid: g, width, step } = field,
          b = width * 2,
          fx = u / step,
          fy = v / step,
          i = Math.floor(fx),
          j = Math.floor(fy),
          a = (i + j * width) * 2,
          dx = fx - i,
          dy = fy - j;
        u += mix(mix(g[a], g[a + 2], dx), mix(g[a + b], g[a + b + 2], dx), dy);
        v += mix(
          mix(g[a + 1], g[a + 3], dx),
          mix(g[a + b + 1], g[a + b + 3], dx),
          dy,
        );
      }
      if (map) {
        const a = map.data[p + 3] / 255;
        u += (map.data[p] / 127.5 - 1) * a * map.x;
        v += (map.data[p + 1] / 127.5 - 1) * a * map.y;
      }
      const px = Math.max(0, Math.min(w - 1.001, u * r - 0.5)),
        py = Math.max(0, Math.min(h - 1.001, v * r - 0.5));
      const ix = px | 0,
        iy = py | 0,
        base = (iy * w + ix) * 4,
        row = base + w * 4;
      for (let k = 0; k < 4; k++)
        out[p + k] = mix(
          mix(data[base + k], data[base + k + 4], px - ix),
          mix(data[row + k], data[row + k + 4], px - ix),
          py - iy,
        );
    }
  }
  dst.putImageData(image, 0, 0);
}
export function surface(alpha = false, width = 1920) {
  const el = document.createElement("canvas");
  el.width = width;
  el.height = (width * 9) / 16;
  return el.getContext("2d", { alpha, willReadFrequently: true });
}
export function advanced(c) {
  return (
    c.model ||
    c.particles ||
    c.matteId ||
    c.mapId ||
    c.fractal ||
    c.sheen ||
    c.mask ||
    c.spatial ||
    c.turbulent ||
    filters.some(
      (k) => c[k] != null || c.channels?.[k]?.length || c.expressions?.[k],
    ) ||
    c.group?.some(advanced)
  );
}
export function painter(ctx, transparent = false) {
  const w = ctx.canvas.width,
    h = ctx.canvas.height,
    r = w / 1920;
  let source, warped, temp, small;
  const surfaces = [];
  return function paint(clips, active, t, lookup) {
    if (transparent) ctx.clearRect(0, 0, w, h);
    else {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
    }
    const cam = activeCamera(clips, t),
      camera = view(clips, t);
    const lamps = clips
      .filter((c) => c.lamp && !c.hidden && t >= c.start && t < c.start + c.len)
      .map((c) => {
        const p = scenePose(c, clips, t);
        return {
          x: p.x * 19.2,
          y: -p.y * 10.8,
          z: -p.depth,
          power: read(c, "intensity", t, clips) / 100,
          color: c.color,
          shadow: c.shadow,
        };
      });
    const refs = new Set(
        clips.flatMap((c) => [c.matteId, c.mapId]).filter(Boolean),
      ),
      cache = new Map();
    let used = 0;
    // Resolve references before borrowing scratch buffers. Only referenced layers
    // need to retain their finished pixels for the rest of the frame.
    function layer(c) {
      if (!c) return null;
      if (cache.has(c.id)) return cache.get(c.id);
      cache.set(c.id, null);
      const matte = c.matteId && layer(active.find((v) => v.id === c.matteId));
      const map = c.mapId && layer(active.find((v) => v.id === c.mapId));
      const get = (k) => read(c, k, t, clips),
        pose = c.spatial ? scenePose(c, clips, t) : null;
      source ??= surface(true, w);
      source.clearRect(0, 0, w, h);
      if (c.model) {
        ctx.canvas.dataset.backend = model(source, c, get, pose, camera, lamps);
      } else if (c.particles) particles(source, c, t, r, get);
      else {
        const el = c.grade ? ctx.canvas : lookup(c);
        if (!el) return null;
        const ew = el.videoWidth || el.naturalWidth || el.width,
          eh = el.videoHeight || el.naturalHeight || el.height;
        if (!ew || !eh) return null;
        const fit = Math.min(w / ew, h / eh);
        source.drawImage(
          el,
          (w - ew * fit) / 2,
          (h - eh * fit) / 2,
          ew * fit,
          eh * fit,
        );
      }
      if (c.fractal) texture(source, (small ??= surface(true, 400)), get);
      if (c.sheen) sheen(source, r, get);
      if (c.mask) {
        temp ??= surface(true, w);
        temp.clearRect(0, 0, w, h);
        applyMask(source, temp, c, t, r, get);
      }
      let el = source.canvas;
      if ((c.spatial && !c.model) || (c.turbulent && get("amount")) || map) {
        warped ??= surface(true, w);
        warp(
          source,
          warped,
          c.spatial && !c.model ? plane(c, clips, t, camera) : null,
          c.turbulent && get("amount") ? turbulence(get) : null,
          map && {
            data: map.getImageData(0, 0, w, h).data,
            x: get("mapX"),
            y: get("mapY"),
          },
        );
        el = warped.canvas;
      }
      const dest = (surfaces[used] ??= surface(true, w));
      if (refs.has(c.id)) used++;
      dest.clearRect(0, 0, w, h);
      dest.save();
      if (!c.spatial && !c.grade) {
        const m = world(clips, c, t);
        dest.translate(w / 2 + (m.x * w) / 100, h / 2 + (m.y * h) / 100);
        dest.rotate(m.rotation * rad);
        dest.scale(m.scale / 100, m.scale / 100);
        dest.translate(-w / 2, -h / 2);
      }
      const chain = [];
      if (c.fx && c.fx !== "none") chain.push(effects[c.fx]);
      if (pose) {
        const center = new Vector3(pose.x * 19.2, -pose.y * 10.8, -pose.depth),
          distance = -center.clone().applyMatrix4(camera.matrixWorldInverse).z;
        if (cam && distance > 0) {
          const blur = Math.min(
            120,
            read(cam, "aperture", t, clips) *
              Math.abs(1 - read(cam, "focusDistance", t, clips) / distance),
          );
          if (blur > 0.01) chain.push(`blur(${r * blur}px)`);
        }
        if (!c.model && lamps.length) {
          const n = new Vector3(0, 0, 1).applyEuler(pose.angles);
          const lit = lamps.reduce(
            (sum, l) =>
              sum +
              l.power *
                Math.max(
                  0,
                  n.dot(new Vector3(l.x, l.y, l.z).sub(center).normalize()),
                ),
            0.25,
          );
          chain.push(`brightness(${lit})`);
        }
      }
      for (const [k, name, unit, def] of [
        ["light", "brightness", "%", 100],
        ["contrast", "contrast", "%", 100],
        ["saturation", "saturate", "%", 100],
        ["hue", "hue-rotate", "deg", 0],
        ["blur", "blur", "px", 0],
      ]) {
        const v = get(k);
        if (v !== def)
          chain.push(`${name}(${k === "blur" ? v * r : v}${unit})`);
      }
      dest.filter = chain.join(" ") || "none";
      dest.globalAlpha = opacity(c, t, clips);
      dest.drawImage(el, 0, 0);
      const glow = get("glow");
      if (glow) {
        dest.globalCompositeOperation = "screen";
        dest.globalAlpha *= Math.min(1, glow / 100);
        dest.filter = `brightness(${100 + glow}%) blur(${r * (8 + glow / 4)}px)`;
        dest.drawImage(el, 0, 0);
      }
      dest.restore();
      if (c.matteId) applyMatte(dest, matte, c.matteMode);
      if (refs.has(c.id)) cache.set(c.id, dest);
      return dest;
    }
    for (const c of active) {
      if (refs.has(c.id)) continue;
      const dest = layer(c);
      if (!dest) continue;
      if (c.spatial) {
        const p = scenePose(c, clips, t);
        for (const light of lamps) {
          if (!light.shadow || light.power <= 0) continue;
          const s = 110 / Math.max(220, Math.abs(light.z + p.depth));
          ctx.save();
          ctx.filter = `brightness(0) blur(${14 * r}px)`;
          ctx.globalAlpha = Math.min(0.84, 0.48 * light.power);
          ctx.drawImage(
            dest.canvas,
            (p.x * 19.2 - light.x) * s * r,
            (p.y * 10.8 + light.y) * s * r,
          );
          ctx.restore();
        }
      }
      ctx.save();
      ctx.globalCompositeOperation =
        c.grade && transparent ? "source-atop" : c.blend || "source-over";
      ctx.drawImage(dest.canvas, 0, 0);
      ctx.restore();
    }
    surfaces.length = Math.min(surfaces.length, used + 1);
    return ctx.canvas;
  };
}
function applyMask(source, temp, c, t, r, get) {
  const { mask } = c;
  const path = new Path2D(mask.kind === "path" ? pathD(pathAt(c, t)) : "");
  if (mask.kind === "ellipse")
    path.ellipse(
      mask.x * 19.2,
      mask.y * 10.8,
      mask.w * 9.6,
      mask.h * 5.4,
      0,
      0,
      Math.PI * 2,
    );
  else if (mask.kind === "rect")
    path.rect(
      (mask.x - mask.w / 2) * 19.2,
      (mask.y - mask.h / 2) * 10.8,
      mask.w * 19.2,
      mask.h * 10.8,
    );
  temp.save();
  temp.scale(r, r);
  temp.fillStyle = "#fff";
  if (get("feather")) temp.filter = `blur(${get("feather") * r}px)`;
  temp.fill(path);
  temp.restore();
  source.save();
  source.globalCompositeOperation = mask.inverted
    ? "destination-out"
    : "destination-in";
  source.drawImage(temp.canvas, 0, 0);
  source.restore();
}
function applyMatte(dst, mask, mode = "alpha") {
  const { width: w, height: h } = dst.canvas,
    inv = mode.endsWith("Inv");
  if (!mask) {
    if (!inv) dst.clearRect(0, 0, w, h);
    return;
  }
  if (mode.startsWith("luma")) {
    const img = dst.getImageData(0, 0, w, h),
      d = img.data,
      m = mask.getImageData(0, 0, w, h).data;
    for (let i = 0; i < d.length; i += 4) {
      const a =
        (m[i + 3] * (0.2126 * m[i] + 0.7152 * m[i + 1] + 0.0722 * m[i + 2])) /
        65025;
      d[i + 3] *= inv ? 1 - a : a;
    }
    dst.putImageData(img, 0, 0);
  } else {
    dst.save();
    dst.globalCompositeOperation = inv ? "destination-out" : "destination-in";
    dst.drawImage(mask.canvas, 0, 0);
    dst.restore();
  }
}
function texture(ctx, temp, get) {
  const w = temp.canvas.width,
    h = temp.canvas.height,
    img = temp.createImageData(w, h);
  const size = get("noiseSize"),
    z = get("noiseShift") / 180,
    n = Math.round(get("octaves"));
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      let v = 0,
        f = 1920 / w / size,
        weight = 0.65;
      for (let o = 0; o < n; o++, weight *= 0.5, f *= 2)
        v += noise(x * f, y * f, z + o * 71) * weight;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 127.5 * (1 + v);
      img.data[i + 3] = 255;
    }
  temp.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  ctx.globalAlpha = get("noiseMix") / 100;
  ctx.drawImage(temp.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}
function sheen(ctx, r, get) {
  const a = get("sweepAngle") * rad,
    x = get("sweep") * 19.2,
    dx = (get("sweepWidth") * Math.cos(a)) / 2,
    dy = (get("sweepWidth") * Math.sin(a)) / 2;
  ctx.save();
  ctx.scale(r, r);
  const g = ctx.createLinearGradient(x - dx, 540 - dy, x + dx, 540 + dy);
  g.addColorStop(0, "#ffffff00");
  g.addColorStop(0.5, "#ffffff");
  g.addColorStop(1, "#ffffff00");
  ctx.globalCompositeOperation = "source-atop";
  ctx.fillStyle = g;
  ctx.globalAlpha = get("sweepPower") / 200;
  ctx.fillRect(0, 0, 1920, 1080);
  ctx.restore();
}
function particles(ctx, c, t, r, get) {
  const count = Math.round(get("count")),
    g = get("gravity"),
    life = get("lifetime"),
    radius = get("radius"),
    velocity = get("velocity");
  ctx.save();
  ctx.scale(r, r);
  ctx.fillStyle = c.color;
  for (let i = 0; i < count; i++) {
    const u =
        (Math.max(0, t - c.start + (c.motionOffset || 0)) / life +
          (hash(i, 7, 0) + 1) / 2) %
        1,
      age = u * life,
      angle = hash(i, 1, 0) * Math.PI;
    const distance = velocity * age * (0.7 + 0.3 * hash(i, 2, 0));
    ctx.globalAlpha = Math.sin(u * Math.PI);
    ctx.beginPath();
    ctx.arc(
      960 + distance * Math.cos(angle),
      540 + distance * Math.sin(angle) + (g * age * age) / 2,
      radius * (0.78 + 0.35 * hash(i, 3, 0)),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}
