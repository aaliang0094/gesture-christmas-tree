/** 圣诞树几何常量 */
export const TREE = {
  height: 10,
  radius: 3.2,
  baseY: 0.6,
  turns: 6,
};

/** 画质档位（粒子数为桌面端数量，移动端按 mobileScale 缩放） */
export const QUALITY_PRESETS = {
  low: {
    id: 'low',
    label: '流畅',
    treeParticles: 6000,
    snowCount: 350,
    starCount: 600,
    dustCount: 3200,
    bokehCount: 12,
    mobileScale: 0.65,
    maxDpr: 1.0,
    bloomScale: 1.0,
  },
  medium: {
    id: 'medium',
    label: '标准',
    treeParticles: 14000,
    snowCount: 700,
    starCount: 1000,
    dustCount: 6800,
    bokehCount: 20,
    mobileScale: 0.55,
    maxDpr: 1.25,
    bloomScale: 1.0,
  },
  high: {
    id: 'high',
    label: '精细',
    treeParticles: 28000,
    snowCount: 1100,
    starCount: 1400,
    dustCount: 10000,
    bokehCount: 28,
    mobileScale: 0.5,
    maxDpr: 1.5,
    bloomScale: 1.0,
  },
};

/**
 * 根据设备能力选择初始画质档位（纯函数，可单测）
 * @param {{ mobile: boolean, cores: number, saveData?: boolean }} info
 */
export function pickInitialQuality({ mobile, cores, saveData = false }) {
  if (saveData || mobile) return 'low';
  if (cores >= 8) return 'high';
  if (cores >= 4) return 'medium';
  return 'low';
}
