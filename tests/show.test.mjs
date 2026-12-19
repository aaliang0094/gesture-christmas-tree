import { test } from 'node:test';
import assert from 'node:assert/strict';
import { samplePixels } from '../src/scene/sampleImage.js';

/** 生成纯色 RGBA 图片数据 */
function solid(w, h, r, g, b, a = 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = a;
  }
  return data;
}

test('samplePixels 采样亮色区域并跳过暗像素', () => {
  const W = 8, H = 8;
  const rgba = solid(W, H, 0, 0, 0);
  // 左半边填充亮红色
  for (let y = 0; y < H; y++) for (let x = 0; x < 4; x++) {
    const i = (y * W + x) * 4;
    rgba[i] = 255; rgba[i + 1] = 40; rgba[i + 2] = 30; rgba[i + 3] = 255;
  }
  const s = samplePixels(rgba, W, H, { cols: 8, darkThreshold: 0.1 });
  assert.ok(s.count > 0);
  assert.equal(s.halfW, 1);
  assert.equal(s.halfH, 1);
  for (let i = 0; i < s.count; i++) {
    assert.ok(s.points[i * 2] < 0, `应只采样左半边 x=${s.points[i * 2]}`);
    assert.ok(Math.abs(s.points[i * 2]) <= 1);
    assert.ok(Math.abs(s.points[i * 2 + 1]) <= 1);
    assert.ok(s.colors[i * 3] > s.colors[i * 3 + 1], '红色通道应最亮');
  }
});

test('samplePixels 全暗图返回 0 个点', () => {
  const s = samplePixels(solid(6, 6, 4, 4, 4), 6, 6);
  assert.equal(s.count, 0);
});

test('samplePixels 保持宽高比并受 maxPoints 限制', () => {
  const s = samplePixels(solid(40, 20, 255, 255, 255), 40, 20, { cols: 40, maxPoints: 20 });
  assert.ok(s.count <= 20 && s.count > 0);
  assert.equal(s.halfW, 1);
  assert.equal(s.halfH, 0.5);
  for (let i = 0; i < s.count; i++) {
    assert.ok(Math.abs(s.points[i * 2 + 1]) <= 0.5001);
  }
});

test('samplePixels 颜色转换到线性空间并提亮', () => {
  const white = samplePixels(solid(4, 4, 255, 255, 255), 4, 4);
  assert.ok(white.count > 0);
  assert.ok(Math.abs(white.colors[0] - 1.9) < 0.01);
  const dark = samplePixels(solid(4, 4, 120, 120, 120), 4, 4);
  assert.ok(dark.count > 0);
  assert.ok(dark.colors[0] > 0.2 && dark.colors[0] < 1.0);
});
