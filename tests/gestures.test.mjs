import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFeatures, GestureStateMachine, describeGesture } from '../src/interaction/gestures.js';

/**
 * 构造 21 个合成关键点
 * @param {{ fingers?: boolean[], pinch?: boolean }} opts
 *   fingers: [食指, 中指, 无名指, 小指] 是否伸直
 */
function makeLandmarks({ fingers = [false, false, false, false], pinch = false, thumbOut = false } = {}) {
  const lm = new Array(21).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[0] = { x: 0.5, y: 0.85, z: 0 }; // 手腕
  lm[9] = { x: 0.5, y: 0.6, z: 0 }; // 中指根 → palm = 0.25

  const cols = [0.4, 0.5, 0.6, 0.7]; // 食、中、无名、小指 x
  const joints = [
    [5, 6, 8],
    [9, 10, 12],
    [13, 14, 16],
    [17, 18, 20],
  ];
  joints.forEach(([mcp, pip, tip], i) => {
    lm[mcp] = { x: cols[i], y: 0.62, z: 0 };
    lm[pip] = { x: cols[i], y: 0.52, z: 0 };
    lm[tip] = { x: cols[i], y: fingers[i] ? 0.42 : 0.58, z: 0 };
  });

  if (pinch) {
    // 拇指尖贴近食指尖
    lm[4] = { x: 0.42, y: 0.43, z: 0 };
  } else if (thumbOut) {
    lm[4] = { x: 0.22, y: 0.64, z: 0 };
  } else {
    // 拇指收拢在掌心旁
    lm[4] = { x: 0.53, y: 0.66, z: 0 };
  }
  return lm;
}

test('握拳、张掌、捏合、三指、两指特征识别正确', () => {
  const fist = computeFeatures(makeLandmarks({ fingers: [false, false, false, false] }));
  assert.equal(fist.valid, true);
  assert.equal(fist.fist, true);
  assert.equal(fist.open, false);
  assert.equal(fist.pinch, false);

  const open = computeFeatures(makeLandmarks({ fingers: [true, true, true, true], thumbOut: true }));
  assert.equal(open.open, true);
  assert.equal(open.fist, false);
  assert.equal(open.extendedCount, 4);

  const pinch = computeFeatures(makeLandmarks({ fingers: [true, false, false, false], pinch: true }));
  assert.equal(pinch.pinch, true);
  assert.equal(pinch.fist, false);

  const three = computeFeatures(makeLandmarks({ fingers: [true, true, true, false] }));
  assert.equal(three.three, true);
  assert.equal(three.two, false);

  const two = computeFeatures(makeLandmarks({ fingers: [true, true, false, false] }));
  assert.equal(two.two, true);
  assert.equal(two.three, false);
  assert.equal(two.thumbOut, false);

  // 拇指张开的「拇指+食指+中指」也识别为三指，不算两指
  const threeThumb = computeFeatures(makeLandmarks({ fingers: [true, true, false, false], thumbOut: true }));
  assert.equal(threeThumb.three, true);
  assert.equal(threeThumb.two, false);
  assert.equal(threeThumb.thumbOut, true);
});

test('无效关键点返回 invalid', () => {
  assert.equal(computeFeatures(null).valid, false);
  assert.equal(computeFeatures([]).valid, false);
  const degenerate = new Array(21).fill({ x: 0.5, y: 0.5 });
  assert.equal(computeFeatures(degenerate).valid, false);
});

test('状态机：张掌保持 180ms 触发 SCATTER，握拳触发 TREE，防抖生效', () => {
  const sm = new GestureStateMachine();
  const open = computeFeatures(makeLandmarks({ fingers: [true, true, true, true] }));
  const fist = computeFeatures(makeLandmarks({ fingers: [false, false, false, false] }));

  assert.deepEqual(sm.update(open, 0).events, []);
  assert.deepEqual(sm.update(open, 100).events, []); // 不足 180ms
  const r = sm.update(open, 200);
  assert.deepEqual(r.events, [{ type: 'mode', mode: 'SCATTER' }]);
  // 持续张掌不重复触发
  assert.deepEqual(sm.update(open, 400).events, []);

  assert.deepEqual(sm.update(fist, 500).events, []);
  assert.deepEqual(sm.update(fist, 700).events, [{ type: 'mode', mode: 'TREE' }]);
});

