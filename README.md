# Gesture Christmas Tree · 手势粒子圣诞树

一个打开网页就能玩的 3D 粒子圣诞树：用摄像头手势控制树的聚散、旋转和烟花，可以上传自己的照片挂到树上。

- **在线体验**：https://aaliang0094.github.io/gesture-christmas-tree/
- **当前状态**：🚧 开发中（M0 脚手架、M1 3D 粒子场景已完成，手势 / 照片开发中）
- **开发设计文档**：[docs/DESIGN.md](./docs/DESIGN.md)

## 功能规划

| 模块 | 内容 | 状态 |
|---|---|---|
| 3D 场景 | 程序化粒子圣诞树、顶星、星云极光夜空、湖面实时倒影与波纹、银河星尘、流星、六角雪花、Bloom 泛光、鼠标/触屏旋转缩放、点击水波纹 | ✅ 已完成 |
| 手势控制 | 摄像头 + MediaPipe：握拳=聚成树、张掌=散开、移动手掌=旋转/远近缩放、捏合=抓取照片/撒星光、三指→两指=开启烟花秀 | ✅ 已完成 |
| 照片 | 本地选图上传、自动压缩、IndexedDB 存储、拍立得挂饰环绕树上、点击放大、删除/清空 | ✅ 已完成 |
| 特效 | **烟花秀**（照片依次化作天空点阵烟花 + 祝福文字烟花压轴）、3 套配色主题、可编辑粒子祝福文字 | ✅ 已完成 |
| 音频 | Web Audio 实时合成：点击水波声、烟花升空/爆炸声、循环背景音乐《Jingle Bells》 | ✅ 已完成 |
| 短视频 | 一键录制 9:16 竖屏短视频（圣诞树 + 照片 + 烟花秀 + 音乐/音效），自动下载 MP4 / WebM | ✅ 已完成 |
| 适配 | 桌面 + 手机、画质档位、FPS 自动降档 | 计划中 |

## 本地运行

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm test         # 运行单元测试
npm run build    # 生产构建，输出到 dist/
```

> 手势控制需要摄像头，浏览器只允许在 `localhost` 或 HTTPS 页面调用摄像头；GitHub Pages 自带 HTTPS。

## 技术栈

- [Vite](https://vitejs.dev/) + 原生 JavaScript（ES Module）
- [Three.js](https://threejs.org/) — 3D 渲染
- [MediaPipe Tasks Vision](https://developers.google.com/mediapipe) — 手势识别（M3 阶段引入）

## 目录结构

```
src/            源码
  main.js       入口
  style.css     样式
tests/          单元测试
public/         静态资源
.github/        GitHub Actions 部署工作流
```

## 隐私

- 照片只保存在你自己的浏览器本地（IndexedDB），不会上传到任何服务器。
- 摄像头画面只在本地用于手势识别，不会上传。

## 许可证

[MIT](./LICENSE)
