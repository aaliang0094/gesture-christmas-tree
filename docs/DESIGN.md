# 设计文档 · Gesture Christmas Tree

> 版本：v1.0 草案（2026-12-19）
> 状态：待评审 → 评审通过后按 M1–M7 里程碑实施
>
> **原创声明**：本文档及后续实现均为原创设计。仅借鉴公开的通用玩法概念（手势控制、照片挂饰、粒子烟花、主题切换），不复用任何第三方项目的代码、着色器、素材、音频或文案。第三方依赖仅使用官方 npm 包与官方模型发布渠道（见 `THIRD_PARTY_NOTICES.md`）。

---

## 1. 项目目标

做一个**打开网页就能玩**的 3D 粒子圣诞树互动页：

- 摄像头识别手势，隔空控制圣诞树的聚散、旋转、烟花；
- 上传自己的照片，自动挂到树上，可以放大查看；
- 没有摄像头也能用鼠标/键盘/触屏完整操作；
- 手机和桌面都能流畅运行，GitHub Pages 一键访问；
- 照片和摄像头画面只留在用户本地浏览器，不上传服务器。

### 1.1 v1.0 范围（MVP）

| 模块 | 必做内容 |
|---|---|
| 3D 场景 | 程序化粒子圣诞树、顶星、飘雪、地面光晕、Bloom 泛光、鼠标/触屏旋转缩放 |
| 手势控制 | 握拳聚树、张掌散开/转视角、捏合抓照片、三指→两指序列触发烟花；手势预览与调试面板 |
| 照片 | 本地选图、自动压缩、IndexedDB 存储、拍立得样式挂在树上、点击/捏合放大、删除 |
| 特效 | 烟花粒子、可编辑祝福文字（粒子文字）、3 套配色主题 |
| 音频 | Web Audio 实时合成的圣诞旋律与交互音效（不使用任何外部音频文件） |
| 适配 | 桌面 + 手机、画质三档、运行时 FPS 自动降档、WebGL 不支持时友好提示 |
| 工程 | 单测、CI（test + build + Pages 部署）、README 完整说明 |

### 1.2 明确不做（v1.0）

- 账号系统、云端存储、分享后端（照片仅本地）
- 多语言（先中文，代码结构预留文案集中管理）
- 小程序 / 原生 App
- 多手势同时识别（`numHands` 固定为 1，双手互动放到 v1.1）

### 1.3 v1.1 候选（v1.0 上线后再定）

1. 竖屏短视频录制导出（9:16，8–15 秒自动演示）
2. 双人手势互动（比心触发爱心粒子）
3. 摄像头自拍实时抠图挂树 / 圣诞帽贴纸
4. 动态分享预览卡

---

## 2. 用户体验流程

```
打开页面
  ├─ 开场：粒子从星尘汇聚成圣诞树（约 2.5s，可跳过）
  ├─ 默认树形态，缓慢自转；鼠标拖拽旋转、滚轮缩放
  ├─ 点击「开启手势」→ 授权摄像头 → 加载本地手势模型 → 出现手势预览窗
  │     ✊ 握拳      → 粒子聚合成树
  │     🖐 张掌      → 粒子散开成星云，移动手掌旋转视角
  │     🤏 捏合      → 抓取最近的照片放大 / 松开放回
  │     三指→两指    → 3-2-1 倒计时后开启烟花秀
  ├─ 点击「照片」→ 选择本地图片（可多选）→ 压缩后存入 IndexedDB → 挂到树上
  ├─ 点击「祝福」→ 编辑开场后的祝福语与名字 → 生成粒子文字
  ├─ 点击「烟花秀」→ 照片/祝福文字依次变成烟花绽放
  └─ 无摄像头 / 拒绝授权：手势按钮给出提示，其余交互照常可用
```

**键盘快捷键**（输入框聚焦时全部禁用）：

