import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleMask } from '../src/scene/textLayout.js';
import { sanitizeBlessing, loadBlessing, saveBlessing, DEFAULT_BLESSING, BLESSING_KEY } from '../src/storage/blessing.js';

test('sampleMask 从蒙版中采样出矩形区域内的点并计算包围盒', () => {
  const W = 40, H = 30;
  const mask = new Uint8Array(W * H);
  // 填充 x 10..19, y 5..14 的矩形
  for (let y = 5; y <= 14; y++) for (let x = 10; x <= 19; x++) mask[y * W + x] = 255;
  const res = sampleMask(mask, W, H, { step: 2, threshold: 140, maxPoints: 500 });
  assert.ok(res.count > 0);
  for (let i = 0; i < res.count; i++) {
    const x = res.points[i * 2], y = res.points[i * 2 + 1];
    assert.ok(x >= 10 && x <= 19, `x=${x}`);
    assert.ok(y >= 5 && y <= 14, `y=${y}`);
  }
  assert.ok(Math.abs(res.cx - 14.5) <= 1);
  assert.ok(Math.abs(res.cy - 9.5) <= 1);
  assert.ok(res.width >= 8 && res.width <= 10);
  assert.ok(res.height >= 8 && res.height <= 10);
});

test('sampleMask 空蒙版返回 0 个点，超限时增大步长', () => {
  const empty = sampleMask(new Uint8Array(100), 10, 10);
  assert.equal(empty.count, 0);
  const W = 60, H = 60;
  const full = new Uint8Array(W * H).fill(255);
  const res = sampleMask(full, W, H, { step: 1, threshold: 140, maxPoints: 100 });
  assert.ok(res.count <= 100, `count=${res.count}`);
  assert.ok(res.count > 0);
});

test('sanitizeBlessing 去空白、限长并回退默认值', () => {
  const s = sanitizeBlessing({ greeting: '  Hello   World  ', message: '', from: '  小明  ' });
  assert.equal(s.greeting, 'Hello World');
  assert.equal(s.message, DEFAULT_BLESSING.message);
  assert.equal(s.from, '小明');

  const long = sanitizeBlessing({ greeting: 'a'.repeat(50), message: '祝'.repeat(50), from: 'b'.repeat(50) });
  assert.equal(long.greeting.length, 24);
  assert.equal(long.message.length, 24);
  assert.equal(long.from.length, 16);

  assert.deepEqual(sanitizeBlessing({}), { ...DEFAULT_BLESSING });
});

test('loadBlessing / saveBlessing 读写存储并容忍损坏数据', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  assert.deepEqual(loadBlessing(storage), { ...DEFAULT_BLESSING });

  const saved = saveBlessing({ greeting: '圣诞快乐', message: '平安喜乐', from: '圣诞老人' }, storage);
  assert.equal(saved.greeting, '圣诞快乐');
  assert.ok(store.get(BLESSING_KEY).includes('平安喜乐'));
  assert.deepEqual(loadBlessing(storage), saved);

  storage.setItem(BLESSING_KEY, '{broken json');
  assert.deepEqual(loadBlessing(storage), { ...DEFAULT_BLESSING });
});
