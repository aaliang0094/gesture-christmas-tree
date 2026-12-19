import { sampleMask } from './textLayout.js';

const FONT_STACK = `Georgia, 'Times New Roman', 'Songti SC', 'STSong', 'Noto Serif CJK SC', serif`;
const FONT_WEIGHT = 700;
const MAX_W = 920;

/**
 * 把祝福语 + 署名栅格化成烟花 finale 用的点阵采样（需要 DOM canvas）
 * 坐标约定与 samplePixels 一致：最长边映射到 [-1, 1]
 */
export function rasterizeBlessingSample(message, from = '') {
  const msg = String(message || '').trim();
  const sig = String(from || '').trim();
  const lines = [];
  const measure = document.createElement('canvas').getContext('2d');

  const fit = (text, start, min) => {
    let size = start;
    while (size > min) {
      measure.font = `${FONT_WEIGHT} ${size}px ${FONT_STACK}`;
      if (measure.measureText(text).width <= MAX_W) break;
      size -= 4;
    }
    return size;
  };

  const rasterLine = (text, fontSize, maxPoints) => {
    // step=2 起步：点数不足时由 sampleMask 自动加大步长，保证尽量密的笔画

    const pad = 24;
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d');
    const font = `${FONT_WEIGHT} ${fontSize}px ${FONT_STACK}`;
    g.font = font;
    canvas.width = Math.max(8, Math.ceil(g.measureText(text).width) + pad * 2);
    canvas.height = Math.max(8, Math.ceil(fontSize * 1.35) + pad * 2);
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText(text, canvas.width / 2, canvas.height / 2);
    const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const mask = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0, j = 3; i < mask.length; i++, j += 4) mask[i] = data[j];
    return sampleMask(mask, canvas.width, canvas.height, { step: 2, threshold: 130, maxPoints });
  };

  if (msg) {
    lines.push({ raster: rasterLine(msg, fit(msg, 128, 40), 3200), color: [1.75, 1.5, 0.88] });
  }
  if (sig) {
    const line = `—— ${sig}`;
    lines.push({ raster: rasterLine(line, fit(line, 78, 30), 1100), color: [1.6, 1.1, 0.5] });
  }
  if (lines.length === 0) {
    return { points: new Float32Array(0), colors: new Float32Array(0), count: 0, halfW: 1, halfH: 0.2 };
  }

  const gap = 30;
  const totalW = Math.max(...lines.map((l) => l.raster.width), 1);
  const totalH = lines.reduce((a, l) => a + l.raster.height, 0) + gap * (lines.length - 1);
  const maxDim = Math.max(totalW, totalH);
  const factor = 2 / maxDim;
  const halfW = totalW / maxDim;
  const halfH = totalH / maxDim;

  let count = 0;
  for (const l of lines) count += l.raster.count;
  const points = new Float32Array(count * 2);
  const colors = new Float32Array(count * 3);

  let cursor = 0;
  let top = totalH / 2;
  for (const { raster, color } of lines) {
    const centerY = top - raster.height / 2;
    top -= raster.height + gap;
    for (let i = 0; i < raster.count; i++) {
      points[cursor * 2] = (raster.points[i * 2] - raster.cx) * factor;
      points[cursor * 2 + 1] = (centerY - (raster.points[i * 2 + 1] - raster.cy)) * factor;
      colors[cursor * 3] = color[0];
      colors[cursor * 3 + 1] = color[1];
      colors[cursor * 3 + 2] = color[2];
      cursor++;
    }
  }

  return { points, colors, count, halfW, halfH };
}
