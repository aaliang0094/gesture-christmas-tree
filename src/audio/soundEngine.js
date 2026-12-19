/**
 * Web Audio 音效与背景音乐引擎（全部实时合成，不依赖任何外部音频文件）
 * - 点击水波：水滴"bloop" + 滤波噪声
 * - 烟花升空：上扬呼啸声 + 哨音
 * - 烟花爆炸：低频轰鸣 + 噪声爆裂 + 噼啪余响
 * - 背景音乐：八音盒音色演奏《Jingle Bells》（公有领域旋律）+ 铺底和弦 + 雪橇铃
 */

export const MUSIC_BEAT = 0.42; // 每拍秒数

/** 旋律事件：[midi 音高, 拍数] */
export const MUSIC_MELODY = [
  [64, 1], [64, 1], [64, 2],
  [64, 1], [64, 1], [64, 2],
  [64, 1], [67, 1], [60, 1], [62, 1],
  [64, 4],
  [65, 1], [65, 1], [65, 1], [65, 1],
  [65, 1], [64, 1], [64, 1], [64, 1],
  [64, 1], [62, 1], [62, 1], [64, 1],
  [62, 2], [67, 2],
  [64, 1], [64, 1], [64, 2],
  [64, 1], [64, 1], [64, 2],
  [64, 1], [67, 1], [60, 1], [62, 1],
  [64, 4],
  [65, 1], [65, 1], [65, 1], [65, 1],
  [65, 1], [64, 1], [64, 1], [64, 1],
  [67, 1], [67, 1], [65, 1], [62, 1],
  [60, 4],
];

export const MUSIC_CHORDS = {
  C: { pad: [48, 52, 55], bass: 36 },
  F: { pad: [53, 57, 60], bass: 41 },
  G: { pad: [55, 59, 62], bass: 43 },
};

/** 每小节和弦进行（16 小节） */
export const MUSIC_BARS = ['C', 'C', 'C', 'C', 'F', 'C', 'G', 'G', 'C', 'C', 'C', 'C', 'F', 'C', 'G', 'C'];

export const MUSIC_TOTAL_BEATS = MUSIC_MELODY.reduce((sum, [, beats]) => sum + beats, 0);

const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

