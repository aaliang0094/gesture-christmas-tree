/**
 * 粒子圣诞树布局生成（纯函数，不依赖 three / DOM，可在 Node 中单测）
 */

/** 确定性伪随机数生成器 mulberry32 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;

/**
 * 生成粒子布局。
 * 树形态：锥形分布，60% 沿螺旋丝带排布，40% 在锥体内填充体积；
 * 散开形态：扁平球壳星云。
 *
 * @param {number} count 粒子总数
 * @param {{ height:number, radius:number, baseY:number, turns:number, seed?:number }} opts
 */
export function generateTreeLayout(count, opts) {
  const { height, radius, baseY, turns, seed = 20261225 } = opts;
  const rand = mulberry32(seed);

  const tree = new Float32Array(count * 3);
  const scatter = new Float32Array(count * 3);
  const tint = new Float32Array(count);
  const size = new Float32Array(count);
  const phase = new Float32Array(count);
  const delay = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const t = Math.pow(rand(), 0.85); // 0 底部 → 1 顶部，底部更密
    const y = baseY + t * height;
    const taper = 1 - t;

    // 颜色分组：亮叶 / 深叶 / 暖金灯 / 红饰 / 星芒；后三类是外层大颗粒
    const kind = rand();
    let k;
    let sz;
    let outer;
    if (kind < 0.55) {
      k = 0;
      sz = 0.7 + rand() * 0.55;
      outer = false;
    } else if (kind < 0.9) {
      k = 1;
      sz = 0.75 + rand() * 0.6;
      outer = false;
    } else if (kind < 0.95) {
      k = 2;
      sz = 1.8 + rand() * 1.2;
      outer = true;
    } else if (kind < 0.98) {
      k = 3;
      sz = 2.0 + rand() * 1.2;
      outer = true;
    } else if (kind < 0.995) {
      k = 4;
      sz = 1.8 + rand() * 0.8;
      outer = true;
    } else {
      k = 4;
      sz = 3.4 + rand() * 1.2;
      outer = true;
    }

    let r;
    let angle;
    if (outer) {
      // 大颗粒贴在锥面最外层：一半沿螺旋分布，一半均匀撒在表面
      r = radius * taper * (0.86 + 0.14 * rand());
      angle = rand() < 0.5 ? t * turns * TAU + (rand() - 0.5) * 0.8 : rand() * TAU;
    } else if (rand() < 0.55) {
      // 螺旋丝带：贴近锥面
      r = radius * taper * (0.72 + 0.2 * rand());
      angle = t * turns * TAU + (rand() - 0.5) * 0.45;
    } else {
      // 锥体内部填充
      r = radius * taper * Math.sqrt(rand()) * 0.92;
      angle = rand() * TAU;
    }
    const jitterY = (rand() - 0.5) * 0.22;

    tree[i * 3] = Math.cos(angle) * r;
    tree[i * 3 + 1] = y + jitterY;
    tree[i * 3 + 2] = Math.sin(angle) * r;

    // 星云散开位置：扁平球壳
    const u = rand() * 2 - 1;
    const phi = rand() * TAU;
    const s = Math.sqrt(1 - u * u);
    const shell = 5.5 + 5.5 * Math.pow(rand(), 0.7);
    scatter[i * 3] = Math.cos(phi) * s * shell;
    scatter[i * 3 + 1] = baseY + height * 0.5 + u * shell * 0.55;
    scatter[i * 3 + 2] = Math.sin(phi) * s * shell;

    tint[i] = k;
    size[i] = sz;
    phase[i] = rand();
    delay[i] = rand();
  }

  return { tree, scatter, tint, size, phase, delay };
}
