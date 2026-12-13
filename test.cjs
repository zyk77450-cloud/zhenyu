const { _electron: electron } = require("playwright-core"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const { movie, inspect, execute } = require("./render.cjs");
const root = fs.mkdtempSync(path.resolve("..", "check-")),
  exe = path.resolve("node_modules/electron/dist/electron.exe"),
  ff = path.resolve("node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe");
async function check() {
  const video = path.join(root, "video.mp4"),
    dst = path.join(root, "test.mp4"),
    out = path.join(root, "ui.mp4");
  await execute(ff, [
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=480x270:rate=30",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440",
    "-t",
    "2",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    video,
  ]);
  const meta = await inspect(ff, video);
  assert(meta.visual && meta.audio);
  const a = { path: video, kind: "video", ...meta },
    c = {
      file: a,
      track: 1,
      start: 0,
      len: 1.6,
      x: 0,
      y: 0,
      alpha: 100,
      scale: 100,
      volume: 65,
      speed: 1,
      offset: 0.15,
      fade: 0.1,
      fx: "none",
    };
  await movie(
    ff,
    [
      c,
      {
        ...c,
        track: 0,
        start: 0.2,
        len: 1,
        scale: 34,
        rotation: 18,
        end: { x: 20, y: 10 },
        fx: "mono",
      },
      { ...c, track: 4 },
    ],
    dst,
    root,
  );
  console.log("media", await inspect(ff, dst), root);
  for (const pass of [0, 1]) {
    const app = await electron.launch({
      executablePath: process.argv[2] || exe,
      args: [
        ...(process.argv[2] ? [] : ["."]),
        "--user-data-dir=" + root,
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-gpu",
      ],
      timeout: 20000,
    });
    try {
      const win = await app.firstWindow({ timeout: 10000 });
      win.setDefaultTimeout(15000);
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(
          false,
        ),
      );
      win.on("pageerror", (e) => console.log("page error", e.message));
      win.on("console", (m) => {
        if (m.type() === "error") console.log(m.text());
      });
      await win.waitForTimeout(1600);
      console.log((await win.locator("body").innerText()).slice(0, 240));
      const click = (s) => win.getByText(s, { exact: true }).first().click();
      async function exportAndCheck() {
        const started = Date.now();
        await click("导出");
        const timer = setInterval(async () => {
          console.log(
            "export",
            await win
              .locator("header .primary")
              .innerText()
              .catch(() => ""),
          );
        }, 5000);
        try {
          await win.locator(".toast").waitFor({ timeout: 60000 });
          assert.match(await win.locator(".toast").innerText(), /已导出：/);
          console.log("export ms", Date.now() - started);
        } finally {
          clearInterval(timer);
        }
      }
      if (!pass) {
        await win.screenshot({ path: "../board.png" });
        await click("加入剪辑素材库");
        await app.evaluate(
          ({ dialog }, bytes) => {
            const media = Buffer.from(bytes, "base64");
            global.fetch = async (url, opts) => {
              if (!url.toString().startsWith("https://mock.invalid/"))
                throw Error("unexpected channel");
              if (opts?.method === "POST") {
                await new Promise((r) => setTimeout(r, 600));
                return Response.json({ status: "completed", id: "mock-video" });
              }
              if (url.toString().endsWith("/content"))
                return new Response(media);
              throw Error("unexpected request");
            };
          },
          fs.readFileSync(video, "base64"),
        );
        await win.evaluate(async () => {
          await window.studio.settings({
            base: "https://mock.invalid/v1",
            key: "unit-test",
            video: "mock",
          });
          const { doc } = await window.studio.open();
          const project = doc.projects[0];
          await window.studio.generate({
            project: project.id,
            node: project.nodes[2].id,
            kind: "video",
            title: "测试",
            prompt: "测试",
            seconds: 4,
            ratio: "16:9",
            refs: [project.nodes[0].data.active],
          });
        });
        await click("视频剪辑");
        await win.getByTitle("追加到时间线").click();
        await click("添加字幕");
        await win.locator(".inspector textarea").fill("山海之间，日落有声。");
        await win.waitForTimeout(7600);
        await win.locator(".toast").waitFor({ state: "hidden" });
        await win.getByTitle("新建空对象", { exact: false }).click();
        const parents = win.locator(".trackName select");
        await parents.nth(1).selectOption({ label: "空对象 1" });
        const whip = await win.locator(".trackName .whip").nth(2).boundingBox();
        const parent = await win
          .locator(".trackName .layerSelect")
          .first()
          .boundingBox();
        await win.mouse.move(whip.x + 8, whip.y + 9);
        await win.mouse.down();
        await win.mouse.move(parent.x + 30, parent.y + 10, { steps: 6 });
        await win.mouse.up();
        assert.equal(
          await parents.nth(2).inputValue(),
          await parents.nth(1).inputValue(),
        );
        for (const prop of ["x", "y", "rotation", "scale"]) {
          await win.getByTitle("当前属性").selectOption(prop);
          await win.getByTitle("添加关键帧").click();
        }
        const editNumber = async (name, v) => {
          const input = win.getByLabel(name, { exact: true });
          await input.fill(v);
          await input.press("Enter");
        };
        await win.locator(".ruler").click({ position: { x: 144, y: 12 } });
        await editNumber("缩放 %", "117");
        await editNumber("旋转 °", "-3");
        await editNumber("X %", "3");
        await editNumber("Y %", "-4");
        await win.locator(".ruler").click({ position: { x: 279, y: 12 } });
        await editNumber("缩放 %", "104");
        await editNumber("旋转 °", "0");
        await editNumber("X %", "-1");
        await editNumber("Y %", "-1");
        await win.getByTitle("上一关键帧").click();
        const mark = await win.locator(".marker").nth(1).boundingBox();
        await win.mouse.move(mark.x + 6, mark.y + 6);
        await win.mouse.down();
        await win.mouse.move(mark.x + 42, mark.y + 6, { steps: 6 });
        await win.mouse.up();
        assert.match(
          await win.locator(".transport small").first().innerText(),
          /^2\.50/,
        );
        await win.getByTitle("撤销").click();
        await win.locator(".marker").nth(1).click();
        await win.waitForTimeout(450);
        assert.equal(await win.locator(".marker").count(), 12);
        assert.match(
          await win.locator(".picture img").first().getAttribute("style"),
          /rotate\(-3deg\)/,
        );
        await win.screenshot({ path: "../edit.png" });
        await click("Motion");
        await win.getByTitle("锚点 · 左上").click();
        await win.getByTitle("锚点 · 中心").click();
        await click("弹性");
        await win.screenshot({ path: "../motion.png" });
        await win.locator(".ruler").click({ position: { x: 72, y: 12 } });
        await click("Flow");
        await click("柔和");
        const knob = await win.locator(".knob").first().boundingBox();
        await win.mouse.move(knob.x + 5, knob.y + 5);
        await win.mouse.down();
        await win.mouse.move(knob.x - 29, knob.y - 9, { steps: 6 });
        await win.mouse.up();
        assert(+(await win.getByTitle("X1").inputValue()) < 0.4);
        await click("应用曲线");
        await win.getByPlaceholder("项目曲线名称").fill("山海推镜");
        await win.getByTitle("保存曲线").click();
        await win.locator(".inspector").evaluate((el) => (el.scrollTop = 0));
        await win.screenshot({ path: "../flow.png" });
        const size = await win.evaluate(() => ({
          width: innerWidth,
          height: innerHeight,
        }));
        await win.setViewportSize({ width: 1060, height: 655 });
        assert(
          await win
            .locator(".tools")
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
        );
        await win.screenshot({ path: "../compact.png" });
        await win.setViewportSize(size);
        await win.locator(".trackName .layerSelect").nth(1).click();
        await win.getByTitle("复制图层 (Ctrl+D)").click();
        await win.getByTitle("混合模式").selectOption("screen");
        await win.getByTitle("蒙版形状").selectOption("ellipse");
        assert.match(
          await win.locator(".picture img").last().getAttribute("style"),
          /ellipse/,
        );
        await win.getByTitle("图层下移").click();
        assert.match(
          await win.locator(".layerSelect").nth(2).innerText(),
          /副本/,
        );
        await win.getByTitle("图层上移").click();
        assert.match(
          await win.locator(".layerSelect").nth(1).innerText(),
          /副本/,
        );
        await win.getByTitle("删除", { exact: true }).click();
        await win.locator(".trackName .layerSelect").nth(1).click();
        await win.locator(".ruler").click({ position: { x: 1, y: 12 } });
        await click("Motion");
        await click("弹入");
        await win.keyboard.press("u");
        assert.equal(await win.locator("[data-prop=alpha] .marker").count(), 2);
        assert.equal(await win.locator(".tiles>*").count(), 1);
        assert.equal(
          await win.evaluate(
            async () => (await window.studio.jobs())[0].status,
          ),
          "done",
        );
        await app.evaluate(({ dialog }, filePath) => {
          dialog.showSaveDialog = async () => ({ filePath });
        }, out);
        await exportAndCheck();
        const exported = await inspect(ff, out);
        assert(
          exported.visual &&
            exported.audio &&
            Math.abs(exported.duration - 4) < 1 / 30,
        );
        await win.locator(".toast").waitFor({ state: "hidden" });
        await click("复制动画");
        await win.locator(".ruler").click({ position: { x: 0, y: 12 } });
        await win.getByTitle("新建调整层").click();
        await win
          .locator(".inspector label")
          .filter({ hasText: "饱和度" })
          .locator("input")
          .press("Home");
        assert.match(
          await win
            .locator(".inspector label")
            .filter({ hasText: "饱和度" })
            .locator("input")
            .inputValue(),
          /^0$/,
        );
        await win.getByTitle("新建形状层").click();
        await win.getByTitle("形状类型").selectOption("circle");
        await click("Motion");
        await click("粘贴动画");
        await win.keyboard.press("u");
        assert.equal(await win.locator("[data-prop=alpha] .marker").count(), 4);
        await win.getByTitle("撤销").click();
        await click("旋入");
        await win.locator(".ruler").click({ position: { x: 216, y: 12 } });
        await click("退场");
        await click("滑出");
        assert.equal(await win.locator("[data-prop=alpha] .marker").count(), 6);
        const blur = win.getByTitle("导出变换运动模糊");
        await blur.selectOption("180");
        await win.getByTitle("预合成 (Ctrl+Shift+C)").click();
        await win.getByLabel("合成名称").fill("山海 · 预合成");
        await click("建立合成");
        await win.locator(".nestedPicture").waitFor({ state: "attached" });
        assert.equal(await win.locator(".clip").count(), 1);
        await win.getByTitle("进入预合成").click();
        assert.equal(await win.locator(".layerRow").count(), 5);
        await win.locator('.layerSelect[title="形状层"]').click();
        await win.getByTitle("图层名称", { exact: true }).fill("旋入椭圆");
        await win.getByTitle("返回上级 · 山海 · 预合成").click();
        await win.locator('.layerSelect[title="山海 · 预合成"]').dblclick();
        await win.locator('.layerSelect[title="旋入椭圆"]').waitFor();
        await win.getByTitle("返回上级 · 山海 · 预合成").click();
        await win.locator('.layerSelect[title="山海 · 预合成"]').click();
        await win.locator(".ruler").click({ position: { x: 144, y: 12 } });
        assert.equal(await win.getByTitle("替换选中镜头").count(), 0);
        await win.locator(".toast").waitFor({ state: "hidden" });
        await win.screenshot({ path: "../precomp.png" });
        const graded = path.join(root, "graded.mp4");
        await app.evaluate(({ dialog }, filePath) => {
          dialog.showSaveDialog = async () => ({ filePath });
        }, graded);
        await win.locator(".toast").waitFor({ state: "hidden" });
        await exportAndCheck();
        const pixels = path.join(root, "sample.rgb");
        await execute(ff, [
          "-ss",
          "2",
          "-i",
          graded,
          "-frames:v",
          "1",
          "-pix_fmt",
          "rgb24",
          "-f",
          "rawvideo",
          pixels,
        ]);
        const rgb = fs.readFileSync(pixels);
        assert.equal(rgb.length, 1920 * 1080 * 3);
        function color(x, y) {
          const i = (1920 * y + x) * 3;
          return [...rgb.subarray(i, i + 3)];
        }
        const center = color(960, 540),
          sky = color(500, 200);
        assert(center[1] - center[2] > 40, `shape: ${center}`);
        assert(Math.max(...sky) - Math.min(...sky) < 6, `grade: ${sky}`);
        console.log(
          "PASS: 1080p shape, grade, animation clipboard, shutter export",
          center,
          sky,
        );
        await blur.selectOption("0");
        await win.getByTitle("进入预合成").click();
        await win.locator('.layerSelect[title="旋入椭圆"]').click();
        await win.getByTitle("删除", { exact: true }).click();
        await win.locator('.layerSelect[title="调整层"]').click();
        await win.getByTitle("删除", { exact: true }).click();
        await click("AI 创作画布");
        await win.locator(".heroMedia video").waitFor();
        await win.getByTitle("移除节点").first().click();
        await click("视频剪辑");
        await win.waitForTimeout(500);
      }
      assert.equal(await win.locator(".clip").count(), 2);
      await win.locator(".layerSelect").first().click();
      await win.keyboard.press("u");
      assert.equal(await win.locator("[data-prop=x] .marker").count(), 3);
      assert.equal(
        await win
          .locator(".trackName select")
          .evaluateAll((els) => els.filter((el) => el.value).length),
        2,
      );
      assert.equal(await win.locator(".tiles img").count(), 1);
      assert(
        await win.locator(".tiles img").evaluate((i) => i.naturalWidth > 0),
      );
      if (pass) {
        await win.locator(".trackName .layerSelect").first().click();
        await click("Flow");
        assert.equal(await win.getByTitle("山海推镜").count(), 1);
        assert(+(await win.getByTitle("X1").inputValue()) < 0.4);
        console.log(
          "PASS: Flow drag, preset restore, Motion animation, mask, blend, reorder",
        );
        await win.evaluate(() => window.studio.settings({ clear: true }));
        await win.locator("header .project").click();
        await click("新建项目");
        await click("视频剪辑");
        assert.equal(await win.locator(".clip").count(), 0);
        await app.evaluate(({ dialog }, file) => {
          dialog.showOpenDialog = async () => ({ filePaths: [file] });
        }, video);
        await click("导入");
        await win.getByTitle("追加到时间线").click();
        await win.locator(".picture video").waitFor();
        await win.locator(".clip").click({ position: { x: 72, y: 10 } });
        await click("分割");
        await win.getByTitle("新建空对象", { exact: false }).click();
        await win
          .locator(".trackName select")
          .nth(1)
          .selectOption({ label: "空对象 1" });
        await app.evaluate(
          ({ dialog }, filePath) => {
            dialog.showSaveDialog = async () => ({ filePath });
          },
          path.join(root, "video-export.mp4"),
        );
        await exportAndCheck();
        assert.equal(await win.locator(".clip").count(), 2);
        const time = await win.locator(".transport small").first().innerText();
        assert.match(time, /^1.0/);
        await click("AI 创作画布");
        assert.equal(await win.locator(".timeline").count(), 0);
        await click("视频剪辑");
        assert.equal(
          await win.locator(".transport small").first().innerText(),
          time,
        );
        assert.equal(await win.locator(".clip").count(), 2);
        await click("AI 精选");
        assert.equal(await win.locator(".tiles>*").count(), 0);
        console.log("PASS: offline import, split, playhead, isolated project");
      }
    } finally {
      await app.close();
    }
  }
  console.log("PASS");
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
