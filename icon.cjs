// Optional: regenerate the checked-in Windows icon with Electron.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { Layers } = require("lucide-react");

app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true },
    });
    const symbol = renderToStaticMarkup(
      createElement(Layers, {
        x: 36,
        y: 36,
        width: 184,
        height: 184,
        color: "#e7f9b4",
      }),
    );
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect x="4" y="4" width="248" height="248" rx="54" fill="#171719" stroke="#404043" stroke-width="4"/>${symbol}</svg>`;
    await win.loadURL("about:blank");
    const sizes = [16, 24, 32, 48, 64, 128, 256];
    const head = Buffer.alloc(6 + sizes.length * 16);
    head.writeUInt16LE(1, 2);
    head.writeUInt16LE(sizes.length, 4);
    let offset = head.length;
    const files = [head];
    for (const [i, size] of sizes.entries()) {
      const b64 = await win.webContents.executeJavaScript(`(async()=>{
      const img=new Image(); img.src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}";
      await img.decode();
      const canvas=document.createElement('canvas'); canvas.width=canvas.height=${size};
      const ctx=canvas.getContext('2d'); ctx.imageSmoothingQuality='high'; ctx.drawImage(img,0,0,${size},${size});
      return canvas.toDataURL().split(',')[1];
    })()`);
      const data = Buffer.from(b64, "base64");
      const idx = i * 16 + 6;
      head[idx] = head[idx + 1] = size % 256;
      head.writeUInt16LE(1, idx + 4);
      head.writeUInt16LE(32, idx + 6);
      head.writeUInt32LE(data.length, idx + 8);
      head.writeUInt32LE(offset, idx + 12);
      files.push(data);
      offset += data.length;
    }
    fs.writeFileSync(
      path.join(__dirname, "ui/studio.ico"),
      Buffer.concat(files),
    );
    app.quit();
  })
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
