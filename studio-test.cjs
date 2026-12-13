const { _electron } = require("playwright-core");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { inspect, execute } = require("./render.cjs");
const root = fs.mkdtempSync(path.resolve("..", "studio-"));
const ff = path.resolve("node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe");
async function run() {
  console.log("output", root);
  const exe = process.argv[2];
  const app = await _electron.launch({
    executablePath:
      exe || path.resolve("node_modules/electron/dist/electron.exe"),
    args: [
      ...(exe ? [] : ["."]),
      "--user-data-dir=" + root,
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      ...(process.env.SOFTWARE ? ["--disable-webgl"] : []),
    ],
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", (err) => {
    errors.push(err.message);
    console.error(err.message);
  });
  const title = (t) => page.getByTitle(t, { exact: true }),
    click = (t) => page.getByText(t, { exact: true }).first().click();
  const field = async (name, v) => {
    const input = page.getByLabel(name, { exact: true });
    await input.fill(String(v));
    await input.press("Enter");
  };
  const seek = (t) =>
    page.locator(".ruler").click({ position: { x: 72 * t, y: 10 } });
  const canvas = page.locator(".compositeView");
  const pixels = () =>
    canvas.evaluate((c) => {
      const d = c.getContext("2d").getImageData(0, 0, 960, 540).data;
      let sum = 0,
        n = 0;
      for (let i = 0; i < d.length; i += 32) {
        sum += d[i];
        if (d[i] > 10) n++;
      }
      return { sum, n };
    });
  const shot = async (name) => {
    await page.waitForTimeout(150);
    const data = await app.evaluate(async ({ BrowserWindow }) =>
      (
        await BrowserWindow.getAllWindows()[0].webContents.capturePage()
      ).toDataURL(),
    );
    fs.writeFileSync(
      path.join(root, name + ".png"),
      Buffer.from(data.split(",")[1], "base64"),
    );
  };
  async function drag(loc, dx, dy) {
    const b = await loc.boundingBox();
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
  }
  const layer = (name) =>
    page.locator(".layerSelect").filter({ hasText: name }).first().click();
  const reset = () =>
    page.locator(".inspector").evaluate((el) => (el.scrollTop = 0));
  try {
    await click("加入剪辑素材库");
    await click("视频剪辑");
    await page.locator(".toast").waitFor({ state: "hidden" });
    await title("追加到时间线").click();
    await title("图层名称").fill("山海 · 背景");
    await title("钢笔蒙版 (G)").click();
    const b = await page.locator(".penOverlay").boundingBox();
    for (const [u, v, dx, dy] of [
      [0.2, 0.32, 35, -22],
      [0.58, 0.15, 47, 2],
      [0.84, 0.48, 0, 38],
      [0.68, 0.85, -50, 20],
      [0.25, 0.78, -50, -28],
    ]) {
      const x = b.x + u * b.width,
        y = b.y + v * b.height;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 4 });
      await page.mouse.up();
    }
    assert.equal(await page.locator(".vertex").count(), 5);
    await title("闭合并应用路径").click();
    await title("动画 · 蒙版路径").click();
    await field("羽化", 18);
    const initial = await pixels();
    assert(initial.n > 9000 && initial.n < 45000, JSON.stringify(initial));
    await seek(2);
    await title("编辑路径").click();
    assert((await pixels()).n > 50000, "show full image while editing");
    await title("取消钢笔").click();
    assert.deepEqual(await pixels(), initial);
    await title("编辑路径").click();
    await drag(page.locator(".vertex").first(), 70, 24);
    await shot("pen");
    await title("闭合并应用路径").click();
    const end = await pixels();
    assert(end.n < initial.n);
    assert.equal(await page.locator("[data-prop=path] .marker").count(), 2);
    await seek(1);
    const mid = await pixels();
    assert(mid.n > end.n && mid.n < initial.n);
    await title("反向蒙版").click();
    assert((await pixels()).n > mid.n);
    await title("蒙版形状").selectOption("");
    await seek(0);
    await title("新建形状层").click();
    await title("图层名称").fill("轮廓");
    await layer("山海");
    await click("轨道遮罩与置换图");
    await title("轨道遮罩来源").selectOption({ label: "轮廓" });
    const alpha = await pixels();
    assert(alpha.n > 1000 && alpha.n < 5000, JSON.stringify(alpha));
    await title("遮罩模式").selectOption("luma");
    const luma = await pixels();
    assert(luma.sum < alpha.sum && luma.sum > alpha.sum * 0.7);
    await title("遮罩模式").selectOption("alphaInv");
    const inverse = await pixels();
    assert(inverse.n > 50000);
    await title("遮罩模式").selectOption("lumaInv");
    assert((await pixels()).sum > inverse.sum);
    await title("置换图来源").selectOption({ label: "轮廓" });
    await title("轨道遮罩来源").selectOption("");
    const displaced = await pixels();
    await field("水平置换", 340);
    assert.notEqual(displaced.sum, (await pixels()).sum);
    await layer("轮廓");
    await title("删除").click();
    await layer("山海");
    await click("轨道遮罩与置换图");
    assert.equal(await title("置换图来源").inputValue(), "");
    await title("分形杂色").click();
    const noise = await pixels();
    await field("杂色演化", 240);
    assert.notEqual(noise.sum, (await pixels()).sum);
    await title("分形杂色").click();
    await title("扫光").click();
    const sheen = await pixels();
    await field("扫光位置", -90);
    assert((await pixels()).sum < sheen.sum);
    await title("扫光").click();
    console.log(
      "PASS: animated pen, feather, alpha/luma and inversions, displacement, fractal, sweep",
      initial,
      mid,
      end,
    );
    await page.locator('input[type=file][accept=".obj"]').setInputFiles({
      name: "triangle.obj",
      mimeType: "text/plain",
      buffer: Buffer.from("v -1 -1 0\nv 1 -1 0\nv 0 1 0\nf 1 2 3\n"),
    });
    await title("几何体").waitFor();
    const triangle = await pixels();
    await title("隐藏图层").first().click();
    const bg = await pixels();
    assert.notEqual(triangle.sum, bg.sum);
    await title("删除").click();
    await title("新建三维模型").click();
    const backend = await canvas.getAttribute("data-backend");
    console.log("3D backend", backend);
    assert(["software", "webgl2"].includes(backend));
    if (process.env.SOFTWARE) assert.equal(backend, "software");
    const model = await pixels();
    assert(Math.abs(model.sum - bg.sum) > 10000);
    await title("新建灯光").click();
    const on = await pixels();
    await page.getByLabel("投射阴影").uncheck();
    assert((await pixels()).sum > on.sum);
    await page.getByLabel("投射阴影").check();
    await field("灯光强度", 220);
    assert.notEqual((await pixels()).sum, on.sum);
    await title("新建摄像机 (Ctrl+Alt+C)").click();
    const sharp = await pixels();
    await field("焦点距离", 700);
    await field("光圈", 60);
    assert.notEqual(sharp.sum, (await pixels()).sum);
    await field("焦点距离", 1920);
    await title("新建粒子").click();
    await field("粒子数量", 500);
    await field("粒子半径", 6);
    const t0 = await pixels();
    await seek(1);
    assert.notEqual(t0.sum, (await pixels()).sum);
    await seek(0);
    assert.equal(await canvas.getAttribute("data-cache"), "hit");
    assert.equal((await pixels()).sum, t0.sum);
    await layer("三维模型");
    await title("图层名称").fill("环结 · 浮光");
    await title("当前属性").selectOption("ry");
    await title("添加关键帧").click();
    await seek(3.5);
    await field("Y 旋转 °", 350);
    await page.keyboard.press("F9");
    await seek(1.5);
    await title("图表编辑器 (F3)").click();
    assert.equal(await page.locator(".graphKey").count(), 2);
    const values = await page
      .locator(".graphPlot polyline")
      .getAttribute("points");
    await drag(page.locator(".graphKey").last(), -55, 15);
    assert.match(
      await page.locator(".transport small").first().innerText(),
      /^3\.[0-4]/,
    );
    const plot = page.locator(".graphPlot polyline");
    const moved = await plot.getAttribute("points");
    assert.notEqual(moved, values);
    await title("撤销").click();
    assert.equal(await plot.getAttribute("points"), values);
    await title("重做").click();
    assert.equal(await plot.getAttribute("points"), moved);
    await page.locator(".graphPlot").click({ position: { x: 520, y: 40 } });
    await shot("value");
    await click("速度图表");
    const speeds = await page
      .locator(".graphPlot polyline")
      .getAttribute("points");
    await drag(page.locator(".tangent").first(), 34, -38);
    const eased = await plot.getAttribute("points");
    assert.notEqual(eased, speeds);
    await click("Flow");
    await shot("speed");
    await title("关闭图表").click();
    await click("属性");
    for (const name of ["摄像机 1", "灯光 1"]) {
      await page
        .locator(".layerRow")
        .filter({ has: page.locator(".layerSelect").filter({ hasText: name }) })
        .getByTitle("折叠属性")
        .click();
    }
    await layer("环结 · 浮光");
    await seek(1.5);
    await page.keyboard.press("u");
    await reset();
    await page.locator(".timeline").evaluate((el) => (el.scrollTop = 0));
    await shot("scene");
    const size = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }));
    await page.setViewportSize({ width: 1060, height: 655 });
    assert((await pixels()).n > 40000);
    await shot("compact");
    await page.setViewportSize(size);
    const saved = await pixels();
    await page.getByText("已保存", { exact: true }).waitFor();
    await page.reload();
    await canvas.waitFor();
    await page.waitForFunction(
      () => document.querySelector(".picture img")?.naturalWidth > 0,
    );
    assert.equal(await page.locator(".layerRow").count(), 5);
    assert.match(
      await page.locator(".transport small").first().innerText(),
      /^1\.50/,
    );
    assert.deepEqual(await pixels(), saved);
    await layer("环结 · 浮光");
    await title("图表编辑器 (F3)").click();
    await click("速度图表");
    assert.equal(await plot.getAttribute("points"), eased);
    await title("关闭图表").click();
    console.log(
      "PASS: single-step curve undo/redo, saved scene, timing, curve and image after reload",
    );
    console.log(
      "PASS: OBJ, model, lamp, shadow, depth of field, particles, cache, both graph modes",
    );
    if (!process.env.SOFTWARE) {
      const file = path.join(root, "composition.mp4");
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ filePath });
      }, file);
      await page.locator(".toast").waitFor({ state: "hidden" });
      await click("导出");
      await page.locator(".toast").waitFor({ timeout: 180000 });
      assert.match(await page.locator(".toast").innerText(), /已导出/);
      const meta = await inspect(ff, file);
      assert(meta.visual && meta.audio && Math.abs(meta.duration - 4) < 0.05);
      const raw = path.join(root, "frame.rgb");
      await execute(ff, [
        "-ss",
        "1.5",
        "-i",
        file,
        "-frames:v",
        "1",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        raw,
      ]);
      const rgb = fs.readFileSync(raw);
      assert.equal(rgb.length, 1920 * 1080 * 3);
      const preview = await canvas.evaluate((el) => {
        const d = el.getContext("2d").getImageData(0, 0, 960, 540).data;
        return Array.from({ length: (960 * 540) / 8 }, (_, i) => d[i * 32]);
      });
      const error =
        preview.reduce(
          (s, v, i) =>
            s +
            Math.abs(
              v - rgb[(Math.floor(i / 120) * 2 * 1920 + (i % 120) * 16) * 3],
            ),
          0,
        ) / preview.length;
      assert(error < 10, "preview mismatch " + error);
      console.log("PASS: 1080p export", meta, "mean red error", error);
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    await shot("failure").catch(() => {});
    throw e;
  } finally {
    await app.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
