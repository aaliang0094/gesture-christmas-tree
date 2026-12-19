import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MUSIC_MELODY,
  MUSIC_BARS,
  MUSIC_CHORDS,
  MUSIC_TOTAL_BEATS,
  MUSIC_BEAT,
  SoundEngine,
} from '../src/audio/soundEngine.js';

test('背景音乐旋律与和弦数据完整', () => {
  assert.equal(MUSIC_TOTAL_BEATS, 64);
  assert.equal(MUSIC_BARS.length, 16);
  for (const name of MUSIC_BARS) {
    const chord = MUSIC_CHORDS[name];
    assert.ok(chord, `缺少和弦 ${name}`);
    assert.equal(chord.pad.length, 3);
    assert.ok(chord.bass > 0);
  }
  for (const [midi, beats] of MUSIC_MELODY) {
    assert.ok(midi >= 36 && midi <= 96);
    assert.ok(beats >= 1);
  }
  assert.ok(MUSIC_BEAT > 0.2 && MUSIC_BEAT < 1);
});

test('SoundEngine 可在无 AudioContext 环境下安全构造', () => {
  const engine = new SoundEngine();
  assert.equal(engine.musicOn, false);
  assert.equal(engine.ctx, null);
});
