import * as THREE from 'three';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/**
 * 鼠标 / 触屏视角控制：拖拽旋转、滚轮缩放、双指捏合缩放、双击复位
 */
export class PointerControls {
  constructor(canvas, camera, { target = new THREE.Vector3(0, 5.6, 0), onClick } = {}) {
    this.canvas = canvas;
    this.camera = camera;
    this.target = target;
    this.onClick = onClick || null;
    this.downInfo = null;

    this.baseDistance = 18.5;
    this.minDistance = 8;
    this.maxDistance = 34;
    this.distance = this.baseDistance;
    this.targetDistance = this.baseDistance;

    this.yaw = 0;
    this.pitch = 0.12;
    this.targetYaw = 0;
    this.targetPitch = 0.12;

    this.autoRotate = true;
    this.dragging = false;
    this.pointers = new Map();
    this.lastPinch = 0;

    this._bind();
    this.update(0);
  }

  _bind() {
    const c = this.canvas;

    this._onDown = (e) => {
      c.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragging = true;
      if (this.pointers.size === 1) {
        this.downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      } else if (this.downInfo) {
        this.downInfo.moved = true;
      }
      if (this.pointers.size === 2) this.lastPinch = this._pinchDistance();
    };
    this._onMove = (e) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (
        this.downInfo &&
        e.pointerId === this.downInfo.id &&
        Math.hypot(e.clientX - this.downInfo.x, e.clientY - this.downInfo.y) > 6
      ) {
        this.downInfo.moved = true;
      }

      if (this.pointers.size === 1) {
        this.targetYaw -= dx * 0.0055;
        this.targetPitch = clamp(this.targetPitch + dy * 0.0042, -0.18, 0.85);
      } else if (this.pointers.size === 2) {
        const d = this._pinchDistance();
        if (this.lastPinch > 0) {
          this.targetDistance = clamp(this.targetDistance * (this.lastPinch / d), this.minDistance, this.maxDistance);
        }
        this.lastPinch = d;
      }
    };
    this._onUp = (e) => {
      // 按下到抬起位移很小且时间很短 → 视为点击（触发波纹）
      if (this.downInfo && e.pointerId === this.downInfo.id) {
        const isClick =
          e.type === 'pointerup' && !this.downInfo.moved && performance.now() - this.downInfo.t < 400;
        this.downInfo = null;
        if (isClick) this.onClick?.(e.clientX, e.clientY);
      }
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.lastPinch = 0;
      if (this.pointers.size === 0) this.dragging = false;
    };
    this._onWheel = (e) => {
      e.preventDefault();
      this.targetDistance = clamp(this.targetDistance * Math.exp(e.deltaY * 0.001), this.minDistance, this.maxDistance);
    };
    this._onDblClick = () => this.reset();

    c.addEventListener('pointerdown', this._onDown);
    c.addEventListener('pointermove', this._onMove);
    c.addEventListener('pointerup', this._onUp);
    c.addEventListener('pointercancel', this._onUp);
    c.addEventListener('wheel', this._onWheel, { passive: false });
    c.addEventListener('dblclick', this._onDblClick);
  }

  _pinchDistance() {
    const pts = [...this.pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  /** 竖屏窄屏时拉远相机，保证树和星云都在画面内 */
  setAspect(aspect) {
    const factor = Math.max(1, 0.62 / aspect);
    this.baseDistance = 18.5 * factor;
    this.minDistance = 8 * factor;
    this.maxDistance = 34 * factor;
    if (!this._initialized) {
      this.distance = this.targetDistance = this.baseDistance;
      this._initialized = true;
    } else {
      this.targetDistance = clamp(this.targetDistance, this.minDistance, this.maxDistance);
    }
  }

  reset() {
    this.targetYaw = 0;
    this.targetPitch = 0.12;
    this.targetDistance = this.baseDistance;
  }

  update(dt) {
    if (this.autoRotate && !this.dragging) {
      this.targetYaw += dt * 0.1;
    }
    const k = dt > 0 ? 1 - Math.exp(-dt * 6) : 1;
    this.yaw += (this.targetYaw - this.yaw) * k;
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.distance += (this.targetDistance - this.distance) * k;

    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y + Math.sin(this.pitch) * this.distance,
      this.target.z + Math.cos(this.yaw) * cp * this.distance
    );
    this.camera.lookAt(this.target);
  }

  dispose() {
    const c = this.canvas;
    c.removeEventListener('pointerdown', this._onDown);
    c.removeEventListener('pointermove', this._onMove);
    c.removeEventListener('pointerup', this._onUp);
    c.removeEventListener('pointercancel', this._onUp);
    c.removeEventListener('wheel', this._onWheel);
    c.removeEventListener('dblclick', this._onDblClick);
  }
}
