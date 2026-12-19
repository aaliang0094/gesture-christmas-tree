import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { computeFeatures, describeGesture, clamp } from './gestures.js';

const BASE = import.meta.env.BASE_URL || './';
const WASM_PATH = `${BASE}models/mediapipe/wasm`;
const MODEL_PATH = `${BASE}models/hand_landmarker.task`;

/** 21 点手部骨架连线 */
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

/**
 * 摄像头 + MediaPipe HandLandmarker 封装
 * - 模型与 wasm 从本地 /models 加载（不依赖 Google CDN）
 * - 检测循环跟随 rAF，按推理耗时自适应检测间隔
 * - 输出 features 给手势状态机，并在小窗里画骨架预览
 */
export class HandTracker {
  constructor({ video, previewCanvas, onStateChange, onFrame, onLabel }) {
    this.video = video;
    this.previewCanvas = previewCanvas;
    this.previewCtx = previewCanvas?.getContext('2d') || null;
    this.onStateChange = onStateChange || (() => {});
    this.onFrame = onFrame || (() => {});
    this.onLabel = onLabel || (() => {});

    this.landmarker = null;
    this.stream = null;
    this.active = false;
    this.loading = false;
    this.rafId = 0;
    this.lastVideoTime = -1;
    this.lastDetectTs = 0;
    this.mobile =
      (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) ||
      (typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 640);
    this.interval = this.mobile ? 70 : 40;
  }

  async start() {
    if (this.active || this.loading) return;
    this.loading = true;
    this.onStateChange({ status: 'requesting', message: '请求摄像头权限…' });

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('当前浏览器或非 HTTPS 环境不支持摄像头调用');
      }
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { ideal: 15, max: 24 },
          facingMode: 'user',
        },
        audio: false,
      });
      this.video.muted = true;
      this.video.srcObject = this.stream;
      await this.video.play();

      if (!this.landmarker) {
        this.onStateChange({ status: 'loading', message: '加载手势模型…', progress: 0 });
        this.landmarker = await this._createLandmarker();
      }

      this.active = true;
      this.loading = false;
      this.lastVideoTime = -1;
      this.lastDetectTs = 0;
      this.interval = this.mobile ? 70 : 40;
      this.onStateChange({ status: 'active', message: '手势已开启，对着摄像头做手势' });
      this.onLabel('等待手掌…', false);
      this._loop();
    } catch (err) {
      this._stopInternal();
      this.loading = false;
      this.onStateChange({ status: 'error', message: this._friendlyError(err) });
    }
  }

  stop() {
    if (!this.active && !this.loading) return;
    this._stopInternal();
    this.loading = false;
    this.onStateChange({ status: 'inactive', message: '手势已关闭' });
  }

  _stopInternal() {
    this.active = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
    this._clearPreview();
  }

  async _loadModelBuffer(onProgress) {
    const res = await fetch(MODEL_PATH);
    if (!res.ok) throw new Error(`手势模型加载失败（HTTP ${res.status}）`);
    const total = Number(res.headers.get('content-length')) || 0;
    if (!res.body || !total) {
      const buffer = await res.arrayBuffer();
      onProgress?.(100);
      return new Uint8Array(buffer);
    }
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      onProgress?.(Math.min(99, Math.round((received / total) * 100)));
    }
    const out = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    onProgress?.(100);
    return out;
  }

  async _createLandmarker() {
    const modelBytes = await this._loadModelBuffer((pct) => {
      this.onStateChange({ status: 'loading', message: `加载手势模型 ${pct}%…`, progress: pct });
    });

    this.onStateChange({ status: 'loading', message: '初始化手势引擎…' });
    const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
    const makeOptions = (delegate) => ({
      baseOptions: { modelAssetBuffer: modelBytes.slice(), delegate },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.6,
    });

    try {
      return await HandLandmarker.createFromOptions(fileset, makeOptions('GPU'));
    } catch {
      return await HandLandmarker.createFromOptions(fileset, makeOptions('CPU'));
    }
  }

  _friendlyError(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return '未获得摄像头权限，请在浏览器地址栏允许访问后重试';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return '未检测到可用摄像头，仍可使用鼠标 / 触屏操作';
    }
    if (name === 'NotReadableError') {
      return '摄像头正被其他程序占用，请关闭占用后重试';
    }
    return err?.message || '手势识别启动失败，请检查摄像头权限与网络';
  }

  _loop() {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(() => this._loop());

    const now = performance.now();
    const video = this.video;
    if (!video || video.readyState < 2 || !this.landmarker) return;
    if (video.currentTime === this.lastVideoTime) return;
    if (now - this.lastDetectTs < this.interval) return;

    this.lastDetectTs = now;
    this.lastVideoTime = video.currentTime;

    try {
      const t0 = performance.now();
      const result = this.landmarker.detectForVideo(video, now);
      const inferMs = performance.now() - t0;
      const base = this.mobile ? 70 : 40;
      this.interval = clamp(inferMs * 2.2, base, 180);

      const landmarks = result?.landmarks?.[0] || null;
      const features = landmarks ? computeFeatures(landmarks) : { valid: false };
      this.onFrame(features, now);
      this.onLabel(describeGesture(features), Boolean(landmarks));
      this._drawPreview(landmarks);
    } catch (err) {
      console.warn('手势识别出错：', err);
    }
  }

  _clearPreview() {
    const ctx = this.previewCtx;
    if (!ctx || !this.previewCanvas) return;
    ctx.clearRect(0, 0, this.previewCanvas.width, this.previewCanvas.height);
  }

  _drawPreview(landmarks) {
    const ctx = this.previewCtx;
    const canvas = this.previewCanvas;
    if (!ctx || !canvas) return;
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);
    if (this.video && this.video.readyState >= 2) {
      // 镜像绘制摄像头画面
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(this.video, 0, 0, w, h);
      ctx.restore();
    }
    if (!landmarks) return;

    const px = (p) => (1 - p.x) * w;
    const py = (p) => p.y * h;

    ctx.strokeStyle = 'rgba(246, 215, 138, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(px(landmarks[a]), py(landmarks[a]));
      ctx.lineTo(px(landmarks[b]), py(landmarks[b]));
    }
    ctx.stroke();

    ctx.fillStyle = '#fff6dc';
    for (const p of landmarks) {
      ctx.beginPath();
      ctx.arc(px(p), py(p), 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