| 键 | 功能 |
|---|---|
| `Space` | 暂停/继续自动旋转 |
| `T` / `X` | 切到树形态 / 星云散开 |
| `F` | 烟花秀 |
| `P` | 打开/关闭照片面板 |
| `M` | 静音/取消静音 |
| `H` | 隐藏/显示工具栏（方便截图） |
| `Esc` | 关闭弹窗 / 退出照片聚焦 / 停止烟花 |

---

## 3. 技术架构

### 3.1 技术栈

| 项 | 选型 | 说明 |
|---|---|---|
| 构建 | Vite 6 | 已就位 |
| 语言 | 原生 JS（ES Module）+ JSDoc | 不引入框架与 TS 编译 |
| 3D | three ^0.170（npm） | WebGL2 |
| 手势 | @mediapipe/tasks-vision（npm） | 模型与 wasm 放 `public/models/` 本地托管 |
| 测试 | `node --test` | 纯逻辑模块单测 |
| 部署 | GitHub Actions → GitHub Pages | 已就位 |

### 3.2 模块划分与数据流

```
                ┌──────────────────────────────┐
                │            main.js           │  装配各模块、生命周期
                └──────┬───────────┬───────────┘
        ┌──────────────┘           └──────────────────┐
        ▼                                             ▼
┌───────────────┐   events   ┌──────────────────┐   ┌───────────────┐
│ handTracker   │───────────▶│  gestureMachine  │   │  pointerCtrl  │
│ (MediaPipe)   │  features  │ (纯函数状态机)    │   │ (鼠标/触屏)   │
└───────┬───────┘            └────────┬─────────┘   └──────┬────────┘
        │ landmarks                   │ commands           │ orbit/zoom
        ▼                             ▼                    ▼
┌───────────────┐            ┌────────────────────────────────────┐
│  gestureHud   │            │            engine.js               │
└───────────────┘            │ renderer / composer / loop / quality│
                             └───────┬────────────────────────────┘
                                     │ update(dt) / render()
     ┌───────────────┬───────────────┼───────────────┬──────────────┐
     ▼               ▼               ▼               ▼              ▼
┌─────────┐   ┌───────────┐   ┌───────────┐   ┌───────────┐  ┌───────────┐
│ tree.js │   │ snow/star │   │ photoWall │   │ fireworks │  │ textParticles│
│ 粒子树  │   │ 雪/顶星   │   │ 照片挂饰  │   │ 烟花      │  │ 粒子文字   │
└─────────┘   └───────────┘   └─────┬─────┘   └───────────┘  └───────────┘
                                    │ load/save
                              ┌─────▼─────┐        ┌───────────┐
                              │ photoStore│        │ soundEngine│
                              │ (IndexedDB)│       │ (Web Audio)│
                              └───────────┘        └───────────┘
```

### 3.3 目录结构（目标）

```
src/
  main.js                 入口与模块装配
  style.css               全局样式
  core/
    engine.js             渲染器、相机、后期、主循环、resize
    quality.js            画质档位与 FPS 自适应降档（纯逻辑可测）
  scene/
    tree.js               粒子圣诞树（几何 + 着色器 + 形态切换）
    snow.js               飘雪
    star.js               顶星与地面光晕
    photoWall.js          照片挂饰排布、拾取、聚焦
    fireworks.js          烟花粒子系统
    textParticles.js      祝福文字 → 粒子采样
  interaction/
    gestures.js           关键点 → 手势特征 → 状态机（纯函数，重点单测）
    handTracker.js        MediaPipe 封装、摄像头、检测循环
    pointerControls.js    鼠标/触屏旋转缩放、点击拾取
  storage/
    photoStore.js         IndexedDB 增删查 + 图片压缩
    settings.js           localStorage 偏好（静音、主题、祝福）
  audio/
    soundEngine.js        Web Audio 合成音乐与音效
  ui/
    toolbar.js            工具栏、弹窗、快捷键
    gestureHud.js         手势预览窗与手势标签
    toast.js              轻提示
  config/
    themes.js             主题配色（3 套）
    constants.js          全局常量（尺寸、粒子数、手势阈值）
public/
  models/                 官方 hand_landmarker.task 与 wasm
tests/
  gestures.test.mjs
  quality.test.mjs
  photoStore.test.mjs
  themes.test.mjs
```

