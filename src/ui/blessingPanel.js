import { DEFAULT_BLESSING, sanitizeBlessing } from '../storage/blessing.js';

/**
 * 祝福编辑面板：标题、粒子祝福语、署名
 */
export class BlessingPanel {
  constructor({ initial, onSave }) {
    this.value = sanitizeBlessing(initial);
    this.onSave = onSave;

    this.modal = document.getElementById('blessing-modal');
    this.inputGreeting = document.getElementById('blessing-greeting');
    this.inputMessage = document.getElementById('blessing-message');
    this.inputFrom = document.getElementById('blessing-from');
    this.btnClose = document.getElementById('blessing-close');
    this.btnSave = document.getElementById('blessing-save');
    this.btnReset = document.getElementById('blessing-reset');

    this._bind();
  }

  get isOpen() {
    return !this.modal.classList.contains('hidden');
  }

  open() {
    this._fill(this.value);
    this.modal.classList.remove('hidden');
    this.inputMessage.focus();
    this.inputMessage.select?.();
  }

  close() {
    this.modal.classList.add('hidden');
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  _fill(value) {
    this.inputGreeting.value = value.greeting || '';
    this.inputMessage.value = value.message || '';
    this.inputFrom.value = value.from || '';
  }

  _collect() {
    return sanitizeBlessing({
      greeting: this.inputGreeting.value,
      message: this.inputMessage.value,
      from: this.inputFrom.value,
    });
  }

  _save() {
    this.value = this._collect();
    this.onSave(this.value);
    this.close();
  }

  _reset() {
    const defaults = { ...DEFAULT_BLESSING };
    this._fill(defaults);
    this.value = defaults;
    this.onSave(defaults);
  }

  _bind() {
    this.btnClose.addEventListener('click', () => this.close());
    this.modal.addEventListener('pointerdown', (e) => {
      if (e.target === this.modal) this.close();
    });
    this.btnSave.addEventListener('click', () => this._save());
    this.btnReset.addEventListener('click', () => this._reset());

    for (const input of [this.inputGreeting, this.inputMessage, this.inputFrom]) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this._save();
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) {
        e.preventDefault();
        this.close();
      }
    });
  }
}
