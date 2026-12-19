/**
 * 粒子文字采样的纯函数（不依赖 DOM，可单测）
 */

/**
 * 从 alpha 蒙版中按网格采样文字点。
 * 若点数超过 maxPoints，会逐步增大采样步长直到满足上限。
 *
 * @param {Uint8Array|Uint8ClampedArray} mask 长度 width*height 的灰度/alpha 蒙版
 * @param {number} width
 * @param {number} height
 * @param {{ step?:number, threshold?:number, maxPoints?:number }} opts
 * @returns {{ points: Float32Array, count: number, width: number, height: number, cx: number, cy: number }}
 */
export function sampleMask(mask, width, height, { step = 3, threshold = 140, maxPoints = 3200 } = {}) {
  let s = Math.max(1, step);
  for (;; s++) {
    const coords = [];
    for (let y = 0; y < height; y += s) {
      const row = y * width;
      for (let x = 0; x < width; x += s) {
        if (mask[row + x] >= threshold) coords.push(x, y);
      }
    }
    const count = coords.length / 2;
    if (count <= maxPoints || s >= 12) {
      const points = new Float32Array(coords);
      if (count === 0) {
        return { points, count: 0, width: 0, height: 0, cx: 0, cy: 0 };
      }
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < count; i++) {
        const x = points[i * 2];
        const y = points[i * 2 + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      return {
        points,
        count,
        width: maxX - minX,
        height: maxY - minY,
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
      };
    }
  }
}
