/**
 * 手势识别纯逻辑（不依赖 DOM / MediaPipe，可在 Node 中单测）
 * 21 个手部关键点 → 特征 → 带防抖的状态机事件
 */

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const INVALID = Object.freeze({
  valid: false,
  fist: false,
  open: false,
  pinch: false,
  three: false,
  two: false,
  extendedCount: 0,
  center: null,
});

/** 食指、中指、无名指、小指（MCP、PIP、TIP 索引） */
const FINGER_JOINTS = [
  [5, 6, 8],
  [9, 10, 12],
  [13, 14, 16],
  [17, 18, 20],
];

/**
 * 从 21 个关键点提取手势特征。
 * 所有判定以手腕到中指根（0→9）的距离作为尺度基准，消除手离摄像头远近的影响。
 */
export function computeFeatures(landmarks) {
  if (!landmarks || landmarks.length < 21) return INVALID;
  const wrist = landmarks[0];
  const palm = dist(wrist, landmarks[9]);
  if (!(palm > 1e-5)) return INVALID;

  const fingers = FINGER_JOINTS.map(
    ([, pip, tip]) => dist(wrist, landmarks[tip]) > dist(wrist, landmarks[pip]) * 1.12
  );
  const extendedCount = fingers.filter(Boolean).length;

  const pinchRatio = dist(landmarks[4], landmarks[8]) / palm;
  // 捏合时食指不能是完全蜷曲的（排除握拳时拇指贴近食指的误判）
  const indexLoose = dist(wrist, landmarks[8]) > dist(wrist, landmarks[6]) * 1.05;
  const pinch = pinchRatio < 0.32 && indexLoose;

  // 拇指是否张开（拇指尖离小指根足够远）
  const thumbOut = dist(landmarks[4], landmarks[17]) / palm > 1.38;

  const IF = fingers[0];
  const MF = fingers[1];
  const RF = fingers[2];
  const PF = fingers[3];

  const fist = extendedCount === 0 && !pinch;
  const open = extendedCount >= 4 && !pinch;
  // 三指支持两种常见比法：食指+中指+无名指，或拇指+食指+中指（拇指张开）
  const threeClassic = IF && MF && RF && !PF && !pinch;
  const threeThumb = IF && MF && !RF && !PF && !pinch && thumbOut;
  const three = threeClassic || threeThumb;
  // 两指：食指+中指伸直，无名指/小指蜷曲，且拇指没有张开
  const two = IF && MF && !RF && !PF && !pinch && !thumbOut;

  const centerRaw = landmarks[9];
  return {
    valid: true,
    palm,
    fingers,
    extendedCount,
    pinchRatio,
    thumbOut,
    pinch,
    fist,
    open,
    three,
    two,
    // 镜像映射为屏幕 NDC：手向右移 → x 增大，手向上移 → y 增大
    center: {
      x: (0.5 - centerRaw.x) * 2,
      y: (0.5 - centerRaw.y) * 2,
    },
  };
}

export const GESTURE_DEFAULTS = {
  modeHoldMs: 180,
  pinchHoldMs: 120,
  seqHoldMs: 120,
  seqWindowMs: 2200,
  lostResetMs: 300,
  smooth: 0.35,
};

/**
 * 手势状态机：防抖 + 事件输出
 * 事件：{type:'mode', mode:'TREE'|'SCATTER'} / 'pinch:start' / 'pinch:end' / 'seq:three' / 'fireworks'
 */
export class GestureStateMachine {
  constructor(options = {}) {
    this.opts = { ...GESTURE_DEFAULTS, ...options };
    this.mode = 'tree';
    this.pendingMode = null;
    this.modeSince = 0;
    this.pendingPinch = false;
    this.pinchSince = 0;
    this.isPinching = false;
    this.seqStage = 0;
    this.threeSince = null;
    this.seqSince = 0;
    this.twoSince = null;
    this.lastValidAt = -Infinity;
    this.smoothX = null;
    this.smoothY = null;
  }

  setMode(mode) {
    this.mode = mode;
  }

