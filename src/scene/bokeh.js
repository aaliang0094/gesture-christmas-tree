import * as THREE from 'three';
import { mulberry32 } from './treeLayout.js';

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform vec3 uColorA;
  uniform vec3 uColorB;

  attribute float aSize;
  attribute float aPhase;
  attribute float aAlpha;
  attribute float aTint;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.14 + aPhase * 6.2831) * 0.9;
    p.y += sin(uTime * 0.2 + aPhase * 9.4248) * 0.5;
    p.z += cos(uTime * 0.11 + aPhase * 6.2831) * 0.9;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * aSize * uPixelRatio / max(0.1, -mv.z);

    vColor = mix(uColorA, uColorB, aTint);
    vAlpha = aAlpha * (0.65 + 0.35 * sin(uTime * 0.35 + aPhase * 12.566));
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float disc = smoothstep(0.5, 0.28, d);
    float rim = smoothstep(0.5, 0.42, d) - smoothstep(0.42, 0.3, d);
    gl_FragColor = vec4(vColor * (disc * 0.55 + rim * 0.6) * vAlpha, 1.0);
  }
`;

/** 空中漂浮的柔和光斑（焦外散景），增加空间层次 */
export class Bokeh {
  constructor(scene, { count = 20, pixelRatio = 1 } = {}) {
    const rand = mulberry32(3131);
    const positions = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    const alpha = new Float32Array(count);
    const tint = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r = 6 + 20 * rand();
      const a = rand() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 1.2 + rand() * 12;
      positions[i * 3 + 2] = Math.sin(a) * r - 4;
      size[i] = 1.0 + rand() * 1.5;
      phase[i] = rand();
      alpha[i] = 0.03 + rand() * 0.04;
      tint[i] = rand();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    geo.setAttribute('aTint', new THREE.BufferAttribute(tint, 1));

    this.uniforms = {
      uTime: { value: 0 },
      uSize: { value: 420 },
      uPixelRatio: { value: pixelRatio },
      uColorA: { value: new THREE.Vector3(1, 0.85, 0.5) },
      uColorB: { value: new THREE.Vector3(0.5, 0.9, 0.7) },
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
    this.uniforms.uColorA.value.set(...palette[2]).multiplyScalar(1.1);
    this.uniforms.uColorB.value.set(...palette[4]).multiplyScalar(0.75);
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
