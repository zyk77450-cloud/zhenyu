const { spawn } = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path");
function execute(binary, args, probe = false, stream) {
  return new Promise((resolve, reject) => {
    const proc = spawn(binary, ["-nostdin", "-hide_banner", ...args], {
      windowsHide: true,
      stdio: [stream ? "pipe" : "ignore", "ignore", "pipe"],
    });
    let err = "";
    if (stream) {
      stream.proc = proc;
      proc.stdin.on("error", (e) => {
        stream.error = e;
      });
    }
    proc.stderr.on("data", (chunk) => (err = (err + chunk).slice(-12000)));
    proc.on("error", reject);
    proc.on("close", (code) =>
      code === 0 || probe
        ? resolve(err)
        : reject(Error("编码失败：" + err.slice(-650))),
    );
  });
}
async function inspect(bin, file) {
  const log = await execute(
    bin,
    ["-protocol_whitelist", "file,pipe", "-i", file],
    true,
  );
  const d = log.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return {
    duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0,
    audio: /Stream .*Audio:/.test(log),
    visual: /Stream .*Video:/.test(log),
  };
}
const n = (x, min, max) => {
  if (!Number.isFinite(x) || x < min || x > max)
    throw Error("时间线参数超出范围");
  return +x.toFixed(5);
};
async function movie(bin, clips, file, temp, stream) {
  if (!clips.length) throw Error("时间线为空");
  const duration = Math.max(
    ...clips.map((c) => n(c.start, 0, 86400) + n(c.len, 0.01, 86400)),
  );
  const args = ["-y", "-loglevel", "error"],
    graph = [
      stream
        ? "[0:v]setsar=1[base]"
        : `color=black:s=1920x1080:r=30:d=${duration}[base]`,
      `anullsrc=cl=stereo:r=48000,atrim=duration=${duration}[silence]`,
    ];
  let base = "base",
    audio = ["silence"];
  if (stream)
    args.push(
      "-f",
      "image2pipe",
      "-framerate",
      "30",
      "-vcodec",
      "mjpeg",
      "-i",
      "pipe:0",
    );
  let audioInput = 1;
  const z = [1, 0, 2, 3, 4];
  clips.sort((a, b) => z.indexOf(a.track) - z.indexOf(b.track));
  clips.forEach((c, i) => {
    const { file: a, len, start } = c,
      speed = n(c.speed, 0.5, 2),
      offset = n(c.offset, 0, 86400),
      fade = n(c.fade, 0, 5),
      f = Math.min(fade, len / 2);
    if (stream && (!a?.audio || !c.volume)) return;
    if (!a || !fs.existsSync(a.path)) throw Error("部分原始素材不存在");
    if (a.kind === "image")
      args.push("-loop", "1", "-framerate", "30", "-t", String(len + 0.1));
    args.push("-protocol_whitelist", "file,pipe", "-i", a.path);
    if (!stream && c.track < 3) {
      const scale = n(c.scale, 5, 300) / 100,
        alpha = n(c.alpha, 0, 100) / 100;
      const width = 2 * Math.round(960 * scale),
        height = 2 * Math.round(540 * scale);
      const fx =
        {
          mono: "hue=s=0,",
          warm: "colorbalance=rs=0.15:bs=-0.12,",
          contrast: "eq=contrast=1.3,",
          none: "",
        }[c.fx] || "";
      const fadeFX = f
        ? `fade=t=in:st=0:d=${f}:alpha=1,fade=t=out:st=${len - f}:d=${f}:alpha=1,`
        : "";
      const angle = (n(c.rotation ?? 0, -180, 180) * Math.PI) / 180;
      const rotate = angle
        ? `rotate=${angle}:ow=rotw(${angle}):oh=roth(${angle}):c=none,`
        : "";
      const trim =
        a.kind === "image"
          ? ""
          : `trim=start=${offset}:duration=${len * speed},setpts=(PTS-STARTPTS)/${speed},`;
      graph.push(
        `[${i}:v]${trim}fps=30,scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1,${fx}format=rgba,${rotate}colorchannelmixer=aa=${alpha},${fadeFX}setpts=PTS-STARTPTS+${start}/TB[v${i}]`,
      );
      const xy = (key, w) => {
        const from = n(c[key], -100, 100),
          to = n(c.end?.[key] ?? from, -100, 100);
        return `(${w}-${w.toLowerCase()})/2+${w}*(${from}+(${to - from})*(t-${start})/${len})/100`;
      };
      graph.push(
        `[${base}][v${i}]overlay=x='${xy("x", "W")}':y='${xy("y", "H")}':eof_action=pass:enable='gte(t,${start})*lt(t,${start + len})'[layer${i}]`,
      );
      base = "layer" + i;
    }
    if (a.audio && c.volume) {
      const delay = Math.round(start * 1000),
        af = f
          ? `afade=t=in:st=0:d=${f},afade=t=out:st=${len - f}:d=${f},`
          : "";
      graph.push(
        `[${stream ? audioInput++ : i}:a]atrim=start=${offset}:duration=${len * speed},asetpts=PTS-STARTPTS,atempo=${speed},aresample=48000,volume=${n(c.volume, 0, 100) / 100},${af}adelay=${delay}|${delay}[a${i}]`,
      );
      audio.push("a" + i);
    }
  });
  graph.push(
    audio.map((a) => "[" + a + "]").join("") +
      `amix=inputs=${audio.length}:duration=first:dropout_transition=0,volume=${audio.length},alimiter=limit=0.97[out]`,
  );
  const script = path.join(temp, "filter.txt");
  fs.writeFileSync(script, graph.join(";\n"));
  await execute(
    bin,
    [
      ...args,
      "-filter_complex_script",
      script,
      "-map",
      `[${base}]`,
      "-map",
      "[out]",
      "-t",
      String(duration),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      file,
    ],
    false,
    stream,
  );
}
module.exports = { inspect, movie, execute };
