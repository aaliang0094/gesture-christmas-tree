import * as THREE from 'three';
import { generateTreeLayout } from './treeLayout.js';

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uMorph;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform vec3 uColor0;
  uniform vec3 uColor1;
  uniform vec3 uColor2;
  uniform vec3 uColor3;
  uniform vec3 uColor4;
  uniform vec3 uRippleOrigins[4];
  uniform vec4 uRippleInfo[4];

  attribute vec3 aScatter;
  attribute float aTint;
  attribute float aSize;
  attribute float aPhase;
  attribute float aDelay;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float start = aDelay * 0.35;
    float m = smoothstep(start, start + 0.65, uMorph);

    vec3 p = mix(position, aScatter, m);

    // 过渡时沿弧线外扩并绕 Y 轴旋转，避免直线平移的生硬感
    float arc = sin(m * 3.14159265);
    float ang = arc * (0.5 + aDelay * 1.1);
    float ca = cos(ang);
    float sa = sin(ang);
    p.xz = mat2(ca, -sa, sa, ca) * p.xz;
    p.y += arc * (aDelay - 0.5) * 2.4;

    // 点击波纹：以点击点为圆心向外扩散的球面波，粒子被推离并短暂变亮
    vec3 rippleOffset = vec3(0.0);
    float rippleGlow = 0.0;
    for (int i = 0; i < 4; i++) {
      float strength = uRippleInfo[i].y;
      if (strength > 0.0) {
        float age = uRippleInfo[i].x;
        vec3 toP = p - uRippleOrigins[i];
        float dist = length(toP);
        float delta = dist - age * 9.0;
        float env = exp(-delta * delta * 0.28) * exp(-age * 0.85) * strength;
        float wave = sin(delta * 1.7 + 0.6) * env;
        rippleOffset += normalize(toP + vec3(0.0001)) * wave * 0.9;
        rippleGlow += abs(wave);
      }
    }
    p += rippleOffset;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float twinkle = 0.72 + 0.28 * sin(uTime * 2.2 + aPhase * 6.2831);
    gl_PointSize = uSize * aSize * uPixelRatio * twinkle * (1.0 + rippleGlow * 0.55) / max(0.1, -mv.z);

    vec3 col = mix(uColor0, uColor1, step(0.5, aTint));
    col = mix(col, uColor2, step(1.5, aTint));
    col = mix(col, uColor3, step(2.5, aTint));
    col = mix(col, uColor4, step(3.5, aTint));

    vColor = col * (0.82 + 0.28 * twinkle) * (1.0 + rippleGlow * 1.6);
    vAlpha = mix(1.0, 0.92, m);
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
    gl_FragColor = vec4(vColor * glow * vAlpha, glow);
  }
`;

/**
 * 粒子圣诞树：树形态 ↔ 星云形态平滑过渡，颜色随主题插值
 */
export class Tree {
  constructor(scene, { count, tree = { height: 10, radius: 3.2, baseY: 0.6, turns: 5 }, pixelRatio = 1, rippleUniforms }) {
    const layout = generateTreeLayout(count, tree);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(layout.tree, 3));
    this.geometry.setAttribute('aScatter', new THREE.BufferAttribute(layout.scatter, 3));
    this.geometry.setAttribute('aTint', new THREE.BufferAttribute(layout.tint, 1));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(layout.size, 1));
    this.geometry.setAttribute('aPhase', new THREE.BufferAttribute(layout.phase, 1));
    this.geometry.setAttribute('aDelay', new THREE.BufferAttribute(layout.delay, 1));
    // 显式设置包围球，避免过渡时视锥裁剪
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5.5, 0), 20);

    this.uniforms = {
      uTime: { value: 0 },
      uMorph: { value: 0 },
      uSize: { value: 54 },
      uPixelRatio: { value: pixelRatio },
      uColor0: { value: new THREE.Vector3(1, 1, 1) },
      uColor1: { value: new THREE.Vector3(1, 1, 1) },
      uColor2: { value: new THREE.Vector3(1, 1, 1) },
      uColor3: { value: new THREE.Vector3(1, 1, 1) },
      uColor4: { value: new THREE.Vector3(1, 1, 1) },
      uRippleOrigins: rippleUniforms?.uRippleOrigins ?? { value: [] },
      uRippleInfo: rippleUniforms?.uRippleInfo ?? { value: [] },
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);

    this.morph = 0;
    this.morphTarget = 0;
    this.count = count;
  }

  /** 0 = 树形态，1 = 星云散开 */
  setMorphTarget(value) {
    this.morphTarget = value;
  }

  setPixelRatio(pr) {
    this.uniforms.uPixelRatio.value = pr;
  }

  setPalette(palette) {
    this.uniforms.uColor0.value.set(...palette[0]);
    this.uniforms.uColor1.value.set(...palette[1]);
    this.uniforms.uColor2.value.set(...palette[2]);
    this.uniforms.uColor3.value.set(...palette[3]);
    this.uniforms.uColor4.value.set(...palette[4]);
  }

  update(dt, time) {
    this.uniforms.uTime.value = time;
    const k = 1 - Math.exp(-dt * 3.2);
    this.morph += (this.morphTarget - this.morph) * k;
    if (Math.abs(this.morphTarget - this.morph) < 0.001) this.morph = this.morphTarget;
    this.uniforms.uMorph.value = this.morph;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
