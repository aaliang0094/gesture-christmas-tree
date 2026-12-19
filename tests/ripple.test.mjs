import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickRippleOrigin, RIPPLE } from '../src/interaction/rippleMath.js';

const norm = (x, y, z) => {
  const l = Math.hypot(x, y, z);
  return { x: x / l, y: y / l, z: z / l };
};

test('波纹参数合理', () => {
  assert.equal(RIPPLE.max, 4);
  assert.ok(RIPPLE.speed > 0 && RIPPLE.life > 0);
  assert.ok(RIPPLE.ringRadius >= RIPPLE.speed * RIPPLE.life * 0.9);
});

test('点击树体时，波纹起点落在树的包围圆柱上', () => {
  const origin = { x: 0, y: 7, z: 18 };
  const dir = norm(0, -2, -18);
  const p = pickRippleOrigin(origin, dir);
  const r = Math.hypot(p.x, p.z);
  assert.ok(Math.abs(r - 3.7) < 1e-6, `r=${r}`);
  assert.ok(p.y > 0.3 && p.y < 11.4, `y=${p.y}`);
  assert.ok(p.z > 0);
});

test('点击树外地面时，波纹起点落在地面 y=0', () => {
  const p = pickRippleOrigin({ x: 0, y: 10, z: 20 }, { x: 0, y: -1, z: 0 });
  assert.ok(Math.abs(p.y) < 1e-9);
  assert.ok(Math.abs(p.x) < 1e-9);
  assert.ok(Math.abs(p.z - 20) < 1e-9);
});

test('地面交点超出范围时被限制在半径 44 内', () => {
  const p = pickRippleOrigin({ x: 0, y: 10, z: 60 }, { x: 0, y: -1, z: 0 });
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - 44) < 1e-6);
});

test('点击天空时兜底到射线前方 14 单位的地面投影', () => {
  const dir = norm(0, 0.5, -0.866);
  const p = pickRippleOrigin({ x: 0, y: 7, z: 18 }, dir);
  assert.equal(p.y, 0);
  assert.ok(Math.abs(p.x - 0) < 1e-6);
  assert.ok(Math.abs(p.z - (18 + dir.z * 14)) < 1e-6);
});