test('状态机：捏合开始与松开事件带 120ms 防抖', () => {
  const sm = new GestureStateMachine();
  const pinch = computeFeatures(makeLandmarks({ fingers: [true, false, false, false], pinch: true }));
  const none = computeFeatures(makeLandmarks({ fingers: [true, true, false, false] }));

  assert.deepEqual(sm.update(pinch, 0).events, []);
  assert.deepEqual(sm.update(pinch, 130).events, [{ type: 'pinch:start' }]);
  assert.deepEqual(sm.update(none, 200).events, []);
  assert.deepEqual(sm.update(none, 330).events, [{ type: 'pinch:end' }]);
});

test('状态机：三指 → 两指 序列触发烟花，超时失效', () => {
  const sm = new GestureStateMachine();
  const three = computeFeatures(makeLandmarks({ fingers: [true, true, true, false] }));
  const two = computeFeatures(makeLandmarks({ fingers: [true, true, false, false] }));
  const none = computeFeatures(makeLandmarks({ fingers: [false, false, false, false] }));

  const e1 = sm.update(three, 0).events;
  assert.deepEqual(e1, []);
  assert.deepEqual(sm.update(three, 150).events, [{ type: 'seq:three' }]);
  assert.deepEqual(sm.update(two, 200).events, []);
  assert.deepEqual(sm.update(two, 350).events, [{ type: 'fireworks' }]);

  // 超时后两指不再触发
  const sm2 = new GestureStateMachine();
  sm2.update(three, 0);
  sm2.update(three, 150);
  sm2.update(two, 300);
  assert.deepEqual(sm2.update(two, 2500).events, []);
});

test('状态机：手丢失超过 300ms 会松开捏合并复位指针', () => {
  const sm = new GestureStateMachine();
  const pinch = computeFeatures(makeLandmarks({ fingers: [true, false, false, false], pinch: true }));
  sm.update(pinch, 0);
  assert.deepEqual(sm.update(pinch, 130).events, [{ type: 'pinch:start' }]);
  const lost = sm.update({ valid: false }, 400); // 距上次有效 270ms，未到 300
  assert.deepEqual(lost.events, []);
  assert.equal(lost.pointer, null);
  const lost2 = sm.update({ valid: false }, 600);
  assert.deepEqual(lost2.events, [{ type: 'pinch:end' }]);
});

test('describeGesture 根据是否已识别三指给出不同提示', () => {
  assert.equal(describeGesture(null), '未检测到手掌');
  assert.match(describeGesture(computeFeatures(makeLandmarks({ fingers: [false, false, false, false] }))), /握拳/);
  assert.match(describeGesture(computeFeatures(makeLandmarks({ fingers: [true, true, true, true], thumbOut: true }))), /张掌/);
  assert.match(describeGesture(computeFeatures(makeLandmarks({ fingers: [true, false, false, false], pinch: true }))), /捏合/);

  const two = computeFeatures(makeLandmarks({ fingers: [true, true, false, false] }));
  assert.match(describeGesture(two, { seqStage: 0 }), /先比三指/);
  assert.match(describeGesture(two, { seqStage: 1 }), /发射烟花/);
  assert.match(describeGesture(null, { seqStage: 1 }), /已就绪/);
});

test('状态机：拇指张开的三指 → 收起拇指变两指 也能触发烟花', () => {
  const sm = new GestureStateMachine();
  const threeThumb = computeFeatures(makeLandmarks({ fingers: [true, true, false, false], thumbOut: true }));
  const two = computeFeatures(makeLandmarks({ fingers: [true, true, false, false] }));
  sm.update(threeThumb, 0);
  assert.deepEqual(sm.update(threeThumb, 140).events, [{ type: 'seq:three' }]);
  // 仍保持三指姿势时不会误触发
  assert.deepEqual(sm.update(threeThumb, 400).events, []);
  sm.update(two, 450);
  assert.deepEqual(sm.update(two, 600).events, [{ type: 'fireworks' }]);
});
