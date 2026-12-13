const { generate, defaults } = require("./relay.cjs"),
  assert = require("node:assert/strict");
const config = {
  ...defaults,
  key: "test",
  base: "https://example.invalid/v1",
  image: "image",
  video: "video",
  chat: "chat",
};
const file = { path: __filename, mime: "image/png", name: "test.png" };
let requests = [];
global.fetch = async (url, opts = {}) => {
  const p = url.pathname || url;
  requests.push({ p, body: opts.body });
  if (p.endsWith("chat/completions"))
    return Response.json({ choices: [{ message: { content: "ok" } }] });
  if (p.startsWith("/v1/images/"))
    return Response.json({ data: [{ b64_json: "dGVzdA==" }] });
  if (p === "/v1/videos")
    return Response.json({ id: "test", status: "completed" });
  if (p.endsWith("/test/content")) return new Response("test");
  throw Error("unexpected path");
};
async function test() {
  for (const kind of ["image", "video"])
    for (const refs of [[], [file]]) {
      requests = [];
      const result = await generate(
        config,
        { kind, prompt: "demo", ratio: "16:9", seconds: 4 },
        refs,
        () => {},
      );
      assert.equal(result.toString(), "test");
      const { p, body } = requests[0];
      if (kind === "video") {
        assert.equal(p, "/v1/videos");
        assert.equal(body.has("input_reference"), !!refs.length);
      } else {
        assert.equal(
          p,
          refs.length ? "/v1/images/edits" : "/v1/images/generations",
        );
        if (refs.length) assert(body.has("image"));
      }
    }
  requests = [];
  await generate(
    { ...config, format: "json" },
    { kind: "video", prompt: "demo", ratio: "16:9", seconds: 5 },
    [file, file],
    () => {},
  );
  const body = JSON.parse(requests[0].body);
  assert(body.image_url && body.end_image_url);
  assert.equal(
    await generate(config, { kind: "chat", messages: [] }, []),
    "ok",
  );
  console.log(
    "PASS: mocked chat, text/image to image, text/image to video, first and last frame",
  );
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
