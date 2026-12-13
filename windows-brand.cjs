const fs = require("node:fs");
const path = require("node:path");
const {
  NtExecutable,
  NtExecutableResource,
  Resource,
  Data,
} = require("resedit");
const pkg = require("./package.json");

module.exports = async function brand({ appOutDir, electronPlatformName }) {
  if (electronPlatformName !== "win32") return;
  const filename = pkg.productName + ".exe";
  const dest = path.join(appOutDir, filename);
  const exe = NtExecutable.from(fs.readFileSync(dest), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);
  const ico = Data.IconFile.from(
    fs.readFileSync(path.join(__dirname, "ui/studio.ico")),
  );
  const group = res.entries.find((e) => e.type === 14);
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    group.id,
    group.lang,
    ico.icons.map((i) => i.data),
  );
  const info = Resource.VersionInfo.fromEntries(res.entries)[0];
  const ver = pkg.version.split(".").map(Number);
  info.setFileVersion(...ver, 0, 1033);
  info.setProductVersion(...ver, 0, 1033);
  info.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      FileDescription: pkg.productName,
      ProductName: pkg.productName,
      OriginalFilename: filename,
      InternalName: pkg.name,
      CompanyName: pkg.author,
    },
  );
  info.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(dest, Buffer.from(exe.generate()));
};
