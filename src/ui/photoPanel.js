import { normalizeImageFile, makePhotoId } from '../storage/photoStore.js';

/**
 * 照片面板：上传、缩略图网格、删除、清空
 */
export class PhotoPanel {
  constructor({ photoWall, photoStore, maxPhotos = 30 }) {
    this.photoWall = photoWall;
    this.photoStore = photoStore;
    this.maxPhotos = maxPhotos;
    this.photos = [];

    this.modal = document.getElementById('photo-modal');
    this.grid = document.getElementById('photo-grid');
    this.countEl = document.getElementById('photo-count');
    this.emptyEl = document.getElementById('photo-empty');
    this.input = document.getElementById('photo-input');
    this.btnUpload = document.getElementById('photo-upload');
    this.btnClear = document.getElementById('photo-clear');
    this.btnClose = document.getElementById('photo-close');
    this.toastEl = document.getElementById('toast');
    this._toastTimer = 0;

    this._bind();
    this.render();
  }

  get isOpen() {
    return !this.modal.classList.contains('hidden');
  }

  setPhotos(items = []) {
    this.photos = [...items];
    this.render();
  }

  open() {
    this.render();
    this.modal.classList.remove('hidden');
  }

  close() {
    this.modal.classList.add('hidden');
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  toast(message) {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => this.toastEl.classList.add('hidden'), 2800);
  }

  _bind() {
    this.btnClose.addEventListener('click', () => this.close());
    this.modal.addEventListener('pointerdown', (e) => {
      if (e.target === this.modal) this.close();
    });
    this.btnUpload.addEventListener('click', () => this.input.click());
    this.input.addEventListener('change', async () => {
      const files = [...(this.input.files || [])];
      this.input.value = '';
      if (files.length) await this.addFiles(files);
    });
    this.btnClear.addEventListener('click', () => this.clearAll());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) {
        e.preventDefault();
        this.close();
      }
    });
  }

  async addFiles(files) {
    const remaining = this.maxPhotos - this.photos.length;
    if (remaining <= 0) {
      this.toast(`最多挂 ${this.maxPhotos} 张照片`);
      return;
    }
    const images = files.filter((f) => !f.type || f.type.startsWith('image/'));
    if (!images.length) {
      this.toast('请选择图片文件');
      return;
    }
    const list = images.slice(0, remaining);

    let added = 0;
    let failed = 0;
    for (const file of list) {
      try {
        const { dataUrl, width, height } = await normalizeImageFile(file);
        const item = { id: makePhotoId(), dataUrl, width, height, createdAt: Date.now() + added };
        await this.photoStore.add(item);
        this.photos.push(item);
        this.photoWall.addPhoto(item);
        added++;
      } catch (err) {
        failed++;
        console.warn('照片添加失败：', err);
      }
    }
    this.render();

    if (added > 0) {
      if (images.length > remaining) {
        this.toast(`最多挂 ${this.maxPhotos} 张，本次已添加 ${added} 张`);
      } else {
        this.toast(failed ? `已挂上 ${added} 张，${failed} 张失败` : `已挂上 ${added} 张照片`);
      }
    } else {
      this.toast('照片添加失败：文件无法读取或本地存储空间不足');
    }
  }

  async removePhoto(id) {
    await this.photoStore.remove(id);
    this.photoWall.removePhoto(id);
    this.photos = this.photos.filter((p) => p.id !== id);
    this.render();
  }

  async clearAll() {
    if (!this.photos.length) return;
    if (!window.confirm('确定清空所有照片吗？此操作不可恢复。')) return;
    await this.photoStore.clear();
    this.photoWall.clear();
    this.photos = [];
    this.render();
    this.toast('已清空所有照片');
  }

  render() {
    this.countEl.textContent = `${this.photos.length} / ${this.maxPhotos}`;
    this.emptyEl.classList.toggle('hidden', this.photos.length > 0);
    this.grid.replaceChildren();
    for (const item of this.photos) {
      const card = document.createElement('div');
      card.className = 'photo-thumb';
      card.title = '点击在场景中查看';

      const img = document.createElement('img');
      img.src = item.dataUrl;
      img.alt = '我的照片';
      img.loading = 'lazy';

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-del';
      del.textContent = '×';
      del.title = '删除';
      del.setAttribute('aria-label', '删除这张照片');
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        this.removePhoto(item.id);
      });

      card.addEventListener('click', () => {
        this.photoWall.focus(item.id);
        this.close();
      });

      card.append(img, del);
      this.grid.appendChild(card);
    }
  }
}
