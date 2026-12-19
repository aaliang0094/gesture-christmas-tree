import * as THREE from 'three';
import { treeSlot, gallerySlot } from './photoLayout.js';

const TEX_W = 360;
const TEX_H = 440;
const PLANE_W = 1.3;
const PLANE_H = (PLANE_W * TEX_H) / TEX_W;

/** 把照片画进拍立得相框样式的 Canvas 贴图 */
function buildPolaroidTexture(dataUrl) {
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const g = canvas.getContext('2d');

  // 相纸底色与轻微纹理（亮度控制在泛光阈值以下，避免相框整圈发光）
  g.fillStyle = '#b8b09e';
  g.fillRect(0, 0, TEX_W, TEX_H);
  const grad = g.createLinearGradient(0, 0, TEX_W, TEX_H);
  grad.addColorStop(0, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(110,92,62,0.28)');
  g.fillStyle = grad;
  g.fillRect(0, 0, TEX_W, TEX_H);

  // 照片区域（底部留出较宽的相纸边）
  const pad = 22;
  const top = 22;
  const bottom = 88;
  const innerW = TEX_W - pad * 2;
  const innerH = TEX_H - top - bottom;
  g.fillStyle = '#0c0d12';
  g.fillRect(pad, top, innerW, innerH);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const img = new Image();
  img.onload = () => {
    // 裁剪铺满照片区域（cover），避免横图上下、竖图两侧留出空条
    const scale = Math.max(innerW / img.width, innerH / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    g.save();
    g.beginPath();
    g.rect(pad, top, innerW, innerH);
    g.clip();
    g.drawImage(img, pad + (innerW - dw) / 2, top + (innerH - dh) / 2, dw, dh);
    g.restore();
    // 轻微压暗高光，减少彩照亮部泛光
    g.fillStyle = 'rgba(8, 8, 12, 0.08)';
    g.fillRect(pad, top, innerW, innerH);
    // 照片内阴影边缘
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 2;
    g.strokeRect(pad, top, innerW, innerH);
    texture.needsUpdate = true;
  };
  img.src = dataUrl;

  return texture;
}

/**
 * 照片挂饰：拍立得相框样式的 3D 照片
 * - 树形态：螺旋环绕在树身外侧
 * - 星云形态：环绕星云中心的圆形画廊
 * - 点击可聚焦放大，再点空白处还原
 */
export class PhotoWall {
  constructor(scene, { maxPhotos = 30 } = {}) {
    this.scene = scene;
    this.maxPhotos = maxPhotos;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.geometry = new THREE.PlaneGeometry(PLANE_W, PLANE_H);

    this.items = new Map(); // id -> item
    this.order = [];
    this.mode = 'tree';
    this.focusedId = null;
    this.dimmed = false;

    this._focusPos = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._target = new THREE.Vector3();
  }

  get count() {
    return this.order.length;
  }

  setPhotos(items = []) {
    this.clear();
    for (const item of items) this.addPhoto(item);
  }

  addPhoto(item) {
    if (!item || this.items.has(item.id) || this.order.length >= this.maxPhotos) return false;
    const texture = buildPolaroidTexture(item.dataUrl);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.userData.photoId = item.id;
    mesh.renderOrder = 1;
    this.group.add(mesh);

    const index = this.order.length;
    this.order.push(item.id);
    const slot = this._slotFor(index);
    const entry = {
      id: item.id,
      mesh,
      material,
      texture,
      cur: new THREE.Vector3(slot.x, slot.y, slot.z),
      curScale: 0.01,
      curOpacity: 0,
      tilt: (Math.random() - 0.5) * 0.24,
    };
    mesh.position.copy(entry.cur);
    mesh.scale.setScalar(0.01);
    material.opacity = 0;
    this.items.set(item.id, entry);
    this._refreshTargets();
    return true;
  }

  removePhoto(id) {
    const entry = this.items.get(id);
    if (!entry) return;
    if (this.focusedId === id) this.focusedId = null;
    this.group.remove(entry.mesh);
    entry.texture.dispose();
    entry.material.dispose();
    this.items.delete(id);
    this.order = this.order.filter((x) => x !== id);
    this._refreshTargets();
  }

  clear() {
    for (const id of [...this.order]) this.removePhoto(id);
    this.focusedId = null;
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this._refreshTargets();
  }

  focus(id) {
    if (this.items.has(id)) this.focusedId = id;
  }

  unfocus() {
    this.focusedId = null;
  }

  /** 烟花秀期间暂时隐藏墙上的照片，避免干扰天空中的照片烟花 */
  setDimmed(dimmed) {
    this.dimmed = Boolean(dimmed);
    if (this.dimmed) this.focusedId = null;
  }

  /** 射线拾取：返回命中的照片 id（聚焦状态下不拾取） */
  pick(raycaster) {
    if (this.focusedId || this.dimmed || this.order.length === 0) return null;
    const meshes = this.order.map((id) => this.items.get(id).mesh);
    const hits = raycaster.intersectObjects(meshes, false);
    return hits[0]?.object?.userData?.photoId ?? null;
  }

  _slotFor(index, total = this.order.length) {
    return this.mode === 'tree' ? treeSlot(index) : gallerySlot(index, total);
  }

  _refreshTargets() {
    this.order.forEach((id, index) => {
      const entry = this.items.get(id);
      entry.slot = this._slotFor(index, this.order.length);
    });
  }

  update(dt, time, camera) {
    const any = this.order.length > 0;
    if (!any) return;

    camera.getWorldDirection(this._forward);
    // 聚焦照片放在相机正前方，并适配窄屏（竖屏时拉远）
    const aspect = camera.aspect || 1;
    const focusDist = Math.max(6.2, 4.9 / Math.max(0.3, aspect));
    this._focusPos.copy(camera.position).addScaledVector(this._forward, focusDist);

    const k = dt > 0 ? 1 - Math.exp(-dt * 5) : 1;

    for (const id of this.order) {
      const entry = this.items.get(id);
      const focused = this.focusedId === id;
      const faded = this.focusedId !== null && !focused;

      if (focused) {
        this._target.copy(this._focusPos);
      } else {
        const s = entry.slot;
        this._target.set(s.x, s.y, s.z);
      }

      const targetScale = focused ? 2.6 : faded ? 0.8 : 1;
      const targetOpacity = focused ? 1 : faded ? 0.12 : this.dimmed ? 0 : 1;

      entry.cur.lerp(this._target, k);
      entry.curScale += (targetScale - entry.curScale) * k;
      entry.curOpacity += (targetOpacity - entry.curOpacity) * k;

      entry.mesh.position.copy(entry.cur);
      // 始终面向相机；非聚焦照片带一点随机倾斜，像挂起来的相片
      entry.mesh.quaternion.copy(camera.quaternion);
      const tiltTarget = focused ? 0 : entry.tilt;
      entry.tiltCur = (entry.tiltCur ?? entry.tilt) + (tiltTarget - (entry.tiltCur ?? entry.tilt)) * k;
      entry.mesh.rotateZ(entry.tiltCur);
      entry.mesh.scale.setScalar(entry.curScale);
      entry.material.opacity = entry.curOpacity;
      entry.mesh.visible = entry.curOpacity > 0.01;
    }
  }

  dispose() {
    this.clear();
    this.geometry.dispose();
  }
}