---

## 4. 核心模块设计

### 4.1 渲染引擎 `core/engine.js`

- `WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })`，`outputColorSpace = SRGBColorSpace`。
- 场景与相机：透视相机 `fov 45`，初始位置 `(0, 5.5, 15)`，看向 `(0, 5, 0)`。
- 后期：`EffectComposer` + `RenderPass` + `UnrealBloomPass`（strength ≈ 0.85，radius ≈ 0.55，threshold ≈ 0.18）；移动端半分辨率。
- 主循环：`requestAnimationFrame`，`dt = min((now - last)/1000, 0.05)`，保证切后台回来不跳变。
- 窗口尺寸变化：防抖 100ms 后 `setSize`、更新 `pixelRatio`（受画质档位上限约束）。
- `webglcontextlost`：阻止默认行为、暂停循环、显示“刷新页面”提示层。
- 初始化失败（无 WebGL2）：展示 `#fallback` 静态说明，不抛未捕获异常。
- 暴露接口：`addUpdatable(obj)`、`setQuality(level)`、`onFrame(cb)`、`dispose()`。

### 4.2 粒子圣诞树 `scene/tree.js`

**坐标与尺寸**：地面 `y = 0`，树高 `H = 10`，底部半径 `R = 3.2`，顶星 `y = 10.6`。

**粒子生成（确定性伪随机，便于测试与复现）**

```js
// mulberry32(seed) 生成 [0,1)
t      = pow(rand(), 0.85)          // 0 底 → 1 顶，底部更密
y      = t * H
radius = R * (1 - t) * (0.75 + 0.25 * rand())
angle  = t * TURNS * 2π + rand() * 0.6   // TURNS = 5，形成螺旋丝带感
treePos    = (cos(angle) * radius, y, sin(angle) * radius)
scatterPos = 球壳随机点，半径 7–16，偏向水平盘面（星云形态）
```

- 5% 的粒子作为“彩灯”：尺寸 ×2.2，颜色从主题暖色中选取，闪烁相位独立。
- 粒子数由画质档位决定：`low 6,000 / medium 14,000 / high 28,000`（移动端再乘 0.5）。

**着色器**

- `BufferGeometry` 属性：`position`（树形态位置）、`aScatter`、`aColor`、`aSize`、`aPhase`、`aDelay`。
- 顶点着色器：`uMorph`（0 树 → 1 散开）按 `aDelay` 错峰 `smoothstep`；过渡期间叠加绕 Y 轴的角度偏移和向外弧线；`gl_PointSize = aSize * uPixelRatio * (300.0 / -mv.z)`。
- 片元着色器：圆形柔边光点（`smoothstep` + 径向衰减），闪烁 `0.78 + 0.22 * sin(uTime * 2.4 + aPhase)`；`AdditiveBlending`，`depthWrite: false`。
- 形态切换：目标 `uMorph` 用阻尼弹簧逼近（`stiffness ≈ 6`），约 1.2s 完成；切换时给 `aDelay` 随机化一次让过渡有错落感。
- 自动旋转：`treeGroup.rotation.y += dt * 0.12`（可暂停）。

**主题切换**：每套主题提供 5 个主色 + 顶星/背景/雾色；`uColorMix` 在 0.8s 内线性插值 uniforms 与背景色。

### 4.3 顶星、飘雪、地面光晕

- 顶星：八面体 + 自定义发光材质 + 十字星芒 Sprite（Canvas 程序化贴图）。
- 飘雪：`Points` 800 粒，顶点着色器内按 `uTime` 计算下落和左右摆动，循环取模，CPU 零开销。
- 地面光晕：`CircleGeometry` + 径向渐变贴图，加色混合。

### 4.4 照片系统

**压缩与存储 `storage/photoStore.js`**

