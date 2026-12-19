/**
 * 照片 → 粒子烟花采样（纯函数部分可单测）
 */

/**
 * 从 RGBA 像素数据采样成粒子烟花所需的点阵与颜色。
 * - 跳过过暗像素，让主体轮廓更清晰（全暗图返回 count=0，由调用方兜底）
 * - 坐标归一化：最长边映射到 [-1, 1]，保持宽高比
 * - 颜色从 sRGB 近似转换到线性空间并提亮，配合加色混合与泛光
 *
 * @param {Uint8ClampedArray|Uint8Array|number[]} rgba
 * @param {number} width
 * @param {number} height
 * @param {{ cols?:number, maxPoints?:number, darkThreshold?:number }} opts
 */
export function samplePixels(rgba, width, height, { cols = 40, maxPoints = 1500, darkThreshold = 0.1 } = {}) {
  const maxDim = Math.max(width, height, 1);
  const halfW = width / maxDim;
  const halfH = height / maxDim;
  const step = Math.max(1, Math.ceil(width / cols));

  const coords = [];
  const raw = [];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx] / 255;
      const g = rgba[idx + 1] / 255;
      const b = rgba[idx + 2] / 255;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum < darkThreshold) continue;
      coords.push(x, y);
      raw.push(r, g, b);
    }
  }

  const total = coords.length / 2;
  if (total === 0) {
    return { points: new Float32Array(0), colors: new Float32Array(0), count: 0, halfW, halfH };
  }

  const stride = Math.max(1, Math.ceil(total / maxPoints));
  const count = Math.ceil(total / stride);
  const points = new Float32Array(count * 2);
  const colors = new Float32Array(count * 3);
  for (let k = 0, src = 0; k < count; k++, src += stride) {
    const px = coords[src * 2];
    const py = coords[src * 2 + 1];
    points[k * 2] = ((px + 0.5) / width * 2 - 1) * halfW;
    points[k * 2 + 1] = (1 - (py + 0.5) / height * 2) * halfH;
    for (let c = 0; c < 3; c++) {
      const v = raw[src * 3 + c];
      colors[k * 3 + c] = Math.max(0.08, Math.pow(v, 2.2) * 1.9);
    }
  }
  return { points, colors, count, halfW, halfH };
}

/** 在浏览器中把照片 dataUrl 画到小画布并采样（需要 DOM） */
export function samplePhotoDataUrl(dataUrl, { maxSide = 48, cols = 40 } = {}) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = maxSide / Math.max(img.width, img.height, 1);
      const w = Math.max(2, Math.round(img.width * scale));
      const h = Math.max(2, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const g = canvas.getContext('2d');
      if (!g) {
        resolve(null);
        return;
      }
      g.drawImage(img, 0, 0, w, h);
      const data = g.getImageData(0, 0, w, h).data;
      resolve(samplePixels(data, w, h, { cols }));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}
