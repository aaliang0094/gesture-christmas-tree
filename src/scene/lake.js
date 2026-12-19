import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

const lakeVertex = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vUv;
  varying vec3 vWorldPos;
  varying vec2 vLocal;

  void main() {
    vUv = textureMatrix * vec4(position, 1.0);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vLocal = wp.xz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const lakeFragment = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uTint;
  uniform vec3 uShine;
  uniform vec3 uGlow;
  uniform vec3 uRippleOrigins[4];
  uniform vec4 uRippleInfo[4];

  varying vec4 vUv;
  varying vec3 vWorldPos;
  varying vec2 vLocal;

  // 多组方向正弦波叠加出的水面坡度（高度场梯度）
  vec2 waveGrad(vec2 p, float t) {
    vec2 g = vec2(0.0);
    g += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.55 + t * 0.9) * 0.5;
    g += vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 0.9 - t * 1.3) * 0.35;
    g += vec2(0.95, -0.3) * cos(dot(p, vec2(0.95, -0.3)) * 1.7 + t * 1.9) * 0.22;
    g += vec2(-0.2, -0.98) * cos(dot(p, vec2(-0.2, -0.98)) * 2.9 - t * 2.4) * 0.14;
    g += vec2(0.6, -0.8) * cos(dot(p, vec2(0.6, -0.8)) * 4.6 + t * 3.1) * 0.09;
    return g;
  }

  void main() {
    vec2 p = vLocal;
    float dist = length(p);

    vec2 g = waveGrad(p, uTime);

    // 以圣诞树底部为中心向外扩散的同心涟漪
    vec2 radial = p / max(dist, 0.001);
    g += radial * cos(dist * 1.35 - uTime * 1.7) * 0.18 * exp(-dist * 0.055);

    // 点击波纹：与粒子水波共用同一组波纹参数
    for (int i = 0; i < 4; i++) {
      float strength = uRippleInfo[i].y;
      if (strength > 0.0) {
        vec2 toP = p - uRippleOrigins[i].xz;
        float d = length(toP);
        float delta = d - uRippleInfo[i].x * 9.0;
        float env = exp(-delta * delta * 0.28) * exp(-uRippleInfo[i].x * 0.85) * strength;
        g += normalize(toP + vec2(0.0001)) * cos(delta * 1.7 + 0.6) * env * 1.5;
      }
    }

    vec3 N = normalize(vec3(-g.x * 0.45, 1.0, -g.y * 0.45));
    vec3 V = normalize(cameraPosition - vWorldPos);

    // 反射采样：按法线扰动投影坐标，三次偏移采样做轻微模糊
    vec2 baseUv = vUv.xy / vUv.w;
    vec2 distort = N.xz * 0.42 / max(1.0, vUv.w);
    vec3 refl = texture2D(tDiffuse, clamp(baseUv + distort, 0.002, 0.998)).rgb;
    refl += texture2D(tDiffuse, clamp(baseUv + distort * 0.55 + vec2(0.002, 0.0), 0.002, 0.998)).rgb;
    refl += texture2D(tDiffuse, clamp(baseUv + distort * 0.55 - vec2(0.002, 0.0), 0.002, 0.998)).rgb;
    refl /= 3.0;
    // 提高对比度：压暗天空漫反射的底色，让树和灯光的倒影更清晰
    refl = max(refl - vec3(0.03), vec3(0.0)) * 1.6;

    // 菲涅尔：视线越贴近水面，反射越强
    float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.6);
    float reflectivity = mix(0.5, 0.95, fres);
    vec3 col = mix(uDeep, refl * uTint * 1.15, reflectivity);

    // 树顶星光在水面的镜面高光与细碎闪点
    vec3 L = normalize(vec3(0.0, 11.5, 0.0) - vWorldPos);
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    col += uShine * (pow(ndh, 140.0) * 1.1 + pow(ndh, 420.0) * 1.9);

    // 树底暖色光晕映在水面上
    col += uGlow * exp(-dist * 0.12) * 0.3;

    // 远处渐隐，与地平线夜空融合
    float fade = smoothstep(70.0, 40.0, dist);
    gl_FragColor = vec4(col * fade, fade);
  }
`;

const lakeShader = {
  name: 'LakeShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uDeep: { value: new THREE.Vector3(0.03, 0.12, 0.09) },
    uTint: { value: new THREE.Vector3(0.9, 0.95, 1.0) },
    uShine: { value: new THREE.Vector3(2.5, 2.0, 1.0) },
    uGlow: { value: new THREE.Vector3(0.12, 0.09, 0.035) },
    uRippleOrigins: { value: Array.from({ length: 4 }, () => new THREE.Vector3()) },
    uRippleInfo: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
  },
  vertexShader: lakeVertex,
  fragmentShader: lakeFragment,
};

const REFLECT_RADIUS = 70;

/**
 * 湖面：基于平面反射（three Reflector）的水面。
 * 水面有缓慢起伏的波浪、以树为中心的同心涟漪、树顶星光的镜面闪点，
 * 并实时倒映圣诞树、星空、极光和烟花；点击画布时水面也会荡开波纹。
 */
export class Lake {
  constructor(scene, { width = 1280, height = 720, pixelRatio = 1, rippleUniforms } = {}) {
    const geometry = new THREE.CircleGeometry(REFLECT_RADIUS, 96);
    const tw = Lake._reflectSize(width, pixelRatio);
    const th = Lake._reflectSize(height, pixelRatio);

    this.reflector = new Reflector(geometry, {
      clipBias: 0.003,
      textureWidth: tw,
      textureHeight: th,
      multisample: 0,
      shader: lakeShader,
    });
    this.reflector.rotation.x = -Math.PI / 2;
    this.reflector.position.y = 0;
    this.reflector.material.transparent = true;
    this.reflector.material.depthWrite = false;
    this.reflector.renderOrder = -2;
    scene.add(this.reflector);

    this.material = this.reflector.material;
    this.geometry = geometry;

    // 共享点击波纹的 uniforms 数组，让湖面与粒子水波同步荡漾
    if (rippleUniforms) {
      this.material.uniforms.uRippleOrigins.value = rippleUniforms.uRippleOrigins.value;
      this.material.uniforms.uRippleInfo.value = rippleUniforms.uRippleInfo.value;
    }
  }

  static _reflectSize(dim, pr) {
    return Math.max(256, Math.min(1024, Math.round(dim * pr * 0.5)));
  }

  setTheme(theme) {
    const p = theme.palette;
    const u = this.material.uniforms;
    u.uDeep.value.set(
      theme.skyBottom[0] * 1.2 + p[1][0] * 0.12,
      theme.skyBottom[1] * 1.2 + p[1][1] * 0.12,
      theme.skyBottom[2] * 1.2 + p[1][2] * 0.12
    );
    u.uTint.value.set(0.78 + p[0][0] * 0.1, 0.82 + p[0][1] * 0.08, 0.9 + p[0][2] * 0.05);
    u.uShine.value.set(...theme.star);
    u.uGlow.value.set(theme.haze[0] * 1.4, theme.haze[1] * 1.4, theme.haze[2] * 1.4);
  }

  resize(width, height, pixelRatio) {
    this.reflector
      .getRenderTarget()
      .setSize(Lake._reflectSize(width, pixelRatio), Lake._reflectSize(height, pixelRatio));
  }

  update(dt, time) {
    this.material.uniforms.uTime.value = time;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.reflector.getRenderTarget().dispose();
  }
}