- 输入：`File` → `createImageBitmap` 解码 → 缩放最长边至 **1024px** → canvas 绘制（sRGB）→ `toBlob('image/jpeg', 0.85)` → `FileReader` 转 DataURL。
- 尺寸计算抽成纯函数 `fitSize(w, h, maxSide)` 便于单测。
- IndexedDB：`db = gesture-tree-photos`，store `photos`，keyPath `id`；记录 `{ id, dataUrl, width, height, createdAt }`。
- 写入失败（配额满/隐私模式）必须捕获并向 UI 返回错误，不能静默吞掉；不支持 IndexedDB 时退回内存并提示“本次会话有效”。
- 上限 30 张；超限提示。

**挂饰 `scene/photoWall.js`**

- 每张照片生成一个 `CanvasTexture`：照片 + 白边拍立得边框 + 底部小字（可选），用 `MeshBasicMaterial`（受主题色调轻微影响）。
- 排布：螺旋环绕树身——第 i 张角度 `i * 2.4 rad`，高度 `2.0 + (i % 8) * 0.9`，半径 `4.4`，面朝相机（billboard，每帧仅更新朝向）。
- 形态：树形态下照片略微缩小、半透明；星云形态下移到前方环形画廊（半径 6.5，弧面排开）。
- 交互：Raycaster 点击 → 聚焦（放大到屏幕中央、其他照片淡出、拖拽仍可旋转视角）；再点/`Esc`/手势松开退出。
- 手势捏合抓取：根据指尖准星 NDC 找最近照片（距离阈值内），抓取时跟随准星移动，松开回位。
- 删除照片时释放 `texture.dispose()`。

### 4.5 手势控制

**采集 `interaction/handTracker.js`**

- `getUserMedia({ video: { width: {ideal:160}, height: {ideal:120}, frameRate: {ideal:12, max:15}, facingMode: 'user' }, audio: false })`。
- `HandLandmarker.createFromOptions`：`runningMode: 'VIDEO'`，`numHands: 1`，检测/跟踪置信度 0.6；GPU delegate 失败自动降级 CPU。
- 模型与 wasm 从 `/models/` 加载（官方文件本地托管），首次点击开启手势时显示加载进度；空闲时可在开场结束后预加载 wasm。
- 检测循环：跟随 rAF，按自适应间隔（桌面 40ms 起，移动端 70ms 起，按推理耗时调整，上限 180ms）调用 `detectForVideo`。
- 输出 `features` 给纯函数状态机；绘制 160×120 骨架预览到 `gestureHud`。
- 错误映射为中文提示：未授权、无设备、被占用、非安全上下文。

**特征提取 `interaction/gestures.js`（纯函数）**

以手腕（0）到中指根（9）的距离 `palm` 作为尺度基准，消除手离摄像头远近的影响：

| 特征 | 判定 |
|---|---|
| 手指伸直 | 指尖到手腕距离 > 对应 PIP 关节到手腕距离 × 1.12 |
| 握拳 `fist` | 伸直手指数 = 0，且非捏合 |
| 张掌 `open` | 伸直手指数 ≥ 4 |
| 捏合 `pinch` | `dist(拇指尖4, 食指尖8) / palm < 0.30`，且食指不是完全蜷曲 |
| 三指 `three` | 食指/中指/无名指伸直，小指蜷曲 |
| 两指 `two` | 食指/中指伸直，无名指/小指蜷曲 |
| 中心点 | 手掌中心（0,5,9,13,17 平均），镜像 x → NDC |
| 缩放因子 | 相对最近 1 秒平均 `palm` 的比值 |

**状态机 `GestureStateMachine`**

输入 `(features, now)`，输出事件列表：

| 事件 | 触发条件 |
|---|---|
| `mode:TREE` | `fist` 持续 ≥ 180ms，且当前不是 TREE |
| `mode:SCATTER` | `open` 持续 ≥ 180ms，且当前不是 SCATTER |
| `pinch:start` | `pinch` 持续 ≥ 120ms |
| `pinch:end` | 从 pinch 变为非 pinch 持续 ≥ 120ms |
| `fireworks` | 先 `three` 保持 ≥ 140ms，2.2s 内再 `two` 保持 ≥ 140ms |
| `pointer` | 每帧输出平滑后的 NDC 与缩放因子 |

