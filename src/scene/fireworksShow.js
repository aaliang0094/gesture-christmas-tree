import { samplePhotoDataUrl } from './sampleImage.js';
import { rasterizeBlessingSample } from './textRaster.js';

/**
 * 烟花秀编排：开场烟花 → 每张照片依次化作照片粒子烟花 → 祝福文字烟花 finale → 结束
 * 由引擎每帧调用 update(dt) 驱动时间线，可随时 stop() 中止。
 */
export class FireworksShow {
  constructor({ fireworks, photoWall, textParticles, onStateChange }) {
    this.fireworks = fireworks;
    this.photoWall = photoWall;
    this.textParticles = textParticles;
    this.onStateChange = onStateChange || (() => {});
    this.active = false;
    this.t = 0;
    this.cursor = 0;
    this.schedule = [];
  }

  /** 准备演出素材：把照片采样成粒子点阵 + 生成祝福文字点阵 */
  async prepare(photoItems, blessing) {
    const photoSamples = [];
    for (const item of photoItems || []) {
      try {
        const sample = await samplePhotoDataUrl(item.dataUrl);
        if (sample && sample.count > 0) photoSamples.push(sample);
      } catch (err) {
        console.warn('照片采样失败：', err);
      }
    }
    let textSample = null;
    try {
      textSample = rasterizeBlessingSample(blessing?.message, blessing?.from);
    } catch (err) {
      console.warn('祝福文字采样失败：', err);
    }
    return { photoSamples, textSample };
  }

  start({ photoSamples = [], textSample = null } = {}) {
    if (this.active) return;
    this.active = true;
    this.t = 0;
    this.cursor = 0;

    const events = [];
    const at = (time, fn) => events.push({ at: time, fn });
    const fw = this.fireworks;

    // 开场烟花
    at(0.05, () => fw.launch());
    at(0.55, () => fw.launch());
    at(1.05, () => fw.launch());

    // 照片依次化作照片烟花
    let t = 2.0;
    for (const sample of photoSamples) {
      at(t, () => fw.launchPhoto(sample));
      t += 2.75;
    }

    // 祝福文字 finale + 收尾烟花
    const finaleAt = t + 0.35;
    if (textSample && textSample.count > 0) {
      at(finaleAt, () => fw.launchText(textSample));
    }
    at(finaleAt + 0.15, () => fw.launch());
    at(finaleAt + 0.7, () => fw.launch());

    const endAt = finaleAt + 4.6;
    at(endAt, () => this.stop());

    events.sort((a, b) => a.at - b.at);
    this.schedule = events;

    this.photoWall.setDimmed(true);
    this.textParticles.setDimmed(true);
    this.onStateChange('playing');
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.schedule = [];
    this.cursor = 0;
    this.photoWall.setDimmed(false);
    this.textParticles.setDimmed(false);
    this.onStateChange('idle');
  }

  update(dt) {
    if (!this.active) return;
    this.t += dt;
    while (this.active && this.cursor < this.schedule.length && this.schedule[this.cursor].at <= this.t) {
      const ev = this.schedule[this.cursor];
      this.cursor++;
      ev.fn();
    }
  }
}
