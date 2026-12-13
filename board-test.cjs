const { _electron: electron } = require("playwright-core"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = fs.mkdtempSync(path.resolve("..", "board-check-"));
async function test() {
  const exe = process.argv[2];
  const app = await electron.launch({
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
  const page = await app.firstWindow();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("error", e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.log("console", m.text());
  });
  console.log(root);
  const mouse = page.mouse,
    key = (s) => page.keyboard.press(s),
    wait = (n = 100) => page.waitForTimeout(n),
    loc = (s) => page.locator(s),
    nodes = loc(".node"),
    name = loc(".nodeName").first(),
    input = loc(".nodeTitle input"),
    menu = loc(".boardMenu"),
    pane = loc(".react-flow__pane");
  const drag = async (x, y, a, b, button = "left") => {
    await mouse.move(x, y);
    await mouse.down({ button });
    await mouse.move(a, b, { steps: 14 });
    await mouse.up({ button });
    await wait(110);
  };
  const grab = async (el, dx, dy) => {
    const { x, y, width, height } = await el.boundingBox();
    await drag(
      x + width / 2,
      y + height / 2,
      x + width / 2 + dx,
      y + height / 2 + dy,
    );
  };
  const shot = (name) =>
    page.screenshot({ path: path.join(root, name + ".png") });
  const transform = () =>
    loc(".react-flow__viewport").evaluate((el) => el.style.transform);
  try {
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.webContents.setBackgroundThrottling(false);
      win.setContentSize(1480, 880);
    });
    await name.waitFor();
    await wait(700);
    const bounds = await pane.boundingBox();
    const x = bounds.width - 152,
      y = 260;
    const before = await transform();
    await mouse.dblclick(x, y);
    await menu.waitFor();
    await wait(250);
    await shot("quick");
    assert.equal(await transform(), before);
    assert.equal(await nodes.count(), 3);
    await key("Escape");
    assert.equal(await menu.count(), 0);
    await name.click();
    assert.equal(await input.count(), 0);
    const origin = await name.boundingBox();
    await grab(name, 65, 30);
    let moved = await name.boundingBox();
    assert(
      Math.abs(moved.x - origin.x - 65) < 7,
      JSON.stringify([origin, moved]),
    );
    assert.equal(await input.count(), 0);
    await key("Control+z");
    await wait();
    assert(Math.abs((await name.boundingBox()).x - origin.x) < 3);
    await key("Control+Shift+z");
    await wait();
    assert(Math.abs((await name.boundingBox()).x - moved.x) < 3);
    await grab(loc(".heroMedia").first(), -60, -35);
    assert.equal(await loc(".compare").count(), 0);
    assert(Math.abs((await name.boundingBox()).x - origin.x - 5) < 8);
    await name.dblclick();
    await input.waitFor();
    await input.fill("测试重命名");
    await key("Escape");
    await wait();
    assert.equal(await name.textContent(), "山海之间 · 参考图");
    await key("F2");
    await input.waitFor();
    await input.fill("测试重命名");
    await key("Enter");
    await wait();
    assert.equal(await name.textContent(), "测试重命名");
    await loc(".heroMedia").first().dblclick();
    await loc(".compare").waitFor();
    await key("Escape");
    console.log(
      "PASS quick menu, no zoom, name / media drag, undo redo, double click, F2, Escape, preview",
    );
    await mouse.dblclick(x, y + 80);
    await menu.waitFor();
    await key("Enter");
    await wait(390);
    assert.equal(await nodes.count(), 4);
    assert.equal(await transform(), before);
    const next = nodes.last(),
      img = next.locator(".placeholder");
    await img.waitFor();
    const nb = await next.boundingBox();
    assert(Math.abs(nb.x + nb.width / 2 - x) < 4);
    await grab(img, -35, 64);
    assert(Math.abs((await next.boundingBox()).y - nb.y - 64) < 8);
    assert.equal(await input.count(), 0);
    await next.locator("textarea").fill("海浪，电影画面");
    await key("i");
    await key("t");
    await key("v");
    await key("Backspace");
    assert.equal(await nodes.count(), 4);
    await key("Escape");
    await next.locator("textarea").focus();
    await key("Shift+Digit2");
    await loc(".referencePicker input").waitFor();
    await shot("reference");
    await key("Enter");
    await wait();
    assert.equal(await loc(".react-flow__edge").count(), 3);
    await next.locator('button[title="引用画布节点 @"]').click();
    await loc(".referencePicker button")
      .filter({ hasText: "移除引用" })
      .first()
      .click();
    await wait();
    assert.equal(await loc(".react-flow__edge").count(), 2);
    await key("Escape");
    console.log("PASS reference picker, keyboard, add and detach");
    await key("Control+d");
    await wait();
    assert.equal(await nodes.count(), 5);
    await key("Delete");
    await wait();
    assert.equal(await nodes.count(), 4);
    await key("Control+f");
    await loc(".boardSearch input").fill("海浪");
    await key("Enter");
    await wait(490);
    assert.equal(await loc(".node.chosen").count(), 1);
    console.log(
      "PASS image at cursor, placeholder drag, typing isolation, duplicate, search",
    );
    await page.locator(".project").click();
    await page.getByText("新建项目", { exact: true }).click();
    await wait(450);
    await mouse.move(330, 390);
    await key("n");
    await menu.waitFor();
    await key("Escape");
    await loc(".railAdd").click();
    await menu.waitFor();
    await key("Escape");
    await key("m");
    await wait();
    assert.equal(
      await loc(".boardDock button").nth(1).getAttribute("aria-pressed"),
      "true",
    );
    await key("m");
    await wait();
    await key("f");
    await loc(".boardSearch input").waitFor();
    await key("Escape");
    await key("Shift+Slash");
    await loc(".boardKeys").waitFor();
    await shot("help");
    await key("Escape");
    await wait();
    await mouse.move(330, 390);
    for (const letter of ["i", "v", "t"]) {
      await key(letter);
      await wait();
      assert.equal(await nodes.count(), 1);
      await key("Control+z");
      await wait();
      assert.equal(await nodes.count(), 0);
    }
    console.log(
      "PASS direct creation I/V/T, N, M, F, ?, toolbar menu, typing isolation",
    );
    await mouse.dblclick(330, 390);
    await menu.waitFor();
    await key("t");
    await wait(350);
    assert.equal(await nodes.count(), 1);
    assert.equal(await name.textContent(), "提示词");
    const src = loc(".react-flow__handle-right").first();
    let h = await src.boundingBox();
    await drag(h.x + h.width / 2, h.y + h.height / 2, 650, 380);
    await menu.waitFor();
    await shot("connected");
    await key("i");
    await wait(360);
    assert.equal(await nodes.count(), 2);
    assert.equal(await loc(".react-flow__edge").count(), 1);
    await key("Control+z");
    await wait();
    assert.equal(await nodes.count(), 1);
    assert.equal(await loc(".react-flow__edge").count(), 0);
    await key("Control+y");
    await wait();
    assert.equal(await nodes.count(), 2);
    assert.equal(await loc(".react-flow__edge").count(), 1);
    await src.click();
    await menu.waitFor();
    await key("Escape");
    await wait();
    await mouse.move(125, 210);
    await drag(125, 210, 1040, 585);
    assert.equal(await loc(".node.chosen").count(), 2);
    await key("Control+d");
    await wait();
    assert.equal(await nodes.count(), 4);
    assert.equal(await loc(".react-flow__edge").count(), 2);
    await key("Control+z");
    await wait();
    assert.equal(await nodes.count(), 2);
    const many = loc(".multiLink");
    await many.waitFor();
    const m = await many.boundingBox();
    await drag(m.x + m.width / 2, m.y + m.height / 2, 1080, 595);
    await menu.waitFor();
    await shot("multi");
    await key("v");
    await wait(480);
    assert.equal(await nodes.count(), 3);
    assert.equal(await loc(".react-flow__edge").count(), 3);
    await key("Control+z");
    await wait();
    assert.equal(await nodes.count(), 2);
    assert.equal(await loc(".react-flow__edge").count(), 1);
    await key("Escape");
    await wait();
    await mouse.move(1030, 430);
    await key("v");
    await wait(300);
    await drag(125, 210, 710, 535);
    assert.equal(await loc(".node.chosen").count(), 2);
    const existingHandle = await many.boundingBox();
    const existingBody = await nodes
      .last()
      .locator(".placeholder")
      .boundingBox();
    const join = () =>
      drag(
        existingHandle.x + existingHandle.width / 2,
        existingHandle.y + existingHandle.height / 2,
        existingBody.x + 225,
        existingBody.y + 80,
      );
    await join();
    assert.equal(await loc(".react-flow__edge").count(), 3);
    await join();
    assert.equal(await loc(".react-flow__edge").count(), 3);
    await key("Control+z");
    await wait();
    assert.equal(await loc(".react-flow__edge").count(), 1);
    await key("Control+z");
    await wait();
    assert.equal(await nodes.count(), 2);
    console.log(
      "PASS connect selection to existing card, ignore duplicate links, undo in one step",
    );
    const overviewOrigin = await transform();
    await key("Control+j");
    await wait(450);
    assert.notEqual(await transform(), overviewOrigin);
    await key("Control+j");
    await wait(450);
    assert.equal(await transform(), overviewOrigin);
    await key("Control+Equal");
    await wait(300);
    assert.notEqual(await transform(), overviewOrigin);
    await key("Control+Minus");
    await wait(320);
    await key("Escape");
    await wait();
    await mouse.move(160, 650);
    await key("t");
    await wait(300);
    const port = await loc(".react-flow__handle-right").last().boundingBox();
    const body = await nodes.nth(1).locator(".placeholder").boundingBox();
    await drag(
      port.x + port.width / 2,
      port.y + port.height / 2,
      body.x + body.width / 2,
      body.y + body.height / 2,
    );
    assert.equal(await loc(".react-flow__edge").count(), 2);
    await key("Control+z");
    await wait();
    assert.equal(await loc(".react-flow__edge").count(), 1);
    await key("Control+z");
    await wait();
    assert.equal(await nodes.count(), 2);
    console.log(
      "PASS multi-input creation and undo, overview restore, zoom, linking to whole card",
    );
    await mouse.click(125, 680);
    await wait();
    const tr = await transform();
    await page.keyboard.down("Space");
    await wait();
    await drag(140, 695, 210, 720);
    await page.keyboard.up("Space");
    await wait();
    assert.notEqual(await transform(), tr);
    console.log(
      "PASS port click, marquee select, connected duplicate, Space-pan",
    );
    await mouse.click(850, 700, { button: "right" });
    await menu.waitFor();
    await key("v");
    await wait();
    assert.equal(await nodes.count(), 3);
    await key("Control+z");
    await wait();
    assert.equal(await nodes.count(), 2);
    const vp = await transform();
    await drag(800, 700, 725, 645, "right");
    assert.notEqual(await transform(), vp);
    assert.equal(await menu.count(), 0);
    console.log(
      "PASS blank project, drag to connect, undo/redo both node and edge, right-click, right-pan",
    );
    const fixture = await page.evaluate(
      async () =>
        (await window.studio.open()).doc.projects[0].nodes[0].data.active,
    );
    const fixturePath = await page.evaluate(
      async (id) =>
        (await window.studio.open()).doc.projects[0].assets[id].path,
      fixture,
    );
    await page.evaluate(() => {
      const el = document.createElement("input");
      el.type = "file";
      el.hidden = true;
      el.id = "fixture";
      document.body.append(el);
    });
    await loc("#fixture").setInputFiles(fixturePath);
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(document.querySelector("#fixture").files[0]);
      document.querySelector(".board").dispatchEvent(
        new DragEvent("drop", {
          dataTransfer: data,
          clientX: 390,
          clientY: 420,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await nodes.nth(2).locator("img").waitFor();
    await wait(350);
    assert.equal(await nodes.count(), 3);
    await key("Control+z");
    await wait();
    assert.equal(await nodes.count(), 2);
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "粘贴测试");
      document.body.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          clipboardData: data,
          cancelable: true,
        }),
      );
    });
    await wait();
    assert.equal(
      await nodes.last().locator("textarea").inputValue(),
      "粘贴测试",
    );
    await page.evaluate(() => {
      const data = new DataTransfer();
      for (const event of ["copy", "paste"])
        document.body.dispatchEvent(
          new ClipboardEvent(event, {
            clipboardData: data,
            cancelable: true,
            bubbles: true,
          }),
        );
    });
    await wait();
    assert.equal(await nodes.count(), 4);
    await key("Control+z");
    await wait();
    await key("Control+z");
    await wait();
    assert.equal(await nodes.count(), 2);
    console.log("PASS file drop, text paste, node copy & paste");
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(1060, 690),
    );
    await wait(300);
    const r = await pane.boundingBox();
    await mouse.dblclick(r.width - 11, r.y + r.height - 31);
    await menu.waitFor();
    const box = await menu.boundingBox();
    assert(
      box.x + box.width <= r.width && box.y + box.height <= r.y + r.height,
    );
    await shot("compact");
    await key("Escape");
    await page.getByText("视频剪辑", { exact: true }).click();
    await page.getByText("AI 创作画布", { exact: true }).click();
    await name.waitFor();
    await wait(300);
    assert.equal(await nodes.count(), 2);
    assert.equal(await loc(".react-flow__edge").count(), 1);
    assert.deepEqual(errors, []);
    console.log("PASS compact window, tab switch, saved graph");
  } catch (e) {
    await shot("failure");
    console.log((await page.locator("body").innerText()).slice(0, 430));
    throw e;
  } finally {
    await app.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
