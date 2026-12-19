import * as THREE from 'three';
import { TREE } from '../config/constants.js';

function makeStarTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const c = size / 2;

  const glow = g.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.12, 'rgba(255,246,220,0.95)');
  glow.addColorStop(0.32, 'rgba(255,214,140,0.38)');
  glow.addColorStop(0.62, 'rgba(255,190,90,0.08)');
  glow.addColorStop(1, 'rgba(255,180,80,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);

  g.globalCompositeOperation = 'lighter';
  const beam = (angle) => {
    g.save();
    g.translate(c, c);
    g.rotate(angle);
    g.scale(c * 0.96, c * 0.045);
    const bg = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    bg.addColorStop(0, 'rgba(255,252,240,0.95)');
    bg.addColorStop(0.5, 'rgba(255,222,155,0.32)');
    bg.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = bg;
    g.beginPath();
    g.arc(0, 0, 1, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  beam(0);
  beam(Math.PI / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRadialTexture(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const c = size / 2;
  const grad = g.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.08)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 顶星与地面光晕 */
export class TopStar {
  constructor(scene) {
    this.starTex = makeStarTexture();
    this.glowTex = makeRadialTexture();

    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.starTex,
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    // 树顶位置与星云中心位置：散开时顶星会平滑移到星云中心
    this.topY = TREE.baseY + TREE.height + 0.5;
    this.centerY = TREE.baseY + TREE.height * 0.5;
    this.morph = 0;
    this.morphTarget = 0;
    this.sprite.position.set(0, this.topY, 0);
    this.baseScale = 2.9;
    this.grow = 1; // 开场动画用：0 隐藏 → 1 完全出现（带回弹）
    this.sprite.scale.set(this.baseScale, this.baseScale, 1);
    scene.add(this.sprite);

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 16),
      new THREE.MeshBasicMaterial({
        map: this.glowTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.3,
      })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = 0.02;
    scene.add(this.ground);
  }

  setColors(theme) {
    this.sprite.material.color.setRGB(...theme.star);
    this.ground.material.color.setRGB(...theme.haze);
  }

  /** 0 = 树顶，1 = 星云中心 */
  setMorphTarget(value) {
    this.morphTarget = value;
  }

  update(dt, time) {
    const k = 1 - Math.exp(-dt * 3.2);
    this.morph += (this.morphTarget - this.morph) * k;
    if (Math.abs(this.morphTarget - this.morph) < 0.001) this.morph = this.morphTarget;
    const m = this.morph * this.morph * (3 - 2 * this.morph);
    this.sprite.position.y = this.topY + (this.centerY - this.topY) * m;

    const pulse = 0.92 + 0.08 * Math.sin(time * 2.1);
    const scale = this.baseScale * (1 + 0.12 * m) * pulse * this.grow;
    this.sprite.scale.set(scale, scale, 1);
    this.sprite.material.rotation = Math.sin(time * 0.35) * 0.08;
  }

  dispose() {
    this.starTex.dispose();
    this.glowTex.dispose();
    this.sprite.material.dispose();
    this.ground.geometry.dispose();
    this.ground.material.dispose();
  }
}
