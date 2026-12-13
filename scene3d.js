import {
  BoxGeometry,
  SphereGeometry,
  TorusGeometry,
  TorusKnotGeometry,
  Mesh,
  MeshStandardMaterial,
  Scene,
  WebGLRenderer,
  DirectionalLight,
  HemisphereLight,
  DoubleSide,
  Vector3,
  Color,
  BufferGeometry,
  Float32BufferAttribute,
} from "three";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";

const cache = new Map();
function parseOBJ(text) {
  // Import geometry only, flatten groups and normalize to composition pixels.
  const vertices = [];
  const group = new OBJLoader().parse(text);
  group.traverse((child) => {
    if (!child.isMesh) return;
    const coords = child.geometry.getAttribute("position").array;
    if (vertices.length + coords.length > 90000)
      throw Error("模型超过 10,000 三角面");
    for (const v of coords) {
      if (!Number.isFinite(v) || Math.abs(v) > 1e10)
        throw Error("OBJ 顶点无效");
      vertices.push(v);
    }
  });
  if (!vertices.length) throw Error("OBJ 没有可渲染的三角面");
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geo.center();
  geo.computeBoundingSphere();
  const r = geo.boundingSphere.radius;
  if (!r) throw Error("模型尺寸无效");
  geo.scale(380 / r, 380 / r, 380 / r);
  geo.computeVertexNormals();
  return geo;
}
function geometry(c) {
  const id = c.model === "obj" ? c.obj : c.model;
  if (cache.has(id)) return cache.get(id);
  const geo =
    c.model === "obj"
      ? parseOBJ(c.obj)
      : c.model === "sphere"
        ? new SphereGeometry(315, 40, 24)
        : c.model === "ring"
          ? new TorusGeometry(280, 88, 24, 60)
          : c.model === "box"
            ? new BoxGeometry(485, 485, 485)
            : new TorusKnotGeometry(225, 71, 128, 16);
  if (cache.size >= 12) {
    const oldest = cache.keys().next().value;
    cache.get(oldest).dispose();
    cache.delete(oldest);
  }
  cache.set(id, geo);
  return geo;
}
export function validateOBJ(obj) {
  geometry({ model: "obj", obj });
}
let renderer,
  failed = false;
const mat = new MeshStandardMaterial({ side: DoubleSide });
function webgl(mesh, camera, lights, width) {
  if (failed) return null;
  try {
    if (!renderer) {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
      });
      if (!context) {
        failed = true;
        return null;
      }
      renderer = new WebGLRenderer({
        canvas,
        context,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
      });
      canvas.addEventListener("webglcontextlost", () => {
        failed = true;
      });
    }
    if (renderer.getContext().isContextLost()) return null;
    if (renderer.domElement.width !== width)
      renderer.setSize(width, (width * 9) / 16, false);
    const scene = new Scene();
    scene.add(mesh, new HemisphereLight(0xddeaff, 0x716381, 1.3));
    for (const light of lights) {
      const key = new DirectionalLight(light.color, light.strength * 2.6);
      key.position.copy(light.dir);
      scene.add(key);
    }
    renderer.render(scene, camera);
    return renderer.domElement;
  } catch (e) {
    console.warn("WebGL 不可用，切换到软件绘制", e);
    failed = true;
    return null;
  }
}
// The software backend uses the same camera, triangles and light directions.
function software(ctx, mesh, camera, lights) {
  const vertices = mesh.geometry.getAttribute("position"),
    index = mesh.geometry.index;
  const points = Array.from({ length: vertices.count }, (_, i) =>
    new Vector3()
      .fromBufferAttribute(vertices, i)
      .applyMatrix4(mesh.matrixWorld),
  );
  const projected = points.map((p) => p.clone().project(camera));
  const faces = [],
    rgb = new Color(),
    normal = new Vector3(),
    side = new Vector3(),
    eye = new Vector3();
  for (let i = 0; i < (index?.count ?? vertices.count); i += 3) {
    const a = index ? index.getX(i) : i,
      b = index ? index.getX(i + 1) : i + 1,
      d = index ? index.getX(i + 2) : i + 2;
    const u = projected[a],
      v = projected[b],
      w = projected[d];
    if ([u, v, w].some((p) => p.z > 1 || p.z < -1)) continue;
    normal
      .subVectors(points[b], points[a])
      .cross(side.subVectors(points[d], points[a]))
      .normalize();
    eye.subVectors(camera.position, points[a]).normalize();
    if (normal.dot(eye) < 0) normal.negate();
    rgb.setRGB(0.16, 0.18, 0.25);
    for (const light of lights) {
      const lambert = Math.max(0, normal.dot(light.dir));
      const specular =
        Math.pow(
          Math.max(0, normal.dot(side.copy(light.dir).add(eye).normalize())),
          4 + 96 * (1 - mat.roughness),
        ) *
        (0.18 + mat.metalness);
      const weight =
        light.strength * (lambert * (1 - 0.5 * mat.metalness) + specular);
      rgb.r += weight * light.color.r;
      rgb.g += weight * light.color.g;
      rgb.b += weight * light.color.b;
    }
    faces.push({
      u,
      v,
      w,
      z: u.z + v.z + w.z,
      color: rgb.multiply(mat.color).getStyle(),
    });
  }
  const hw = ctx.canvas.width / 2,
    hh = ctx.canvas.height / 2;
  ctx.lineWidth = 0.7;
  for (const { u, v, w, color } of faces.sort((a, b) => b.z - a.z)) {
    ctx.beginPath();
    ctx.moveTo((1 + u.x) * hw, (1 - u.y) * hh);
    ctx.lineTo((1 + v.x) * hw, (1 - v.y) * hh);
    ctx.lineTo((1 + w.x) * hw, (1 - w.y) * hh);
    ctx.closePath();
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.fill();
    ctx.stroke();
  }
}
export function model(ctx, c, get, p, camera, lamps) {
  const width = ctx.canvas.width;
  mat.color.set(c.color);
  mat.roughness = get("roughness") / 100;
  mat.metalness = get("metal") / 100;
  const mesh = new Mesh(geometry(c), mat);
  mesh.position.set(p.x * 19.2, -p.y * 10.8, -p.depth);
  mesh.scale.setScalar(p.scale / 100);
  mesh.rotation.copy(p.angles);
  mesh.updateMatrixWorld();
  const lights = lamps.map((l) => ({
    dir: new Vector3(l.x, l.y, l.z).sub(mesh.position).normalize(),
    strength: l.power,
    color: new Color(l.color),
  }));
  if (!lights.length)
    lights.push({
      dir: new Vector3(-0.5, 0.7, 1).normalize(),
      strength: 1,
      color: new Color(0xfff4ea),
    });
  const gpu = webgl(mesh, camera, lights, width);
  if (gpu) ctx.drawImage(gpu, 0, 0);
  else software(ctx, mesh, camera, lights);
  return gpu ? "webgl2" : "software";
}