  update(features, now) {
    const events = [];
    const o = this.opts;

    if (!features || !features.valid) {
      if (now - this.lastValidAt > o.lostResetMs) {
        this.pendingMode = null;
        this.pendingPinch = false;
        this.threeSince = null;
        this.twoSince = null;
        if (this.seqStage === 1 && now - this.seqSince > o.seqWindowMs) this.seqStage = 0;
        this.smoothX = null;
        this.smoothY = null;
        if (this.isPinching) {
          this.isPinching = false;
          events.push({ type: 'pinch:end' });
        }
      }
      return { events, pointer: null };
    }
    this.lastValidAt = now;

    // 形态切换：握拳 → 聚成树；张掌 → 散开
    const candidate = features.fist ? 'TREE' : features.open ? 'SCATTER' : null;
    if (candidate !== this.pendingMode) {
      this.pendingMode = candidate;
      this.modeSince = now;
    }
    if (candidate && candidate !== this.mode && now - this.modeSince >= o.modeHoldMs) {
      this.mode = candidate;
      this.pendingMode = null;
      events.push({ type: 'mode', mode: candidate });
    }

    // 捏合：开始抓取 / 松开
    const pinchCand = Boolean(features.pinch);
    if (pinchCand !== this.pendingPinch) {
      this.pendingPinch = pinchCand;
      this.pinchSince = now;
    }
    if (this.pendingPinch && !this.isPinching && now - this.pinchSince >= o.pinchHoldMs) {
      this.isPinching = true;
      events.push({ type: 'pinch:start' });
    } else if (!this.pendingPinch && this.isPinching && now - this.pinchSince >= o.pinchHoldMs) {
      this.isPinching = false;
      events.push({ type: 'pinch:end' });
    }

    // 烟花序列：三指保持 → 两指保持（2.2 秒内）
    if (this.seqStage === 1 && now - this.seqSince > o.seqWindowMs) this.seqStage = 0;
    if (features.three) {
      if (this.threeSince === null) this.threeSince = now;
      if (this.seqStage === 0 && now - this.threeSince >= o.seqHoldMs) {
        this.seqStage = 1;
        this.seqSince = now;
        events.push({ type: 'seq:three' });
      }
    } else {
      this.threeSince = null;
    }
    if (this.seqStage === 1 && features.two) {
      if (this.twoSince === null) this.twoSince = now;
      if (now - this.twoSince >= o.seqHoldMs) {
        this.seqStage = 0;
        this.twoSince = null;
        events.push({ type: 'fireworks' });
      }
    } else {
      this.twoSince = null;
    }

    // 平滑指针坐标（供准星与视角控制使用）
    const k = o.smooth;
    if (this.smoothX === null) {
      this.smoothX = features.center.x;
      this.smoothY = features.center.y;
    } else {
      this.smoothX += (features.center.x - this.smoothX) * k;
      this.smoothY += (features.center.y - this.smoothY) * k;
    }
    const pointer = {
      x: clamp(this.smoothX, -1.3, 1.3),
      y: clamp(this.smoothY, -1.3, 1.3),
      pinch: this.isPinching,
      palm: features.palm,
    };

    return { events, pointer };
  }
}

/**
 * 把手势特征转成界面提示文字
 * @param {object} features
 * @param {{ seqStage?: number } | null} [machine] 手势状态机，用于区分「两指是否已就绪」
 */
export function describeGesture(features, machine) {
  const armed = Boolean(machine && machine.seqStage === 1);
  if (!features || !features.valid) {
    return armed ? '已就绪 · 比出两指开启烟花秀' : '未检测到手掌';
  }
  if (features.pinch) return '捏合';
  if (features.fist) return '握拳 · 聚成圣诞树';
  if (features.open) return '张掌 · 星云散开';
  if (features.three) return armed ? '三指已就绪 · 现在比两指' : '三指 · 保持一下';
  if (features.two) return armed ? '两指 · 开启烟花秀！' : '两指 · 需先比三指再比两指';
  return armed ? '已就绪 · 比出两指开启烟花秀' : '已识别手掌';
}
