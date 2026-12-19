import './style.css';
import * as THREE from 'three';
import { Engine } from './core/engine.js';
import { Backdrop } from './scene/backdrop.js';
import { Tree } from './scene/tree.js';
import { Snow } from './scene/snow.js';
import { Dust } from './scene/dust.js';
import { Bokeh } from './scene/bokeh.js';
import { ShootingStars } from './scene/shootingStar.js';
import { Fireworks } from './scene/fireworks.js';
import { Ripples } from './scene/ripples.js';
import { FireworksShow } from './scene/fireworksShow.js';
import { Lake } from './scene/lake.js';
import { PhotoWall } from './scene/photoWall.js';
import { TextParticles } from './scene/textParticles.js';
import { TopStar } from './scene/star.js';
import { PointerControls } from './interaction/pointerControls.js';
import { pickRippleOrigin } from './interaction/rippleMath.js';
import { GestureStateMachine, describeGesture, clamp } from './interaction/gestures.js';
import { Toolbar } from './ui/toolbar.js';
import { Countdown } from './ui/countdown.js';
import { SoundEngine } from './audio/soundEngine.js';
import { PhotoStore } from './storage/photoStore.js';
import { PhotoPanel } from './ui/photoPanel.js';
import { BlessingPanel } from './ui/blessingPanel.js';
import { ShortVideoRecorder, canRecordVideo, formatDuration, saveBlob } from './media/shortVideo.js';
import { loadBlessing, saveBlessing, sanitizeBlessing } from './storage/blessing.js';
import { THEMES, THEME_ORDER, mixTheme } from './config/themes.js';
import { TREE, QUALITY_PRESETS, pickInitialQuality } from './config/constants.js';

const canvas = document.getElementById('scene');
const errorOverlay = document.getElementById('error-overlay');
const errorText = document.getElementById('error-text');

function showError(message) {
  errorText.textContent = message;
  errorOverlay.classList.remove('hidden');
}

const smooth = (t) => t * t * (3 - 2 * t);

