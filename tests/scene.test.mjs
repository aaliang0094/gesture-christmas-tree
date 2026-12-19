import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, THEME_ORDER, mixTheme } from '../src/config/themes.js';
import { QUALITY_PRESETS, pickInitialQuality } from '../src/config/constants.js';
import { generateTreeLayout, mulberry32 } from '../src/scene/treeLayout.js';

test('主题配置完整且顺序有效', () => {
  assert.ok(THEME_ORDER.length >= 3);
  for (const id of THEME_ORDER) {
    const theme = THEMES[id];
    assert.ok(theme, `缺少主题 ${id}`);
    assert.equal(theme.id, id);
    assert.equal(theme.palette.length, 5);
    for (const color of theme.palette) assert.equal(color.length, 3);
    for (const key of ['nebulaA', 'nebulaB', 'auroraA', 'auroraB', 'skyTop', 'skyBottom', 'haze', 'snow', 'star']) {
      assert.equal(theme[key]?.length, 3, `${id}.${key}`);
    }
  }
});

test('mixTheme 在 0 与 1 时分别等于起点与终点', () => {
  const a = THEMES[THEME_ORDER[0]];
  const b = THEMES[THEME_ORDER[1]];
  assert.deepEqual(mixTheme(a, b, 0).palette, a.palette);
  assert.deepEqual(mixTheme(a, b, 1).palette, b.palette);
  const mid = mixTheme(a, b, 0.5);
  for (let i = 0; i < 5; i++) {
    for (let c = 0; c < 3; c++) {
      assert.ok(mid.palette[i][c] >= Math.min(a.palette[i][c], b.palette[i][c]) - 1e-6);
      assert.ok(mid.palette[i][c] <= Math.max(a.palette[i][c], b.palette[i][c]) + 1e-6);
    }
  }
});

test('pickInitialQuality 按设备能力选择档位', () => {
  assert.equal(pickInitialQuality({ mobile: true, cores: 16 }), 'low');
  assert.equal(pickInitialQuality({ mobile: false, cores: 16, saveData: true }), 'low');
  assert.equal(pickInitialQuality({ mobile: false, cores: 8 }), 'high');
  assert.equal(pickInitialQuality({ mobile: false, cores: 4 }), 'medium');
  assert.equal(pickInitialQuality({ mobile: false, cores: 2 }), 'low');
  for (const id of ['low', 'medium', 'high']) assert.ok(QUALITY_PRESETS[id]);
});

test('mulberry32 确定性且输出在 [0,1)', () => {
  const a = mulberry32(123);
  const b = mulberry32(123);
  for (let i = 0; i < 100; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test('粒子布局数量、范围和确定性正确', () => {
  const opts = { height: 10, radius: 3.2, baseY: 0.6, turns: 5, seed: 42 };
  const a = generateTreeLayout(2000, opts);
  const b = generateTreeLayout(2000, opts);
  assert.equal(a.tree.length, 6000);
  assert.deepEqual(a.tree, b.tree);

  for (let i = 0; i < 2000; i++) {
    const y = a.tree[i * 3 + 1];
    assert.ok(y >= opts.baseY - 0.15 && y <= opts.baseY + opts.height + 0.15, `y=${y}`);
    const r = Math.hypot(a.tree[i * 3], a.tree[i * 3 + 2]);
    assert.ok(r <= opts.radius + 0.01, `r=${r}`);
    assert.ok(a.tint[i] >= 0 && a.tint[i] <= 4);
    assert.ok(a.size[i] > 0);
    assert.ok(a.delay[i] >= 0 && a.delay[i] <= 1);
  }
});
