import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VIDEO_MIME_CANDIDATES,
  pickVideoMime,
  extensionForMime,
  formatDuration,
  canRecordVideo,
} from '../src/media/shortVideo.js';

test('pickVideoMime 优先选择 MP4，其次 WebM', () => {
  assert.equal(pickVideoMime((m) => m === 'video/webm'), 'video/webm');
  assert.equal(pickVideoMime((m) => m.includes('webm')), 'video/webm;codecs=vp9,opus');
  assert.equal(pickVideoMime((m) => m.startsWith('video/mp4')), 'video/mp4;codecs=avc1.42E01E,mp4a.40.2');
  assert.equal(pickVideoMime((m) => m === 'video/mp4'), 'video/mp4');
  assert.equal(pickVideoMime(() => false), '');
  assert.ok(VIDEO_MIME_CANDIDATES.length >= 2);
});

test('extensionForMime 根据容器返回扩展名', () => {
  assert.equal(extensionForMime('video/mp4;codecs=avc1.42E01E'), 'mp4');
  assert.equal(extensionForMime('video/webm;codecs=vp9,opus'), 'webm');
  assert.equal(extensionForMime(''), 'webm');
});

test('formatDuration 输出 mm:ss', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(9.9), '00:09');
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(600), '10:00');
  assert.equal(formatDuration(-3), '00:00');
  assert.equal(formatDuration(NaN), '00:00');
});

test('canRecordVideo 在无浏览器录屏 API 的 Node 环境中返回 false', () => {
  assert.equal(canRecordVideo(), false);
});
