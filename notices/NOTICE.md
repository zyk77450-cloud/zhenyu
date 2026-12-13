# 帧屿 Studio 0.7.0 第三方组件说明

Three.js 0.180.0（MIT，透视摄像机、几何、OBJLoader、WebGL 渲染）和 jsep 1.4.0（MIT，表达式语法树）完整许可见 UI-Licenses.txt。表达式解释器、湍流位移、光效、粒子及逐像素采样由本项目实现，不含 Adobe 或 Cycore 插件。

本项目为独立的单窗口桌面应用，抽取并适配以下 MIT 开源模块，未整体嵌入上游客户端。

| 来源 | 版本 | 使用方式 |
| --- | --- | --- |
| https://github.com/basketikun/infinite-canvas | 63f6c597911a18954ea7ae26aa0b56dea27fbfce | vendor/graph-index.ts 解析节点关系；vendor/canvas-video-frame.ts 适配本地 URL 与错误处理。版权见 Infinite-Canvas.txt |
| https://github.com/OpenCut-app/opencut-classic | cf5e79e919144200294fb9fed22a222592a0aeea | vendor/resolve.ts 吸附计算；vendor/ruler-utils.ts 标尺与帧标记，改用秒、像素和数值帧率。版权见 OpenCut-Classic.txt |

本版另将 OpenCut Classic 的 apps/web/src/animation/bezier.ts 归一化改写为 motion.cjs 中的贝塞尔求解函数。Flow 和 Motion 为自研内置面板，不包含 Adobe 或第三方商业插件的代码、资源或授权。React、React Flow、d3-ease、Lucide、Electron 等实际捆绑的 UI 依赖及版本、许可文本见 UI-Licenses.txt。Chromium 声明随 Electron 发行目录提供。

安装包通过单独的子进程使用未改动的 FFmpeg 可执行文件，来自 @ffmpeg-installer/win32-x64 4.1.0（构建标识 N-92722-gf22fcd4483）。该二进制标注 GPLv3，见 GPL-3.0.txt。FFmpeg 项目 https://ffmpeg.org/ ，上游源码版本 https://github.com/FFmpeg/FFmpeg/tree/f22fcd4483 。源码包是本工作站的源码，不含 FFmpeg 及其库的完整构建源码。本版供个人本机测试；对外再发布前请补齐相应第三方二进制对应源码、依赖与构建材料。


