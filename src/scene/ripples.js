import * as THREE from 'three';
import { RIPPLE } from '../interaction/rippleMath.js';

const ringVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ringFragment = /* glsl */ `
  varying vec2 vUv;
  uniform float uAge;
  uniform vec3 uColor;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float r = uAge * 0.98;
    float ring = 1.0 - smoothstep(0.0, 0.02, abs(d - r));
    float ring2 = (1.0 - smoothstep(0.0, 0.012, abs(d - r * 0.68))) * 0.3;
    float fade = pow(1.0 - uAge, 1.8) * (1.0 - smoothstep(0.94, 1.0, d));
    float a = (ring + ring2) * fade;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

function makeRing(scene) {
  const geometry = new THREE.PlaneGeometry(RIPPLE.ringRadius * 2, RIPPLE.ringRadius * 2);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uAge: { value: 0 },
      uColor: { value: new THREE.Vector3(1, 1, 1) },
    },
    vertexShader: ringVertex,
    fragmentShader: ringFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.04;
  mesh.visible = false;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

/**
 * 点击波纹管理：维护若干并发的波纹（共享给粒子着色器的 uniforms），
 * 并在地面渲染扩散的光环。
 */
export class Ripples {
  constructor(scene) {
    this.origins = Array.from({ length: RIPPLE.max }, () => new THREE.Vector3(0, 0, 0));
    this.info = Array.from({ length: RIPPLE.max }, () => new THREE.Vector4(0, 0, 0, 0));
    this.uniforms = {
      uRippleOrigins: { value: this.origins },
      uRippleInfo: { value: this.info },
    };
    this.slots = Array.from({ length: RIPPLE.max }, () => ({
      active: false,
      age: 0,
      strength: 0,
      origin: new THREE.Vector3(),
      ring: makeRing(scene),
    }));
  }

  /** 在指定 3D 点触发一次波纹 */
  spawn(origin, strength = 1) {
    let slot = this.slots.find((s) => !s.active);
    if (!slot) slot = this.slots.reduce((a, b) => (b.age > a.age ? b : a));
    slot.active = true;
    slot.age = 0;
    slot.strength = strength;
    slot.origin.set(origin.x, origin.y, origin.z);
    slot.ring.position.set(origin.x, 0.04, origin.z);
    slot.ring.visible = true;
  }

  setColor(color) {
    for (const slot of this.slots) {
      slot.ring.material.uniforms.uColor.value.set(...color).multiplyScalar(0.62);
    }
  }

  update(dt) {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= RIPPLE.life) {
        slot.active = false;
        slot.ring.visible = false;
        this.info[i].set(0, 0, 0, 0);
        continue;
      }
      this.origins[i].copy(slot.origin);
      this.info[i].set(slot.age, slot.strength, 0, 0);
      slot.ring.material.uniforms.uAge.value = slot.age / RIPPLE.life;
    }
  }

  dispose() {
    for (const slot of this.slots) {
      slot.ring.geometry.dispose();
      slot.ring.material.dispose();
    }
  }
}
