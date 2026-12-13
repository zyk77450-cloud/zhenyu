const { _electron } = require("playwright-core");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { execute, inspect } = require("./render.cjs");
const root = fs.mkdtempSync(path.resolve("..", "optics-"));
const ff = path.resolve("node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe");
async function test() {
  const exe = process.argv[2];
  const app = await _electron.launch({
    executablePath:
      exe || path.resolve("node_modules/electron/dist/electron.exe"),
    args: [
      ...(exe ? [] : ["."]),
      "--user-data-dir=" + root,
      "--disable-gpu",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
    ],
  });
  const page = await app.firstWindow(),
    errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("ERROR", e.message);
  });
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
  );
  page.setDefaultTimeout(10000);
  const click = (text) => page.getByText(text, { exact: true }).first().click();
  const title = (t) => page.getByTitle(t, { exact: true });
  const number = async (name, v) => {
    const f = page.getByLabel(name, { exact: true });
    await f.fill(String(v));
    await f.press("Enter");
  };
  const seek = (t) =>
    page.locator(".ruler").click({ position: { x: t * 72, y: 10 } });
  const canvas = page.locator(".compositeView");
  const pixels = () =>
    canvas.evaluate((el) => {
      const ctx = el.getContext("2d"),
        d = ctx.getImageData(0, 0, el.width, el.height).data;
      let n = 0,
        checksum = 0;
      for (let i = 0; i < d.length; i += 40) {
        if (d[i] > 15) n++;
        checksum = (checksum * 31 + d[i]) | 0;
      }
      return { n, checksum };
    });
  const screenshot = async (name) => {
    await page.waitForTimeout(250);
    const dst = path.join(root, name + ".png");
    try {
      await page.screenshot({ path: dst, timeout: 5000 });
    } catch {
      const data = await app.evaluate(async ({ BrowserWindow }) =>
        (
          await BrowserWindow.getAllWindows()[0].webContents.capturePage()
        ).toDataURL(),
      );
      fs.writeFileSync(dst, Buffer.from(data.split(",")[1], "base64"));
    }
  };
  try {
    console.log("output", root);
    await click("加入剪辑素材库");
    await click("视频剪辑");
    assert.equal(await page.locator(".layerRow").count(), 0);
    await title("追加到时间线").click();
    await click("添加字幕");
    await page.locator(".inspector textarea").fill("山  海  之  间");
    await title("图层名称").fill("片名 · 二维");
    await number("Y %", -10);
    await title("开启 3D 图层").last().click();
    await title("图层名称").fill("群山 · 远景");
    await canvas.waitFor();
    await page.waitForTimeout(500);
    const initial = await pixels();
    assert(initial.n > 40000, JSON.stringify(initial));
    await number("Z px", 480);
    const smaller = await pixels();
    assert(smaller.n < initial.n * 0.8);
    await number("Y 旋转 °", 11);
    assert.notEqual((await pixels()).checksum, smaller.checksum);
    await number("Z px", -260);
    await number("Y 旋转 °", -4);
    await page.keyboard.press("p");
    await title("动画 · 位置 Z (Alt 点击表达式)").click();
    await seek(3);
    await number("数值 · 位置 Z", -340);
    assert.equal(await page.locator("[data-prop=depth] .marker").count(), 2);
    assert.equal(await page.locator("[data-prop=x] .marker").count(), 0);
    await seek(0);
    await click("摄像机");
    await title("当前属性").selectOption("focal");
    await title("添加关键帧").click();
    const start = await pixels();
    await seek(3);
    await number("焦距 mm", 44);
    assert.notEqual(start.checksum, (await pixels()).checksum);
    await seek(1);
    await number("X %", 1.5);
    await page.keyboard.press("u");
    await page.locator(".timeline").evaluate((el) => (el.scrollTop = 0));
    await page.locator(".toast").waitFor({ state: "hidden" });
    await screenshot("camera");
    await page.locator('.layerSelect[title="群山 · 远景"]').click();
    const before = await pixels();
    await title("湍流置换").click();
    const after = await pixels();
    assert.notEqual(before.checksum, after.checksum);
    await title("表达式 · 演化").click();
    await number("表达式 · 演化", "1 / 0");
    await page.getByRole("alert").waitFor();
    await number("表达式 · 演化", "time * 135");
    await page.getByRole("alert").waitFor({ state: "hidden" });
    assert.equal(await page.getByLabel("数值 · 演化").inputValue(), "135");
    assert.notEqual((await pixels()).checksum, after.checksum);
    await seek(0);
    await title("动画 · 数量 (Alt 点击表达式)").click();
    await seek(2);
    await number("数值 · 数量", 125);
    await seek(3.5);
    await number("数值 · 数量", 10);
    await seek(1.5);
    await click("Flow");
    await title("曲线属性").selectOption("amount");
    await click("柔和");
    await click("应用曲线");
    await page.locator(".timeline").evaluate((el) => (el.scrollTop = 0));
    await page.locator(".inspector").evaluate((el) => (el.scrollTop = 0));
    await screenshot("flow");
    await click("属性");
    await page.locator(".inspector").evaluate((el) => (el.scrollTop = 60));
    await screenshot("turbulence");
    const size = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }));
    await page.setViewportSize({ width: 1060, height: 655 });
    assert((await pixels()).n > 30000);
    await screenshot("compact");
    await page.setViewportSize(size);
    const file = path.join(root, "lens.mp4");
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ filePath });
    }, file);
    console.log(
      "PASS: 3D size, perspective, channels, camera, Flow, expression validation, turbulence",
      initial,
      smaller,
      after,
    );
    await page.locator(".toast").waitFor({ state: "hidden" });
    await click("导出");
    await page.locator(".toast").waitFor({ timeout: 120000 });
    assert.match(await page.locator(".toast").innerText(), /已导出/);
    const meta = await inspect(ff, file);
    assert(meta.visual && meta.audio && Math.abs(meta.duration - 4) < 0.05);
    const frame = path.join(root, "frame.rgb");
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
      frame,
    ]);
    const rgb = fs.readFileSync(frame);
    assert.equal(rgb.length, 1920 * 1080 * 3);
    // The desktop playhead can move during export. Compare the same instant as -ss.
    await seek(1.5);
    await page
      .locator(".transport small")
      .first()
      .filter({ hasText: /^1\.50 \/ / })
      .waitFor();
    const preview = await canvas.evaluate((el) => {
      const data = el.getContext("2d").getImageData(0, 0, 960, 540).data;
      return Array.from(
        { length: 4800 },
        (_, i) => data[(Math.floor(i / 80) * 9 * 960 + (i % 80) * 12) * 4],
      );
    });
    const error =
      preview.reduce(
        (s, v, i) =>
          s +
          Math.abs(
            v - rgb[(Math.floor(i / 80) * 18 * 1920 + (i % 80) * 24) * 3],
          ),
        0,
      ) / preview.length;
    assert(error < 9, `preview mismatch ${error}`);
    await click("AI 创作画布");
    await click("视频剪辑");
    assert.equal(
      await page.getByLabel("表达式 · 演化", { exact: true }).inputValue(),
      "time * 135",
    );
    assert.equal(await page.locator("[data-prop=amount] .marker").count(), 3);
    await title("表达式 · 演化").click();
    await title("表达式 · 演化").click();
    assert.equal(
      await page.getByLabel("表达式 · 演化", { exact: true }).inputValue(),
      "time * 135",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS: 1080p export matches preview, mean red difference",
      error,
    );
  } catch (e) {
    await screenshot("failure").catch(() => {});
    throw e;
  } finally {
    await app.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
