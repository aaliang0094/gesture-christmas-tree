/**
 * 竖屏短视频录制：用 canvas.captureStream + MediaRecorder 把 9:16 画面
 * （连同 Web Audio 的音乐/音效）录制成可下载的视频文件。
 */

/** 优先 MP4（H.264，微信/抖音/iOS 兼容好），不支持时回退 WebM */
export const VIDEO_MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

/**
 * 按浏览器支持情况挑一个可用的录制格式
 * @param {(mime: string) => boolean} isSupported
 */
export function pickVideoMime(isSupported) {
  return VIDEO_MIME_CANDIDATES.find((mime) => isSupported(mime)) || '';
}

export function extensionForMime(mime) {
  return String(mime).includes('mp4') ? 'mp4' : 'webm';
}

/** 秒数 → "mm:ss" */
export function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/** 当前环境是否支持画布视频录制 */
export function canRecordVideo() {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  );
}

/** 触发浏览器下载一个 Blob */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * 画布录制器：start() 开始录制，stop() 返回 Promise<{ blob, mimeType, extension }>
 */
export class ShortVideoRecorder {
  constructor(canvas, { audioStream = null, fps = 30, videoBitsPerSecond = 8_000_000 } = {}) {
    this.canvas = canvas;
    this.audioStream = audioStream;
    this.fps = fps;
    this.videoBitsPerSecond = videoBitsPerSecond;
    this.recorder = null;
    this.stream = null;
    this.chunks = [];
    this.mimeType = '';
  }

  start() {
    if (!canRecordVideo()) throw new Error('当前浏览器不支持视频录制');
    const mimeType = pickVideoMime((m) => MediaRecorder.isTypeSupported(m));
    if (!mimeType) throw new Error('当前浏览器没有可用的视频编码格式');
    this.mimeType = mimeType;

    const stream = this.canvas.captureStream(this.fps);
    if (this.audioStream) {
      for (const track of this.audioStream.getAudioTracks()) stream.addTrack(track);
    }
    this.stream = stream;
    this.chunks = [];

    const options = { mimeType, videoBitsPerSecond: this.videoBitsPerSecond };
    if (this.audioStream) options.audioBitsPerSecond = 128_000;
    this.recorder = new MediaRecorder(stream, options);
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.start(500);
  }

  stop() {
    return new Promise((resolve) => {
      const rec = this.recorder;
      if (!rec || rec.state === 'inactive') {
        resolve(null);
        return;
      }
      rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: this.mimeType });
        const mimeType = this.mimeType;
        this._cleanup();
        resolve({ blob, mimeType, extension: extensionForMime(mimeType) });
      };
      rec.stop();
    });
  }

  _cleanup() {
    if (this.stream) {
      // 只停掉画布的视频轨；音频轨属于 SoundEngine 的采集节点，由它自己断开
      for (const track of this.stream.getVideoTracks()) track.stop();
    }
    this.stream = null;
    this.recorder = null;
  }
}
