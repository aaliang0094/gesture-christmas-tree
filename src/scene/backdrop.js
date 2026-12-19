import * as THREE from 'three';
import { mulberry32 } from './treeLayout.js';

const skyVertex = /* glsl */ `
  varying vec3 vPos;
  void main() {
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const skyFragment = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform vec3 uHaze;
  uniform vec3 uNebulaA;
  uniform vec3 uNebulaB;
  uniform vec3 uAuroraA;
  uniform vec3 uAuroraB;
  uniform float uTime;
  varying vec3 vPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
          mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
      mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
          mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.03 + vec3(11.3, 5.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  // 极光幕帘：锐利下边缘 + 参差不齐的垂直光柱幕帘。
  // 全部用多频正弦叠加生成，避免 3D 值噪声在球面上出现方格状色块。
  float auroraBand(vec3 dir, float time, float seed, float baseEl, float freq) {
    float az = atan(dir.x, -dir.z);
    float el = dir.y;

    float wave = sin(az * freq + time * 0.06 + seed) * 0.55
               + sin(az * freq * 2.17 - time * 0.045 + seed * 2.3) * 0.28
               + sin(az * freq * 3.9 + time * 0.03 + seed * 4.7) * 0.17;
    float base = baseEl + wave * 0.05;

    float d = el - base;
    float lower = smoothstep(-0.012, 0.004, d);   // 清晰的幕帘底边

    // 垂直光柱：四个不可公度高频正弦叠加，形成细密、粗细不一的竖条
    float r1 = sin(az * 26.0 + seed * 5.0 + time * 0.1 + wave * 2.2);
    float r2 = sin(az * 43.0 + seed * 9.0 - time * 0.07 + wave * 3.1);
    float r3 = sin(az * 71.0 + seed * 13.0 + time * 0.05);
    float r4 = sin(az * 113.0 + seed * 17.0 - time * 0.04 + wave * 4.0);
    float rayNoise = 0.5 + 0.5 * (r1 * 0.4 + r2 * 0.3 + r3 * 0.2 + r4 * 0.1);
    float rays = smoothstep(0.22, 0.78, rayNoise);

    // 亮柱向上延伸得更高、暗柱更快消失 → 形成参差的幕帘顶部
    float upper = exp(-max(d, 0.0) * mix(13.0, 4.0, rays));
    float curtain = lower * upper * (0.12 + 0.88 * rays);

    // 幕帘底部亮边
    float core = (1.0 - smoothstep(0.0, 0.008, abs(d))) * 0.35 * (0.35 + 0.65 * rays);

    // 沿幕帘方向的明暗段落
    float clump = 0.45 + 0.55 * (0.5 + 0.5 * sin(az * 2.1 + seed * 2.0 + time * 0.04 + wave * 1.3));

    return (curtain + core * lower) * clump;
  }

  void main() {
    vec3 dir = normalize(vPos);
    float h = dir.y;

    // 基础夜空渐变
    vec3 col = mix(uBottom, uTop, smoothstep(-0.25, 0.7, h));

    // 地平线薄雾光带
    float horizon = exp(-abs(h - 0.02) * 8.0);
    col += uHaze * horizon * 0.32;

    // 缓慢漂移的星云云团
    vec3 q = dir * 2.4 + vec3(uTime * 0.008, 0.0, uTime * 0.005);
    float n1 = fbm(q + vec3(0.0, 1.0, 0.0));
    float n2 = fbm(q * 1.7 + vec3(4.2, 0.5, 1.3) - vec3(0.0, uTime * 0.004, 0.0));
    float skyMask = smoothstep(-0.08, 0.5, h);
    float cloudA = smoothstep(0.44, 0.86, n1) * skyMask;
    float cloudB = smoothstep(0.46, 0.9, n2) * skyMask;
    col += uNebulaA * cloudA * 0.5 + uNebulaB * cloudB * 0.45;

    // 极光：三层高度错落的幕帘叠加，底青绿、高处渐变为主题高光色
    float a1 = auroraBand(dir, uTime, 0.0, 0.15, 1.5);
    float a2 = auroraBand(dir, uTime * 1.1, 3.7, 0.23, 2.2);
    float a3 = auroraBand(dir, uTime * 0.9, 7.1, 0.31, 3.0);
    vec3 auroraCol = mix(uAuroraA, uAuroraB, smoothstep(0.15, 0.46, h));
    col += auroraCol * (a1 + a2 * 0.7 + a3 * 0.5) * 0.9;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const starVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aPhase;
  attribute float aSize;
  varying float vTw;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float tw = 0.55 + 0.45 * sin(uTime * (0.5 + aPhase * 1.6) + aPhase * 40.0);
    gl_PointSize = aSize * uPixelRatio * (0.75 + 0.45 * tw);
    vTw = 0.4 + 0.6 * tw;
  }
`;

