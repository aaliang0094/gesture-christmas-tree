import * as THREE from 'three';
import { sampleMask } from './textLayout.js';
import { mulberry32 } from './treeLayout.js';

const FONT_STACK = `Georgia, 'Times New Roman', 'Songti SC', 'STSong', 'Noto Serif CJK SC', serif`;
const MAX_TEXT_WIDTH = 920;
const WORLD_WIDTH = 8.8;

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uOpacity;
  uniform float uPixelRatio;
  uniform float uSize;
  uniform vec3 uColorA;
  uniform vec3 uColorB;

  attribute vec3 aStart;
  attribute float aDelay;
  attribute float aPhase;
  attribute float aSize;
  attribute float aTint;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    // 汇聚动画：粒子从四周飞入并组成文字
    float t = clamp((uProgress - aDelay * 0.35) / 0.65, 0.0, 1.0);
    t = t * t * (3.0 - 2.0 * t);
    vec3 p = mix(aStart, position, t);

    // 轻微漂浮，让文字像星河一样呼吸
    p.y += sin(uTime * 0.9 + aPhase * 6.2831) * 0.055;
    p.x += cos(uTime * 0.7 + aPhase * 4.2) * 0.03;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float twinkle = 0.7 + 0.3 * sin(uTime * 2.4 + aPhase * 6.2831);
    gl_PointSize = uSize * aSize * uPixelRatio * (0.8 + 0.3 * twinkle) / max(0.1, -mv.z);

    vec3 col = mix(uColorA, uColorB, step(0.5, aTint));
    vColor = col * (0.8 + 0.3 * twinkle);
    vAlpha = t * uOpacity;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    float core = smoothstep(0.5, 0.0, d);
    float glow = pow(core, 2.2);
    gl_FragColor = vec4(vColor * glow * vAlpha, glow * vAlpha);
  }
