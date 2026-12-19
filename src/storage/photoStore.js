const DB_NAME = 'gesture-tree-photos';
const STORE = 'photos';
const DB_VERSION = 1;

/**
 * 按最大边等比缩放，不放大（纯函数，可单测）
 */
export function fitSize(width, height, maxSide = 1024) {
  const w = Math.max(1, Math.floor(width || 0));
  const h = Math.max(1, Math.floor(height || 0));
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** 生成照片唯一 id */
export function makePhotoId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/**
 * 读取本地图片 → 等比压缩到最长边 maxSide → JPEG DataURL（sRGB）
 */
export function normalizeImageFile(file, { maxSide = 1024, quality = 0.85 } = {}) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解码失败，请换一张图片'));
      img.onload = () => {
        const { width, height } = fitSize(img.naturalWidth || img.width, img.naturalHeight || img.height, maxSide);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('无法创建图片画布'));
          return;
        }
        ctx.fillStyle = '#0c0d12';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve({ dataUrl: canvas.toDataURL('image/jpeg', quality), width, height });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * 照片本地存储：IndexedDB，失败时退回内存（仅本次会话有效）
 */
export class PhotoStore {
  constructor() {
    this.db = null;
    this.memory = new Map();
  }

  async init() {
    if (typeof indexedDB === 'undefined') return this;
    try {
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.warn('IndexedDB 不可用，照片仅保存在本次会话内存中：', err);
      this.db = null;
    }
    return this;
  }

  async getAll() {
    if (!this.db) return [...this.memory.values()];
    try {
      const items = await new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      return items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    } catch {
      return [...this.memory.values()];
    }
  }

  async add(item) {
    if (!this.db) {
      this.memory.set(item.id, item);
      return;
    }
    await new Promise((resolve, reject) => {
      try {
        const tx = this.db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('照片保存失败'));
        tx.onabort = () => reject(tx.error || new Error('照片保存失败'));
      } catch (err) {
        reject(err);
      }
    });
  }

  async remove(id) {
    this.memory.delete(id);
    if (!this.db) return;
    await new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async clear() {
    this.memory.clear();
    if (!this.db) return;
    await new Promise((resolve) => {
      try {
        const tx = this.db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
