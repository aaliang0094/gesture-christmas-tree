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

    // 开场礼炮：九发不同花型在 1.5 秒内接连升空
    const opening = [
      [0.0, 'peony', 0],
      [0.16, 'ring', -1],
      [0.3, 'willow', 1],
      [0.48, 'double', 0],
      [0.64, 'crackle', -1],
      [0.82, 'peony', 1],
      [1.02, 'ring', 0],
      [1.24, 'willow', -1],
      [1.46, 'double', 1],
    ];
    for (const [t0, style, side] of opening) at(t0, () => fw.launch(style, side));

    // 照片依次化作照片烟花，左右两侧穿插普通烟花烘托
    const sideStyles = ['ring', 'willow', 'peony', 'double', 'crackle'];
    let sideIdx = 0;
    let t = 2.7;
    for (const sample of photoSamples) {
      const tp = t;
      const s1 = sideStyles[sideIdx++ % sideStyles.length];
      const s2 = sideStyles[sideIdx++ % sideStyles.length];
      const s3 = sideStyles[sideIdx++ % sideStyles.length];
      at(tp, () => fw.launchPhoto(sample));
      at(tp - 0.45, () => fw.launch(s1, -1));
      at(tp + 0.45, () => fw.launch(s2, 1));
      at(tp + 1.45, () => fw.launch(s3, sideIdx % 2 ? -1 : 1));
      t += 2.75;
    }

    // 祝福文字 finale：文字定格期间两侧持续绽放，随后全体齐放收尾
    const finaleAt = Math.max(t, 3.4) + 0.3;
    if (textSample && textSample.count > 0) {
      at(finaleAt, () => fw.launchText(textSample));
    }
    const holdBursts = [
      [0.75, 'willow', -1],
      [1.15, 'ring', 1],
      [1.55, 'double', -1],
      [1.95, 'crackle', 1],
      [2.35, 'peony', -1],
      [2.75, 'ring', 1],
    ];
    for (const [dt, style, side] of holdBursts) at(finaleAt + dt, () => fw.launch(style, side));

    // 收尾齐放：多花型左右成对密集升空，最后一发大礼花压轴
    const volley = [
      [3.05, 'double', 0],
      [3.2, 'ring', -1],
      [3.2, 'ring', 1],
      [3.35, 'willow', -1],
      [3.35, 'peony', 1],
      [3.55, 'crackle', 0],
      [3.7, 'peony', -1],
      [3.7, 'peony', 1],
      [3.9, 'grand', 0],
    ];
    for (const [dt, style, side] of volley) at(finaleAt + dt, () => fw.launch(style, side));

    const endAt = finaleAt + 6.8;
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