/** 把旋律展开成按拍索引的查找表 */
const MELODY_AT_BEAT = (() => {
  const table = new Array(MUSIC_TOTAL_BEATS).fill(null);
  let beat = 0;
  for (const [midi, beats] of MUSIC_MELODY) {
    table[beat] = { midi, beats };
    beat += beats;
  }
  return table;
})();

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.noiseBuffer = null;
    this.musicOn = false;
    this.musicTimer = 0;
    this.beatCursor = 0;
    this.nextNoteTime = 0;
    this.hidden = false;
    this.captureDest = null;
  }

  _ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();

    this.master = this.ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(this.ctx.destination);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.master);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 0.9;
    this.sfxGain.connect(this.master);

    const len = Math.floor(this.ctx.sampleRate * 2);
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    return this.ctx;
  }

  /** 在用户首次交互时调用，解除浏览器自动播放限制 */
  unlock() {
    const ctx = this._ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended' && !this.hidden) ctx.resume().catch(() => {});
  }

  setPageHidden(hidden) {
    this.hidden = hidden;
    if (!this.ctx) return;
    if (hidden) this.ctx.suspend().catch(() => {});
    else this.ctx.resume().catch(() => {});
  }

  /** 开始采集主输出（音乐 + 音效），返回可加入录制流的音频 MediaStream */
  beginCapture() {
    const ctx = this._ensure();
    if (!ctx) return null;
    if (ctx.state === 'suspended' && !this.hidden) ctx.resume().catch(() => {});
    if (!this.captureDest) {
      this.captureDest = ctx.createMediaStreamDestination();
      this.master.connect(this.captureDest);
    }
    return this.captureDest.stream;
  }

  /** 停止采集主输出 */
  endCapture() {
    if (!this.captureDest) return;
    try {
      this.master.disconnect(this.captureDest);
    } catch {
      /* 已断开 */
    }
    this.captureDest = null;
  }

  // ---------- 合成基础单元 ----------

  _tone({ type = 'sine', freq, freqEnd = null, duration = 0.3, gain = 0.2, when = 0, attack = 0.006, dest }) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g).connect(dest || this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  }

  _noise(duration, { gain = 0.2, filterType = 'bandpass', freq = 1000, freqEnd = null, q = 1, attack = 0.005, when = 0 } = {}) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t0);
    if (freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter).connect(g).connect(this.sfxGain);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + duration + 0.05);
  }

  // ---------- 交互音效 ----------

  /** 点击水波荡漾：水滴"bloop" + 水面沙沙声 */
  playRipple() {
    if (!this._ensure() || this.hidden) return;
    const r = 0.9 + Math.random() * 0.2;
    this._tone({ type: 'sine', freq: 290 * r, freqEnd: 760 * r, duration: 0.14, gain: 0.2, attack: 0.008 });
    this._tone({ type: 'sine', freq: 760 * r, freqEnd: 380 * r, duration: 0.34, gain: 0.16, when: 0.1, attack: 0.012 });
    this._noise(0.55, { gain: 0.09, filterType: 'bandpass', freq: 2200 * r, freqEnd: 780 * r, q: 0.9, attack: 0.02 });
    this._noise(0.28, { gain: 0.045, filterType: 'highpass', freq: 3200, q: 0.5, attack: 0.03, when: 0.04 });
  }

  /** 烟花升空呼啸 */
  playLaunch() {
    if (!this._ensure() || this.hidden) return;
    const r = 0.88 + Math.random() * 0.24;
    this._noise(0.75, { gain: 0.11, filterType: 'bandpass', freq: 340 * r, freqEnd: 1900 * r, q: 1.4, attack: 0.08 });
    this._tone({ type: 'sine', freq: 520 * r, freqEnd: 1500 * r, duration: 0.72, gain: 0.04, attack: 0.1 });
  }

  /** 烟花爆炸：低频轰鸣 + 爆裂噪声 + 噼啪余响 */
  playExplosion() {
    if (!this._ensure() || this.hidden) return;
    const r = 0.86 + Math.random() * 0.28;
    this._tone({ type: 'sine', freq: 150 * r, freqEnd: 42 * r, duration: 0.55, gain: 0.4, attack: 0.008 });
    this._tone({ type: 'triangle', freq: 96 * r, freqEnd: 34 * r, duration: 0.7, gain: 0.2, attack: 0.01 });
    this._noise(0.65, { gain: 0.38, filterType: 'lowpass', freq: 1500 * r, freqEnd: 220, q: 0.7, attack: 0.006 });
    this._noise(0.25, { gain: 0.2, filterType: 'bandpass', freq: 2600 * r, freqEnd: 900, q: 0.8, attack: 0.004 });

    const ticks = 12 + Math.floor(Math.random() * 8);
    for (let i = 0; i < ticks; i++) {
      const when = 0.12 + Math.random() * 0.85;
      const dur = 0.02 + Math.random() * 0.035;
      this._noise(dur, {
        gain: 0.05 + Math.random() * 0.09,
        filterType: 'highpass',
        freq: 2500 + Math.random() * 3500,
        q: 0.5,
        attack: 0.002,
        when,
      });
    }
  }

  // ---------- 背景音乐 ----------

  startMusic() {
    const ctx = this._ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended' && !this.hidden) ctx.resume().catch(() => {});
    if (this.musicOn) return;
    this.musicOn = true;
    this.beatCursor = 0;
    this.nextNoteTime = ctx.currentTime + 0.15;
    const now = ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(0.0001, now);
    this.musicGain.gain.linearRampToValueAtTime(0.9, now + 0.6);
    this.musicTimer = setInterval(() => this._schedule(), 100);
    this._schedule();
  }

  stopMusic() {
    if (!this.musicOn) return;
    this.musicOn = false;
    clearInterval(this.musicTimer);
    this.musicTimer = 0;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setValueAtTime(Math.max(0.0001, this.musicGain.gain.value), now);
      this.musicGain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
    }
  }

  /** 切换音乐开关，返回切换后的状态 */
  toggleMusic() {
    if (this.musicOn) {
      this.stopMusic();
      return false;
    }
    this.startMusic();
    return true;
  }

  _schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.musicOn) return;
    while (this.nextNoteTime < ctx.currentTime + 0.5) {
      const beat = this.beatCursor;
      const bar = Math.floor(beat / 4);
      const beatInBar = beat % 4;
      const when = this.nextNoteTime;

      const note = MELODY_AT_BEAT[beat];
      if (note) this._scheduleNote(note.midi, note.beats, when);

      const chord = MUSIC_CHORDS[MUSIC_BARS[bar]];
      if (beatInBar === 0) this._schedulePad(chord.pad, when, MUSIC_BEAT * 4);
      if (beatInBar === 0 || beatInBar === 2) this._scheduleBass(chord.bass, when);
      this._scheduleJingle(when, beatInBar % 2 === 1);

      this.nextNoteTime += MUSIC_BEAT;
      this.beatCursor = (beat + 1) % MUSIC_TOTAL_BEATS;
    }
  }

  _scheduleNote(midi, beats, when) {
    const ctx = this.ctx;
    const freq = midiToFreq(midi);
    const dur = Math.max(0.3, beats * MUSIC_BEAT * 0.95 + 0.25);
    // 八音盒音色：基音 + 两个高次泛音，指数衰减
    const partials = [
      [1, 1.0],
      [2, 0.28],
      [3.01, 0.1],
    ];
    for (const [mul, amp] of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * mul;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(0.15 * amp, when + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      osc.connect(g).connect(this.musicGain);
      osc.start(when);
      osc.stop(when + dur + 0.05);
    }
  }

  _schedulePad(notes, when, dur) {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(0.035, when + 0.35);
    g.gain.setValueAtTime(0.035, when + Math.max(0.4, dur - 0.25));
    g.gain.linearRampToValueAtTime(0.0001, when + dur);
    filter.connect(g).connect(this.musicGain);
    for (const m of notes) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = midiToFreq(m);
      osc.detune.value = (Math.random() - 0.5) * 6;
      osc.connect(filter);
      osc.start(when);
      osc.stop(when + dur + 0.05);
    }
  }

  _scheduleBass(midi, when) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = midiToFreq(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.11, when + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.55);
    osc.connect(g).connect(this.musicGain);
    osc.start(when);
    osc.stop(when + 0.6);
  }

  _scheduleJingle(when, accent) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 6200;
    filter.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(accent ? 0.05 : 0.03, when + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.09);
    src.connect(filter).connect(g).connect(this.musicGain);
    src.start(when, Math.random() * 1.5);
    src.stop(when + 0.12);
  }
}
