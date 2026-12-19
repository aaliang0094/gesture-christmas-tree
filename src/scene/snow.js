import * as THREE from 'three';
import { mulberry32 } from './treeLayout.js';

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSize;
  uniform float uFallHeight;
  attribute float aPhase;
  attribute float aSpeed;
  void main() {
    vec3 p = position;
    p.y = mod(position.y - uTime * aSpeed, uFallHeight) - 1.0;
    p.x += sin(uTime * 0.5 + aPhase * 6.2831) * 0.7;
    p.z += cos(uTime * 0.4 + aPhase * 6.2831) * 0.5;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPixelRatio / max(0.1, -mv.z);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    float soft = smoothstep(0.5, 0.05, d);
    gl_FragColor = vec4(uColor * soft, soft * uOpacity);
  }
`;

/** 飘雪粒子 */
export class Snow {
  constructor(scene, { count = 700, pixelRatio = 1 } = {}) {
    const rand = mulberry32(4242);
    const fallHeight = 22;
    const positions = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rand() - 0.5) * 44;
      positions[i * 3 + 1] = rand() * fallHeight;
      positions[i * 3 + 2] = (rand() - 0.5) * 44;
      phase[i] = rand();
      speed[i] = 0.8 + rand() * 1.6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));

    this.uniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 24 },
      uFallHeight: { value: fallHeight },
      uColor: { value: new THREE.Vector3(0.75, 0.86, 0.92) },
      uOpacity: { value: 0.6 },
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

  setColor(color) {
    this.uniforms.uColor.value.set(...color);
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
