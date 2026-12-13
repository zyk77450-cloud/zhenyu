const { contextBridge, ipcRenderer, webUtils } = require("electron");
const bridge = {};
for (const name of [
  "open",
  "settings",
  "models",
  "choose",
  "save",
  "generate",
  "frame",
  "exportMovie",
  "beginFrames",
  "sendFrame",
  "endFrames",
  "assetSave",
  "jobs",
  "resume",
  "locate",
])
  bridge[name] = (...args) => ipcRenderer.invoke(name, ...args);
bridge.flush = (doc) => ipcRenderer.sendSync("flush", doc);
bridge.dropFile = (file) => {
  const path = webUtils.getPathForFile(file);
  return path ? ipcRenderer.invoke("dropFile", path) : null;
};
contextBridge.exposeInMainWorld("studio", bridge);