const starFragment = /* glsl */ `
  uniform vec3 uColor;
  varying float vTw;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(uColor * a * vTw, a * vTw);
  }
`;

const TAU = Math.PI * 2;

/** 夜空：渐变穹顶 + 星云 + 极光 + 分层闪烁星空 */
export class Backdrop {
  constructor(scene, { starCount = 1000, pixelRatio = 1 } = {}) {
    this.uniforms = {
      uTop: { value: new THREE.Vector3(0.003, 0.006, 0.014) },
      uBottom: { value: new THREE.Vector3(0.01, 0.026, 0.02) },
      uHaze: { value: new THREE.Vector3(0.12, 0.09, 0.035) },
      uNebulaA: { value: new THREE.Vector3(0.03, 0.12, 0.09) },
      uNebulaB: { value: new THREE.Vector3(0.14, 0.09, 0.03) },
      uAuroraA: { value: new THREE.Vector3(0.04, 0.2, 0.14) },
      uAuroraB: { value: new THREE.Vector3(0.16, 0.1, 0.03) },
      uTime: { value: 0 },
    };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(160, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        side: THREE.BackSide,
        depthWrite: false,
      })
    );
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    // ---------- 星空（均匀分布 + 一条倾斜的银河带） ----------
    const rand = mulberry32(777);
    const total = starCount;
    const positions = new Float32Array(total * 3);
    const phase = new Float32Array(total);
    const size = new Float32Array(total);

    const bandTiltX = 0.55;
    const bandTiltZ = 0.28;
    const cx = Math.cos(bandTiltX);
    const sx = Math.sin(bandTiltX);
    const cz = Math.cos(bandTiltZ);
    const sz = Math.sin(bandTiltZ);

    for (let i = 0; i < total; i++) {
      let x;
      let y;
      let z;
      let s;
      if (rand() < 0.4) {
        // 银河带：沿倾斜大圆分布的窄带
        const theta = rand() * TAU;
        const offset = (rand() - 0.5) * 0.2;
        const bx = Math.cos(theta);
        const bz = Math.sin(theta);
        let by = offset;
        // 绕 X 轴倾斜
        const y1 = by * cx - bz * sx;
        const z1 = by * sx + bz * cx;
        // 绕 Z 轴倾斜
        const x2 = bx * cz - y1 * sz;
        const y2 = bx * sz + y1 * cz;
        const r = 85 + rand() * 55;
        x = x2 * r;
        y = y2 * r + 8;
        z = z1 * r;
        s = 1.1 + rand() * 1.1;
      } else {
        const u = rand() * 2 - 1;
        const phi = rand() * TAU;
        const c = Math.sqrt(1 - u * u);
        const r = 70 + rand() * 60;
        x = Math.cos(phi) * c * r;
        y = u * r * 0.9 + 10;
        z = Math.sin(phi) * c * r;
        s = 1.4 + rand() * 1.8;
      }
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      phase[i] = rand();
      size[i] = s;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));

    this.starUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uColor: { value: new THREE.Vector3(0.85, 0.9, 1.0) },
    };
    this.stars = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.starUniforms,
        vertexShader: starVertex,
        fragmentShader: starFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.stars.frustumCulled = false;
    scene.add(this.stars);
  }

  setColors(theme) {
    const u = this.uniforms;
    u.uTop.value.set(...theme.skyTop);
    u.uBottom.value.set(...theme.skyBottom);
    u.uHaze.value.set(...theme.haze);
    if (theme.nebulaA) u.uNebulaA.value.set(...theme.nebulaA);
    if (theme.nebulaB) u.uNebulaB.value.set(...theme.nebulaB);
    if (theme.auroraA) u.uAuroraA.value.set(...theme.auroraA);
    if (theme.auroraB) u.uAuroraB.value.set(...theme.auroraB);
    if (theme.snow) this.starUniforms.uColor.value.set(...theme.snow).multiplyScalar(1.3);
  }

  setPixelRatio(pr) {
    this.starUniforms.uPixelRatio.value = pr;
  }

  update(dt, time) {
    this.uniforms.uTime.value = time;
    this.starUniforms.uTime.value = time;
    this.stars.rotation.y += dt * 0.006;
  }

  dispose() {
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
  }
}