function start() {
  const mobile =
    window.matchMedia('(pointer: coarse)').matches ||
    Math.min(window.innerWidth, window.innerHeight) < 640;
  const qualityId = pickInitialQuality({
    mobile,
    cores: navigator.hardwareConcurrency || 4,
    saveData: Boolean(navigator.connection?.saveData),
  });
  const preset = QUALITY_PRESETS[qualityId];
  const treeCount = Math.round(preset.treeParticles * (mobile ? preset.mobileScale : 1));

  const engine = new Engine(canvas, { onError: showError });
  engine.setQuality(preset);

  const ripples = new Ripples(engine.scene);
  const lake = new Lake(engine.scene, {
    width: engine.width,
    height: engine.height,
    pixelRatio: engine.pixelRatio,
    rippleUniforms: ripples.uniforms,
  });
  const backdrop = new Backdrop(engine.scene, {
    starCount: preset.starCount,
    pixelRatio: engine.pixelRatio,
    camera: engine.camera,
  });
  const dust = new Dust(engine.scene, {
    count: Math.round(preset.dustCount * (mobile ? 0.6 : 1)),
    pixelRatio: engine.pixelRatio,
    rippleUniforms: ripples.uniforms,
  });
  const bokeh = new Bokeh(engine.scene, { count: preset.bokehCount, pixelRatio: engine.pixelRatio });
  const tree = new Tree(engine.scene, {
    count: treeCount,
    tree: TREE,
    pixelRatio: engine.pixelRatio,
    rippleUniforms: ripples.uniforms,
  });
  const snow = new Snow(engine.scene, { count: preset.snowCount, pixelRatio: engine.pixelRatio });
  const sound = new SoundEngine();
  const shootingStars = new ShootingStars(engine.scene);
  const photoWall = new PhotoWall(engine.scene, { maxPhotos: 30 });
  const textParticles = new TextParticles(engine.scene, { pixelRatio: engine.pixelRatio });
  const fireworks = new Fireworks(engine.scene, {
    pixelRatio: engine.pixelRatio,
    onLaunch: () => sound.playLaunch(),
    onExplode: () => sound.playExplosion(),
  });
  const topStar = new TopStar(engine.scene);
  fireworks.camera = engine.camera;

  // 点击画布 → 计算 3D 波纹起点（树上或地面）并触发水波荡漾
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const handleClick = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, engine.camera);

    // 已聚焦照片时：再点任意处先退出聚焦
    if (photoWall.focusedId) {
      photoWall.unfocus();
      return;
    }
    // 点中照片 → 聚焦放大；否则触发水波
    const photoId = photoWall.pick(raycaster);
    if (photoId) {
      photoWall.focus(photoId);
      return;
    }

    const origin = pickRippleOrigin(raycaster.ray.origin, raycaster.ray.direction);
    ripples.spawn(origin, 1);
    sound.playRipple();
  };

  const controls = new PointerControls(canvas, engine.camera, { onClick: handleClick });
  controls.setAspect(engine.aspect);

  engine.add(ripples);
  engine.add(lake);
  engine.add(backdrop);
  engine.add(dust);
  engine.add(bokeh);
  engine.add(tree);
  engine.add(snow);
  engine.add(shootingStars);
  engine.add(fireworks);
  engine.add(topStar);
  engine.add({ update: (dt, time) => photoWall.update(dt, time, engine.camera) });
  engine.add({ update: (dt, time) => textParticles.update(dt, time, engine.camera) });
  engine.add(controls);

  // ---------- 主题状态与平滑过渡 ----------
  let themeFrom = THEMES[THEME_ORDER[0]];
  let themeTo = themeFrom;
  let themeCurrent = themeFrom;
  let themeT = 1;
  const THEME_DURATION = 0.9;

  const applyTheme = (theme) => {
    tree.setPalette(theme.palette);
    dust.setPalette(theme.palette);
    bokeh.setPalette(theme.palette);
    backdrop.setColors(theme);
    topStar.setColors(theme);
    snow.setColor(theme.snow);
    shootingStars.setColors(theme);
    ripples.setColor(theme.star);
    lake.setTheme(theme);
    textParticles.setPalette(theme.palette);
    fireworks.setPalette(theme.palette, theme.star);
    const root = document.documentElement.style;
    root.setProperty('--accent', theme.accent);
    root.setProperty('--accent-soft', theme.accentSoft);
    root.setProperty('--text', theme.textColor);
    root.setProperty('--text-glow', theme.textShadow);
  };
  applyTheme(themeCurrent);

  engine.add({
    update(dt) {
      if (themeT >= 1) return;
      themeT = Math.min(1, themeT + dt / THEME_DURATION);
      themeCurrent = mixTheme(themeFrom, themeTo, smooth(themeT));
      applyTheme(themeCurrent);
    },
  });

  // ---------- 形态与工具栏 ----------
  let mode = 'tree';
  const setMode = (next) => {
    mode = next;
    tree.setMorphTarget(next === 'scatter' ? 1 : 0);
    topStar.setMorphTarget(next === 'scatter' ? 1 : 0);
    photoWall.setMode(next);
    toolbar.setMode(next);
    gestureMachine.setMode(next);
  };
  const setTheme = (id) => {
    if (!THEMES[id] || (id === themeTo.id && themeT >= 1)) return;
    themeFrom = themeCurrent;
    themeTo = THEMES[id];
    themeT = 0;
    toolbar.setTheme(id);
  };

  const countdown = new Countdown(document.getElementById('countdown'), document.getElementById('countdown-num'));

  // ---------- 烟花秀：照片与祝福文字依次绽放（3 秒倒计时后自动演出，可中途停止） ----------
  let showState = 'idle';
  const show = new FireworksShow({
    fireworks,
    photoWall,
    textParticles,
    onStateChange: (s) => {
      showState = s;
      toolbar.setShowState(s);
      if (s === 'idle' && videoSession) finishVideo();
    },
  });
  engine.add({ update: (dt) => show.update(dt) });
  const stopShow = () => {
    if (showState === 'counting') countdown.cancel();
    if (showState === 'playing') show.stop();
    showState = 'idle';
    toolbar.setShowState('idle');
  };

  // ---------- 声音：首次交互解锁 AudioContext，音乐偏好写入 localStorage ----------
  const MUSIC_KEY = 'gesture-tree-music';
  const savedMusic = (() => {
    try {
      return localStorage.getItem(MUSIC_KEY) === 'on';
    } catch {
      return false;
    }
  })();
  let musicOn = false;
  // 仅本次打开页面的首次交互才自动恢复上次开启的音乐；用户手动操作后立即失效
  let autoStartPending = savedMusic;
  const stopFirstGestureWatch = () => {
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
  };
  const handleMusic = () => {
    autoStartPending = false;
    stopFirstGestureWatch();
    sound.unlock();
    musicOn = sound.toggleMusic();
    toolbar.setMusic(musicOn);
    try {
      localStorage.setItem(MUSIC_KEY, musicOn ? 'on' : 'off');
    } catch {
      /* 忽略隐私模式下的存储失败 */
    }
  };
  function onFirstGesture(e) {
    sound.unlock();
    if (!autoStartPending) return;
    // 首次交互就是点击音乐按钮时，交给按钮自己处理，避免刚自动开启又被切成关闭
    if (e.target instanceof Element && e.target.closest('#btn-music')) {
      autoStartPending = false;
      stopFirstGestureWatch();
      return;
    }
    autoStartPending = false;
    stopFirstGestureWatch();
    if (!musicOn && !sound.musicOn) {
      sound.startMusic();
      musicOn = true;
      toolbar.setMusic(true);
    }
  }
  window.addEventListener('pointerdown', onFirstGesture);
  window.addEventListener('keydown', onFirstGesture);

  // ---------- 照片：本地压缩 + IndexedDB 存储 + 挂饰 ----------
  const photoStore = new PhotoStore();
  const photoPanel = new PhotoPanel({ photoWall, photoStore, maxPhotos: 30 });
  photoStore
    .init()
    .then(() => photoStore.getAll())
    .then((items) => {
      photoWall.setPhotos(items);
      photoPanel.setPhotos(items);
    })
    .catch((err) => console.warn('读取本地照片失败：', err));

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const tag = document.activeElement?.tagName;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || document.activeElement?.isContentEditable) return;
    if (photoPanel.isOpen) return;
    if (photoWall.focusedId) photoWall.unfocus();
  });

  // ---------- 手势控制（按需懒加载 MediaPipe 模块） ----------
  const gestureMachine = new GestureStateMachine();
  const handHud = document.getElementById('hand-hud');
  const handStatus = document.getElementById('hand-status');
  const handLabel = document.getElementById('hand-label');
  const handCollapse = document.getElementById('hand-collapse');
  const handClose = document.getElementById('hand-close');
  const reticleEl = document.getElementById('hand-reticle');
  let handTracker = null;
  let handStarting = false;
  let prevPointer = null;
  let palmBase = 0;
  let palmSum = 0;
  let palmSamples = 0;
  let palmSmooth = 0;

  const handleHandState = (state) => {
    handStatus.textContent = state.message;
    if (state.status === 'requesting' || state.status === 'loading') {
      handHud.classList.remove('hidden');
      handHud.classList.remove('collapsed');
      handLabel.textContent = state.message;
      toolbar.setGestureState('loading');
    } else if (state.status === 'active') {
      handHud.classList.remove('hidden');
      handHud.classList.remove('collapsed');
      toolbar.setGestureState('active');
    } else if (state.status === 'inactive') {
      handHud.classList.add('hidden');
      toolbar.setGestureState('idle');
      reticleEl.classList.add('hidden');
      prevPointer = null;
    } else if (state.status === 'error') {
      handHud.classList.add('hidden');
      toolbar.setGestureState('idle');
      reticleEl.classList.add('hidden');
      photoPanel.toast(state.message);
    }
  };

  const handleHandFrame = (features, now) => {
    const { events, pointer } = gestureMachine.update(features, now);

    for (const ev of events) {
      if (ev.type === 'mode') {
        const next = ev.mode === 'TREE' ? 'tree' : 'scatter';
        if (mode !== next) {
          setMode(next);
          sound.playRipple();
        }
      } else if (ev.type === 'pinch:start') {
        const px = clamp(pointer.x, -1, 1);
        const py = clamp(pointer.y, -1, 1);
        ndc.set(px, py);
        raycaster.setFromCamera(ndc, engine.camera);
        if (photoWall.focusedId) {
          photoWall.unfocus();
        } else {
          const photoId = photoWall.pick(raycaster);
          if (photoId) {
            photoWall.focus(photoId);
          } else {
            const origin = pickRippleOrigin(raycaster.ray.origin, raycaster.ray.direction);
            ripples.spawn(origin, 1);
            sound.playRipple();
          }
        }
      } else if (ev.type === 'pinch:end') {
        if (photoWall.focusedId) photoWall.unfocus();
      } else if (ev.type === 'fireworks') {
        if (showState === 'idle') handleShow();
      } else if (ev.type === 'seq:three') {
        // 三指已识别：给一个轻提示音 + 准星变亮，告诉用户接下来比两指
        sound.playRipple();
      }
    }
    reticleEl.classList.toggle('is-armed', gestureMachine.seqStage === 1);

    if (pointer) {
      const nx = clamp(pointer.x, -1.05, 1.05);
      const ny = clamp(pointer.y, -1.05, 1.05);
      reticleEl.classList.remove('hidden');
      reticleEl.classList.toggle('is-pinching', pointer.pinch);
      reticleEl.style.left = `${(nx * 0.5 + 0.5) * engine.width}px`;
      reticleEl.style.top = `${(-ny * 0.5 + 0.5) * engine.height}px`;

      // 移动手掌 → 拖拽式旋转视角（手停即停）
      if (prevPointer) {
        const dx = nx - prevPointer.x;
        const dy = ny - prevPointer.y;
        if (Math.abs(dx) > 0.0015) controls.targetYaw -= dx * 2.4;
        if (Math.abs(dy) > 0.0015) controls.targetPitch = clamp(controls.targetPitch - dy * 1.8, -0.18, 0.85);
      }
      prevPointer = { x: nx, y: ny };

      // 手掌离摄像头远近 → 缩放（以前 30 帧平均掌宽为基准）
      if (palmSamples < 30) {
        palmSum += pointer.palm;
        palmSamples++;
        palmBase = palmSum / palmSamples;
        palmSmooth = pointer.palm;
      } else {
        palmSmooth += (pointer.palm - palmSmooth) * 0.12;
        const ratio = palmSmooth / palmBase;
        if (ratio > 1.12) {
          controls.targetDistance = clamp(controls.targetDistance * 0.985, controls.minDistance, controls.maxDistance);
        } else if (ratio < 0.88) {
          controls.targetDistance = clamp(controls.targetDistance * 1.015, controls.minDistance, controls.maxDistance);
        }
      }
    } else {
      reticleEl.classList.add('hidden');
      prevPointer = null;
      palmSamples = 0;
      palmSum = 0;
    }
  };

  const toggleGesture = async () => {
    if (handTracker && handTracker.active) {
      handTracker.stop();
      return;
    }
    if (handStarting) return;
    handStarting = true;
    try {
      if (!handTracker) {
        const { HandTracker } = await import('./interaction/handTracker.js');
        handTracker = new HandTracker({
          video: document.getElementById('hand-video'),
          previewCanvas: document.getElementById('hand-preview'),
          onStateChange: handleHandState,
          onFrame: handleHandFrame,
          onLabel: (features) => {
            handLabel.textContent = describeGesture(features, gestureMachine);
          },
        });
        if (window.__tree) window.__tree.handTracker = handTracker;
      }
      await handTracker.start();
    } catch (err) {
      console.error(err);
      photoPanel.toast('手势模块加载失败，请检查网络后重试');
      toolbar.setGestureState('idle');
    } finally {
      handStarting = false;
    }
  };

  handCollapse.addEventListener('click', () => handHud.classList.toggle('collapsed'));
  handClose.addEventListener('click', () => handTracker?.stop());

  // ---------- 祝福文字：标题可点击直接编辑，粒子文字漂浮在湖面上方 ----------
  const brandEl = document.querySelector('.brand');
  let blessing = loadBlessing();
  const applyBlessing = (next) => {
    blessing = sanitizeBlessing(next);
    brandEl.textContent = blessing.greeting;
    document.title = `${blessing.greeting} · 手势粒子圣诞树`;
    textParticles.setText(blessing.message, blessing.from);
    return blessing;
  };
  applyBlessing(blessing);
  const saveAndApplyBlessing = (next) => {
    applyBlessing(next);
    saveBlessing(blessing);
  };
  const blessingPanel = new BlessingPanel({ initial: blessing, onSave: saveAndApplyBlessing });

  const handleShow = async () => {
    if (showState === 'counting') {
      countdown.cancel();
      showState = 'idle';
      toolbar.setShowState('idle');
      return;
    }
    if (showState === 'playing') {
      show.stop();
      return;
    }
    if (photoWall.focusedId) photoWall.unfocus();

    showState = 'counting';
    toolbar.setShowState('counting');
    // 倒计时期间并行准备素材（照片采样 + 祝福文字点阵）
    const prepared = show.prepare(photoPanel.photos, blessing);
    countdown.start(3, async () => {
      if (showState !== 'counting') return;
      try {
        const { photoSamples, textSample } = await prepared;
        if (showState !== 'counting') return;
        show.start({ photoSamples, textSample });
      } catch (err) {
        console.warn('烟花秀启动失败：', err);
        showState = 'idle';
        toolbar.setShowState('idle');
      }
    });
  };

  // 点击左上角标题直接编辑
  brandEl.title = '点击修改标题';
  let greetingBeforeEdit = '';
  brandEl.addEventListener('click', () => {
    if (brandEl.isContentEditable) return;
    greetingBeforeEdit = blessing.greeting;
    brandEl.contentEditable = 'true';
    brandEl.focus();
    const range = document.createRange();
    range.selectNodeContents(brandEl);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  const finishGreetingEdit = (commit) => {
    if (!brandEl.isContentEditable) return;
    brandEl.contentEditable = 'false';
    if (commit) {
      saveAndApplyBlessing({ ...blessing, greeting: brandEl.textContent });
    } else {
      brandEl.textContent = greetingBeforeEdit;
    }
  };
  brandEl.addEventListener('keydown', (e) => {
    if (!brandEl.isContentEditable) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      finishGreetingEdit(true);
      brandEl.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finishGreetingEdit(false);
      brandEl.blur();
    }
  });
  brandEl.addEventListener('blur', () => finishGreetingEdit(true));

  const toolbar = new Toolbar({
    initialTheme: themeCurrent.id,
    onMode: setMode,
    onTheme: setTheme,
    onShow: handleShow,
    onVideo: () => handleVideo(),
    onMusic: handleMusic,
    onPhotos: () => photoPanel.toggle(),
    onBlessing: () => blessingPanel.toggle(),
    onGesture: toggleGesture,
    onRotate: (on) => {
      controls.autoRotate = on;
    },
  });

  // ---------- 开场动画：星云汇聚成树 + 镜头推近 + 顶星点亮 + 湖面涟漪 ----------
  const intro = (() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const DURATION = 3.2;
    const CONVERGE_START = 0.35;
    const CONVERGE_END = 2.35;
    const STAR_START = 1.85;
    const STAR_SPAN = 0.55;
    let time = 0;
    let done = false;
    let autoRotateBefore = true;
    let rippleA = false;
    let rippleB = false;

    const clamp01 = (v) => Math.min(1, Math.max(0, v));
    const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const easeOutBack = (t) => {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    };

    const finish = () => {
      if (done) return;
      done = true;
      tree.morph = 0;
      tree.morphTarget = mode === 'scatter' ? 1 : 0;
      tree.uniforms.uMorph.value = tree.morph;
      topStar.grow = 1;
      controls.targetYaw = 0;
      controls.targetPitch = 0.12;
      controls.targetDistance = controls.baseDistance;
      controls.autoRotate = autoRotateBefore;
      document.body.classList.remove('intro');
      window.removeEventListener('pointerdown', finish, true);
      window.removeEventListener('keydown', finish, true);
    };

    const begin = () => {
      autoRotateBefore = controls.autoRotate;
      controls.autoRotate = false;
      document.body.classList.add('intro');
      tree.morph = 1;
      tree.morphTarget = 1;
      tree.uniforms.uMorph.value = 1;
      topStar.grow = 0;
      controls.yaw = controls.targetYaw = -0.55;
      controls.pitch = controls.targetPitch = 0.34;
      controls.distance = controls.targetDistance = controls.baseDistance * 1.55;
      window.addEventListener('pointerdown', finish, true);
      window.addEventListener('keydown', finish, true);

      engine.add({
        update(dt) {
          if (done) return;
          time += dt;
          const camK = easeInOut(clamp01(time / 2.7));
          controls.targetYaw = -0.55 * (1 - camK);
          controls.targetPitch = 0.12 + 0.22 * (1 - camK);
          controls.targetDistance = controls.baseDistance * (1 + 0.55 * (1 - camK));

          const p = easeInOut(clamp01((time - CONVERGE_START) / (CONVERGE_END - CONVERGE_START)));
          tree.morph = 1 - p;
          tree.morphTarget = tree.morph;
          tree.uniforms.uMorph.value = tree.morph;

          const s = clamp01((time - STAR_START) / STAR_SPAN);
          topStar.grow = s <= 0 ? 0 : Math.max(0, easeOutBack(s));

          // 祝福文字等树聚拢成形后再开始汇聚，避免开场镜头里抢戏
          if (time < CONVERGE_END + 0.2) {
            textParticles.progress = 0;
            textParticles.uniforms.uProgress.value = 0;
          }

          // 树聚拢成形的瞬间，湖面荡开两圈涟漪
          if (!rippleA && time >= CONVERGE_END) {
            rippleA = true;
            ripples.spawn(new THREE.Vector3(0, 0.7, 0), 1);
          }
          if (!rippleB && time >= CONVERGE_END + 0.3) {
            rippleB = true;
            ripples.spawn(new THREE.Vector3(0, 0.5, 0), 0.8);
          }
          if (time >= DURATION) finish();
        },
      });
    };

    if (reduceMotion) {
      done = true;
      document.body.classList.remove('intro');
    } else {
      begin();
    }
    return { skip: finish, get done() { return done; } };
  })();

  // ---------- 尺寸与可见性 ----------
  const syncSizes = () => {
    tree.setPixelRatio(engine.pixelRatio);
    snow.setPixelRatio(engine.pixelRatio);
    dust.setPixelRatio(engine.pixelRatio);
    bokeh.setPixelRatio(engine.pixelRatio);
    backdrop.setPixelRatio(engine.pixelRatio);
    fireworks.setPixelRatio(engine.pixelRatio);
    lake.resize(engine.width, engine.height, engine.pixelRatio);
    textParticles.setPixelRatio(engine.pixelRatio);
    controls.setAspect(engine.aspect);
  };
  window.addEventListener('resize', syncSizes);

  // ---------- 录制视频：切到 9:16 竖屏舞台，录制整场烟花秀（含音乐/音效）并自动下载 ----------
  const videoHud = document.getElementById('video-hud');
  const videoTimer = document.getElementById('video-timer');
  const videoState = document.getElementById('video-state');
  const videoStopBtn = document.getElementById('video-stop');
  const VIDEO_MAX_PHOTOS = 5;
  const VIDEO_MAX_SECONDS = 45;
  const VIDEO_PRE_ROLL = 0.8;
  let videoSession = null;

  const restoreCamera = (cam) => {
    controls.targetYaw = cam.yaw;
    controls.targetPitch = cam.pitch;
    controls.targetDistance = cam.distance;
    controls.autoRotate = cam.autoRotate;
  };

  const finishVideo = async () => {
    const s = videoSession;
    if (!s || s.finishing) return;
    s.finishing = true;
    const elapsed = (performance.now() - s.startedAt) / 1000;
    clearInterval(s.timerId);
    clearTimeout(s.phaseTimer);
    videoState.textContent = '正在生成视频…';
    if (showState !== 'idle') stopShow();
    // 多等几帧，确保最后一帧写入录制流
    await new Promise((r) => setTimeout(r, 300));
    let result = null;
    try {
      result = await s.recorder.stop();
    } catch (err) {
      console.warn('视频生成失败：', err);
    }
    sound.endCapture();
    videoSession = null;
    videoHud.classList.add('hidden');
    document.body.classList.remove('recording');
    engine.setPixelRatioOverride(0);
    syncSizes();
    restoreCamera(s.savedCam);
    if (result && result.blob && result.blob.size > 0) {
      const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
      const base =
        String(blessing.greeting || 'christmas-tree')
          .trim()
          .replace(/[\\/:*?"<>|\s]+/g, '-')
          .slice(0, 24) || 'christmas-tree';
      saveBlob(result.blob, `${base}-${stamp}.${result.extension}`);
      photoPanel.toast(`视频已生成（${formatDuration(elapsed)}），开始下载`);
    } else {
      photoPanel.toast('视频生成失败，请重试');
    }
  };

  const handleVideo = async () => {
    if (videoSession) {
      finishVideo();
      return;
    }
    if (!canRecordVideo()) {
      photoPanel.toast('当前浏览器不支持视频录制，请使用新版 Chrome / Edge / Safari');
      return;
    }
    if (!intro.done) intro.skip();
    if (showState !== 'idle') stopShow();
    if (photoWall.focusedId) photoWall.unfocus();
    sound.unlock();
    // 开场画面直接显示完整祝福文字，避免录制开头文字还在汇聚
    textParticles.progress = 1;
    textParticles.uniforms.uProgress.value = 1;

    // 切到 9:16 竖屏舞台（画布变窄居中，界面隐藏）
    document.body.classList.add('recording');
    videoHud.classList.remove('hidden');
    videoTimer.textContent = '00:00';
    videoState.textContent = '准备中…';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const savedCam = {
      yaw: controls.targetYaw,
      pitch: controls.targetPitch,
      distance: controls.targetDistance,
      autoRotate: controls.autoRotate,
    };
    // 录制画布宽度约 1080，保证竖屏视频清晰
    const cssWidth = canvas.clientWidth || 1;
    engine.setPixelRatioOverride(Math.min(3, Math.max(1, 1080 / cssWidth)));
    syncSizes();
    controls.yaw = controls.targetYaw = 0;
    controls.pitch = controls.targetPitch = 0.12;
    // 略微拉远，竖屏里也能完整看到挂在树两侧的照片
    controls.distance = controls.targetDistance = controls.baseDistance * 1.1;

    let recorder;
    try {
      recorder = new ShortVideoRecorder(canvas, { audioStream: sound.beginCapture(), fps: 30 });
      recorder.start();
    } catch (err) {
      console.warn('视频录制启动失败：', err);
      sound.endCapture();
      videoHud.classList.add('hidden');
      document.body.classList.remove('recording');
      engine.setPixelRatioOverride(0);
      syncSizes();
      restoreCamera(savedCam);
      photoPanel.toast('无法启动视频录制：' + (err?.message || '未知错误'));
      return;
    }

    const session = { recorder, savedCam, startedAt: performance.now(), timerId: 0, phaseTimer: 0, finishing: false };
    videoSession = session;
    videoState.textContent = '录制中';
    session.timerId = setInterval(() => {
      const sec = (performance.now() - session.startedAt) / 1000;
      videoTimer.textContent = formatDuration(sec);
      if (sec >= VIDEO_MAX_SECONDS) finishVideo();
    }, 200);

    // 先录 0.8 秒竖屏画面，再开演烟花秀（最多 5 张照片，控制视频时长）
    const prepared = show.prepare(photoPanel.photos.slice(0, VIDEO_MAX_PHOTOS), blessing);
    session.phaseTimer = setTimeout(async () => {
      if (videoSession !== session) return;
      try {
        const { photoSamples, textSample } = await prepared;
        if (videoSession !== session) return;
        show.start({ photoSamples, textSample });
      } catch (err) {
        console.warn('视频录制烟花秀启动失败：', err);
        finishVideo();
      }
    }, VIDEO_PRE_ROLL * 1000);
  };
  videoStopBtn.addEventListener('click', () => finishVideo());

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) engine.pause();
    else engine.start();
    sound.setPageHidden(document.hidden);
  });

  engine.start();
  // 暴露调试句柄，方便在控制台查看状态
  window.__tree = { engine, tree, controls, ripples, lake, fireworks, show, countdown, toolbar, sound, photoWall, photoStore, photoPanel, textParticles, blessingPanel, gestureMachine, intro, handleVideo, finishVideo, setMode, setTheme, qualityId };
}

try {
  start();
} catch (err) {
  console.error(err);
  showError(err?.message || '初始化 3D 场景失败，请刷新页面重试。');
}
