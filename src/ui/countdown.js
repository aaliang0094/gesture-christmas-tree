/**
 * 居中大数字倒计时（3 → 2 → 1），每秒弹跳一次
 */
export class Countdown {
  constructor(root, numEl) {
    this.root = root;
    this.numEl = numEl;
    this.timer = 0;
    this.running = false;
    this.onDone = null;
  }

  start(from, onDone) {
    this.cancel();
    this.running = true;
    this.onDone = onDone || null;
    let n = from;

    const show = () => {
      this.numEl.textContent = String(n);
      this.root.classList.remove('hidden');
      if (typeof this.numEl.animate === 'function') {
        this.numEl.animate(
          [
            { transform: 'scale(1.7)', opacity: 0 },
            { transform: 'scale(1)', opacity: 1, offset: 0.22 },
            { transform: 'scale(0.92)', opacity: 1, offset: 0.72 },
            { transform: 'scale(0.55)', opacity: 0 },
          ],
          { duration: 960, easing: 'ease-out' }
        );
      }
    };
    show();

    this.timer = setInterval(() => {
      n -= 1;
      if (n <= 0) {
        const done = this.onDone;
        this.cancel();
        done?.();
      } else {
        show();
      }
    }, 1000);
  }

  cancel() {
    if (this.timer) clearInterval(this.timer);
    this.timer = 0;
    this.running = false;
    this.onDone = null;
    this.root.classList.add('hidden');
  }
}
