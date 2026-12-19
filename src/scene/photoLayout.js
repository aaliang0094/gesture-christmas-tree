import { TREE } from '../config/constants.js';

const GOLDEN_ANGLE = 2.399963229728653;

/**
 * 树形态：照片沿螺旋环绕在树身外侧（黄金角分布，避免重叠）
 * @param {number} i 序号
 */
export function treeSlot(i) {
  const frac = ((i * 0.6180339887) % 1 + 1) % 1;
  const y = 2.3 + frac * 6.0;
  const angle = i * GOLDEN_ANGLE;
  const radius = 4.2 + 0.35 * Math.sin(i * 1.7);
  return { x: Math.cos(angle) * radius, y, z: Math.sin(angle) * radius };
}

/** 树在高度 y 处的锥面半径 */
export function treeRadiusAt(y) {
  const t = Math.min(1, Math.max(0, (y - TREE.baseY) / TREE.height));
  return TREE.radius * (1 - t);
}

/**
 * 星云形态：环绕星云中心的圆形照片画廊
 * @param {number} i 序号
 * @param {number} total 总数
 */
export function gallerySlot(i, total) {
  const n = Math.max(total, 1);
  const angle = (i / n) * Math.PI * 2 + 0.5;
  const radius = 7.3;
  const y = TREE.baseY + TREE.height * 0.5 + Math.sin(i * 2.1) * 0.7;
  return { x: Math.cos(angle) * radius, y, z: Math.sin(angle) * radius };
}
