import { THEMES, THEME_ORDER } from '../config/themes.js';

/**
 * 工具栏、主题色块与键盘快捷键
 */
export class Toolbar {
  constructor({ onMode, onTheme, onRotate, onFireworks, onShow, onMusic, onPhotos, onBlessing, onGesture, initialTheme }) {
    this.onMode = onMode;
    this.onGesture = onGesture;
    this.onBlessing = onBlessing;
    this.onShow = onShow;
    this.onTheme = onTheme;
    this.onRotate = onRotate;
    this.onFireworks = onFireworks;
    this.onMusic = onMusic;
    this.onPhotos = onPhotos;
    this.musicOn = false;
    this.mode = 'tree';
    this.rotating = true;
    this.uiHidden = false;
    this.fireworksState = 'idle';

    this.btnMode = document.getElementById('btn-mode');
    this.btnFireworks = document.getElementById('btn-fireworks');
    this.btnFwShow = document.getElementById('btn-fwshow');
    this.btnGesture = document.getElementById('btn-gesture');
    this.btnMusic = document.getElementById('btn-music');
    this.btnPhotos = document.getElementById('btn-photos');
    this.btnBlessing = document.getElementById('btn-blessing');
    this.btnRotate = document.getElementById('btn-rotate');
    this.btnHide = document.getElementById('btn-hide');
    this.btnShow = document.getElementById('btn-show');
    this.themeGroup = document.getElementById('theme-group');

    this._buildThemes(initialTheme);
    this.btnRotate.setAttribute('aria-pressed', 'true');
    this.btnMode.setAttribute('aria-pressed', 'false');
    this._bind();
  }

  _buildThemes(initialTheme) {
    this.themeButtons = new Map();
    for (const id of THEME_ORDER) {
      const theme = THEMES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-swatch';
      btn.dataset.theme = id;
      btn.title = `主题：${theme.name}`;
      btn.setAttribute('aria-label', `切换主题：${theme.name}`);
      btn.style.background = theme.swatch;
      btn.addEventListener('click', () => this.onTheme(id));
      this.themeGroup.appendChild(btn);
      this.themeButtons.set(id, btn);
    }
    this.setTheme(initialTheme);
  }

  _bind() {
    this.btnMode.addEventListener('click', () => {
      this.onMode(this.mode === 'tree' ? 'scatter' : 'tree');
    });
    this.btnFireworks.addEventListener('click', () => {
      this.onFireworks?.();
    });
    this.btnFwShow.addEventListener('click', () => {
      this.onShow?.();
    });
    this.btnGesture.addEventListener('click', () => {
      this.onGesture?.();
    });
    this.btnMusic.addEventListener('click', () => {
      this.onMusic?.();
    });
    this.btnPhotos.addEventListener('click', () => {
      this.onPhotos?.();
    });
    this.btnBlessing.addEventListener('click', () => {
      this.onBlessing?.();
    });
    this.btnRotate.addEventListener('click', () => {
      this.setRotate(!this.rotating);
    });
    this.btnHide.addEventListener('click', () => this.setUIHidden(true));
    this.btnShow.addEventListener('click', () => this.setUIHidden(false));

    this._onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || document.activeElement?.isContentEditable) return;

      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        if (tag === 'BUTTON') return;
        e.preventDefault();
        this.setRotate(!this.rotating);
      } else if (k === 'x' || k === 't') {
        this.onMode(this.mode === 'tree' ? 'scatter' : 'tree');
      } else if (k === 'h') {
        this.setUIHidden(!this.uiHidden);
      } else if (k === 'm') {
        this.onMusic?.();
      } else if (k === 'p') {
        this.onPhotos?.();
      } else if (k === 'b') {
        this.onBlessing?.();
      } else if (k === 'f') {
        this.onShow?.();
      } else if (k === 'escape' && this.uiHidden) {
        this.setUIHidden(false);
      } else if (k >= '1' && k <= '9') {
        const id = THEME_ORDER[Number(k) - 1];
        if (id) this.onTheme(id);
      }
    };
    document.addEventListener('keydown', this._onKey);
  }

  setMode(mode) {
    this.mode = mode;
    this.btnMode.textContent = mode === 'tree' ? '星云散开' : '聚成圣诞树';
    this.btnMode.setAttribute('aria-pressed', String(mode === 'scatter'));
  }

  /** 烟花按钮状态：idle（放烟花）/ counting（倒计时中）/ playing（停止烟花） */
  setFireworksState(state) {
    this.fireworksState = state;
    if (state === 'counting') {
      this.btnFireworks.textContent = '取消倒计时';
      this.btnFireworks.classList.remove('fireworks-on');
    } else if (state === 'playing') {
      this.btnFireworks.textContent = '停止烟花';
      this.btnFireworks.classList.add('fireworks-on');
    } else {
      this.btnFireworks.textContent = '放烟花';
      this.btnFireworks.classList.remove('fireworks-on');
    }
    this.btnFireworks.setAttribute('aria-pressed', String(state !== 'idle'));
  }

  /** 手势按钮状态：idle / loading / active */
  setGestureState(state) {
    this.btnGesture.classList.toggle('fireworks-on', state === 'active');
    this.btnGesture.textContent = state === 'active' ? '手势 开' : state === 'loading' ? '手势…' : '手势';
    this.btnGesture.setAttribute('aria-pressed', String(state === 'active'));
  }

  /** 烟花秀按钮状态：idle / counting / playing */
  setShowState(state) {
    this.btnFwShow.classList.toggle('fireworks-on', state === 'playing');
    this.btnFwShow.textContent =
      state === 'playing' ? '停止烟花秀' : state === 'counting' ? '取消烟花秀' : '烟花秀';
    this.btnFwShow.setAttribute('aria-pressed', String(state !== 'idle'));
  }

  setMusic(on) {
    this.musicOn = on;
    this.btnMusic.classList.toggle('fireworks-on', on);
    this.btnMusic.textContent = on ? '音乐 开' : '音乐';
    this.btnMusic.setAttribute('aria-pressed', String(on));
  }

  setTheme(id) {
    for (const [key, btn] of this.themeButtons) {
      btn.classList.toggle('active', key === id);
      btn.setAttribute('aria-pressed', String(key === id));
    }
  }

  setRotate(on) {
    this.rotating = on;
    this.btnRotate.textContent = on ? '暂停旋转' : '继续旋转';
    this.btnRotate.setAttribute('aria-pressed', String(on));
    this.onRotate(on);
  }

  setUIHidden(hidden) {
    this.uiHidden = hidden;
    document.body.classList.toggle('ui-hidden', hidden);
    this.btnShow.classList.toggle('hidden', !hidden);
  }

  dispose() {
    document.removeEventListener('keydown', this._onKey);
  }
}
