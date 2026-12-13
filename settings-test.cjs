const { _electron: electron } = require("playwright-core");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { execute } = require("./render.cjs");
const root = fs.mkdtempSync(path.resolve("..", "settings-"));
const ff = path.resolve("node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe");
const exe = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve("node_modules/electron/dist/electron.exe");
async function check() {
  console.log(root);
  const video = path.join(root, "fixture.mp4");
  await execute(ff, [
    "-f",
    "lavfi",
    "-i",
    "color=c=teal:size=480x270:rate=30",
    "-t",
    "1",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    video,
  ]);
  for (const pass of [0, 1]) {
    const app = await electron.launch({
      executablePath: exe,
      args: [
        ...(process.argv[2] ? [] : ["."]),
        "--user-data-dir=" + root,
        "--disable-gpu",
        "--disable-renderer-backgrounding",
        "--disable-backgrounding-occluded-windows",
      ],
    });
    try {
      const win = await app.firstWindow();
      win.setDefaultTimeout(12000);
      win.on("pageerror", (e) => console.error(e.message));
      await win.getByTitle("设置", { exact: true }).waitFor();
      await win.waitForTimeout(600);
      const fixture = await win.evaluate(
        async () => (await window.studio.open()).doc.projects[0],
      );
      await app.evaluate(
        (_, { png, mp4, pass }) => {
          global.requests = [];
          global.fetch = async (url, opts = {}) => {
            const u = new URL(url),
              p = u.pathname;
            const auth = opts.headers?.Authorization;
            global.requests.push([opts.method, p]);
            if (u.hostname === "media.invalid" && !auth && p === "/clip")
              return new Response(Buffer.from(mp4, "base64"));
            if (
              u.hostname === "media.invalid" &&
              !auth &&
              p === "/image" &&
              u.search === "?private=mock"
            )
              return new Response(Buffer.from(png, "base64"));
            if (
              u.origin !== "https://api.huanling.icu" ||
              auth !==
                `Bearer ${p.startsWith("/v1/images/") ? "mock-images" : "mock-video"}`
            )
              return Response.json(
                { error: { message: "wrong group" } },
                { status: 403 },
              );
            if (p === "/v1/images/models")
              return Response.json({
                data: [
                  { id: "gpt-image-2" },
                  {
                    id: "midjourney-4-v7",
                    image_capability: {
                      outputs: 4,
                      resolutions: ["1K"],
                      max_references: 4,
                    },
                  },
                ],
              });
            if (p === "/v1/videos/models")
              return Response.json({
                data: [
                  {
                    id: "seedance-2.5-job-h",
                    durations: [5, 10],
                    resolutions: ["720p", "1080p"],
                    aspect_ratios: ["9:16", "16:9"],
                  },
                ],
              });
            if (p === "/v1/images/generations")
              return Response.json({
                data: Array.from({ length: 4 }, () => ({ b64_json: png })),
              });
            if (
              p === "/v1/images/generations/async" &&
              !pass &&
              opts.method === "POST"
            )
              return Response.json(
                {
                  task_id: "imgtask_123",
                  status: "processing",
                  poll_url: "/v1/images/tasks/imgtask_123",
                  expires_at: Math.floor(Date.now() / 1000) + 86400,
                },
                { status: 202, headers: { "Retry-After": "30" } },
              );
            if (
              p === "/v1/images/tasks/imgtask_123" &&
              pass &&
              opts.method === "GET"
            )
              return Response.json({
                status: "completed",
                task_id: "imgtask_123",
                result: {
                  data: [{ url: "https://media.invalid/image?private=mock" }],
                },
              });
            if (p === "/v1/video-uploads")
              return Response.json({
                id: "vu_1",
                offset: 0,
                chunk_bytes: 4194304,
              });
            if (p === "/v1/video-uploads/vu_1/0")
              return Response.json({
                url: "https://media.invalid/reference?private=mock",
              });
            if (p.startsWith("/v1/videos/requests/")) {
              if (pass === 0 && opts.method === "POST")
                return Response.json({ state: "dispatching" }, { status: 202 });
              if (pass === 1 && opts.method === "GET")
                return Response.json({
                  state: "accepted",
                  remote_id: "uv_test",
                });
            }
            if (p === "/v1/videos/uv_test")
              return Response.json({
                status: "completed",
                video_url: "https://media.invalid/clip?private=mock",
              });
            return Response.json(
              { error: { message: "unexpected request" } },
              { status: 400 },
            );
          };
        },
        {
          png: fs.readFileSync(Object.values(fixture.assets)[0].path, "base64"),
          mp4: fs.readFileSync(video, "base64"),
          pass,
        },
      );
      const click = (s) => win.getByText(s, { exact: true }).first().click();
      const open = () =>
        win.evaluate(async () => (await window.studio.open()).config);
      const pollJobs = async (test) => {
        const end = Date.now() + 20000;
        while (Date.now() < end) {
          const jobs = await win.evaluate(() => window.studio.jobs());
          if (test(jobs)) return jobs;
          await win.waitForTimeout(150);
        }
        console.log(await app.evaluate(() => global.requests));
        throw Error(
          JSON.stringify(await win.evaluate(() => window.studio.jobs())),
        );
      };
      const config = await open();
      assert.equal(config.provider, "huanling");
      assert.equal(config.hasKey, !!pass);
      assert.equal(config.hasVideoKey, !!pass);
      assert(!JSON.stringify(config).includes("mock-"));
      if (!pass) {
        await win.getByTitle("设置", { exact: true }).click();
        await win.locator(".modelSettings").waitFor();
        assert.equal(await win.getByLabel("生图协议").inputValue(), "standard");
        await win.getByLabel("生图协议").selectOption("async");
        await win.screenshot({ path: path.join(root, "settings.png") });
        await win.getByLabel("生图协议").selectOption("standard");
        await win.getByLabel("生图 API Key").fill("mock-images");
        await win.getByLabel("视频 API Key").fill("mock-video");
        await click("保存并获取模型");
        await win.getByText("2 个模型", { exact: true }).waitFor();
        await win.getByLabel("生图模型").selectOption("midjourney-4-v7");
        assert.equal(await win.getByLabel("视频 API Key").inputValue(), "");
        await click("保存设置");
        const requests = await app.evaluate(() => global.requests);
        assert.deepEqual(requests.map((x) => x[1]).sort(), [
          "/v1/images/models",
          "/v1/videos/models",
        ]);
        await win.locator('.rail [title="图片"]').click();
        await win.waitForTimeout(750);
        await win
          .locator('.node textarea[placeholder="输入提示词…"]')
          .last()
          .fill("测试多图");
        win.on("dialog", (d) => d.accept());
        await win.getByText("生成", { exact: true }).last().click();
        await win
          .locator('select[title="历史版本"] option:nth-child(4)')
          .last()
          .waitFor({ state: "attached" });
        await win.waitForTimeout(500);
        await win.screenshot({ path: path.join(root, "versions.png") });
        // Undo the last prompt edit, not the four background results that arrived later.
        const prompt = win
          .locator('.node textarea[placeholder="输入提示词…"]')
          .last();
        await win.getByTitle("撤销 Ctrl+Z").click();
        assert.equal(await prompt.inputValue(), "");
        assert.equal(
          await win
            .locator('.node.chosen select[title="历史版本"] option')
            .count(),
          4,
        );
        await win.getByTitle("重做 Ctrl+Shift+Z").click();
        assert.equal(await prompt.inputValue(), "测试多图");
        assert.equal(
          await win
            .locator('.node.chosen select[title="历史版本"] option')
            .count(),
          4,
        );
        console.log("PASS: four background versions survive undo and redo");
        assert.equal(
          (
            await win.evaluate(
              async () => (await window.studio.open()).doc.projects[0].picks,
            )
          ).length,
          0,
        );
        await win.getByTitle("设置", { exact: true }).click();
        await win.getByLabel("生图协议").selectOption("async");
        await win.getByLabel("生图模型").selectOption("gpt-image-2");
        await click("保存设置");
        await win.getByText("生成", { exact: true }).last().click();
        await pollJobs((jobs) =>
          jobs.some(
            (j) =>
              j.remote === "imgtask_123" &&
              j.status === "running" &&
              j.expiresAt,
          ),
        );
        await win.getByText("生成", { exact: true }).first().click();
        await pollJobs((jobs) =>
          jobs.some((j) => j.receiptState === "dispatching"),
        );
        await win.waitForTimeout(250);
        const calls = await app.evaluate(() => global.requests);
        assert.equal(
          calls.filter(([m, p]) => m === "POST" && p.endsWith("/async")).length,
          1,
        );
        assert.equal(
          calls.filter(([m, p]) => m === "POST" && p.includes("/requests/"))
            .length,
          1,
        );
        console.log(
          "PASS: separate credentials, model directories, four versions, manual picks, async image + video receipts persisted",
        );
      } else {
        assert.equal(config.image, "gpt-image-2");
        assert.equal(config.imageProtocol, "async");
        const previous = await win.evaluate(() => window.studio.jobs());
        const pending = previous.find((j) => j.remote === "imgtask_123");
        assert(pending.canResume);
        await win.evaluate(
          (c) => window.studio.settings({ ...c, key: "mock-other" }),
          config,
        );
        await assert.rejects(
          win.evaluate((id) => window.studio.resume(id), pending.id),
          /原分组密钥/,
        );
        await win.evaluate(
          (c) => window.studio.settings({ ...c, key: "mock-images" }),
          config,
        );
        await click("任务");
        await win
          .locator(".task")
          .filter({ hasText: "imgtask_123" })
          .getByText("继续查询")
          .click();
        await win
          .locator(".task")
          .filter({ hasText: "seedance" })
          .getByText("继续查询")
          .click();
        await pollJobs(
          (jobs) =>
            jobs.some((j) => j.kind === "video" && j.status === "done") &&
            jobs.some(
              (j) =>
                j.remote === "imgtask_123" &&
                j.status === "done" &&
                j.assets.length === 1,
            ),
        );
        const tasks = await win.evaluate(async () => window.studio.jobs());
        assert.equal(
          tasks.find((j) => j.kind === "video").assets[0].duration,
          1,
        );
        assert(!JSON.stringify(tasks).includes("private=mock"));
        assert.equal(
          (await app.evaluate(() => global.requests)).filter(
            ([m]) => m === "POST",
          ).length,
          0,
        );
        await win.keyboard.press("Escape");
        await win.getByTitle("设置", { exact: true }).click();
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].setSize(1060, 690),
        );
        await win.waitForTimeout(300);
        await win.screenshot({ path: path.join(root, "compact.png") });
        win.once("dialog", (d) => d.accept());
        await click("清除密钥");
        await win.getByPlaceholder("粘贴视频分组的密钥").waitFor();
        assert.equal((await open()).hasKey, false);
        console.log(
          "PASS: restarted, mismatched key blocked, recovered image and video by GET only, MP4 validated, clear keys",
        );
      }
    } finally {
      await app.close();
    }
  }
  const db = fs.readFileSync(path.join(root, "studio.sqlite"));
  for (const s of ["mock-images", "mock-video", "mock-other", "private=mock"])
    assert(!db.includes(Buffer.from(s)));
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
