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
  uniform float uViewAz;
  uniform float uViewHalf;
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

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  // 在方位角圆环上采样的 fbm：首尾相接，相机转到任意方向都没有接缝
  float ringFbm(float az, float radius, vec2 offset) {
    vec2 dir = vec2(cos(az), sin(az));
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise2(dir * radius + offset);
      radius *= 2.07;
      offset += vec2(11.7, 5.3);
      a *= 0.5;
    }
    return v;
  }

  // 极光幕帘：蜿蜒的亮底边 + 向上伸展的细密竖直光柱，亮柱伸得更高、暗柱更快消散
  float auroraCurtain(float az, float el, float time, float seed, float baseEl, float dens, float speed) {
    // 幕帘底边在天空中蜿蜒起伏（整数倍频保证绕一圈首尾相接）
    float path = sin(az + seed + time * 0.05) * 0.56
               + sin(az * 2.0 - seed * 1.9 - time * 0.034) * 0.29
               + sin(az * 3.0 + time * 0.022 + seed * 3.3) * 0.15;
    float base = baseEl + path * 0.075;
    float d = el - base;

    // 竖直光柱：随高度轻微倾斜并带细微波纹，形成尖细、明暗分明的竖条
    float drift = time * speed;
    float x = az + drift + d * 0.32 + 0.01 * sin(d * 22.0 + seed * 3.0 + time * 0.5);
    vec2 ring = vec2(cos(x), sin(x));
    float coarse = ringFbm(x, dens, vec2(seed * 17.3, seed * 5.1));
    float fine = noise2(ring * dens * 3.4 + vec2(seed * 31.7, 7.7));
    float micro = noise2(ring * dens * 6.8 + vec2(seed * 23.9, 3.3));
    float rays = coarse * 0.64 + fine * 0.26 + micro * 0.10;
    rays = smoothstep(0.28, 0.62, rays);
    rays = rays * (0.5 + 0.5 * rays);

    // 清晰的下边缘；亮柱向上延伸更高
    float rise = smoothstep(-0.004, 0.003, d);
    float fade = exp(-max(d, 0.0) * mix(32.0, 5.2, rays));
    // 光柱内部缓慢流动的明暗闪烁
    float shimmer = 0.86 + 0.14 * sin(time * 1.8 + d * 38.0 + seed * 5.0 + ring.x * 7.0 + ring.y * 5.0);
    float body = rise * fade * (0.08 + 0.92 * rays) * shimmer;

    // 幕帘底部的亮边
    float rim = rise * exp(-abs(d) * 80.0) * (0.25 + 0.75 * rays) * 0.45 * shimmer;

    // 沿幕帘的明暗团块：把整圈光墙打散成一段段亮度不同的光带
    vec2 foldDir = vec2(cos(az - drift), sin(az - drift));
    float fold = noise2(foldDir * 1.5 + vec2(seed * 13.1, seed * 7.7)) * 0.65
               + noise2(foldDir * 4.2 + vec2(seed * 3.7, seed * 19.3)) * 0.35;
    fold = 0.08 + 0.92 * smoothstep(0.28, 0.74, fold);

    return (body + rim) * fold;
  }

  void main() {
    vec3 dir = normalize(vPos);
    float h = dir.y;
    float az = atan(dir.x, -dir.z);

    // 基础夜空渐变
    vec3 col = mix(uBottom, uTop, smoothstep(-0.25, 0.7, h));

    // 地平线薄雾光带
    float horizon = exp(-abs(h - 0.02) * 8.0);
    col += uHaze * horizon * 0.32;

    // 取景暗区：镜头正前方（圣诞树身后）压暗星云与极光，让前景的树跳出来；
    // 宽度跟随屏幕水平视角，竖屏时只留中心一小块渐暗
    float dAz = az - uViewAz;
    dAz = atan(sin(dAz), cos(dAz));
    float focus = smoothstep(uViewHalf * 0.95, uViewHalf * 0.4, abs(dAz))
                * smoothstep(0.0, 0.06, h) * smoothstep(0.52, 0.3, h);
    float sceneDim = mix(1.0, 0.28, focus);

    // 缓慢漂移的星云云团
    vec3 q = dir * 2.4 + vec3(uTime * 0.008, 0.0, uTime * 0.005);
    float n1 = fbm(q + vec3(0.0, 1.0, 0.0));
    float n2 = fbm(q * 1.7 + vec3(4.2, 0.5, 1.3) - vec3(0.0, uTime * 0.004, 0.0));
    float skyMask = smoothstep(-0.08, 0.5, h);
    float cloudA = smoothstep(0.44, 0.86, n1) * skyMask;
    float cloudB = smoothstep(0.46, 0.9, n2) * skyMask;
    col += (uNebulaA * cloudA * 0.5 + uNebulaB * cloudB * 0.45) * sceneDim;

    // 极光：三层高度错落的幕帘叠加，底青绿、高处过渡为主题高光色
    float a1 = auroraCurtain(az, h, uTime, 0.0, 0.075, 4.8, 0.05);
    float a2 = auroraCurtain(az, h, uTime * 1.08, 2.7, 0.14, 6.0, 0.04);
    float a3 = auroraCurtain(az, h, uTime * 0.92, 5.9, 0.215, 7.2, 0.032);
    vec3 auroraCol = mix(uAuroraA * 2.05, uAuroraB * 1.7, smoothstep(0.07, 0.4, h));
    col += auroraCol * (a1 + a2 * 0.64 + a3 * 0.42) * sceneDim;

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
  constructor(scene, { starCount = 1000, pixelRatio = 1, camera = null } = {}) {
    this.camera = camera;
    this.uniforms = {
      uTop: { value: new THREE.Vector3(0.003, 0.006, 0.014) },
      uBottom: { value: new THREE.Vector3(0.01, 0.026, 0.02) },
      uHaze: { value: new THREE.Vector3(0.12, 0.09, 0.035) },
      uNebulaA: { value: new THREE.Vector3(0.03, 0.12, 0.09) },
      uNebulaB: { value: new THREE.Vector3(0.14, 0.09, 0.03) },
      uAuroraA: { value: new THREE.Vector3(0.04, 0.2, 0.14) },
      uAuroraB: { value: new THREE.Vector3(0.16, 0.1, 0.03) },
      uTime: { value: 0 },
      uViewAz: { value: 0 },
      uViewHalf: { value: 0.6 },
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
    if (this.camera) {
      const cam = this.camera;
      this.uniforms.uViewAz.value = Math.atan2(-cam.position.x, cam.position.z);
      this.uniforms.uViewHalf.value = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect);
    }
  }

  dispose() {
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
  }
}
