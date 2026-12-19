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
    this.camera = null;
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
    this.hold = new Float32Array(MAX);
    this.outVel = new Float32Array(MAX * 3);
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

  _spawn(x, y, z, vx, vy, vz, color, life, size, drag, gravity, fadePow = 1.4, hold = 0, outVel = null) {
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
    this.hold[i] = hold;
    if (outVel) {
      this.outVel[i3] = outVel[0];
      this.outVel[i3 + 1] = outVel[1];
      this.outVel[i3 + 2] = outVel[2];
    } else {
      this.outVel[i3] = 0;
      this.outVel[i3 + 1] = 0;
      this.outVel[i3 + 2] = 0;
    }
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

  /** 单独发射一发普通烟花（供烟花秀编排使用） */
  launch() {
    this._launchRocket();
  }

  /** 发射一发「照片烟花」：升空后先聚成照片点阵，停留片刻再散开 */
  launchPhoto(sample) {
    if (!sample || sample.count < 1) {
      this._launchRocket();
      return;
    }
    this._launchRocket({ type: 'photo', sample });
  }

  /** 发射一发「祝福文字烟花」：升空后聚成祝福语，停留更久再散开 */
  launchText(sample) {
    if (!sample || sample.count < 1) {
      this._launchRocket();
      return;
    }
    this._launchRocket({ type: 'text', sample });
  }

  _launchRocket(payload = null) {
    const r = this.rand;
    const isFormation = Boolean(payload && payload.sample && payload.sample.count > 0);
    let tx;
    let ty;
    let tz;
    let dur;
    if (isFormation) {
      // 造型烟花：爆点在画面中央偏上的天空，保证完整入镜
      tx = (r() - 0.5) * 5.5;
      tz = -1.0 + r() * 2.5;
      ty = payload.type === 'text' ? 10.5 + r() * 0.2 : 9.5 + r() * 0.4;
      dur = 0.85 + r() * 0.15;
    } else {
      // 爆炸高度控制在画面可见天空范围内（约 y 8.5–13.5）
      tx = (r() - 0.5) * 22;
      tz = -6 + r() * 10;
      ty = 8.5 + r() * 5;
      dur = 0.7 + r() * 0.25;
    }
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
      type: isFormation ? payload.type : 'ambient',
      sample: isFormation ? payload.sample : null,
    });
  }

  /**
   * 造型爆炸：粒子先排列成采样图案（照片/文字），停留 hold 秒后向外爆散下坠
   */
  _explodeFormation(x, y, z, sample, hold, scatter, dotSize = 2.3) {
    this.onExplode?.();
    const r = this.rand;
    for (let k = 0; k < 8; k++) {
      this._spawn(
        x, y, z,
        (r() - 0.5) * 2.2, (r() - 0.5) * 2.2, (r() - 0.5) * 1.5,
        this.star, 0.35, 5 + r() * 3, 2.4, -0.4, 1.8
      );
    }
    // 按相机宽高比限制图案宽度，避免竖屏手机两侧被裁掉
    const aspect = this.camera?.aspect || 1.6;
    const widthCap = Math.min(4.6, 6.1 * aspect);
    const S = Math.min(
      widthCap / Math.max(0.05, sample.halfW),
      2.3 / Math.max(0.05, sample.halfH)
    );

    // 图案平面始终面向当前相机（取相机世界矩阵的右/上/前方向），避免相机转到侧面时变成一条线
    let rx = 1, ry = 0, rz = 0;
    let ux = 0, uy = 1, uz = 0;
    let fx = 0, fy = 0, fz = 1;
    if (this.camera) {
      this.camera.updateMatrixWorld();
      const e = this.camera.matrixWorld.elements;
      rx = e[0]; ry = e[1]; rz = e[2];
      ux = e[4]; uy = e[5]; uz = e[6];
      fx = -e[8]; fy = -e[9]; fz = -e[10];
    }

    for (let i = 0; i < sample.count; i++) {
      const px = sample.points[i * 2] * S;
      const py = sample.points[i * 2 + 1] * S;
      const len = Math.hypot(px, py) || 1;
      const sp = scatter * (0.4 + 0.6 * r());
      const ox = px / len;
      const oy = py / len;
      const outVel = [
        (rx * ox + ux * oy) * sp + (r() - 0.5) * 1.2,
        (ry * ox + uy * oy) * sp + 0.5 + (r() - 0.5) * 1.0,
        (rz * ox + uz * oy) * sp + (r() - 0.5) * 2.2,
      ];
      const color = [sample.colors[i * 3], sample.colors[i * 3 + 1], sample.colors[i * 3 + 2]];
      const life = hold + 1.55 + r() * 0.5;
      this._spawn(
        x + rx * px + ux * py,
        y + ry * px + uy * py,
        z + rz * px + uz * py,
        0, 0, 0,
        color, life, dotSize + r() * 1.0,
        0, 0, 0.9,
        hold + r() * 0.12,
        outVel
      );
    }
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
        if (rk.type === 'photo' && rk.sample) {
          this._explodeFormation(rk.tx, rk.ty, rk.tz, rk.sample, 1.0, 4.8, 2.3);
        } else if (rk.type === 'text' && rk.sample) {
          this._explodeFormation(rk.tx, rk.ty, rk.tz, rk.sample, 2.2, 4.2, 1.7);
        } else {
          this._explode(rk.tx, rk.ty, rk.tz);
        }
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
      // 造型烟花：先定格成图案（轻微闪烁），停留结束后才获得爆散速度
      if (this.hold[i] > 0) {
        this.hold[i] -= dt;
        if (this.hold[i] > 0) {
          this.alphas[i] = 0.92;
          this.sizes[i] = this.baseSize[i] * (0.85 + 0.15 * Math.sin(this.time * 8 + i * 1.7));
          continue;
        }
        this.vel[i3] = this.outVel[i3];
        this.vel[i3 + 1] = this.outVel[i3 + 1];
        this.vel[i3 + 2] = this.outVel[i3 + 2];
        this.drag[i] = 1.15;
        this.gravity[i] = -2.6;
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
