import {
  Ban,
  ChevronRight,
  createElement,
  createIcons,
  Flower2,
  Home,
  Images,
  Leaf,
  Maximize,
  Minimize,
  MoonStar,
  Music,
  Palette,
  RefreshCw,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sun,
  Upload,
  Volume2,
  Wind,
  X,
} from 'lucide';
import { HN_WALLPAPERS } from 'virtual:hn-wallpapers';
import { createBgSlideshow, TRANSITION_LIST } from '../clock/bgSlideshow.js';
import { createSeasonEffect, SEASON_IDS } from '../clock/seasonEffect.js';
import { getVnDateParts, pad2 } from './lunar.js';
import { createFestiveEffects } from './effects.js';
import { createTimeSyncService } from './timeSync.js';
import { createTetAudioController } from './audio.js';
import { createTetFlipClock } from './flipClock.js';

(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const STORAGE_KEY = 'thiep_tet_bg_v1';
  const HUD_IDLE_MS = 5000;
  const VALID_INTERVALS = new Set([0, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]);
  const VALID_TRANSITIONS = new Set(['auto', ...TRANSITION_LIST.map((t) => t.id)]);
  const VALID_WIND_INTERVALS = new Set([0, 20, 30, 45, 60, 70, 90, 120, 180, 300]);
  const CYCLE_SEASONS = ['spring', 'summer', 'autumn', 'winter'];
  const SEASON_LABELS = {
    none: 'Đang tắt',
    spring: 'Xuân · Mai & Đào',
    summer: 'Hạ · Lá rơi',
    autumn: 'Thu · Lá phong',
    winter: 'Đông · Tuyết rơi',
  };

  const DEFAULT_BLUR = 2;
  const DEFAULT_DIM = 12;
  const DEFAULT_CARD_GLASS = 14;
  const DEFAULT_DIGIT_GLASS = 24;
  const DEFAULT_HN_INTERVAL = 60;
  const DEFAULT_HN_TRANSITION = 'auto';
  const DEFAULT_SEASON = 'spring';
  const DEFAULT_SEASON_CYCLE = false;
  const DEFAULT_WIND_INTERVAL = 70;

  const BG_PRESETS = {
    tet: {
      image: '/images/tet-countdown-cover.webp',
      color: '#4b0e1e',
      themeColor: '#4b0e1e',
      isDark: true,
    },
    crimson: {
      css: 'radial-gradient(ellipse at 25% 20%, #8f1d32 0%, #5b1020 52%, #2f0812 100%)',
      color: '#4b0e1e',
      themeColor: '#4b0e1e',
      isDark: true,
    },
    silk: {
      css: 'linear-gradient(135deg, #fde8cc 0%, #f8d8d8 52%, #efe6f5 100%)',
      color: '#f8e6dc',
      themeColor: '#f8e6dc',
      isDark: false,
    },
    jade: {
      css: 'linear-gradient(135deg, #0f766e 0%, #115e59 50%, #134e4a 100%)',
      color: '#115e59',
      themeColor: '#115e59',
      isDark: true,
    },
    night: {
      css: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #312e81 100%)',
      color: '#0f172a',
      themeColor: '#0f172a',
      isDark: true,
    },
  };

  // DOM Elements
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  const bgLayer = $('#bgLayer');
  const seasonCanvas = $('#seasonCanvas');
  const fxCanvas = $('#fxCanvas');

  const fullscreenBtn = $('#fullscreenBtn');
  const drawerFullscreenBtn = $('#drawerFullscreenBtn');
  const menuToggleBtn = $('#menuToggleBtn');
  const glassMenuDrawer = $('#glassMenuDrawer');
  const drawerCloseBtn = $('#drawerCloseBtn');

  const drawerTabSolar = $('#drawerTabSolar');
  const drawerTabLunar = $('#drawerTabLunar');
  const quickTabSolar = $('#quickTabSolar');
  const quickTabLunar = $('#quickTabLunar');

  const targetTitle = $('#targetTitle');
  const targetDateText = $('#targetDateText');
  const celebrationBanner = $('#celebrationBanner');
  const compareTarget = $('#compareTarget');
  const otherTarget = $('#otherTarget');
  const otherTime = $('#otherTime');

  const syncDot = $('#syncDot');
  const syncStatus = $('#syncStatus');
  const vnNowClock = $('#vnNowClock');
  const vnNowDates = $('#vnNowDates');
  const vnLunar = $('#vnLunar');
  const resyncBtn = $('#resyncBtn');
  const resyncLabel = $('#resyncLabel');

  const musicToggleBtn = $('#musicToggleBtn');
  const musicBtnLabel = $('#musicBtnLabel');
  const sfxToggleBtn = $('#sfxToggleBtn');
  const sfxBtnLabel = $('#sfxBtnLabel');
  const drawerFireworksBtn = $('#drawerFireworksBtn');
  const launchFireworks = $('#launchFireworks');
  const quickMusicBtn = $('#quickMusicBtn');

  const swatchGrid = $('#swatchGrid');
  const hnAlbumBtn = $('#hnAlbumBtn');
  const hnAlbumLabel = $('#hnAlbumLabel');
  const hnSlideBadge = $('#hnSlideBadge');
  const hnNextBtn = $('#hnNextBtn');
  const hnIntervalSelect = $('#hnIntervalSelect');
  const hnTransitionSelect = $('#hnTransitionSelect');
  const bgFileInput = $('#bgFileInput');
  const bgClearImgBtn = $('#bgClearImgBtn');
  const bgBlurRange = $('#bgBlurRange');
  const bgDimRange = $('#bgDimRange');
  const blurValueText = $('#blurValueText');
  const dimValueText = $('#dimValueText');
  const cardGlassRange = $('#cardGlassRange');
  const digitGlassRange = $('#digitGlassRange');
  const cardGlassValueText = $('#cardGlassValueText');
  const digitGlassValueText = $('#digitGlassValueText');
  const resetGlassBtn = $('#resetGlassBtn');
  const seasonGrid = $('#seasonGrid');
  const seasonBadge = $('#seasonBadge');
  const seasonCycleBtn = $('#seasonCycleBtn');
  const windIntervalSelect = $('#windIntervalSelect');
  const windStatusBadge = $('#windStatusBadge');
  const windTestBtn = $('#windTestBtn');

  const flipClock = createTetFlipClock({
    daysEl: $('#flipDays'),
    hoursEl: $('#flipHours'),
    minutesEl: $('#flipMinutes'),
    secondsEl: $('#flipSeconds'),
  });

  const seasonEffect = createSeasonEffect(seasonCanvas);

  let activeTab = 'solar';
  let drawerOpen = false;
  let isFallbackFullpage = false;
  let hudIdleTimer = null;
  let lastRenderedSecond = -1;
  let lastTabTargetMs = { solar: null, lunar: null };
  let hiddenAtMs = 0;
  let lastSyncedCycleSlot = null;
  let lastWindSlot = null;
  let nextWindDir = 1;

  let bgState = {
    source: 'preset',
    preset: 'tet',
    customImage: null,
    imageIsDark: true,
    hnImageIsDark: true,
    blur: DEFAULT_BLUR,
    dim: DEFAULT_DIM,
    cardGlass: DEFAULT_CARD_GLASS,
    digitGlass: DEFAULT_DIGIT_GLASS,
    hnIntervalSec: DEFAULT_HN_INTERVAL,
    hnManualIndex: 0,
    hnTransition: DEFAULT_HN_TRANSITION,
    season: DEFAULT_SEASON,
    seasonCycle: DEFAULT_SEASON_CYCLE,
    windIntervalSec: DEFAULT_WIND_INTERVAL,
  };

  const slideshow = createBgSlideshow({
    bgLayer,
    wallpapers: HN_WALLPAPERS,
    onBrightnessResolved: (isDark) => {
      bgState.hnImageIsDark = isDark;
      if (bgState.source === 'hn') {
        const effectiveDark = isDark || bgState.dim >= 34;
        document.body.classList.toggle('is-dark-bg', effectiveDark);
        seasonEffect.setTheme({
          digitFrost: bgState.digitGlass / 100,
          isDark: effectiveDark,
        });
      }
    },
    onSlideChange: (index, total) => {
      bgState.hnManualIndex = index;
      hnSlideBadge.textContent = total ? `${index + 1}/${total}` : '0/0';
    },
  });

  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function setButtonIcon(button, iconDef) {
    if (!button) return;
    const oldSvg = button.querySelector('svg');
    const newSvg = createElement(iconDef);
    if (oldSvg) oldSvg.replaceWith(newSvg);
    else button.prepend(newSvg);
  }

  // =========================================================
  // TOÀN MÀN HÌNH & TỰ ẨN NÚT SAU 5 GIÂY KHÔNG DI CHUYỂN CHUỘT
  // =========================================================
  function getFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function isFullpageActive() {
    return Boolean(getFullscreenElement()) || isFallbackFullpage;
  }

  async function enterFullpage() {
    const root = document.documentElement;
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (request && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled) !== false) {
      try {
        await request.call(root);
        isFallbackFullpage = false;
        syncFullscreenUi();
        return;
      } catch {
        // Fall through to full-page immersive mode when native fullscreen is blocked
      }
    }
    isFallbackFullpage = true;
    syncFullscreenUi();
  }

  async function exitFullpage() {
    isFallbackFullpage = false;
    if (getFullscreenElement()) {
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } catch {
        // Ignore fullscreen exit errors
      }
    }
    syncFullscreenUi();
  }

  function toggleFullpage() {
    if (isFullpageActive()) exitFullpage();
    else enterFullpage();
  }

  function clearHudTimer() {
    if (hudIdleTimer) {
      clearTimeout(hudIdleTimer);
      hudIdleTimer = null;
    }
  }

  function scheduleHudHide() {
    clearHudTimer();
    if (!isFullpageActive() || drawerOpen) {
      document.body.classList.remove('hud-idle');
      return;
    }
    hudIdleTimer = setTimeout(() => {
      if (isFullpageActive() && !drawerOpen) {
        document.body.classList.add('hud-idle');
      }
    }, HUD_IDLE_MS);
  }

  function wakeHud() {
    document.body.classList.remove('hud-idle');
    scheduleHudHide();
  }

  function syncFullscreenUi() {
    const active = isFullpageActive();
    document.body.classList.toggle('is-fullscreen', active);
    document.body.classList.toggle('is-fullpage', active);

    const label = active ? 'Thoát toàn màn hình (Esc)' : 'Toàn màn hình (F)';
    [fullscreenBtn, drawerFullscreenBtn].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.title = label;
      btn.setAttribute('aria-label', label);
      setButtonIcon(btn, active ? Minimize : Maximize);
    });

    if (active) {
      wakeHud();
    } else {
      clearHudTimer();
      document.body.classList.remove('hud-idle');
    }
  }

  function setDrawerOpen(open) {
    drawerOpen = Boolean(open);
    if (drawerOpen) {
      if (!glassMenuDrawer.open) glassMenuDrawer.showModal();
      glassMenuDrawer.scrollTop = 0;
      drawerCloseBtn.focus({ preventScroll: true });
      document.body.classList.remove('hud-idle');
      clearHudTimer();
    } else {
      if (glassMenuDrawer.open) glassMenuDrawer.close();
      menuToggleBtn.focus({ preventScroll: true });
      wakeHud();
    }
    menuToggleBtn.setAttribute('aria-expanded', String(drawerOpen));
  }

  // =========================================================
  // LƯU & ÁP DỤNG HÌNH NỀN, KÍNH LỎNG, MÙA RƠI, GIÓ
  // =========================================================
  function saveBgState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(bgState));
    } catch {
      // Ignore storage quota errors
    }
  }

  function loadBgState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;

      let source = ['hn', 'preset', 'custom'].includes(parsed.source) ? parsed.source : 'preset';
      if (source === 'hn' && !HN_WALLPAPERS.length) source = 'preset';
      if (source === 'custom' && typeof parsed.customImage !== 'string') source = 'preset';

      const intervalNum = Number(parsed.hnIntervalSec);
      const rawWind = Number(parsed.windIntervalSec);

      bgState = {
        source,
        preset: parsed.preset && BG_PRESETS[parsed.preset] ? parsed.preset : 'tet',
        customImage: typeof parsed.customImage === 'string' ? parsed.customImage : null,
        imageIsDark: Boolean(parsed.imageIsDark),
        hnImageIsDark: parsed.hnImageIsDark !== undefined ? Boolean(parsed.hnImageIsDark) : true,
        blur: Number.isFinite(parsed.blur) ? Math.max(0, Math.min(24, parsed.blur)) : DEFAULT_BLUR,
        dim: Number.isFinite(parsed.dim) ? Math.max(0, Math.min(60, parsed.dim)) : DEFAULT_DIM,
        cardGlass: Number.isFinite(parsed.cardGlass)
          ? Math.max(0, Math.min(100, parsed.cardGlass))
          : DEFAULT_CARD_GLASS,
        digitGlass: Number.isFinite(parsed.digitGlass)
          ? Math.max(0, Math.min(100, parsed.digitGlass))
          : DEFAULT_DIGIT_GLASS,
        hnIntervalSec: VALID_INTERVALS.has(intervalNum) ? intervalNum : DEFAULT_HN_INTERVAL,
        hnManualIndex: Number.isFinite(parsed.hnManualIndex) ? Math.max(0, Math.floor(parsed.hnManualIndex)) : 0,
        hnTransition: VALID_TRANSITIONS.has(parsed.hnTransition) ? parsed.hnTransition : DEFAULT_HN_TRANSITION,
        season: SEASON_IDS.includes(parsed.season) ? parsed.season : DEFAULT_SEASON,
        seasonCycle: parsed.seasonCycle !== undefined ? Boolean(parsed.seasonCycle) : DEFAULT_SEASON_CYCLE,
        windIntervalSec: Number.isFinite(rawWind) && VALID_WIND_INTERVALS.has(rawWind) ? rawWind : DEFAULT_WIND_INTERVAL,
      };
    } catch {
      // Ignore malformed storage
    }
  }

  function formatDurationShort(sec) {
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return s ? `${m}p${s}s` : `${m}p`;
  }

  function syncSeasonUi() {
    seasonEffect.setSeason(bgState.season);
    setText(seasonBadge, SEASON_LABELS[bgState.season] || SEASON_LABELS.none);
    const cycleActive = Boolean(bgState.seasonCycle) && bgState.season !== 'none';
    seasonCycleBtn.classList.toggle('is-active', cycleActive);
    seasonCycleBtn.setAttribute('aria-pressed', String(cycleActive));
    seasonGrid.querySelectorAll('.season-btn').forEach((btn) => {
      const isActive = btn.dataset.season === bgState.season;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
  }

  function advanceCycleSeason() {
    if (!bgState.seasonCycle || bgState.season === 'none') return;
    const idx = CYCLE_SEASONS.indexOf(bgState.season);
    bgState.season = CYCLE_SEASONS[(idx + 1) % CYCLE_SEASONS.length];
    syncSeasonUi();
  }

  function syncWindUi() {
    windIntervalSelect.value = String(bgState.windIntervalSec);
    if (!bgState.windIntervalSec) {
      setText(windStatusBadge, 'Đang tắt');
    } else {
      const dirText = nextWindDir > 0 ? 'Trái → Phải' : 'Phải → Trái';
      setText(windStatusBadge, `${formatDurationShort(bgState.windIntervalSec)} · ${dirText}`);
    }
  }

  function triggerWindGust() {
    const dir = nextWindDir;
    nextWindDir = dir > 0 ? -1 : 1;
    seasonEffect.triggerWind(dir);
    flipClock.triggerWindSway(dir);
    syncWindUi();
  }

  function syncEffectsWithClock(timeService, animate = true) {
    const nowEpoch = timeService.getNowEpochMs();
    const now = getVnDateParts(nowEpoch);
    const secOfDay = now.hour * 3600 + now.minute * 60 + now.second;

    if (bgState.hnIntervalSec > 0) {
      const slot = Math.floor(secOfDay / bgState.hnIntervalSec);
      const slotChanged = lastSyncedCycleSlot !== null && slot !== lastSyncedCycleSlot;
      if (lastSyncedCycleSlot === null || animate) lastSyncedCycleSlot = slot;
      if (bgState.source === 'hn' && HN_WALLPAPERS.length) {
        slideshow.syncToSlot(slot, bgState.hnTransition, animate);
      }
      if (slotChanged && animate) {
        advanceCycleSeason();
      }
    } else {
      lastSyncedCycleSlot = null;
      if (bgState.source === 'hn' && HN_WALLPAPERS.length) {
        slideshow.ensureIndex(bgState.hnManualIndex, bgState.hnTransition);
      }
    }

    if (bgState.windIntervalSec > 0) {
      const vnEpochSec = Math.floor((nowEpoch + 7 * 3600 * 1000) / 1000);
      const wSlot = Math.floor(vnEpochSec / bgState.windIntervalSec);
      const windChanged = lastWindSlot !== null && wSlot !== lastWindSlot;
      if (lastWindSlot === null || animate) lastWindSlot = wSlot;
      if (windChanged && animate) triggerWindGust();
    } else {
      lastWindSlot = null;
    }
  }

  function applyBackground(timeService) {
    const isHnMode = bgState.source === 'hn' && HN_WALLPAPERS.length > 0;
    const hasCustom = bgState.source === 'custom' && Boolean(bgState.customImage);
    const presetObj = BG_PRESETS[bgState.preset] || BG_PRESETS.tet;

    if (isHnMode) {
      bgLayer.style.backgroundImage = 'none';
      bgLayer.style.backgroundColor = '#0f172a';
      syncEffectsWithClock(timeService, false);
    } else {
      slideshow.clear();
      if (hasCustom) {
        bgLayer.style.backgroundImage = `url("${bgState.customImage}")`;
        bgLayer.style.backgroundColor = '#1c0b10';
      } else if (presetObj.image) {
        bgLayer.style.backgroundImage = `url("${presetObj.image}")`;
        bgLayer.style.backgroundColor = presetObj.color;
      } else {
        bgLayer.style.backgroundImage = presetObj.css;
        bgLayer.style.backgroundColor = presetObj.color;
      }
    }

    const cardRatio = bgState.cardGlass / 100;
    const digitRatio = bgState.digitGlass / 100;
    document.documentElement.style.setProperty('--bg-blur', `${bgState.blur}px`);
    document.documentElement.style.setProperty('--bg-dim', (bgState.dim / 100).toFixed(2));
    document.documentElement.style.setProperty('--card-frost', cardRatio.toFixed(2));
    document.documentElement.style.setProperty('--card-glass-blur', `${(1.2 + cardRatio * 24).toFixed(1)}px`);
    document.documentElement.style.setProperty('--digit-frost', digitRatio.toFixed(2));

    const baseDark = isHnMode
      ? bgState.hnImageIsDark
      : hasCustom
        ? bgState.imageIsDark
        : presetObj.isDark;
    const isDark = baseDark || bgState.dim >= 34;

    document.body.classList.add('has-backdrop');
    document.body.classList.toggle('is-dark-bg', isDark);

    const nextTheme = isHnMode || hasCustom ? (isDark ? '#1a0b10' : '#f8e6dc') : presetObj.themeColor;
    if (themeColorMeta) themeColorMeta.setAttribute('content', nextTheme);

    bgBlurRange.value = String(bgState.blur);
    bgDimRange.value = String(bgState.dim);
    setText(blurValueText, `${bgState.blur}px`);
    setText(dimValueText, `${bgState.dim}%`);
    cardGlassRange.value = String(bgState.cardGlass);
    digitGlassRange.value = String(bgState.digitGlass);
    setText(cardGlassValueText, `${bgState.cardGlass}%`);
    setText(digitGlassValueText, `${bgState.digitGlass}%`);
    hnIntervalSelect.value = String(bgState.hnIntervalSec);
    hnTransitionSelect.value = bgState.hnTransition;

    hnAlbumBtn.disabled = !HN_WALLPAPERS.length;
    hnNextBtn.disabled = !HN_WALLPAPERS.length;
    setText(hnAlbumLabel, HN_WALLPAPERS.length ? `Bộ ảnh HN (${HN_WALLPAPERS.length})` : 'Trống (HN)');
    hnAlbumBtn.classList.toggle('is-primary', isHnMode);
    if (!isHnMode) setText(hnSlideBadge, HN_WALLPAPERS.length ? 'Tạm tắt' : '0/0');

    bgClearImgBtn.classList.toggle('hidden', !hasCustom);

    swatchGrid.querySelectorAll('.swatch-btn').forEach((btn) => {
      const active = !isHnMode && !hasCustom && btn.dataset.preset === bgState.preset;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    seasonEffect.setTheme({ digitFrost: digitRatio, isDark });
    syncSeasonUi();
    syncWindUi();
  }

  function processUploadedImage(file, timeService) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 1920;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        const sample = document.createElement('canvas');
        sample.width = 16;
        sample.height = 16;
        const sctx = sample.getContext('2d');
        sctx.drawImage(canvas, 0, 0, 16, 16);
        const px = sctx.getImageData(0, 0, 16, 16).data;
        let lumSum = 0;
        for (let i = 0; i < px.length; i += 4) {
          lumSum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        }

        bgState.source = 'custom';
        bgState.customImage = canvas.toDataURL('image/jpeg', 0.86);
        bgState.imageIsDark = lumSum / (px.length / 4) < 145;
        applyBackground(timeService);
        saveBgState();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // =========================================================
  // HIỂN THỊ ĐẾM NGƯỢC & ĐỒNG BỘ GIỜ VIỆT NAM
  // =========================================================
  function formatCompactRemaining(rem) {
    return `${rem.days} ngày ${pad2(rem.hours)}:${pad2(rem.minutes)}:${pad2(rem.seconds)}`;
  }

  function renderSyncMeta(sync) {
    const hasRemoteTime = sync.status === 'synced' || sync.status === 'partial';
    syncDot.classList.toggle('is-synced', hasRemoteTime);
    syncDot.classList.toggle('is-offline', sync.status === 'offline');
    setText(
      syncStatus,
      hasRemoteTime ? 'Đã đồng bộ' : sync.status === 'offline' ? 'Đang dùng giờ thiết bị' : 'Đang đồng bộ'
    );
    syncStatus.title = sync.sourceLabel;
  }

  function renderCountdown(fx, timeService, force = false) {
    const { sync, countdown } = timeService.getSnapshot();
    const secStamp = Math.floor(countdown.epochMs / 1000);
    if (!force && secStamp === lastRenderedSecond) return;
    const isInitialRender = lastRenderedSecond === -1;
    lastRenderedSecond = secStamp;

    if (lastTabTargetMs.solar !== null && lastTabTargetMs.solar !== countdown.solar.targetEpochMs) {
      fx.launchSalvo(window.innerWidth * 0.25, window.innerHeight * 0.24, 4);
      fx.launchSalvo(window.innerWidth * 0.75, window.innerHeight * 0.24, 4);
    }
    if (lastTabTargetMs.lunar !== null && lastTabTargetMs.lunar !== countdown.lunar.targetEpochMs) {
      fx.launchSalvo(window.innerWidth * 0.25, window.innerHeight * 0.24, 5);
      fx.launchSalvo(window.innerWidth * 0.75, window.innerHeight * 0.24, 5);
    }
    lastTabTargetMs.solar = countdown.solar.targetEpochMs;
    lastTabTargetMs.lunar = countdown.lunar.targetEpochMs;

    const target = activeTab === 'solar' ? countdown.solar : countdown.lunar;
    if (activeTab === 'solar') {
      setText(targetTitle, `Tết Dương lịch ${countdown.solar.targetYear}`);
      setText(targetDateText, `00:00 · ${countdown.solar.targetWeekday}, ${countdown.solar.targetDateStr}`);
    } else {
      setText(targetTitle, `Tết Nguyên đán ${countdown.lunar.canChi} ${countdown.lunar.targetYear}`);
      setText(targetDateText, `Mùng 1 tháng Giêng · ${countdown.lunar.targetDateStr}`);
    }

    if (activeTab === 'solar' && countdown.isTodaySolarNewYear) {
      setText(celebrationBanner, `Hôm nay là Tết Dương lịch ${countdown.currentSolar.year}. Chúc mừng năm mới!`);
      celebrationBanner.classList.remove('hidden');
    } else if (activeTab === 'lunar' && countdown.isTodayLunarNewYear) {
      setText(celebrationBanner, `Hôm nay là mùng 1 Tết ${countdown.currentLunar.canChi}. Chúc mừng năm mới!`);
      celebrationBanner.classList.remove('hidden');
    } else {
      celebrationBanner.classList.add('hidden');
    }

    const rem = target.remaining;
    flipClock.setTime(
      {
        days: String(rem.days).padStart(2, '0'),
        hours: pad2(rem.hours),
        minutes: pad2(rem.minutes),
        seconds: pad2(rem.seconds),
      },
      !isInitialRender
    );

    const other = activeTab === 'solar' ? countdown.lunar : countdown.solar;
    setText(otherTarget, activeTab === 'solar' ? 'Tết Nguyên đán' : 'Tết Dương lịch');
    setText(otherTime, formatCompactRemaining(other.remaining));

    setText(vnNowClock, countdown.currentSolar.timeStr);
    setText(vnNowDates, `${countdown.currentSolar.weekdayName}, ${countdown.currentSolar.dateStr}`);
    setText(vnLunar, `Âm lịch · ${countdown.currentLunar.dateStr} · ${countdown.currentLunar.canChi}`);

    renderSyncMeta(sync);
    syncEffectsWithClock(timeService, !force);
  }

  function switchTab(nextTab, fx, timeService) {
    if ((nextTab !== 'solar' && nextTab !== 'lunar') || activeTab === nextTab) return;
    activeTab = nextTab;
    const isSolar = activeTab === 'solar';

    drawerTabSolar.classList.toggle('active', isSolar);
    drawerTabSolar.setAttribute('aria-selected', String(isSolar));
    drawerTabSolar.tabIndex = isSolar ? 0 : -1;
    drawerTabLunar.classList.toggle('active', !isSolar);
    drawerTabLunar.setAttribute('aria-selected', String(!isSolar));
    drawerTabLunar.tabIndex = isSolar ? -1 : 0;

    quickTabSolar.setAttribute('aria-pressed', String(isSolar));
    quickTabLunar.setAttribute('aria-pressed', String(!isSolar));

    renderCountdown(fx, timeService, true);
  }

  async function triggerSync(fx, timeService) {
    if (resyncBtn.disabled) return;
    resyncBtn.disabled = true;
    setText(resyncLabel, 'Đang đồng bộ…');
    try {
      await timeService.sync();
      renderCountdown(fx, timeService, true);
    } finally {
      resyncBtn.disabled = false;
      setText(resyncLabel, 'Đồng bộ giờ VN');
    }
  }

  function renderAudioControls(state) {
    musicToggleBtn.setAttribute('aria-pressed', String(state.musicEnabled));
    quickMusicBtn.setAttribute('aria-pressed', String(state.musicEnabled));
    quickMusicBtn.setAttribute('aria-label', state.musicEnabled ? 'Tắt nhạc Tết' : 'Bật nhạc Tết');
    setButtonIcon(quickMusicBtn, state.musicEnabled ? Volume2 : Music);
    if (state.ytErrorCode) {
      setText(musicBtnLabel, 'Chưa phát được · bấm để thử lại');
    } else {
      setText(musicBtnLabel, state.musicEnabled ? 'Đang bật' : 'Đang tắt');
    }

    sfxToggleBtn.setAttribute('aria-pressed', String(state.sfxEnabled));
    setText(sfxBtnLabel, state.sfxEnabled ? 'Đang bật' : 'Đang tắt');
  }

  function populateTransitionSelect() {
    hnTransitionSelect.innerHTML = '';
    const options = [{ id: 'auto', label: 'Luân phiên mượt (10 kiểu)' }, ...TRANSITION_LIST];
    for (const item of options) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.label;
      hnTransitionSelect.appendChild(opt);
    }
  }

  function bootstrap() {
    createIcons({
      icons: {
        Ban,
        ChevronRight,
        Flower2,
        Home,
        Images,
        Leaf,
        Maximize,
        Minimize,
        MoonStar,
        Music,
        Palette,
        RefreshCw,
        SlidersHorizontal,
        Snowflake,
        Sparkles,
        Sun,
        Upload,
        Volume2,
        Wind,
        X,
      },
    });

    const audio = createTetAudioController(renderAudioControls);
    renderAudioControls(audio.getState());

    const fx = createFestiveEffects(fxCanvas, {
      ambient: false,
      onLaunch: (xNorm) => audio.playLaunchWhoosh(xNorm),
      onBurst: (type, xNorm) => audio.playExplosionSound(type, xNorm),
    });

    const timeService = createTimeSyncService();

    populateTransitionSelect();
    loadBgState();
    applyBackground(timeService);
    syncFullscreenUi();

    // Render ngay bằng đồng hồ hiện tại trong lúc chờ đồng bộ
    renderCountdown(fx, timeService, true);
    triggerSync(fx, timeService);

    let tickTimer;
    function tick() {
      clearTimeout(tickTimer);
      if (document.hidden) return;
      renderCountdown(fx, timeService);
      tickTimer = setTimeout(tick, 1005 - (timeService.getNowEpochMs() % 1000));
    }
    tick();

    setInterval(() => {
      if (!document.hidden) triggerSync(fx, timeService);
    }, 5 * 60 * 1000);

    document.addEventListener('visibilitychange', () => {
      tick();
      if (document.hidden) {
        hiddenAtMs = Date.now();
      } else if (hiddenAtMs && Date.now() - hiddenAtMs > 90 * 1000) {
        triggerSync(fx, timeService);
      }
    });

    // Toàn màn hình & ngăn kéo
    menuToggleBtn.addEventListener('click', () => setDrawerOpen(true));
    drawerCloseBtn.addEventListener('click', () => setDrawerOpen(false));
    fullscreenBtn.addEventListener('click', toggleFullpage);
    drawerFullscreenBtn.addEventListener('click', toggleFullpage);
    document.addEventListener('fullscreenchange', syncFullscreenUi);
    document.addEventListener('webkitfullscreenchange', syncFullscreenUi);

    glassMenuDrawer.addEventListener('cancel', (event) => {
      event.preventDefault();
      setDrawerOpen(false);
    });
    glassMenuDrawer.addEventListener('click', (event) => {
      if (event.target !== glassMenuDrawer) return;
      const box = glassMenuDrawer.getBoundingClientRect();
      if (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      ) {
        setDrawerOpen(false);
      }
    });

    // Đánh thức nút điều khiển khi người dùng di chuyển chuột / chạm / nhấn phím
    ['mousemove', 'pointermove', 'pointerdown', 'touchstart', 'wheel', 'keydown'].forEach((evt) => {
      window.addEventListener(evt, wakeHud, { passive: true });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if (drawerOpen) return;
        if (isFullpageActive()) exitFullpage();
        return;
      }
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target.closest('input, select, textarea')) return;

      const lower = event.key.toLowerCase();
      if (lower === 'f') {
        event.preventDefault();
        toggleFullpage();
      } else if (lower === 'm') {
        setDrawerOpen(!drawerOpen);
      }
    });

    // Chuyển mốc Tết Dương lịch / Nguyên đán
    [drawerTabSolar, quickTabSolar].forEach((btn) => {
      btn.addEventListener('click', () => switchTab('solar', fx, timeService));
    });
    [drawerTabLunar, quickTabLunar].forEach((btn) => {
      btn.addEventListener('click', () => switchTab('lunar', fx, timeService));
    });
    [drawerTabSolar, drawerTabLunar].forEach((btn) => {
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const next = activeTab === 'solar' ? 'lunar' : 'solar';
          switchTab(next, fx, timeService);
          (next === 'solar' ? drawerTabSolar : drawerTabLunar).focus();
        }
      });
    });
    compareTarget.addEventListener('click', () => {
      const next = activeTab === 'solar' ? 'lunar' : 'solar';
      switchTab(next, fx, timeService);
    });

    // Đồng bộ, pháo hoa, âm thanh
    resyncBtn.addEventListener('click', () => triggerSync(fx, timeService));

    const fireSalvo = () => {
      audio.unlockOnGesture();
      fx.launchSalvo(window.innerWidth * 0.5, window.innerHeight * 0.25, 4);
    };
    launchFireworks.addEventListener('click', fireSalvo);
    drawerFireworksBtn.addEventListener('click', fireSalvo);

    musicToggleBtn.addEventListener('click', () => audio.toggleMusic());
    quickMusicBtn.addEventListener('click', () => audio.toggleMusic());
    sfxToggleBtn.addEventListener('click', () => audio.toggleSfx());

    ['pointerdown', 'keydown'].forEach((evt) => {
      window.addEventListener(evt, () => audio.unlockOnGesture(), { once: true, passive: true });
    });

    // Hình nền, độ kính lỏng, hiệu ứng mùa & gió
    swatchGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.swatch-btn');
      if (!btn) return;
      bgState.source = 'preset';
      bgState.preset = btn.dataset.preset || 'tet';
      bgState.customImage = null;
      if (bgState.preset === 'silk' && bgState.dim > 0) bgState.dim = 0;
      else if (bgState.preset === 'tet' && bgState.dim === 0) bgState.dim = DEFAULT_DIM;
      applyBackground(timeService);
      saveBgState();
    });

    hnAlbumBtn.addEventListener('click', () => {
      if (!HN_WALLPAPERS.length) return;
      bgState.source = 'hn';
      applyBackground(timeService);
      saveBgState();
    });

    hnNextBtn.addEventListener('click', () => {
      if (!HN_WALLPAPERS.length) return;
      if (bgState.source !== 'hn') {
        bgState.source = 'hn';
        applyBackground(timeService);
      }
      slideshow.nextNow(bgState.hnTransition);
      advanceCycleSeason();
      saveBgState();
    });

    hnIntervalSelect.addEventListener('change', () => {
      const sec = Number(hnIntervalSelect.value);
      if (!VALID_INTERVALS.has(sec)) return;
      bgState.hnIntervalSec = sec;
      lastSyncedCycleSlot = null;
      if (HN_WALLPAPERS.length) bgState.source = 'hn';
      applyBackground(timeService);
      saveBgState();
    });

    hnTransitionSelect.addEventListener('change', () => {
      const tx = hnTransitionSelect.value;
      if (!VALID_TRANSITIONS.has(tx)) return;
      bgState.hnTransition = tx;
      if (HN_WALLPAPERS.length) {
        bgState.source = 'hn';
        applyBackground(timeService);
        slideshow.nextNow(tx);
      }
      saveBgState();
    });

    bgFileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) processUploadedImage(file, timeService);
      e.target.value = '';
    });

    bgClearImgBtn.addEventListener('click', () => {
      bgState.customImage = null;
      bgState.source = 'preset';
      bgState.preset = 'tet';
      bgState.blur = DEFAULT_BLUR;
      bgState.dim = DEFAULT_DIM;
      applyBackground(timeService);
      saveBgState();
    });

    bgBlurRange.addEventListener('input', () => {
      bgState.blur = Number(bgBlurRange.value) || 0;
      applyBackground(timeService);
      saveBgState();
    });

    bgDimRange.addEventListener('input', () => {
      bgState.dim = Number(bgDimRange.value) || 0;
      applyBackground(timeService);
      saveBgState();
    });

    cardGlassRange.addEventListener('input', () => {
      bgState.cardGlass = Number(cardGlassRange.value);
      applyBackground(timeService);
      saveBgState();
    });

    digitGlassRange.addEventListener('input', () => {
      bgState.digitGlass = Number(digitGlassRange.value);
      applyBackground(timeService);
      saveBgState();
    });

    resetGlassBtn.addEventListener('click', () => {
      bgState.cardGlass = DEFAULT_CARD_GLASS;
      bgState.digitGlass = DEFAULT_DIGIT_GLASS;
      applyBackground(timeService);
      saveBgState();
    });

    seasonGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.season-btn');
      if (!btn) return;
      const nextSeason = btn.dataset.season;
      if (!SEASON_IDS.includes(nextSeason)) return;
      bgState.season = nextSeason;
      bgState.seasonCycle = false;
      applyBackground(timeService);
      saveBgState();
    });

    seasonCycleBtn.addEventListener('click', () => {
      bgState.seasonCycle = !bgState.seasonCycle;
      if (bgState.seasonCycle && bgState.season === 'none') {
        bgState.season = DEFAULT_SEASON;
      }
      applyBackground(timeService);
      saveBgState();
    });

    windIntervalSelect.addEventListener('change', () => {
      const sec = Number(windIntervalSelect.value);
      if (!VALID_WIND_INTERVALS.has(sec)) return;
      bgState.windIntervalSec = sec;
      lastWindSlot = null;
      applyBackground(timeService);
      saveBgState();
    });

    windTestBtn.addEventListener('click', triggerWindGust);
  }

  bootstrap();
})();