- 手丢失（未检测到）超过 300ms：清空 pending 状态，松开捏合。
- 旋转控制：手掌中心相对“手停住时”的位移增量 → 视角速度（手停即停），不直接映射绝对位置，避免手回中时树乱转。
- 状态机不依赖 DOM 与 MediaPipe，可在 Node 中用合成关键点完整单测。

### 4.6 特效

**烟花 `scene/fireworks.js`**
- 对象池：每发烟花 300–600 粒子（`Points`，加色混合），从发射点向上拖尾升空 → 爆开成球壳 → 重力下坠 + 淡出；颜色取自主题。
- 触发方式：按钮、`F` 键、手势序列；照片烟花秀按队列每 0.8s 一发，中心显示照片纹理粒子化扩散（MVP 可先用照片贴图 Sprite 缩放淡出，粒子化放 v1.1）。

**粒子文字 `scene/textParticles.js`**
- 离屏 canvas（1024×256）用系统字体绘制文字 → `getImageData` 按步长采样不透明像素 → 归一化为粒子目标位置。
- 粒子从当前位置飞向文字点位，停留约 2.5s 后散开。用于开场祝福语和“烟花秀”文字。

### 4.7 主题 `config/themes.js`

3 套主题，每套包含：`name`、5 个主色、顶星色、背景渐变、雾色、文字色、粒子闪色。

1. **松绿鎏金**（默认）：深绿 + 暖金
2. **玫瑰星云**：粉金 + 玫红
3. **极光冰蓝**：青蓝 + 银白

新增主题只需在对象里加一项，UI 自动生成色块按钮。

### 4.8 音频 `audio/soundEngine.js`

- 全部 Web Audio 合成，无外部文件：
  - 背景：八音盒音色（正弦 + 快速衰减包络）演奏简化的《Jingle Bells》片段，配合柔和铺底和弦（三角波 + 低通），循环播放，可切歌/静音。
  - 音效：散开（噪声下行扫频）、聚合（上行扫频）、烟花（低频噪声爆裂 + 正弦下滑 + 噼啪高频噪声）、按钮轻响。
- 受浏览器自动播放策略限制：首次用户交互后 `resume()`；默认静音，用户点音乐按钮后开启（偏好写入 `localStorage`）。
- 切后台时暂停，回前台恢复。

### 4.9 UI 与可访问性

- 工具栏按钮带 `aria-label`、`title`、`aria-pressed`（开关类）；弹窗 `role="dialog" aria-modal="true"`，打开时焦点移入、`Esc` 关闭。
- `prefers-reduced-motion`：关闭自动旋转、缩短/禁用开场与粒子飞散动画，CSS 动画禁用。
- 焦点样式可见；输入框聚焦时不触发全局快捷键。
- 移动端：竖屏可用，按钮加大触控区域；横屏/全屏按钮可选。

---

## 5. 性能预算与降级策略

| 档位 | 树粒子数（桌面/移动） | DPR 上限 | Bloom 分辨率 | 目标帧率 |
|---|---|---|---|---|
| low | 6,000 / 4,000 | 1.0 | 1/4 | ≥ 30 |
| medium | 14,000 / 8,000 | 1.25 | 1/2 | ≥ 45 |
| high | 28,000 / 14,000 | 1.5 | 1/2 | ≥ 55 |

- 初始档位：`navigator.hardwareConcurrency >= 8` 且非触摸 → high；触摸设备或 ≤ 4 核 → low；其余 medium。
- 运行时监测：每 1s 统计平均 FPS；连续 3 秒 < 30 且当前不是 low → 降一档（只降不升，避免抖动）。
- 渲染合批：树、雪、烟花各为单个 `Points`/`Mesh` 对象，draw call 控制在 30 以内；照片每张 1 个 Mesh（上限 30）。
- 所有临时向量/矩阵复用，热路径不分配新对象。
- 页面隐藏时暂停 rAF 与音频。