`;

/**
 * 粒子祝福文字：把文字画到离屏 canvas → 采样成点阵 → 变成发光粒子漂浮在湖面上方
 */
export class TextParticles {
  constructor(scene, { pixelRatio = 1 } = {}) {
    this.uniforms = {
      uTime: { value: 0 },
      uProgress: { value: 1 },
      uOpacity: { value: 1 },
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 66 },
      uColorA: { value: new THREE.Vector3(1.85, 1.6, 0.92) },
      uColorB: { value: new THREE.Vector3(1.35, 0.98, 0.42) },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.geometry = new THREE.BufferGeometry();
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.position.set(0, 2.0, 4.5);
    this.points.renderOrder = 2;
    scene.add(this.points);

    this.progress = 1;
    this.opacityTarget = 1;
    this.count = 0;
    this._measureCtx = document.createElement('canvas').getContext('2d');
    this._rand = mulberry32(20261225);
  }

  setPalette(palette) {
    // 主祝福语用星芒高光色，署名用暖金色
    this.uniforms.uColorA.value.set(...palette[4]).multiplyScalar(1.18);
    this.uniforms.uColorB.value.set(...palette[2]).multiplyScalar(1.3);
  }

  setPixelRatio(pr) {
    this.uniforms.uPixelRatio.value = pr;
  }

  /** 烟花秀期间淡化湖面上的常驻祝福文字 */
  setDimmed(dimmed) {
    this.opacityTarget = dimmed ? 0.12 : 1;
  }

  /** 重新生成粒子文字并播放汇聚动画 */
  setText(message, from = '') {
    this._rebuild(message, from);
    this.progress = 0;
    this.uniforms.uProgress.value = 0;
  }

  _fitFontSize(text, start, min) {
    const ctx = this._measureCtx;
    let size = start;
    while (size > min) {
      ctx.font = `600 ${size}px ${FONT_STACK}`;
      if (ctx.measureText(text).width <= MAX_TEXT_WIDTH) break;
      size -= 4;
    }
    return size;
  }

  _rasterize(text, fontSize, maxPoints, step = 3) {
    const pad = 24;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const font = `600 ${fontSize}px ${FONT_STACK}`;
    ctx.font = font;
    const tw = Math.ceil(ctx.measureText(text).width) + pad * 2;
    const th = Math.ceil(fontSize * 1.35) + pad * 2;
    canvas.width = Math.max(8, tw);
    canvas.height = Math.max(8, th);

    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);

    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const mask = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0, j = 3; i < mask.length; i++, j += 4) mask[i] = data[j];
    return sampleMask(mask, canvas.width, canvas.height, { step, threshold: 135, maxPoints });
  }

  _rebuild(message, from) {
    const parts = [];
    const msg = String(message || '').trim();
    const sig = String(from || '').trim();

    if (msg) {
      const size = this._fitFontSize(msg, 128, 36);
      const raster = this._rasterize(msg, size, 3000);
      if (raster.count > 0) parts.push({ raster, tint: 0 });
    }
    if (sig) {
      const line = `—— ${sig}`;
      const size = this._fitFontSize(line, 66, 26);
      const raster = this._rasterize(line, size, 1400, 2);
      if (raster.count > 0) parts.push({ raster, tint: 1 });
    }

    if (parts.length === 0) {
      this.geometry.dispose();
      this.geometry = new THREE.BufferGeometry();
      this.points.geometry = this.geometry;
      this.count = 0;
      return;
    }

    const baseWidth = Math.max(...parts.map((p) => p.raster.width)) || 1;
    const scale = WORLD_WIDTH / baseWidth;
    const gap = 0.2;
    const heights = parts.map((p) => p.raster.height * scale);
    const totalH = heights.reduce((a, b) => a + b, 0) + gap * (parts.length - 1);
    // 固定底边高度：有署名时整体上移，避免压到底部工具栏
    this.points.position.y = 1.55 + totalH / 2;

    let total = 0;
    for (const p of parts) total += p.raster.count;

    const position = new Float32Array(total * 3);
    const start = new Float32Array(total * 3);
    const delay = new Float32Array(total);
    const phase = new Float32Array(total);
    const size = new Float32Array(total);
    const tint = new Float32Array(total);

    const rand = this._rand;
    let cursor = 0;
    let top = totalH / 2;
    for (let pi = 0; pi < parts.length; pi++) {
      const { raster, tint: partTint } = parts[pi];
      const partH = heights[pi];
      const centerY = top - partH / 2;
      top -= partH + gap;
      for (let i = 0; i < raster.count; i++) {
        const x = (raster.points[i * 2] - raster.cx) * scale;
        const y = centerY - (raster.points[i * 2 + 1] - raster.cy) * scale;
        position[cursor * 3] = x;
        position[cursor * 3 + 1] = y;
        position[cursor * 3 + 2] = 0;

        // 汇聚起点：文字周围 2~9 个单位的随机位置
        const u = rand() * 2 - 1;
        const phi = rand() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        const r = 2 + rand() * 7;
        start[cursor * 3] = Math.cos(phi) * s * r;
        start[cursor * 3 + 1] = u * r * 0.6;
        start[cursor * 3 + 2] = Math.sin(phi) * s * r;

        delay[cursor] = rand();
        phase[cursor] = rand();
        size[cursor] = partTint === 0 ? 0.75 + rand() * 0.7 : 0.9 + rand() * 0.6;
        tint[cursor] = partTint;
        cursor++;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('aStart', new THREE.BufferAttribute(start, 3));
    geo.setAttribute('aDelay', new THREE.BufferAttribute(delay, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
    this.geometry.dispose();
    this.geometry = geo;
    this.points.geometry = geo;
    this.count = total;
  }

  update(dt, time, camera) {
    this.uniforms.uTime.value = time;
    const cur = this.uniforms.uOpacity.value;
    if (Math.abs(cur - this.opacityTarget) > 0.005) {
      this.uniforms.uOpacity.value = cur + (this.opacityTarget - cur) * Math.min(1, dt * 3.5);
    }
    if (this.progress < 1) {
      this.progress = Math.min(1, this.progress + dt / 1.6);
      this.uniforms.uProgress.value = this.progress;
    }
    // 始终面向相机（悬浮全息文字）
    if (camera) {
      this.points.quaternion.copy(camera.quaternion);
      // 竖屏 / 窄屏时按相机可见宽度等比缩小（粒子尺寸同步缩小，避免叠加过曝），保证整行祝福语完整入镜
      const dist = Math.max(1, camera.position.distanceTo(this.points.position));
      const halfW = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect * dist;
      const fit = Math.min(1, (halfW * 2 * 0.84) / WORLD_WIDTH);
      this.points.scale.setScalar(fit);
      this.uniforms.uSize.value = 66 * Math.max(0.45, fit);
    }
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
