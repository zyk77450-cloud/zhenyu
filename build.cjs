const esbuild = require("esbuild"),
  fs = require("node:fs"),
  path = require("node:path");
process.chdir(__dirname);
const result = esbuild.buildSync({
  absWorkingDir: __dirname,
  entryPoints: ["app.jsx"],
  bundle: true,
  platform: "browser",
  outfile: "ui/studio.js",
  minify: true,
  metafile: true,
  legalComments: "eof",
  define: { "process.env.NODE_ENV": '"production"' },
});
const deps = new Set(["electron"]);
for (const file of Object.keys(result.metafile.inputs)) {
  const m = file.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/);
  if (m) deps.add(m[1]);
}
const notices = [];
for (const name of [...deps].sort()) {
  const dir = path.resolve("node_modules", name),
    pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const license = fs
    .readdirSync(dir)
    .find((n) => /^licen[cs]e(\.(txt|md))?$/i.test(n));
  notices.push(
    `${name} ${pkg.version} | ${pkg.license}\n` +
      (license
        ? fs.readFileSync(path.join(dir, license), "utf8")
        : pkg.homepage || ""),
  );
}
fs.writeFileSync(
  "notices/UI-Licenses.txt",
  notices.join(
    "\n\n---------------------------------------------------------\n\n",
  ),
);