---

## 6. 测试策略

| 层 | 内容 | 方式 |
|---|---|---|
| 单测 | 手势特征提取（合成 21 点关键点：握拳/张掌/捏合/三指/两指）、状态机时序与防抖、`fitSize`、主题插值、画质降档决策 | `node --test`，纯函数、无 DOM |
| 构建 | `npm run build` 成功且产物体积在预算内 | CI |
| 手工验收 | 摄像头授权/拒绝/无设备、桌面与手机浏览器、照片 30 张、断网刷新、`prefers-reduced-motion` | 每里程碑检查清单 |

CI 流程保持：`npm ci → npm test → npm run build → deploy Pages`。

---

## 7. 里程碑与提交计划

| 阶段 | 分支 | 交付 | 验收标准 | 预估 |
|---|---|---|---|---|
| M0 ✅ | main | 脚手架、CI、Pages | 已上线 | 完成 |
| M1 | `feat/scene-tree` | `core/engine.js`、`scene/tree.js`、`snow.js`、`star.js`、`pointerControls.js`、`config/themes.js` | 桌面 60fps，树形态/散开切换流畅，3 主题可切换，鼠标触屏可控 | 1.5–2 天 |
| M2 | `feat/photos` | `storage/photoStore.js`、`scene/photoWall.js`、照片面板 UI | 上传 20 张刷新不丢，点击放大/删除正常，配额失败有提示 | 1.5 天 |
| M3 | `feat/gestures` | `interaction/gestures.js`、`handTracker.js`、`gestureHud.js`、`public/models/` | 正常光线下 1 米内稳定识别 4 类手势；无摄像头自动降级；单测覆盖状态机 | 2–3 天 |
| M4 | `feat/effects-audio` | `scene/fireworks.js`、`textParticles.js`、`audio/soundEngine.js`、祝福编辑 | 手势/按钮触发烟花，粒子文字正确，静音偏好保存 | 1.5–2 天 |
| M5 | `feat/mobile-quality` | `core/quality.js`、移动端适配、无障碍、WebGL 降级页 | 中端手机 ≥ 30fps；自动降档生效；键盘全流程可操作 | 1 天 |
| M6 | 待定 | v1.1 差异化功能（上线后决定） | — | 2–3 天 |
| M7 | main + tag | README 配图/GIF、Release v1.0.0 | CI 全绿，Release 可下载 | 0.5 天 |

提交规范：Conventional Commits（`feat:` / `fix:` / `docs:` / `test:` / `chore:` / `perf:`），每个里程碑完成后打 tag（`v0.1.0` → `v0.2.0` → …）。

---

## 8. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 手势误触发（握拳/张掌边界抖动） | 体验差 | 持续时长防抖 + 状态机单测 + 调试面板显示原始数值 |
| MediaPipe 资源体积大（wasm+模型约 10–40MB） | 首屏慢 | 延迟加载，只在用户点“开启手势”或空闲时下载；只保留 SIMD 版本 |
| 低端手机掉帧 | 卡顿 | 画质三档 + 运行时自动降档 + 移动端粒子数减半 |
| 国内访问 GitHub Pages 不稳定 | Demo 打不开 | 文档提供本地运行方式；后续可加国内镜像部署说明 |
| 大图占内存 | 崩溃 | 压缩到 1024px、限制 30 张、删除时释放纹理 |
| 扩展/依赖 API 变更 | 构建失败 | lockfile 已提交，CI 使用 `npm ci` |

---

## 9. 待评审确认项

1. 手势映射是否就按上表（握拳聚树、张掌散开、捏合抓照片、三指→两指烟花）？
2. 快捷键与手势是否冲突或需要调整？
3. 照片上限 30 张、压缩最长边 1024px 是否合适？
4. 3 套主题的命名与色调是否满意？
5. M1 是否可以立即开始？
