import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * 渲染引擎：渲染器、相机、泛光后期、主循环与尺寸管理
 */
export class Engine {
  constructor(canvas, { onError } = {}) {
    this.canvas = canvas;
    this.onError = onError || (() => {});
    this.updatables = [];
    this.running = false;
    this.elapsed = 0;
    this.quality = { maxDpr: 1.5, bloomScale: 0.5 };
    this.pixelRatioOverride = 0; // > 0 时强制使用该像素比（竖屏视频录制用）

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      this.onError('当前浏览器不支持 WebGL2，请使用新版 Chrome / Edge / Safari / Firefox 并开启硬件加速。');
      throw err;
    }

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
    this.camera.position.set(0, 5.4, 17);

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.45, 0.55);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    this.clock = new THREE.Clock();
    this._tick = this._tick.bind(this);
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    this._onContextLost = (e) => {
      e.preventDefault();
      this.pause();
      this.onError('图形上下文丢失，请刷新页面重新加载。');
    };
    canvas.addEventListener('webglcontextlost', this._onContextLost);

    this.resize();
  }

  add(updatable) {
    this.updatables.push(updatable);
    return updatable;
  }

  setQuality(quality) {
    this.quality = quality;
    this.resize();
  }

  setPixelRatioOverride(pr) {
    this.pixelRatioOverride = pr;
    this.resize();
  }

  resize() {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    const pr =
      this.pixelRatioOverride > 0
        ? this.pixelRatioOverride
        : Math.min(window.devicePixelRatio || 1, this.quality.maxDpr);

    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(width, height);

    // 泛光按画质档位设置分辨率（低分辨率下 UnrealBloomPass 会把亮点放大成方块伪影）
    const scale = this.quality.bloomScale;
    const ew = Math.max(1, Math.round(width * pr * scale));
    const eh = Math.max(1, Math.round(height * pr * scale));
    this.bloomPass.setSize(ew, eh);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.width = width;
    this.height = height;
    this.pixelRatio = pr;
    this.aspect = width / height;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.getDelta();
    this._raf = requestAnimationFrame(this._tick);
  }

  pause() {
    this.running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _tick() {
    if (!this.running) return;
    this._raf = requestAnimationFrame(this._tick);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;
    for (const u of this.updatables) u.update(dt, this.elapsed);
    this.composer.render();
  }

  dispose() {
    this.pause();
    window.removeEventListener('resize', this._onResize);
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
    this.composer.dispose();
    this.renderer.dispose();
  }
}
