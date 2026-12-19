/**
 * 主题配色
 * 颜色均为线性空间 RGB（可大于 1 以触发泛光）。
 * palette 顺序：0 亮叶、1 深叶、2 暖金灯、3 红饰、4 星芒
 */
export const THEMES = {
  emeraldGold: {
    id: 'emeraldGold',
    name: '松绿鎏金',
    swatch: 'linear-gradient(135deg, #f6d78a 0%, #1f8a5b 100%)',
    accent: '#f6d78a',
    accentSoft: 'rgba(246, 215, 138, 0.22)',
    palette: [
      [0.16, 0.95, 0.42],
      [0.07, 0.55, 0.28],
      [1.25, 0.9, 0.4],
      [1.15, 0.2, 0.13],
      [1.7, 1.45, 0.85],
    ],
    star: [3.0, 2.2, 0.95],
    skyTop: [0.003, 0.006, 0.014],
    skyBottom: [0.01, 0.026, 0.02],
    haze: [0.12, 0.09, 0.035],
    nebulaA: [0.03, 0.12, 0.09],
    nebulaB: [0.14, 0.09, 0.03],
    auroraA: [0.04, 0.26, 0.17],
    auroraB: [0.16, 0.12, 0.03],
    snow: [0.35, 0.42, 0.48],
    textColor: '#f6ecd2',
    textShadow: '0 1px 2px #000, 0 0 14px rgba(246, 215, 138, 0.55)',
  },
  roseNebula: {
    id: 'roseNebula',
    name: '玫瑰星云',
    swatch: 'linear-gradient(135deg, #fbd3e4 0%, #c2457e 100%)',
    accent: '#f9c1d9',
    accentSoft: 'rgba(249, 193, 217, 0.22)',
    palette: [
      [0.95, 0.4, 0.62],
      [0.52, 0.17, 0.36],
      [1.45, 1.05, 0.62],
      [1.35, 0.28, 0.4],
      [1.95, 1.55, 1.15],
    ],
    star: [3.2, 2.3, 1.5],
    skyTop: [0.008, 0.003, 0.012],
    skyBottom: [0.03, 0.01, 0.024],
    haze: [0.16, 0.07, 0.11],
    nebulaA: [0.14, 0.04, 0.1],
    nebulaB: [0.08, 0.05, 0.15],
    auroraA: [0.24, 0.07, 0.17],
    auroraB: [0.1, 0.07, 0.26],
    snow: [0.42, 0.36, 0.4],
    textColor: '#fbe6ef',
    textShadow: '0 1px 2px #000, 0 0 14px rgba(249, 193, 217, 0.6)',
  },
  auroraIce: {
    id: 'auroraIce',
    name: '极光冰蓝',
    swatch: 'linear-gradient(135deg, #a8f5ff 0%, #3f6fd8 100%)',
    accent: '#a8ecff',
    accentSoft: 'rgba(168, 236, 255, 0.22)',
    palette: [
      [0.18, 0.7, 0.95],
      [0.07, 0.34, 0.62],
      [1.25, 1.45, 1.65],
      [0.45, 0.28, 1.15],
      [1.8, 2.05, 2.3],
    ],
    star: [2.8, 3.1, 3.4],
    skyTop: [0.002, 0.005, 0.013],
    skyBottom: [0.007, 0.02, 0.04],
    haze: [0.07, 0.12, 0.18],
    nebulaA: [0.03, 0.08, 0.16],
    nebulaB: [0.07, 0.03, 0.15],
    auroraA: [0.03, 0.2, 0.24],
    auroraB: [0.08, 0.07, 0.3],
    snow: [0.4, 0.46, 0.5],
    textColor: '#e2f5ff',
    textShadow: '0 1px 2px #000, 0 0 14px rgba(168, 236, 255, 0.6)',
  },
};

export const THEME_ORDER = ['emeraldGold', 'roseNebula', 'auroraIce'];

const mixNum = (a, b, t) => a + (b - a) * t;
const mixArr = (a, b, t) => a.map((v, i) => mixNum(v, b[i], t));

/**
 * 插值两套主题（纯函数，可单测）
 * @param {object} a 起始主题
 * @param {object} b 目标主题
 * @param {number} t 0..1
 */
export function mixTheme(a, b, t) {
  const k = Math.min(1, Math.max(0, t));
  if (k <= 0) return { ...a, palette: a.palette.map((c) => [...c]) };
  if (k >= 1) return { ...b, palette: b.palette.map((c) => [...c]) };
  const pick = k < 0.5 ? a : b;
  return {
    palette: a.palette.map((c, i) => mixArr(c, b.palette[i], k)),
    star: mixArr(a.star, b.star, k),
    skyTop: mixArr(a.skyTop, b.skyTop, k),
    skyBottom: mixArr(a.skyBottom, b.skyBottom, k),
    haze: mixArr(a.haze, b.haze, k),
    nebulaA: mixArr(a.nebulaA, b.nebulaA, k),
    nebulaB: mixArr(a.nebulaB, b.nebulaB, k),
    auroraA: mixArr(a.auroraA, b.auroraA, k),
    auroraB: mixArr(a.auroraB, b.auroraB, k),
    snow: mixArr(a.snow, b.snow, k),
    accent: pick.accent,
    accentSoft: pick.accentSoft,
    textColor: pick.textColor,
    textShadow: pick.textShadow,
  };
}
