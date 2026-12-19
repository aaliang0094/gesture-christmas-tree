import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize } from '../src/storage/photoStore.js';
import { treeSlot, treeRadiusAt, gallerySlot } from '../src/scene/photoLayout.js';
import { TREE } from '../src/config/constants.js';

test('fitSize 按最大边等比缩放且不放大', () => {
  assert.deepEqual(fitSize(4000, 3000, 1024), { width: 1024, height: 768 });
  assert.deepEqual(fitSize(3000, 4000, 1024), { width: 768, height: 1024 });
  assert.deepEqual(fitSize(500, 400, 1024), { width: 500, height: 400 });
  assert.deepEqual(fitSize(1, 1, 1024), { width: 1, height: 1 });
});

test('树形态照片槽位位于树外侧且在合理高度范围', () => {
  const baseY = TREE.baseY;
  const topY = TREE.baseY + TREE.height;
  for (let i = 0; i < 30; i++) {
    const s = treeSlot(i);
    const r = Math.hypot(s.x, s.z);
    assert.ok(s.y >= baseY && s.y <= topY, `y=${s.y}`);
    assert.ok(r > treeRadiusAt(s.y) + 1.2, `r=${r} 太靠近树`);
  }
});

test('星云画廊槽位均匀分布在圆环上', () => {
  const total = 8;
  const seen = new Set();
  for (let i = 0; i < total; i++) {
    const s = gallerySlot(i, total);
    const r = Math.hypot(s.x, s.z);
    assert.ok(Math.abs(r - 7.3) < 1e-6, `r=${r}`);
    seen.add(Math.round(s.x * 100) + ',' + Math.round(s.z * 100));
  }
  assert.equal(seen.size, total);
});
