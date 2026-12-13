const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const hl = require("./huanling.cjs");
const { migrate, preset, parameters } = require("./profiles.cjs");
const cfg = {
  ...preset,
  key: "fake-image-group",
  videoKey: "fake-video-group",
};
const file = {
  path: __filename,
  kind: "image",
  name: "ref.png",
  mime: "image/png",
};
const job = (kind, model = cfg[kind]) => ({
  provider: "huanling",
  id: randomUUID(),
  kind,
  model,
  prompt: "demo",
  ratio: kind === "image" ? "1:1" : "16:9",
  seconds: 5,
});
const body = (data, status = 200, headers) =>
  Response.json(data, { status, headers });
let steps = [],
  waits = [],
  saved = [],
  log = [],
  fail;
function mock(...sent) {
  steps = sent;
  waits = [];
  saved = [];
  log = [];
  fail = null;
  global.fetch = async (url, opts) => {
    try {
      if (fail) throw fail;
      const u = new URL(url),
        [expected, method, response, check] = steps.shift() || [];
      assert.equal(u.protocol, "https:");
      if (u.hostname === "api.huanling.icu") {
        assert.equal(u.pathname, "/v1/" + expected);
        assert.equal(
          opts.headers.Authorization,
          "Bearer " +
            (expected === "models" || expected.startsWith("images/")
              ? cfg.key
              : cfg.videoKey),
        );
      } else {
        assert.equal(u.href, expected);
        assert(!opts.headers?.Authorization && !opts.headers?.Cookie);
      }
      assert.equal(opts.method || "GET", method);
      assert.equal(opts.redirect, "manual");
      check?.(opts);
      if (response === "disconnect") return Promise.reject(Error("network"));
      return response;
    } catch (e) {
      fail = e;
      throw e;
    }
  };
}
async function run(j, files = []) {
  try {
    await hl.run(
      cfg,
      j,
      files,
      (x) => log.push(structuredClone(x)),
      async (b, i) => {
        saved[i] = b instanceof Response ? await b.text() : b.toString();
        (j.outputs ||= {})[i] = { index: i };
      },
      async (ms) => {
        if (waits.push(ms) > 20) throw Error("polling exceeded");
      },
    );
  } finally {
    if (fail) throw fail;
    assert.equal(steps.length, 0);
  }
}
async function test() {
  assert.deepEqual(migrate(null), preset);
  assert.equal(
    migrate({ base: "https://old.example/v1", key: "saved" }).provider,
    "custom",
  );
  mock(
    [
      "images/models",
      "GET",
      body({
        data: [
          {
            id: "midjourney-4-v7",
            image_capability: { max_references: 4, resolutions: ["1K"] },
          },
        ],
      }),
    ],
    [
      "videos/models",
      "GET",
      body({
        data: [
          {
            id: cfg.video,
            durations: [5, 8],
            resolutions: ["720p", "1080p"],
            aspect_ratios: ["9:16", "16:9"],
            generate_audio: [true, false],
            task_types: ["extend"],
          },
        ],
      }),
    ],
  );
  cfg.catalog = {
    image: await hl.models(cfg, "image"),
    video: await hl.models(cfg, "video"),
  };
  assert.equal(cfg.catalog.image[0].max_references, 4);
  assert.equal(parameters(cfg, { kind: "video", seconds: 4 }).seconds, 5);
  await assert.rejects(
    hl.models({ ...cfg, videoKey: "" }, "video"),
    /视频分组/,
  );
  mock(
    [
      "images/generations",
      "POST",
      body({ data: [{ b64_json: "b25l" }, { url: "https://cdn.invalid/i" }] }),
      (o) => {
        assert.deepEqual(JSON.parse(o.body), {
          model: cfg.image,
          prompt: "demo",
          size: "1024x1024",
          n: 1,
          response_format: "b64_json",
        });
        assert(!o.headers.Prefer);
      },
    ],
    ["https://cdn.invalid/i", "GET", new Response("two")],
  );
  await run(job("image"));
  assert.deepEqual(saved, ["one", "two"]);
  mock([
    "images/edits",
    "POST",
    body({ data: [{ b64_json: "b25l" }] }),
    (o) => assert(o.body.has("image") && !o.headers["Content-Type"]),
  ]);
  await run(job("image"), [file]);
  let j = job("image", "midjourney-4-v7");
  j.resolution = "1K";
  const inspect = (o) => {
    assert.equal(o.headers.Prefer, "respond-async");
    assert.equal(o.headers["Idempotency-Key"], j.id);
    assert.equal(o.body.getAll("image[]").length, 2);
    assert.equal(o.body.get("n"), "4");
    assert(!o.body.has("size"));
    assert.equal(o.body.get("aspect_ratio"), "1:1");
    assert.equal(o.body.get("resolution"), "1K");
    assert.equal(log.at(-1).submitted, true);
  };
  mock(["images/edits", "POST", "disconnect", inspect]);
  await assert.rejects(run(j, [file, file]), /中断/);
  assert(hl.resumable({ ...j, status: "failed" }));
  mock(
    [
      "images/edits",
      "POST",
      body({ status: "in_progress" }, 202, {
        "X-Image-Task-ID": "abc",
        "Retry-After": "3",
      }),
      inspect,
    ],
    ["images/tasks/abc", "GET", body({ status: "in_progress" })],
    [
      "images/tasks/abc",
      "GET",
      body({
        status: "completed",
        result: {
          data: Array.from({ length: 4 }, () => ({ b64_json: "b25l" })),
        },
      }),
    ],
  );
  await run(j, [file, file]);
  assert.equal(saved.length, 4);
  assert.deepEqual(waits, [3000, 4000]);
  j = job("image");
  mock(["images/generations", "POST", "disconnect"]);
  await assert.rejects(run(j), /连接中断/);
  assert(!hl.resumable({ ...j, status: "failed" }));
  j = job("image", "midjourney-4-v7");
  mock(
    [
      "images/generations",
      "POST",
      body(
        {
          data: [
            { b64_json: "b25l" },
            { url: "https://cdn.invalid/missing" },
            { b64_json: "dHdv" },
          ],
        },
        200,
        { "X-Image-Task-ID": "task" },
      ),
    ],
    ["https://cdn.invalid/missing", "GET", new Response(null, { status: 403 })],
  );
  await assert.rejects(run(j), /第 2 张/);
  assert(saved[0] && saved[2]);
  assert.match(j.warning, /3 张/);
  mock([
    "images/tasks/task",
    "GET",
    body({
      status: "completed",
      result: { data: [{}, { b64_json: "Mg==" }, {}] },
    }),
  ]);
  await run(j);
  assert.equal(saved[1], "2");
  assert.equal(saved[0], undefined);
  console.log(
    "PASS: grouped catalog, sync, one/many references, MJ replay, 202, backoff, partial delivery",
  );
  const asyncJob = (model = cfg.image, imageProtocol = "async") => ({
    ...job("image", model),
    imageProtocol,
  });
  const taskPath = "images/tasks/imgtask_A";
  const reply = {
    task_id: "imgtask_A",
    poll_url: `/v1/${taskPath}`,
    status: "processing",
    expires_at: 1797404800,
  };
  const completed = () =>
    body({ status: "completed", result: { data: [{ b64_json: "b25l" }] } });
  const signed = "https://cdn.invalid/image?token=mock%2Fabc&x=7";
  j = asyncJob();
  mock(
    [
      "images/generations/async",
      "POST",
      body(reply, 202, { "Retry-After": "6" }),
      (o) => {
        assert.deepEqual(JSON.parse(o.body), {
          model: j.model,
          prompt: "demo",
          n: 1,
          size: "1024x1024",
          response_format: "url",
        });
        assert(!o.headers.Prefer && !o.headers["Idempotency-Key"]);
      },
    ],
    [
      taskPath,
      "GET",
      "disconnect",
      () => assert.equal(log.at(-1).remote, "imgtask_A"),
    ],
    [taskPath, "GET", body({}, 429, { "Retry-After": "8" })],
    [taskPath, "GET", body({}, 503)],
    [
      taskPath,
      "GET",
      body({ ...reply, result: { data: [{ b64_json: "dHdv" }] } }),
    ],
    [
      taskPath,
      "GET",
      body({
        status: "completed",
        result: { data: [{ url: signed }, { b64_json: "dHdv" }] },
      }),
    ],
    [signed, "GET", new Response("one")],
  );
  await run(j);
  assert.deepEqual(saved, ["one", "two"]);
  assert.equal(j.pollPath, reply.poll_url);
  assert.equal(j.expiresAt, reply.expires_at);
  assert.deepEqual(waits, [6000, 5000, 8000, 11250, 3000]);
  assert(!JSON.stringify(log).includes("mock%2F"));
  j = asyncJob("grok-imagine-image-2.0");
  mock();
  await assert.rejects(run(j, Array(6).fill(file)), /5 张/);
  mock(
    [
      "images/edits/async",
      "POST",
      new Response("{", {
        status: 202,
        headers: { Location: `https://api.huanling.icu/v1/${taskPath}` },
      }),
      (o) => {
        assert(o.body.has("image") && !o.headers["Content-Type"]);
        assert.equal(o.body.get("model"), j.model);
      },
    ],
    [taskPath, "GET", completed()],
  );
  await run(j, [file]);
  assert.equal(j.remote, reply.task_id);
  j = asyncJob();
  mock(["images/generations/async", "POST", "disconnect"]);
  await assert.rejects(run(j), /连接中断/);
  assert(!hl.resumable({ ...j, status: "failed" }));
  mock();
  await assert.rejects(run(j), /重复提交/);
  mock([
    "images/generations/async",
    "POST",
    body({ poll_url: "https://elsewhere.invalid/v1/" + taskPath }, 202),
  ]);
  await assert.rejects(run(asyncJob()), /有效编号/);
  for (const status of ["failed", "interrupted"]) {
    j = asyncJob();
    mock(
      ["images/generations/async", "POST", body(reply, 202)],
      [taskPath, "GET", body({ status })],
    );
    await assert.rejects(run(j), /核对/);
    assert(!hl.resumable({ ...j, status: "failed" }));
  }
  j = asyncJob();
  mock(
    ["images/generations/async", "POST", body(reply, 202)],
    [
      taskPath,
      "GET",
      body({ status: "failed", error: { code: "IMAGE_TASK_DELIVERY_FAILED" } }),
    ],
  );
  await assert.rejects(run(j), /继续查询/);
  assert(hl.resumable({ ...j, status: "failed" }));
  mock([taskPath, "GET", completed()]);
  await run(j);
  const geminiModel = "gemini-3.1-flash-image-preview";
  mock(["models", "GET", body({ data: [{ id: "models/" + geminiModel }] })]);
  assert.deepEqual(
    await hl.models({ ...cfg, imageProtocol: "gemini" }, "image"),
    [{ id: geminiModel }],
  );
  const png = fs.readFileSync("ui/studio.ico");
  const firstPNG = png.indexOf(Buffer.from("89504e470d0a1a0a", "hex"));
  assert(firstPNG >= 0);
  const dir = fs.mkdtempSync(
    require("node:path").join(require("node:os").tmpdir(), "studio-ref-"),
  );
  const temp = require("node:path").join(dir, "sample.png");
  try {
    const ref = png.subarray(firstPNG);
    fs.writeFileSync(temp, ref);
    for (const n of [0, 2]) {
      j = asyncJob("models/" + geminiModel, "gemini");
      mock(
        [
          `images/${n ? "edits" : "generations"}/async`,
          "POST",
          body(reply, 202),
          (o) => {
            assert.deepEqual(JSON.parse(o.body), {
              model: geminiModel,
              contents: [
                {
                  role: "user",
                  parts: [
                    { text: "demo" },
                    ...Array(n).fill({
                      inlineData: {
                        mimeType: "image/png",
                        data: ref.toString("base64"),
                      },
                    }),
                  ],
                },
              ],
              generationConfig: {
                responseModalities: ["TEXT", "IMAGE"],
                imageConfig: { aspectRatio: "1:1", imageSize: "1K" },
              },
            });
          },
        ],
        [taskPath, "GET", completed()],
      );
      await run(j, Array(n).fill({ ...file, path: temp, mime: "image/jpeg" }));
      assert.equal(saved[0], "one");
      assert(!JSON.stringify(log).includes("inlineData"));
    }
  } finally {
    fs.unlinkSync(temp);
    fs.rmdirSync(dir);
  }
  console.log(
    "PASS: GPT/Grok/Gemini async submissions, task-only recovery, no replay, terminal states, native references and URL/Base64 delivery",
  );
  j = job("video");
  j.generateAudio = false;
  const path = "videos/requests/" + j.id,
    b = fs.readFileSync(__filename),
    meta = {
      mime: file.mime,
      sha256: createHash("sha256").update(b).digest("hex"),
      bytes: b.length,
    };
  const start = (offset) => [
    "video-uploads",
    "POST",
    body({ id: "vu_a", offset, chunk_bytes: b.length - 2 }),
    (o) => assert.deepEqual(JSON.parse(o.body), meta),
  ];
  const dest = "https://cdn.invalid/v?part=1&sig=abc%2FX";
  mock(
    start(0),
    [
      "video-uploads/vu_a/0",
      "PUT",
      body({ error: { message: "offset" } }, 409),
      (o) => {
        assert.equal(o.headers["Content-Type"], "application/octet-stream");
        assert(o.body.equals(b.subarray(0, -2)));
      },
    ],
    start(b.length - 2),
    [
      "video-uploads/vu_a/" + (b.length - 2),
      "PUT",
      body({ url: "https://ref.invalid/a" }),
      (o) => assert(o.body.equals(b.subarray(-2))),
    ],
    ["video-uploads", "POST", body({ url: "https://ref.invalid/b" })],
    [
      path,
      "POST",
      "disconnect",
      (o) => {
        assert(log.at(-1).submitted);
        assert.deepEqual(JSON.parse(o.body), {
          model: cfg.video,
          prompt: "demo",
          duration: 5,
          aspect_ratio: "16:9",
          resolution: "720p",
          generate_audio: false,
          media: [
            { role: "first_frame", url: "https://ref.invalid/a" },
            { role: "last_frame", url: "https://ref.invalid/b" },
          ],
        });
      },
    ],
    [path, "GET", body({ state: "unknown" })],
    [path, "GET", body({ state: "accepted", remote_id: "uv_2" })],
    [
      "videos/uv_2",
      "GET",
      body({ error: { message: "slow" } }, 429, { "Retry-After": "8" }),
    ],
    [
      "videos/uv_2",
      "GET",
      body({ status: "in_progress", progress: 20, poll_interval_seconds: 2 }),
    ],
    [
      "videos/uv_2",
      "GET",
      body({
        status: "completed",
        video_url: "",
        content_url: "",
        delivery_error: "proxy_publication_pending",
      }),
    ],
    ["videos/uv_2", "GET", body({ status: "completed", video_url: dest })],
    [dest, "GET", new Response("video")],
  );
  await run(j, [file, file]);
  assert.equal(saved[0], "video");
  assert(waits.includes(8000) && waits.includes(2000));
  assert(!JSON.stringify(log).includes("https://"));
  mock(
    ["videos/uv_2", "GET", body({ status: "completed" })],
    ["videos/uv_2/content", "GET", Response.redirect(dest)],
    [dest, "GET", new Response("content")],
  );
  await run(j);
  assert.equal(saved[0], "content");
  j = job("video");
  j.mode = "reference";
  j.taskType = "extend";
  const refs = [
    file,
    { ...file, kind: "video", mime: "video/mp4", duration: 9.5 },
    { ...file, kind: "audio", mime: "audio/mpeg" },
  ];
  mock(
    ...refs.map(() => [
      "video-uploads",
      "POST",
      body({ url: "https://ref.invalid/a" }),
    ]),
    [
      "videos/requests/" + j.id,
      "POST",
      body({ state: "rejected", error: { message: "input rejected" } }),
      (o) => {
        const payload = JSON.parse(o.body);
        assert.deepEqual(
          payload.media.map((m) => m.role),
          ["reference_image", "reference_video", "reference_audio"],
        );
        assert.equal(payload.duration, 5);
        assert.equal(payload.media[1].duration, 9.5);
        assert.equal(payload.omni_reference_task_type, "extend");
      },
    ],
  );
  await assert.rejects(run(j, refs), /input rejected/);
  assert(!hl.resumable({ ...j, status: "failed" }));
  j = job("video");
  mock([
    "video-uploads",
    "POST",
    body({ error: { message: "bad mime" } }, 415),
  ]);
  await assert.rejects(run(j, [file]), /bad mime/);
  assert(!j.submitted);
  mock(
    [
      "videos/requests/" + j.id,
      "POST",
      body({ state: "accepted", remote_id: "uv_x" }),
      (o) => {
        assert(!("media" in JSON.parse(o.body)));
      },
    ],
    [
      "videos/uv_x",
      "GET",
      body({
        status: "failed",
        error: {
          message: `${cfg.videoKey} https://private.invalid/a?sig=secret invalid`,
        },
      }),
    ],
  );
  await assert.rejects(
    run(j),
    (e) =>
      e.message.includes("invalid") &&
      !e.message.includes("secret") &&
      !e.message.includes(cfg.videoKey),
  );
  console.log(
    "PASS: chunk offset recovery, receipt lookup, video delivery, secure redirect, media roles, rejection, error redaction",
  );
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
