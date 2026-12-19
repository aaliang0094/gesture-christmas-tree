import * as THREE from 'three';
import { mulberry32 } from './treeLayout.js';

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform vec3 uColor0;
  uniform vec3 uColor1;
  uniform vec3 uColor2;
  uniform vec3 uColor3;
  uniform vec3 uColor4;
  uniform vec3 uRippleOrigins[4];
  uniform vec4 uRippleInfo[4];

  attribute float aTint;
  attribute float aSize;
  attribute float aPhase;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 p = position;

    // 星尘缓慢绕中心旋转，并带轻微上下浮动
    float ang = uTime * 0.012;
    float ca = cos(ang);
    float sa = sin(ang);
    p.xz = mat2(ca, -sa, sa, ca) * p.xz;
    p.y += sin(uTime * 0.6 + aPhase * 6.2831) * 0.12;

    // 点击波纹：沿地面向外扩散的水波，经过时星尘被抬起并短暂变亮
    float rippleWave = 0.0;
    for (int i = 0; i < 4; i++) {
      float strength = uRippleInfo[i].y;
      if (strength > 0.0) {
        float age = uRippleInfo[i].x;
        float dist = distance(p.xz, uRippleOrigins[i].xz);
        float delta = dist - age * 9.0;
        float env = exp(-delta * delta * 0.28) * exp(-age * 0.85) * strength;
        rippleWave += sin(delta * 1.7 + 0.6) * env;
      }
    }
    p.y += rippleWave * 1.3;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    float twinkle = 0.6 + 0.4 * sin(uTime * (1.2 + aPhase * 1.4) + aPhase * 6.2831);
    gl_PointSize = uSize * aSize * uPixelRatio * (0.7 + 0.5 * twinkle) * (1.0 + abs(rippleWave) * 0.9) / max(0.1, -mv.z);

    vec3 col = mix(uColor0, uColor1, step(0.5, aTint));
    col = mix(col, uColor2, step(1.5, aTint));
    col = mix(col, uColor3, step(2.5, aTint));
    col = mix(col, uColor4, step(3.5, aTint));

    vColor = col * (0.55 + 0.45 * twinkle) * (1.0 + abs(rippleWave) * 2.2);
    vAlpha = 0.85;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    float core = smoothstep(0.5, 0.0, d);
    float glow = pow(core, 2.0);
    gl_FragColor = vec4(vColor * glow * vAlpha, glow);
  }
`;

/**
 * 银河星尘：铺满地面并向远处延伸的细碎粒子海，少量漂浮在低空
 */
export class Dust {
  constructor(scene, { count = 2600, pixelRatio = 1, rippleUniforms } = {}) {
    const rand = mulberry32(9090);
    const positions = new Float32Array(count * 3);
    const tint = new Float32Array(count);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);

    const rMin = 1.6;
    const rMax = 42;
    const rMinSq = rMin * rMin;
    const rMaxSq = rMax * rMax;

    for (let i = 0; i < count; i++) {
      const floating = rand() < 0.16;
      let r;
      let y;
      if (floating) {
        // 漂浮在树外围空中
        r = 3.5 + 24 * rand();
        y = 0.5 + rand() * 11;
      } else {
        // 按面积均匀分布，远处不会变稀，铺成一片平面
        r = Math.sqrt(rMinSq + rand() * (rMaxSq - rMinSq));
        y = 0.03 + Math.pow(rand(), 3) * 0.18;
      }
      const a = rand() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(a) * r;

      // 大小分四档：细小星尘 → 中等 → 大颗粒 → 少量超大光点
      const tier = rand();
      let sz;
      if (tier < 0.42) {
        sz = 0.4 + rand() * 0.55;
      } else if (tier < 0.72) {
        sz = 0.95 + rand() * 0.85;
      } else if (tier < 0.92) {
        sz = 1.9 + rand() * 1.3;
      } else {
        sz = (floating ? 3.2 : 2.6) + rand() * 1.9;
      }
      size[i] = sz;

      const kind = rand();
      if (kind < 0.34) {
        tint[i] = 2; // 暖金
      } else if (kind < 0.64) {
        tint[i] = 0; // 亮叶色
      } else if (kind < 0.82) {
        tint[i] = 1; // 深叶色
      } else if (kind < 0.93) {
        tint[i] = 3; // 红饰点缀
      } else {
        tint[i] = 4; // 星芒高光
      }
      phase[i] = rand();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));

    this.uniforms = {
      uTime: { value: 0 },
      uSize: { value: 62 },
      uPixelRatio: { value: pixelRatio },
      uColor0: { value: new THREE.Vector3(1, 1, 1) },
      uColor1: { value: new THREE.Vector3(1, 1, 1) },
      uColor2: { value: new THREE.Vector3(1, 1, 1) },
      uColor3: { value: new THREE.Vector3(1, 1, 1) },
      uColor4: { value: new THREE.Vector3(1, 1, 1) },
      uRippleOrigins: rippleUniforms?.uRippleOrigins ?? { value: [] },
      uRippleInfo: rippleUniforms?.uRippleInfo ?? { value: [] },
    };

    this.points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  setPalette(palette) {
    this.uniforms.uColor0.value.set(...palette[0]).multiplyScalar(0.9);
    this.uniforms.uColor1.value.set(...palette[1]).multiplyScalar(1.2);
    this.uniforms.uColor2.value.set(...palette[2]).multiplyScalar(0.75);
    this.uniforms.uColor3.value.set(...palette[3]);
    this.uniforms.uColor4.value.set(...palette[4]).multiplyScalar(0.9);
  }

  setPixelRatio(pr) {
    this.uniforms.uPixelRatio.value = pr;
  }

  update(dt, time) {
    this.uniforms.uTime.value = time;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
