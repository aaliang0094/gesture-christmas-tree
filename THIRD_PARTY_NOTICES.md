# Third-Party Notices

本项目使用了以下开源软件：

| 组件 | 版本 | 许可证 | 项目地址 |
|---|---|---|---|
| three | ^0.170.0 | MIT | https://github.com/mrdoob/three.js |
| vite | ^6.0.0 | MIT | https://github.com/vitejs/vite |
| @mediapipe/tasks-vision | ^0.10.35 | Apache-2.0 | https://github.com/google-ai-edge/mediapipe |

## MediaPipe 模型与 WASM 文件

- `public/models/hand_landmarker.task`：来自 Google MediaPipe 官方模型仓库
  https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
- `public/models/mediapipe/wasm/*`：复制自 `@mediapipe/tasks-vision@0.10.35` npm 包的 `wasm/` 目录

以上文件均采用 Apache-2.0 许可证。
