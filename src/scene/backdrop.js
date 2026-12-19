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
  varying vec3 vPos;
  void main() {
    float h = normalize(vPos).y;
    vec3 col = mix(uBottom, uTop, smoothstep(-0.25, 0.7, h));
    gl_FragColor = vec4(col, 1.0);
  }
`;

function makeDotTexture(size = 32) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const c = size / 2;
  const grad = g.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 夜空渐变穹顶 + 远景星空 */
export class Backdrop {
  constructor(scene, { starCount = 1000 } = {}) {
    this.uniforms = {
      uTop: { value: new THREE.Vector3(0.004, 0.008, 0.018) },
      uBottom: { value: new THREE.Vector3(0.016, 0.04, 0.03) },
    };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(160, 32, 16),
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

    const rand = mulberry32(777);
    const positions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const r = 70 + rand() * 60;
      positions[i * 3] = Math.cos(phi) * s * r;
      positions[i * 3 + 1] = u * r * 0.9 + 10;
      positions[i * 3 + 2] = Math.sin(phi) * s * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.starTex = makeDotTexture();
    this.stars = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: 0xdfe9ff,
        map: this.starTex,
        size: 2.2,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.stars.frustumCulled = false;
    scene.add(this.stars);
  }

  setColors(theme) {
    this.uniforms.uTop.value.set(...theme.skyTop);
    this.uniforms.uBottom.value.set(...theme.skyBottom);
  }

  update(dt) {
    this.stars.rotation.y += dt * 0.006;
  }

  dispose() {
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.stars.geometry.dispose();
    this.stars.material.dispose();
    this.starTex.dispose();
  }
}
