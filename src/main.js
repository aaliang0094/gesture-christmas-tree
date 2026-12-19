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
import { Lake } from './scene/lake.js';
import { PhotoWall } from './scene/photoWall.js';
import { TopStar } from './scene/star.js';
import { PointerControls } from './interaction/pointerControls.js';
import { pickRippleOrigin } from './interaction/rippleMath.js';
import { Toolbar } from './ui/toolbar.js';
import { Countdown } from './ui/countdown.js';
import { SoundEngine } from './audio/soundEngine.js';
import { PhotoStore } from './storage/photoStore.js';
import { PhotoPanel } from './ui/photoPanel.js';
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
  const backdrop = new Backdrop(engine.scene, { starCount: preset.starCount, pixelRatio: engine.pixelRatio });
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
  const fireworks = new Fireworks(engine.scene, {
    pixelRatio: engine.pixelRatio,
    onLaunch: () => sound.playLaunch(),
    onExplode: () => sound.playExplosion(),
  });
  const topStar = new TopStar(engine.scene);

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
  };
  const setTheme = (id) => {
    if (!THEMES[id] || (id === themeTo.id && themeT >= 1)) return;
    themeFrom = themeCurrent;
    themeTo = THEMES[id];
    themeT = 0;
    toolbar.setTheme(id);
  };

  // ---------- 烟花：点击 → 3 秒倒计时 → 循环燃放，再点停止 ----------
  const countdown = new Countdown(document.getElementById('countdown'), document.getElementById('countdown-num'));
  const handleFireworks = () => {
    if (toolbar.fireworksState === 'idle') {
      toolbar.setFireworksState('counting');
      countdown.start(3, () => {
        fireworks.start();
        toolbar.setFireworksState('playing');
      });
    } else if (toolbar.fireworksState === 'counting') {
      countdown.cancel();
      toolbar.setFireworksState('idle');
    } else {
      fireworks.stop();
      toolbar.setFireworksState('idle');
    }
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

  const toolbar = new Toolbar({
    initialTheme: themeCurrent.id,
    onMode: setMode,
    onTheme: setTheme,
    onFireworks: handleFireworks,
    onMusic: handleMusic,
    onPhotos: () => photoPanel.toggle(),
    onRotate: (on) => {
      controls.autoRotate = on;
    },
  });

  // ---------- 尺寸与可见性 ----------
  window.addEventListener('resize', () => {
    tree.setPixelRatio(engine.pixelRatio);
    snow.setPixelRatio(engine.pixelRatio);
    dust.setPixelRatio(engine.pixelRatio);
    bokeh.setPixelRatio(engine.pixelRatio);
    backdrop.setPixelRatio(engine.pixelRatio);
    fireworks.setPixelRatio(engine.pixelRatio);
    lake.resize(engine.width, engine.height, engine.pixelRatio);
    controls.setAspect(engine.aspect);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) engine.pause();
    else engine.start();
    sound.setPageHidden(document.hidden);
  });

  engine.start();
  // 暴露调试句柄，方便在控制台查看状态
  window.__tree = { engine, tree, controls, ripples, lake, fireworks, countdown, toolbar, sound, photoWall, photoStore, photoPanel, setMode, setTheme, qualityId };
}

try {
  start();
} catch (err) {
  console.error(err);
  showError(err?.message || '初始化 3D 场景失败，请刷新页面重试。');
}
