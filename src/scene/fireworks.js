import * as THREE from 'three';
import { mulberry32 } from './treeLayout.js';

const MAX = 6000;
const TAU = Math.PI * 2;

const vertexShader = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uSize;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * aSize * uPixelRatio / max(0.1, -mv.z);
    vColor = aColor;
    vAlpha = aAlpha;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float glow = pow(1.0 - smoothstep(0.0, 0.5, d), 2.0);
    gl_FragColor = vec4(vColor * glow * vAlpha, glow * vAlpha);
  }
`;

/**
 * 烟花粒子系统：火箭升空拖尾 → 空中球状爆开 → 重力下坠淡出。
 * 粒子池固定大小，CPU 更新位置，加色混合配合 Bloom 发光。
 */
export class Fireworks {
  constructor(scene, { pixelRatio = 1, onLaunch, onExplode } = {}) {
    this.onLaunch = onLaunch || null;
    this.onExplode = onExplode || null;
    this.rand = mulberry32(8181);
    this.time = 0;
    this.active = false;
    this.nextLaunch = 0;
    this.rockets = [];
    this.palette = [
      [1.6, 1.2, 0.5],
      [0.8, 0.3, 0.2],
      [1.2, 1.0, 0.6],
      [1.8, 0.9, 0.5],
      [2.2, 1.9, 1.1],
    ];
    this.star = [2.6, 2.1, 1.1];

    this.positions = new Float32Array(MAX * 3);
    this.colors = new Float32Array(MAX * 3);
    this.sizes = new Float32Array(MAX);
    this.alphas = new Float32Array(MAX);
    this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);
    this.maxLife = new Float32Array(MAX);
    this.baseSize = new Float32Array(MAX);
    this.drag = new Float32Array(MAX);
    this.gravity = new Float32Array(MAX);
    this.fadePow = new Float32Array(MAX);
    this.cursor = 0;

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.colorAttr = new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aColor', this.colorAttr);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, 0), 60);

    this.uniforms = {
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 62 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  setPalette(palette, star) {
    this.palette = palette;
    if (star) this.star = star;
  }

  setPixelRatio(pr) {
    this.uniforms.uPixelRatio.value = pr;
  }

  /** 开始循环放烟花 */
  start() {
    if (this.active) return;
    this.active = true;
    this.nextLaunch = this.time + 0.05;
  }

  /** 停止发射新烟花，空中已有的继续放完 */
  stop() {
    this.active = false;
  }

  _alloc() {
    for (let k = 0; k < MAX; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX;
      if (this.life[i] <= 0) return i;
    }
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX;
    return i;
  }

  _spawn(x, y, z, vx, vy, vz, color, life, size, drag, gravity, fadePow = 1.4) {
    const i = this._alloc();
    const i3 = i * 3;
    this.positions[i3] = x;
    this.positions[i3 + 1] = y;
    this.positions[i3 + 2] = z;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;
    this.colors[i3] = color[0];
    this.colors[i3 + 1] = color[1];
    this.colors[i3 + 2] = color[2];
    this.life[i] = life;
    this.maxLife[i] = life;
    this.baseSize[i] = size;
    this.sizes[i] = size;
    this.alphas[i] = 1;
    this.drag[i] = drag;
    this.gravity[i] = gravity;
    this.fadePow[i] = fadePow;
    this.colorAttr.needsUpdate = true;
  }

  _pickColor() {
    const r = this.rand();
    const p = this.palette;
    if (r < 0.34) return p[2];
    if (r < 0.58) return p[3];
    if (r < 0.8) return p[0];
    if (r < 0.93) return p[4];
    return this.star;
  }

  _launchRocket() {
    const r = this.rand;
    // 爆炸高度控制在画面可见天空范围内（约 y 8.5–13.5）
    const tx = (r() - 0.5) * 22;
    const tz = -6 + r() * 10;
    const ty = 8.5 + r() * 5;
    const dur = 0.7 + r() * 0.25;
    this.onLaunch?.();
    this.rockets.push({
      x: tx * 0.3,
      y: 0.6,
      z: tz * 0.35 + 2,
      tx,
      ty,
      tz,
      t: 0,
      dur,
      trailColor: this.palette[2],
    });
  }

  _explode(x, y, z) {
    this.onExplode?.();
    const r = this.rand;
    const count = 240 + Math.floor(r() * 140);
    const cA = this._pickColor();
    const cB = this._pickColor();
    const speed = 4.8 + r() * 2.8;

    // 爆心闪光
    for (let k = 0; k < 6; k++) {
      this._spawn(
        x, y, z,
        (r() - 0.5) * 1.5, (r() - 0.5) * 1.5, (r() - 0.5) * 1.5,
        this.star, 0.3, 5 + r() * 3, 2.5, -0.5, 1.8
      );
    }

    for (let i = 0; i < count; i++) {
      const u = r() * 2 - 1;
      const phi = r() * TAU;
      const s = Math.sqrt(1 - u * u);
      const sp = speed * (0.5 + 0.5 * r());
      const base = i < count * 0.62 ? cA : i < count * 0.88 ? cB : this.star;
      const color = [base[0] * 1.2, base[1] * 1.2, base[2] * 1.2];
      const life = 1.35 + r() * 0.95;
      this._spawn(
        x, y, z,
        Math.cos(phi) * s * sp,
        u * sp,
        Math.sin(phi) * s * sp,
        color, life, 2.2 + r() * 1.8, 1.7, -3.2, 1.4
      );
    }
  }

  update(dt, time) {
    this.time = time;

    if (this.active && time >= this.nextLaunch) {
      this._launchRocket();
      this.nextLaunch = time + 0.38 + this.rand() * 0.65;
    }

    // 火箭升空 + 拖尾
    for (let k = this.rockets.length - 1; k >= 0; k--) {
      const rk = this.rockets[k];
      rk.t += dt;
      const p = Math.min(1, rk.t / rk.dur);
      const ease = 1 - Math.pow(1 - p, 2.2);
      const x = rk.x + (rk.tx - rk.x) * ease;
      const y = rk.y + (rk.ty - rk.y) * ease;
      const z = rk.z + (rk.tz - rk.z) * ease;

      const rr = this.rand;
      for (let j = 0; j < 2; j++) {
        this._spawn(
          x + (rr() - 0.5) * 0.15,
          y + (rr() - 0.5) * 0.15,
          z + (rr() - 0.5) * 0.15,
          (rr() - 0.5) * 0.8,
          -0.6 - rr() * 0.8,
          (rr() - 0.5) * 0.8,
          rk.trailColor, 0.28 + rr() * 0.18, 1.0 + rr() * 0.7, 1.2, -0.8, 1.2
        );
      }
      this._spawn(x, y, z, 0, 0, 0, this.star, 0.06, 2.6, 0, 0, 1);

      if (p >= 1) {
        this._explode(rk.tx, rk.ty, rk.tz);
        this.rockets.splice(k, 1);
      }
    }

    // 粒子运动与淡出
    let any = false;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      const i3 = i * 3;
      if (this.life[i] <= 0) {
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }
      const f = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= f;
      this.vel[i3 + 1] = this.vel[i3 + 1] * f + this.gravity[i] * dt;
      this.vel[i3 + 2] *= f;
      this.positions[i3] += this.vel[i3] * dt;
      this.positions[i3 + 1] += this.vel[i3 + 1] * dt;
      this.positions[i3 + 2] += this.vel[i3 + 2] * dt;
      const ratio = this.life[i] / this.maxLife[i];
      this.alphas[i] = Math.pow(ratio, this.fadePow[i]);
      this.sizes[i] = this.baseSize[i] * (0.55 + 0.45 * ratio);
    }

    if (any) {
      this.posAttr.needsUpdate = true;
      this.sizeAttr.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
    }
  }

  dispose() {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
