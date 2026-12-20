import * as THREE from 'three';
import { mulberry32 } from './treeLayout.js';

const MAX = 12000;
const TAU = Math.PI * 2;
const AMBIENT_STYLES = ['peony', 'peony', 'ring', 'willow', 'double', 'crackle'];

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
    this.follow = new Uint8Array(MAX);
    this.localX = new Float32Array(MAX);
    this.localY = new Float32Array(MAX);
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
    this.follow[i] = 0;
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
    return i;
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

  /** 单独发射一发普通烟花（供烟花秀编排使用）；style 指定花型，side 为 -1 左 / 0 随机 / 1 右 */
  launch(style = null, side = 0) {
    this._launchRocket({ style, side });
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

  /** 祝福语压轴的爆点：沿相机视线方向、树前方，始终落在画面正中央 */
  _centeredFormationPoint() {
    const cam = this.camera;
    if (!cam) return null;
    cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements;
    const p = cam.position;
    const distToCenter = Math.hypot(p.x, p.y - 5.6, p.z);
    const d = Math.max(6, distToCenter * 0.62);
    return { x: p.x - e[8] * d, y: p.y - e[9] * d, z: p.z - e[10] * d };
  }

  _launchRocket(payload = null) {
    const r = this.rand;
    const isFormation = Boolean(payload && payload.sample && payload.sample.count > 0);
    const aspect = this.camera?.aspect || 1.6;
    let tx;
    let ty;
    let tz;
    let dur;
    if (isFormation) {
      if (payload.type === 'text') {
        // 祝福语压轴：放到镜头正中央（沿相机视线方向、树前方），避免顶部被顶星和标题挡住
        const c = this._centeredFormationPoint();
        if (c) {
          tx = c.x;
          ty = c.y;
          tz = c.z;
        } else {
          tx = 0;
          ty = 10.5;
          tz = 0;
        }
      } else {
        // 造型烟花：爆点在画面中央偏上的天空，横屏居中略偏，竖屏收拢在画面中间
        const spread = Math.min(2.75, 1.8 * aspect);
        tx = (r() - 0.5) * 2 * spread;
        tz = -1.0 + r() * 2.5;
        ty = 9.5 + r() * 0.4;
      }
      dur = 0.85 + r() * 0.15;
    } else {
      // 爆炸高度控制在画面可见天空范围内（约 y 8.5–13.5），横向范围跟随屏幕宽度
      const halfW = Math.min(11.5, Math.max(2.6, 7.2 * aspect));
      const side = payload?.side || 0;
      tx = side ? side * halfW * (0.62 + r() * 0.26) : (r() - 0.5) * 2 * halfW * 0.92;
      tz = -5 + r() * 8;
      ty = 7.6 + r() * 3.6;
      dur = 0.7 + r() * 0.25;
    }
    const style = payload?.style || AMBIENT_STYLES[Math.floor(r() * AMBIENT_STYLES.length)];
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
      style,
      sample: isFormation ? payload.sample : null,
    });
  }

  /**
   * 造型爆炸：粒子先排列成采样图案（照片/文字），停留 hold 秒后向外爆散下坠
   */
  _explodeFormation(x, y, z, sample, hold, scatter, dotSize = 2.3, followCenter = false) {
    this.onExplode?.();
    const r = this.rand;
    for (let k = 0; k < 8; k++) {
      this._spawn(
        x, y, z,
        (r() - 0.5) * 2.2, (r() - 0.5) * 2.2, (r() - 0.5) * 1.5,
        this.star, 0.35, 5 + r() * 3, 2.4, -0.4, 1.8
      );
    }
    // 按相机宽高比和实际距离限制图案尺寸，避免竖屏或近距离时两侧被裁掉
    const aspect = this.camera?.aspect || 1.6;
    let widthCap = Math.min(4.6, 6.1 * aspect);
    let heightCap = 2.3;
    if (this.camera) {
      const tanV = Math.tan((this.camera.fov * Math.PI) / 360);
      const dist = Math.hypot(this.camera.position.x - x, this.camera.position.y - y, this.camera.position.z - z);
      widthCap = Math.min(widthCap, tanV * aspect * dist * 0.55);
      heightCap = Math.min(heightCap, tanV * dist * 0.3);
    }
    const S = Math.min(
      widthCap / Math.max(0.05, sample.halfW),
      heightCap / Math.max(0.05, sample.halfH)
    );
    // 祝福语在窄屏 / 竖屏下整体缩小，粒子同步缩小，避免叠加成一片白光
    const dotScale = followCenter ? Math.min(1.2, Math.max(0.25, S / 4.2)) : 1;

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

    // 图案外圈的金色光环：停留期间环绕图案，散开时随图案一起炸开
    const haloR = Math.min(3.6, Math.max(sample.halfW * S, sample.halfH * S) + 0.45);
    const haloCount = 84;
    const haloStart = r() * TAU;
    for (let i = 0; i < haloCount; i++) {
      const a = haloStart + (i / haloCount) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const hx = rx * ca + ux * sa;
      const hy = ry * ca + uy * sa;
      const hz = rz * ca + uz * sa;
      const gold = i % 3 === 0 ? this.star : this.palette[2];
      const sp = 1.4 + r() * 1.2;
      const idx = this._spawn(
        x + hx * haloR, y + hy * haloR, z + hz * haloR,
        0, 0, 0,
        [gold[0] * 1.15, gold[1] * 1.15, gold[2] * 1.15],
        hold + 1.5 + r() * 0.5,
        (1.7 + r() * 1.2) * dotScale,
        0, 0, 0.95,
        hold,
        [hx * sp + (r() - 0.5) * 0.6, hy * sp + 0.4, hz * sp + (r() - 0.5) * 0.6]
      );
      if (followCenter) {
        this.follow[idx] = 1;
        this.localX[idx] = ca * haloR;
        this.localY[idx] = sa * haloR;
      }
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
      const idx = this._spawn(
        x + rx * px + ux * py,
        y + ry * px + uy * py,
        z + rz * px + uz * py,
        0, 0, 0,
        color, life, (dotSize + r() * 1.0) * dotScale,
        0, 0, 0.9,
        hold + r() * 0.12,
        outVel
      );
      if (followCenter) {
        this.follow[idx] = 1;
        this.localX[idx] = px;
        this.localY[idx] = py;
      }
    }
  }

  /** 球形爆开：通用的一次性球状花型 */
  _sphereBurst(x, y, z, { count, speed, colors, sizeMin, sizeMax, lifeMin, lifeMax, drag = 1.7, gravity = -3.2, fadePow = 1.4, biasUp = 0 }) {
    const r = this.rand;
    for (let i = 0; i < count; i++) {
      const u = r() * 2 - 1;
      const phi = r() * TAU;
      const s = Math.sqrt(1 - u * u);
      const sp = speed * (0.5 + 0.5 * r());
      const base = colors[Math.floor(r() * colors.length)];
      const color = [base[0] * 1.2, base[1] * 1.2, base[2] * 1.2];
      const life = lifeMin + r() * (lifeMax - lifeMin);
      this._spawn(
        x, y, z,
        Math.cos(phi) * s * sp,
        u * sp + biasUp,
        Math.sin(phi) * s * sp,
        color, life, sizeMin + r() * (sizeMax - sizeMin), drag, gravity, fadePow
      );
    }
  }

  _burstPeony(x, y, z) {
    const r = this.rand;
    const cA = this._pickColor();
    const cB = this._pickColor();
    this._sphereBurst(x, y, z, {
      count: 340 + Math.floor(r() * 140),
      speed: 6.0 + r() * 3.0,
      colors: [cA, cA, cA, cA, cB, cB, this.star],
      sizeMin: 2.4, sizeMax: 4.4, lifeMin: 1.35, lifeMax: 2.3,
    });
  }

  _burstDouble(x, y, z) {
    const r = this.rand;
    const cA = this._pickColor();
    const cB = this._pickColor();
    // 外层大球 + 内层小球，双色套层
    this._sphereBurst(x, y, z, {
      count: 250 + Math.floor(r() * 60),
      speed: 7.0 + r() * 2.0,
      colors: [cA, cA, cA, this.star],
      sizeMin: 2.4, sizeMax: 4.0, lifeMin: 1.5, lifeMax: 2.2,
    });
    this._sphereBurst(x, y, z, {
      count: 170 + Math.floor(r() * 50),
      speed: 3.0 + r() * 1.2,
      colors: [cB, cB, this.star],
      sizeMin: 2.4, sizeMax: 3.8, lifeMin: 1.2, lifeMax: 1.8, gravity: -2.4,
    });
  }

  _burstWillow(x, y, z) {
    const r = this.rand;
    const gold = this.palette[2];
    // 金色垂柳：长寿、慢阻、强重力，拖出下垂的光丝
    this._sphereBurst(x, y, z, {
      count: 320 + Math.floor(r() * 80),
      speed: 5.0 + r() * 2.0,
      colors: [gold, gold, gold, this.star],
      sizeMin: 2.2, sizeMax: 3.8, lifeMin: 2.3, lifeMax: 3.1,
      drag: 1.25, gravity: -4.2, fadePow: 0.85, biasUp: 0.8,
    });
  }

  _burstCrackle(x, y, z) {
    const r = this.rand;
    const cA = this._pickColor();
    this._sphereBurst(x, y, z, {
      count: 220 + Math.floor(r() * 60),
      speed: 5.4 + r() * 2.4,
      colors: [cA, cA, this.star],
      sizeMin: 2.4, sizeMax: 3.8, lifeMin: 1.3, lifeMax: 2.0,
    });
    // 细碎闪烁的星屑
    this._sphereBurst(x, y, z, {
      count: 220 + Math.floor(r() * 60),
      speed: 2.2 + r() * 3.2,
      colors: [this.star, this.star, this.palette[2]],
      sizeMin: 1.2, sizeMax: 2.4, lifeMin: 1.7, lifeMax: 2.7,
      drag: 2.2, gravity: -1.8, fadePow: 2.2,
    });
  }

  _burstRing(x, y, z) {
    const r = this.rand;
    const cA = this._pickColor();
    const cB = this._pickColor();
    // 取相机朝向附近的随机法线，构造环面基向量，让圆环斜对镜头
    let fx = 0, fy = 0, fz = -1;
    let rx = 1, ry = 0, rz = 0;
    let ux = 0, uy = 1, uz = 0;
    if (this.camera) {
      this.camera.updateMatrixWorld();
      const e = this.camera.matrixWorld.elements;
      rx = e[0]; ry = e[1]; rz = e[2];
      ux = e[4]; uy = e[5]; uz = e[6];
      fx = -e[8]; fy = -e[9]; fz = -e[10];
    }
    let nx = fx + rx * (r() - 0.5) * 1.4 + ux * (r() - 0.5) * 1.4;
    let ny = fy + ry * (r() - 0.5) * 1.4 + uy * (r() - 0.5) * 1.4;
    let nz = fz + rz * (r() - 0.5) * 1.4 + uz * (r() - 0.5) * 1.4;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    let e1x = -nz, e1y = 0, e1z = nx;
    let l1 = Math.hypot(e1x, e1y, e1z);
    if (l1 < 0.15) {
      e1x = 0; e1y = nz; e1z = -ny;
      l1 = Math.hypot(e1x, e1y, e1z) || 1;
    }
    e1x /= l1; e1y /= l1; e1z /= l1;
    const e2x = ny * e1z - nz * e1y;
    const e2y = nz * e1x - nx * e1z;
    const e2z = nx * e1y - ny * e1x;

    const count = 280 + Math.floor(r() * 60);
    const speed = 6.2 + r() * 1.4;
    const rot = r() * TAU;
    for (let i = 0; i < count; i++) {
      const a = rot + (i / count) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const dx = e1x * ca + e2x * sa;
      const dy = e1y * ca + e2y * sa;
      const dz = e1z * ca + e2z * sa;
      const sp = speed * (0.94 + r() * 0.12);
      const base = i % 4 === 0 ? cB : cA;
      const color = [base[0] * 1.25, base[1] * 1.25, base[2] * 1.25];
      this._spawn(x, y, z, dx * sp, dy * sp, dz * sp, color, 1.5 + r() * 0.6, 2.4 + r() * 1.4, 1.6, -2.0, 1.3);
    }
    // 环心小爆点
    this._sphereBurst(x, y, z, {
      count: 70, speed: 2.2, colors: [this.star, this.star, cB],
      sizeMin: 2.0, sizeMax: 3.2, lifeMin: 1.0, lifeMax: 1.5, drag: 2.0, gravity: -2.2,
    });
  }

  _burstGrand(x, y, z) {
    const r = this.rand;
    const cA = this._pickColor();
    const cB = this._pickColor();
    // 压轴大礼花：三层同爆
    this._sphereBurst(x, y, z, {
      count: 520 + Math.floor(r() * 80),
      speed: 8.2 + r() * 2.0,
      colors: [cA, cA, cA, cB, this.star],
      sizeMin: 2.6, sizeMax: 4.8, lifeMin: 1.6, lifeMax: 2.6,
    });
    this._sphereBurst(x, y, z, {
      count: 260,
      speed: 3.8 + r() * 1.0,
      colors: [cB, cB, this.star, this.star],
      sizeMin: 2.6, sizeMax: 4.0, lifeMin: 1.4, lifeMax: 2.0, gravity: -2.4,
    });
    this._sphereBurst(x, y, z, {
      count: 280,
      speed: 2.2 + r() * 3.6,
      colors: [this.star, this.star, this.palette[2]],
      sizeMin: 1.4, sizeMax: 2.6, lifeMin: 2.0, lifeMax: 3.0,
      drag: 2.0, gravity: -2.0, fadePow: 2.0,
    });
  }

  _explode(x, y, z, style = 'peony') {
    this.onExplode?.();
    const r = this.rand;
    // 爆心闪光
    for (let k = 0; k < 8; k++) {
      this._spawn(
        x, y, z,
        (r() - 0.5) * 1.8, (r() - 0.5) * 1.8, (r() - 0.5) * 1.8,
        this.star, 0.32, 6 + r() * 4, 2.5, -0.5, 1.8
      );
    }
    if (style === 'ring') this._burstRing(x, y, z);
    else if (style === 'willow') this._burstWillow(x, y, z);
    else if (style === 'double') this._burstDouble(x, y, z);
    else if (style === 'crackle') this._burstCrackle(x, y, z);
    else if (style === 'grand') this._burstGrand(x, y, z);
    else this._burstPeony(x, y, z);
  }

  update(dt, time) {
    this.time = time;

    // 火箭升空 + 拖尾
    for (let k = this.rockets.length - 1; k >= 0; k--) {
      const rk = this.rockets[k];
      rk.t += dt;
      const p = Math.min(1, rk.t / rk.dur);
      const ease = 1 - Math.pow(1 - p, 2.2);
      if (rk.type === 'text') {
        // 相机自动旋转时持续跟踪画面中心，保证炸开瞬间文字仍在正中间
        const c = this._centeredFormationPoint();
        if (c) {
          rk.tx = c.x;
          rk.ty = c.y;
          rk.tz = c.z;
        }
      }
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
          this._explodeFormation(rk.tx, rk.ty, rk.tz, rk.sample, 2.2, 4.2, 1.7, true);
        } else {
          this._explode(rk.tx, rk.ty, rk.tz, rk.style);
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
          // 祝福语压轴：定格期间跟随画面正中心（相机自动旋转也不会飘走）
          if (this.follow[i] && this.camera) {
            const c = this._centeredFormationPoint();
            const e = this.camera.matrixWorld.elements;
            const lx = this.localX[i];
            const ly = this.localY[i];
            this.positions[i3] = c.x + e[0] * lx + e[4] * ly;
            this.positions[i3 + 1] = c.y + e[1] * lx + e[5] * ly;
            this.positions[i3 + 2] = c.z + e[2] * lx + e[6] * ly;
          }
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
