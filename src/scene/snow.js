import * as THREE from 'three';
import { mulberry32 } from './treeLayout.js';

const dotVertex = /* glsl */ `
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

const dotFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    float soft = smoothstep(0.5, 0.05, d);
    gl_FragColor = vec4(uColor * soft, soft * uOpacity);
  }
`;

const flakeVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSize;
  uniform float uFallHeight;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aSize;
  varying float vPhase;
  varying float vFade;
  void main() {
    vec3 p = position;
    float y = mod(position.y - uTime * aSpeed, uFallHeight) - 1.0;
    p.y = y;
    p.x += sin(uTime * 0.45 + aPhase * 6.2831) * 0.9;
    p.z += cos(uTime * 0.35 + aPhase * 6.2831) * 0.6;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * aSize * uPixelRatio / max(0.1, -mv.z);
    vPhase = aPhase;
    // 靠近上下边界时淡入淡出，避免循环跳变
    vFade = smoothstep(0.0, 1.5, y) * smoothstep(uFallHeight, uFallHeight - 2.0, y);
  }
`;

const flakeFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uOpacity;
  varying float vPhase;
  varying float vFade;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float a = uTime * (0.35 + vPhase * 0.55) + vPhase * 6.2831;
    float ca = cos(a);
    float sa = sin(a);
    uv = mat2(ca, -sa, sa, ca) * uv + 0.5;
    vec4 tex = texture2D(uMap, uv);
    float alpha = tex.a * uOpacity * vFade;
    gl_FragColor = vec4(uColor * tex.rgb * alpha, alpha);
  }
`;

function makeSnowflakeTexture(size = 64) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const c = size / 2;
  g.translate(c, c);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -c * 0.84);
    g.stroke();
    g.lineWidth = 1.8;
    for (const [pos, len] of [
      [-c * 0.42, c * 0.24],
      [-c * 0.62, c * 0.17],
    ]) {
      g.beginPath();
      g.moveTo(0, pos);
      g.lineTo(-len, pos - len);
      g.moveTo(0, pos);
      g.lineTo(len, pos - len);
      g.stroke();
    }
    g.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  // 关闭 mipmap：雪花缩得很小时不会把透明边距平均成灰色方块
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/** 飘雪：细雪点 + 六角雪花贴图 */
export class Snow {
  constructor(scene, { count = 700, pixelRatio = 1 } = {}) {
    const rand = mulberry32(4242);
    const fallHeight = 22;
    const dotCount = Math.max(10, Math.round(count * 0.92));
    const flakeCount = Math.max(8, Math.min(56, Math.round(count * 0.08)));

    const buildPositions = (n) => {
      const positions = new Float32Array(n * 3);
      const phase = new Float32Array(n);
      const speed = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        positions[i * 3] = (rand() - 0.5) * 44;
        positions[i * 3 + 1] = rand() * fallHeight;
        positions[i * 3 + 2] = (rand() - 0.5) * 44;
        phase[i] = rand();
        speed[i] = 0.8 + rand() * 1.6;
      }
      return { positions, phase, speed };
    };

    // ---------- 细雪点 ----------
    const dots = buildPositions(dotCount);
    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute('position', new THREE.BufferAttribute(dots.positions, 3));
    dotGeo.setAttribute('aPhase', new THREE.BufferAttribute(dots.phase, 1));
    dotGeo.setAttribute('aSpeed', new THREE.BufferAttribute(dots.speed, 1));

    this.dotUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 24 },
      uFallHeight: { value: fallHeight },
      uColor: { value: new THREE.Vector3(0.35, 0.42, 0.48) },
      uOpacity: { value: 0.6 },
    };
    this.dots = new THREE.Points(
      dotGeo,
      new THREE.ShaderMaterial({
        uniforms: this.dotUniforms,
        vertexShader: dotVertex,
        fragmentShader: dotFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.dots.frustumCulled = false;
    scene.add(this.dots);

    // ---------- 六角雪花 ----------
    const flakes = buildPositions(flakeCount);
    const flakeSize = new Float32Array(flakeCount);
    for (let i = 0; i < flakeCount; i++) flakeSize[i] = 0.75 + rand() * 0.6;
    const flakeGeo = new THREE.BufferGeometry();
    flakeGeo.setAttribute('position', new THREE.BufferAttribute(flakes.positions, 3));
    flakeGeo.setAttribute('aPhase', new THREE.BufferAttribute(flakes.phase, 1));
    flakeGeo.setAttribute('aSpeed', new THREE.BufferAttribute(flakes.speed.map((v) => v * 0.55), 1));
    flakeGeo.setAttribute('aSize', new THREE.BufferAttribute(flakeSize, 1));

    this.flakeTex = makeSnowflakeTexture();
    this.flakeUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uSize: { value: 150 },
      uFallHeight: { value: fallHeight },
      uMap: { value: this.flakeTex },
      uColor: { value: new THREE.Vector3(0.55, 0.66, 0.76) },
      uOpacity: { value: 0.72 },
    };
    this.flakes = new THREE.Points(
      flakeGeo,
      new THREE.ShaderMaterial({
        uniforms: this.flakeUniforms,
        vertexShader: flakeVertex,
        fragmentShader: flakeFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.flakes.frustumCulled = false;
    scene.add(this.flakes);
  }

  setColor(color) {
    this.dotUniforms.uColor.value.set(...color);
    this.flakeUniforms.uColor.value.set(...color).multiplyScalar(1.45);
  }

  setPixelRatio(pr) {
    this.dotUniforms.uPixelRatio.value = pr;
    this.flakeUniforms.uPixelRatio.value = pr;
  }

  update(dt, time) {
    this.dotUniforms.uTime.value = time;
    this.flakeUniforms.uTime.value = time;
  }

  dispose() {
    this.dots.geometry.dispose();
    this.dots.material.dispose();
    this.flakes.geometry.dispose();
    this.flakes.material.dispose();
    this.flakeTex.dispose();
  }
}
