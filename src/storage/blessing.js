export const BLESSING_KEY = 'gesture-tree-blessing';

export const DEFAULT_BLESSING = Object.freeze({
  greeting: 'Merry Christmas',
  message: '圣诞快乐 · 平安喜乐',
  from: '',
});

export const BLESSING_LIMITS = Object.freeze({
  greeting: 24,
  message: 24,
  from: 16,
});

const clean = (value, max) =>
  String(typeof value === 'string' ? value : '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/** 规范化祝福内容（去空白、限长、空标题/祝福语回退默认值） */
export function sanitizeBlessing(input = {}) {
  return {
    greeting: clean(input.greeting, BLESSING_LIMITS.greeting) || DEFAULT_BLESSING.greeting,
    message: clean(input.message, BLESSING_LIMITS.message) || DEFAULT_BLESSING.message,
    from: clean(input.from, BLESSING_LIMITS.from),
  };
}

export function loadBlessing(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(BLESSING_KEY);
    if (!raw) return { ...DEFAULT_BLESSING };
    return sanitizeBlessing(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_BLESSING };
  }
}

export function saveBlessing(blessing, storage = globalThis.localStorage) {
  const next = sanitizeBlessing(blessing);
  try {
    storage?.setItem(BLESSING_KEY, JSON.stringify(next));
  } catch {
    /* 隐私模式等场景下忽略存储失败 */
  }
  return next;
}
