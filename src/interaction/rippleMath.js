import { TREE } from '../config/constants.js';

/** 波纹参数（着色器与地面光环共用） */
export const RIPPLE = {
  max: 4,
  speed: 9, // 波前扩散速度（单位/秒）
  life: 2.4, // 单次波纹持续时间（秒）
  ringRadius: 22, // 地面光环平面半边长
};

/**
 * 根据点击射线计算波纹起点（纯函数，可单测）
 * 1) 优先与包围圣诞树的竖直圆柱求交，点在树上时从树上开始扩散
 * 2) 否则与地面 y=0 求交
 * 3) 射线指向天空时，兜底取射线前方 14 单位处的地面投影
 *
 * @param {{x:number,y:number,z:number}} origin 射线起点
 * @param {{x:number,y:number,z:number}} dir 单位方向向量
 * @param {{baseY:number,height:number,radius:number}} tree
 */
export function pickRippleOrigin(origin, dir, tree = TREE) {
  const radius = tree.radius + 0.5;
  const yMin = tree.baseY - 0.3;
  const yMax = tree.baseY + tree.height + 0.8;

  const a = dir.x * dir.x + dir.z * dir.z;
  if (a > 1e-8) {
    const b = 2 * (origin.x * dir.x + origin.z * dir.z);
    const c = origin.x * origin.x + origin.z * origin.z - radius * radius;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
        if (t <= 0.01) continue;
        const y = origin.y + dir.y * t;
        if (y >= yMin && y <= yMax) {
          return { x: origin.x + dir.x * t, y, z: origin.z + dir.z * t };
        }
      }
    }
  }

  if (dir.y < -1e-5) {
    const t = -origin.y / dir.y;
    if (t > 0) {
      let x = origin.x + dir.x * t;
      let z = origin.z + dir.z * t;
      const r = Math.hypot(x, z);
      const maxR = 44;
      if (r > maxR) {
        x *= maxR / r;
        z *= maxR / r;
      }
      return { x, y: 0, z };
    }
  }

  return { x: origin.x + dir.x * 14, y: 0, z: origin.z + dir.z * 14 };
}
