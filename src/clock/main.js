import {
  createIcons,
  createElement,
  SlidersHorizontal,
  X,
  Home,
  Palette,
  Upload,
  Images,
  Maximize,
  Minimize,
  Ban,
  Flower2,
  Sun,
  Leaf,
  Snowflake,
  Wind,
  Clock,
  Hourglass,
  Timer,
  RefreshCw,
  Play,
  Pause,
  RotateCcw,
  Bell,
  BellOff,
  Flag,
  Target,
} from 'lucide';
import { HN_WALLPAPERS } from 'virtual:hn-wallpapers';
import { getVnDateParts, pad2 } from '../tet/lunar.js';
import { createTimeSyncService } from '../tet/timeSync.js';
import { createFlipClock } from './flipClock.js';
import { createBgSlideshow, TRANSITION_LIST } from './bgSlideshow.js';
import { createSeasonEffect, SEASON_IDS } from './seasonEffect.js';
import { createPomodoro, validPomodoroMinutes } from './pomodoro.js';

(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const STORAGE_KEY = 'thiep_clock_bg_v2';
  const LEGACY_STORAGE_KEY = 'thiep_clock_bg_v1';
  const HUD_IDLE_MS = 10000;
  const VALID_INTERVALS = new Set([0, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]);
  const VALID_TRANSITIONS = new Set(['auto', ...TRANSITION_LIST.map((t) => t.id)]);

  const BG_PRESETS = {
    white: { css: '#ffffff', isDark: false, isDefaultWhite: true },
    mist: { css: 'linear-gradient(135deg, #e0f2fe 0%, #f1f5f9 50%, #cbd5e1 100%)', isDark: false },
    silk: { css: 'linear-gradient(135deg, #fef3c7 0%, #fce7f3 50%, #ede9fe 100%)', isDark: false },
    forest: { css: 'linear-gradient(135deg, #0f766e 0%, #115e59 50%, #134e4a 100%)', isDark: true },
    night: { css: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #312e81 100%)', isDark: true },
  };

  // DOM Elements
  const bgLayer = $('#bgLayer');
  const seasonCanvas = $('#seasonCanvas');
  const menuToggleBtn = $('#menuToggleBtn');
  const glassMenuDrawer = $('#glassMenuDrawer');
  const fullscreenBtn = $('#fullscreenBtn');
  const drawerCloseBtn = $('#drawerCloseBtn');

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

  const modeTabs = Array.from(document.querySelectorAll('.mode-tab'));
  const quickModes = document.querySelectorAll('.quick-modes button');
  const panels = {
    realtime: $('#panelRealtime'),
    countdown: $('#panelCountdown'),
    stopwatch: $('#panelStopwatch'),
    pomodoro: $('#panelPomodoro'),
  };
  const subBadge = $('#subBadge');
  const stageControls = $('#stageControls');
  const stageStartBtn = $('#stageStartBtn');
  const stagePauseBtn = $('#stagePauseBtn');
  const stageResetBtn = $('#stageResetBtn');
  const stageStartText = stageStartBtn?.querySelector('.stage-btn-text');

  // Tab 1: Realtime
  const toggle24hBtn = $('#toggle24hBtn');
  const format24hLabel = $('#format24hLabel');
  const syncClockBtn = $('#syncClockBtn');
  const clockSyncDot = $('#clockSyncDot');
  const syncClockLabel = $('#syncClockLabel');

  // Tab 2: Countdown
  const countdownAlert = $('#countdownAlert');
  const dismissAlertBtn = $('#dismissAlertBtn');
  const inputHours = $('#inputHours');
  const inputMinutes = $('#inputMinutes');
  const inputSeconds = $('#inputSeconds');
  const presetChipBtns = Array.from(document.querySelectorAll('.chip-btn'));
  const cdStartBtn = $('#cdStartBtn');
  const cdStartLabel = $('#cdStartLabel');
  const cdResetBtn = $('#cdResetBtn');
  const cdSoundBtn = $('#cdSoundBtn');
  const cdSoundLabel = $('#cdSoundLabel');

  // Tab 3: Stopwatch
  const swStartBtn = $('#swStartBtn');
  const swStartLabel = $('#swStartLabel');
  const swLapBtn = $('#swLapBtn');
  const swResetBtn = $('#swResetBtn');
  const lapContainer = $('#lapContainer');
  const lapList = $('#lapList');
  const pomodoroPhase = $('#pomodoroPhase');
  const pomodoroDurations = $('#pomodoroDurations');
  const pomodoroFocus = $('#pomodoroFocus');
  const pomodoroRest = $('#pomodoroRest');
  const pomodoroAutoRest = $('#pomodoroAutoRest');
  const pomodoroSound = $('#pomodoroSound');
  const pomodoroStartBtn = $('#pomodoroStartBtn');
  const pomodoroStartLabel = $('#pomodoroStartLabel');
  const pomodoroSettingsMessage = $('#pomodoroSettingsMessage');
  const pomodoro = createPomodoro({
    onChange() {
      renderPomodoroControls();
      updatePomodoro(false);
    },
    onComplete() {
      if (pomodoro.settings.sound) playChime();
    },
  });

  const flipClock = createFlipClock({
    hoursEl: $('#clockHours'),
    minutesEl: $('#clockMinutes'),
    secondsEl: $('#clockSeconds'),
  });

  const timeService = createTimeSyncService();

  // State
  let activeMode = 'realtime';
  let use24h = true;
  let drawerOpen = false;
  let hudIdleTimer = null;

  const cd = {
    configuredMs: 5 * 60 * 1000,
    remainingMs: 5 * 60 * 1000,
    running: false,
    endPerfMs: 0,
    soundEnabled: true,
    finished: false,
  };

  const sw = {
    running: false,
    accumulatedMs: 0,
    startPerfMs: 0,
    lastLapTotalMs: 0,
    laps: [],
  };

  const DEFAULT_CARD_GLASS = 10;
  const DEFAULT_DIGIT_GLASS = 20;
  const DEFAULT_HN_INTERVAL = 60;
  const DEFAULT_HN_TRANSITION = 'auto';
  const DEFAULT_SEASON = 'spring';
  const DEFAULT_SEASON_CYCLE = true;
  const DEFAULT_WIND_INTERVAL = 70; // 1 phút 10 giây độc lập với chu kỳ đổi ảnh
  const VALID_WIND_INTERVALS = new Set([0, 20, 30, 45, 60, 70, 90, 120, 180, 300]);
  const CYCLE_SEASONS = ['spring', 'summer', 'autumn', 'winter'];
  const SEASON_LABELS = {
    none: 'Đang tắt',
    spring: 'Xuân · Mai & Đào',
    summer: 'Hạ · Lá rơi',
    autumn: 'Thu · Lá phong',
    winter: 'Đông · Tuyết rơi',
  };

  let bgState = {
    // Avoid downloading the full-resolution slideshow until the user chooses it.
    source: 'preset',
    preset: 'forest',
    customImage: null,
    imageIsDark: false,
    hnImageIsDark: true,
    blur: 0,
    dim: 0,
    cardGlass: DEFAULT_CARD_GLASS,
    digitGlass: DEFAULT_DIGIT_GLASS,
    hnIntervalSec: DEFAULT_HN_INTERVAL,
    hnManualIndex: 0,
    hnTransition: DEFAULT_HN_TRANSITION,
    season: DEFAULT_SEASON,
    seasonCycle: DEFAULT_SEASON_CYCLE,
    windIntervalSec: DEFAULT_WIND_INTERVAL,
  };

  let chimeCtx = null;
  let lastSyncedCycleSlot = null;
  let lastWindSlot = null;
  let nextWindDir = 1; // 1: Trái -> Phải, -1: Phải -> Trái
  const seasonEffect = createSeasonEffect(seasonCanvas);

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

  function getFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function isFullscreenSupported() {
    const root = document.documentElement;
    return Boolean(root.requestFullscreen || root.webkitRequestFullscreen);
  }

  async function enterFullscreen() {
    if (getFullscreenElement()) return;
    const root = document.documentElement;
    try {
      if (root.requestFullscreen) {
        await root.requestFullscreen();
      } else if (root.webkitRequestFullscreen) {
        root.webkitRequestFullscreen();
      }
    } catch {
      // Ignore rejected fullscreen request
    }
  }

  async function exitFullscreen() {
    if (!getFullscreenElement()) return;
    try {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
    } catch {
      // Ignore fullscreen exit failure
    }
  }

  function toggleFullscreen() {
    if (getFullscreenElement()) exitFullscreen();
    else enterFullscreen();
  }

  function syncFullscreenButton() {
    if (!fullscreenBtn) return;
    const supported = isFullscreenSupported();
    fullscreenBtn.classList.toggle('hidden', !supported);
    if (!supported) return;

    const isFs = Boolean(getFullscreenElement());
    fullscreenBtn.classList.toggle('is-active', isFs);
    fullscreenBtn.setAttribute('aria-pressed', String(isFs));
    fullscreenBtn.title = isFs ? 'Thoát toàn màn hình (Esc)' : 'Toàn màn hình (F)';
    fullscreenBtn.setAttribute('aria-label', fullscreenBtn.title);
    setButtonIcon(fullscreenBtn, isFs ? Minimize : Maximize);
  }

  function setButtonIcon(button, iconDef) {
    if (!button) return;
    const oldSvg = button.querySelector('svg');
    const newSvg = createElement(iconDef);
    if (oldSvg) oldSvg.replaceWith(newSvg);
    else button.prepend(newSvg);
  }

  function formatMsToHMS(totalMs, ceilSeconds = false) {
    const clamped = Math.max(0, totalMs);
    const totalSec = ceilSeconds ? Math.ceil(clamped / 1000) : Math.floor(clamped / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const cs = Math.floor((clamped % 1000) / 10);
    return {
      hours: pad2(h),
      minutes: pad2(m),
      seconds: pad2(s),
      centiseconds: pad2(cs),
    };
  }

  function formatLapText(ms) {
    const p = formatMsToHMS(ms, false);
    return `${p.hours}:${p.minutes}:${p.seconds}.${p.centiseconds}`;
  }

  // =========================================================
  // TỰ ẨN NÚT MENU SAU 10 GIÂY KHÔNG DI CHUYỂN CHUỘT
  // =========================================================
  function scheduleHudHide() {
    if (hudIdleTimer) {
      clearTimeout(hudIdleTimer);
      hudIdleTimer = null;
    }
    if (drawerOpen) {
      document.body.classList.remove('hud-idle');
      return;
    }
    hudIdleTimer = setTimeout(() => {
      if (!drawerOpen) {
        document.body.classList.add('hud-idle');
      }
    }, HUD_IDLE_MS);
  }

  function wakeHud() {
    document.body.classList.remove('hud-idle');
    scheduleHudHide();
  }

  function setDrawerOpen(open) {
    drawerOpen = Boolean(open);
    if (drawerOpen) {
      glassMenuDrawer.showModal();
      glassMenuDrawer.scrollTop = 0;
      drawerCloseBtn.focus({ preventScroll: true });
    } else {
      glassMenuDrawer.close();
      menuToggleBtn.focus({ preventScroll: true });
    }
    menuToggleBtn.setAttribute('aria-expanded', String(drawerOpen));
    if (drawerOpen) {
      document.body.classList.remove('hud-idle');
      if (hudIdleTimer) {
        clearTimeout(hudIdleTimer);
        hudIdleTimer = null;
      }
    } else {
      wakeHud();
    }
  }

  // =========================================================
  // CHIME ÂM BÁO KHI HẾT GIỜ ĐẾM NGƯỢC
  // =========================================================
  function unlockChime() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      chimeCtx ??= new AudioCtx();
      if (chimeCtx.state === 'suspended') void chimeCtx.resume().catch(() => {});
      return chimeCtx;
    } catch {
      return null;
    }
  }

  function playChime() {
    if (!unlockChime()) return;
    try {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const start = chimeCtx.currentTime + idx * 0.14;
        const osc = chimeCtx.createOscillator();
        const gain = chimeCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.16, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);

        osc.connect(gain);
        gain.connect(chimeCtx.destination);
        osc.start(start);
        osc.stop(start + 0.7);
      });
    } catch {
      // Ignore blocked audio
    }
  }

  // =========================================================
  // QUẢN LÝ NỀN & ẢNH TỪ MÁY
  // =========================================================
  function saveBgState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(bgState));
    } catch {
      // Ignore storage quota overflow
    }
  }

  function loadBgState() {
    try {
      const rawV2 = localStorage.getItem(STORAGE_KEY);
      if (rawV2) {
        const parsed = JSON.parse(rawV2);
        if (parsed && typeof parsed === 'object') {
          const fallbackSource = HN_WALLPAPERS.length ? 'hn' : 'preset';
          let source = ['hn', 'preset', 'custom'].includes(parsed.source) ? parsed.source : fallbackSource;
          if (source === 'hn' && !HN_WALLPAPERS.length) source = 'preset';
          if (source === 'custom' && typeof parsed.customImage !== 'string') source = fallbackSource;

          const intervalNum = Number(parsed.hnIntervalSec);
          const rawWind = parsed.windIntervalSec !== undefined ? parsed.windIntervalSec : parsed.windInterval;
          let windSec = DEFAULT_WIND_INTERVAL;
          if (rawWind === 'off' || rawWind === 0 || rawWind === '0') {
            windSec = 0;
          } else if (Number.isFinite(Number(rawWind)) && VALID_WIND_INTERVALS.has(Number(rawWind))) {
            windSec = Number(rawWind);
          }

          bgState = {
            source,
            preset: parsed.preset && BG_PRESETS[parsed.preset] ? parsed.preset : 'white',
            customImage: typeof parsed.customImage === 'string' ? parsed.customImage : null,
            imageIsDark: Boolean(parsed.imageIsDark),
            hnImageIsDark: parsed.hnImageIsDark !== undefined ? Boolean(parsed.hnImageIsDark) : true,
            blur: Number.isFinite(parsed.blur) ? Math.max(0, Math.min(24, parsed.blur)) : 0,
            dim: Number.isFinite(parsed.dim) ? Math.max(0, Math.min(60, parsed.dim)) : 0,
            cardGlass: Number.isFinite(parsed.cardGlass)
              ? Math.max(0, Math.min(100, parsed.cardGlass))
              : DEFAULT_CARD_GLASS,
            digitGlass: Number.isFinite(parsed.digitGlass)
              ? Math.max(0, Math.min(100, parsed.digitGlass))
              : DEFAULT_DIGIT_GLASS,
            hnIntervalSec: VALID_INTERVALS.has(intervalNum) ? intervalNum : DEFAULT_HN_INTERVAL,
            hnManualIndex: Number.isFinite(parsed.hnManualIndex) ? Math.max(0, Math.floor(parsed.hnManualIndex)) : 0,
            hnTransition: VALID_TRANSITIONS.has(parsed.hnTransition)
              ? parsed.hnTransition
              : DEFAULT_HN_TRANSITION,
            seasonCycle: parsed.seasonCycle !== undefined ? Boolean(parsed.seasonCycle) : DEFAULT_SEASON_CYCLE,
            // Khi bật chu kỳ tự đổi mùa, luôn khởi đầu ở Mùa xuân khi mở trang
            season: (parsed.seasonCycle !== undefined ? Boolean(parsed.seasonCycle) : DEFAULT_SEASON_CYCLE)
              ? DEFAULT_SEASON
              : SEASON_IDS.includes(parsed.season)
                ? parsed.season
                : DEFAULT_SEASON,
            windIntervalSec: windSec,
          };
          return;
        }
      }

      // Kế thừa độ mờ nền và thông số Liquid Glass từ phiên bản trước nếu có
      const rawV1 = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (rawV1) {
        const legacy = JSON.parse(rawV1);
        if (legacy && typeof legacy === 'object') {
          bgState.blur = Number.isFinite(legacy.blur) ? Math.max(0, Math.min(24, legacy.blur)) : 0;
          bgState.dim = Number.isFinite(legacy.dim) ? Math.max(0, Math.min(60, legacy.dim)) : 0;
          if (Number.isFinite(legacy.cardGlass)) {
            bgState.cardGlass = Math.max(0, Math.min(100, legacy.cardGlass));
          }
          if (Number.isFinite(legacy.digitGlass)) {
            bgState.digitGlass = Math.max(0, Math.min(100, legacy.digitGlass));
          }
        }
      }
    } catch {
      // Ignore malformed storage
    }
  }

  function getClockSyncSlot(intervalSec) {
    if (activeMode === 'countdown' || activeMode === 'pomodoro') {
      const remainingMs = activeMode === 'pomodoro' ? pomodoro.snapshot().remainingMs : cd.remainingMs;
      const dispSec = Math.ceil(remainingMs / 1000);
      return Math.ceil(dispSec / intervalSec);
    }
    if (activeMode === 'stopwatch') {
      const dispSec = Math.floor(getStopwatchElapsedMs() / 1000);
      return Math.floor(dispSec / intervalSec);
    }
    const now = getVnDateParts(timeService.getNowEpochMs());
    const secOfDay = now.hour * 3600 + now.minute * 60 + now.second;
    return Math.floor(secOfDay / intervalSec);
  }

  function syncSeasonUi() {
    seasonEffect.setSeason(bgState.season);
    if (seasonBadge) {
      seasonBadge.textContent = SEASON_LABELS[bgState.season] || SEASON_LABELS.none;
    }
    if (seasonCycleBtn) {
      const cycleActive = Boolean(bgState.seasonCycle) && bgState.season !== 'none';
      seasonCycleBtn.classList.toggle('is-active', cycleActive);
      seasonCycleBtn.setAttribute('aria-pressed', String(cycleActive));
    }
    if (seasonGrid) {
      seasonGrid.querySelectorAll('.season-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.season === bgState.season);
        btn.setAttribute('aria-pressed', String(btn.dataset.season === bgState.season));
      });
    }
  }

  function advanceCycleSeason() {
    if (!bgState.seasonCycle || bgState.season === 'none') return;
    const idx = CYCLE_SEASONS.indexOf(bgState.season);
    bgState.season = CYCLE_SEASONS[(idx + 1) % CYCLE_SEASONS.length];
    syncSeasonUi();
  }

  function formatDurationShort(sec) {
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return s ? `${m}p${s}s` : `${m}p`;
  }

  function syncWindUi() {
    if (windIntervalSelect) {
      windIntervalSelect.value = String(bgState.windIntervalSec);
    }
    if (windStatusBadge) {
      if (!bgState.windIntervalSec) {
        windStatusBadge.textContent = 'Đang tắt';
      } else {
        const dirText = nextWindDir > 0 ? 'Trái → Phải' : 'Phải → Trái';
        windStatusBadge.textContent = `${formatDurationShort(bgState.windIntervalSec)} · ${dirText}`;
      }
    }
  }

  function triggerWindGust() {
    const dir = nextWindDir;
    nextWindDir = dir > 0 ? -1 : 1;
    seasonEffect.triggerWind(dir);
    flipClock.triggerWindSway(dir);
    syncWindUi();
  }

  function getWindSlot(windSec) {
    if (!windSec) return 0;
    if (activeMode === 'realtime') {
      const vnEpochSec = Math.floor((timeService.getNowEpochMs() + 7 * 3600 * 1000) / 1000);
      return Math.floor(vnEpochSec / windSec);
    }
    return getClockSyncSlot(windSec);
  }

  function syncWallpaperWithClock(animate = true) {
    // 1. Luồng đổi ảnh & đổi mùa theo chu kỳ ảnh (0 = Thủ công, không tự đổi)
    if (bgState.hnIntervalSec > 0) {
      const slot = getClockSyncSlot(bgState.hnIntervalSec);
      const slotChanged = lastSyncedCycleSlot !== null && slot !== lastSyncedCycleSlot;
      if (lastSyncedCycleSlot === null || animate) {
        lastSyncedCycleSlot = slot;
      }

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

    // 2. Luồng chu kỳ thổi gió hoàn toàn độc lập
    const windSec = bgState.windIntervalSec;
    if (windSec > 0) {
      const wSlot = getWindSlot(windSec);
      const windChanged = lastWindSlot !== null && wSlot !== lastWindSlot;
      if (lastWindSlot === null || animate) {
        lastWindSlot = wSlot;
      }
      if (windChanged && animate) {
        triggerWindGust();
      }
    } else {
      lastWindSlot = null;
    }
  }

  function applyBackground() {
    const isHnMode = bgState.source === 'hn' && HN_WALLPAPERS.length > 0;
    const hasCustom = bgState.source === 'custom' && Boolean(bgState.customImage);
    const presetObj = BG_PRESETS[bgState.preset] || BG_PRESETS.white;
    const isBackdrop = isHnMode || hasCustom || !presetObj.isDefaultWhite;

    if (isHnMode) {
      bgLayer.style.backgroundImage = 'none';
      bgLayer.style.backgroundColor = '#0f172a';
      syncWallpaperWithClock(false);
    } else {
      slideshow.clear();
      if (hasCustom) {
        bgLayer.style.backgroundImage = `url("${bgState.customImage}")`;
        bgLayer.style.backgroundColor = '#0f172a';
      } else if (presetObj.css.startsWith('linear-gradient')) {
        bgLayer.style.backgroundImage = presetObj.css;
        bgLayer.style.backgroundColor = '#ffffff';
      } else {
        bgLayer.style.backgroundImage = 'none';
        bgLayer.style.backgroundColor = presetObj.css;
      }
    }

    const cardRatio = bgState.cardGlass / 100;
    const digitRatio = bgState.digitGlass / 100;
    document.documentElement.style.setProperty('--bg-blur', `${bgState.blur}px`);
    document.documentElement.style.setProperty('--bg-dim', (bgState.dim / 100).toFixed(2));
    document.documentElement.style.setProperty('--card-frost', cardRatio.toFixed(2));
    document.documentElement.style.setProperty('--card-glass-blur', `${(1 + cardRatio * 27).toFixed(1)}px`);
    document.documentElement.style.setProperty('--digit-frost', digitRatio.toFixed(2));

    const baseDark = isHnMode
      ? bgState.hnImageIsDark
      : hasCustom
        ? bgState.imageIsDark
        : presetObj.isDark;
    const isDark = baseDark || bgState.dim >= 34;
    document.body.classList.toggle('has-backdrop', isBackdrop);
    document.body.classList.toggle('is-dark-bg', isDark);

    bgBlurRange.value = String(bgState.blur);
    bgDimRange.value = String(bgState.dim);
    blurValueText.textContent = `${bgState.blur}px`;
    dimValueText.textContent = `${bgState.dim}%`;
    cardGlassRange.value = String(bgState.cardGlass);
    digitGlassRange.value = String(bgState.digitGlass);
    cardGlassValueText.textContent = `${bgState.cardGlass}%`;
    digitGlassValueText.textContent = `${bgState.digitGlass}%`;
    hnIntervalSelect.value = String(bgState.hnIntervalSec);
    hnTransitionSelect.value = bgState.hnTransition;

    hnAlbumBtn.disabled = !HN_WALLPAPERS.length;
    hnNextBtn.disabled = !HN_WALLPAPERS.length;
    hnAlbumLabel.textContent = HN_WALLPAPERS.length ? `Bộ ảnh HN (${HN_WALLPAPERS.length})` : 'Trống (HN)';
    hnAlbumBtn.classList.toggle('is-primary', isHnMode);
    if (!isHnMode) {
      hnSlideBadge.textContent = HN_WALLPAPERS.length ? `Tạm tắt` : '0/0';
    }

    bgClearImgBtn.classList.toggle('hidden', !hasCustom);

    swatchGrid.querySelectorAll('.swatch-btn').forEach((btn) => {
      btn.classList.toggle('active', !isHnMode && !hasCustom && btn.dataset.preset === bgState.preset);
      btn.setAttribute('aria-pressed', String(btn.classList.contains('active')));
    });

    seasonEffect.setTheme({ digitFrost: digitRatio, isDark });
    syncSeasonUi();
    syncWindUi();
  }

  function processUploadedImage(file) {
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
        const avgLum = lumSum / (px.length / 4);

        bgState.source = 'custom';
        bgState.customImage = canvas.toDataURL('image/jpeg', 0.86);
        bgState.imageIsDark = avgLum < 145;
        applyBackground();
        saveBgState();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // =========================================================
  // TAB 1: ĐỒNG HỒ THỰC GIỜ VIỆT NAM
  // =========================================================
  const clockDate = $('#clockDate');
  let shownDate;
  function renderRealtime(animate = true) {
    const { sync, countdown } = timeService.getSnapshot();
    const now = countdown.currentSolar;
    if (shownDate !== now.dateStr) {
      shownDate = now.dateStr;
      clockDate.textContent = `${now.weekdayName}, ${now.day} tháng ${now.month}, ${now.year}`;
    }

    let displayHour = now.hour;
    let period = '';
    if (!use24h) {
      period = now.hour >= 12 ? 'PM' : 'AM';
      displayHour = now.hour % 12 || 12;
    }

    flipClock.setTime(pad2(displayHour), pad2(now.minute), pad2(now.second), animate);

    if (activeMode === 'realtime') {
      syncWallpaperWithClock(animate);
      if (use24h) {
        subBadge.classList.add('hidden');
      } else {
        subBadge.textContent = period;
        subBadge.classList.remove('hidden');
      }
    }

    clockSyncDot.classList.remove('is-synced', 'is-offline');
    if (sync.status === 'synced' || sync.status === 'partial') {
      clockSyncDot.classList.add('is-synced');
      clockSyncDot.title = `Nguồn: ${sync.sourceLabel}`;
    } else if (sync.status === 'offline') {
      clockSyncDot.classList.add('is-offline');
      clockSyncDot.title = 'Đồng hồ thiết bị (Offline)';
    }
  }

  // =========================================================
  // TAB 2: ĐỒNG HỒ ĐẾM NGƯỢC
  // =========================================================
  function syncInputsFromMs(ms) {
    const parts = formatMsToHMS(ms, true);
    inputHours.value = String(Math.min(99, Number(parts.hours)));
    inputMinutes.value = String(Number(parts.minutes));
    inputSeconds.value = String(Number(parts.seconds));
  }

  function readInputsToMs() {
    const h = Math.max(0, Math.min(99, Math.floor(Number(inputHours.value) || 0)));
    const m = Math.max(0, Math.min(59, Math.floor(Number(inputMinutes.value) || 0)));
    const s = Math.max(0, Math.min(59, Math.floor(Number(inputSeconds.value) || 0)));
    inputHours.value = String(h);
    inputMinutes.value = String(m);
    inputSeconds.value = String(s);
    return (h * 3600 + m * 60 + s) * 1000;
  }

  function setCountdownInputsLocked(locked) {
    inputHours.disabled = locked;
    inputMinutes.disabled = locked;
    inputSeconds.disabled = locked;
    presetChipBtns.forEach((btn) => {
      btn.disabled = locked;
    });
  }

  function renderStageControls() {
    if (!stageControls) return;
    const isInteractive = ['countdown', 'stopwatch', 'pomodoro'].includes(activeMode);
    stageControls.classList.toggle('hidden', !isInteractive);
    if (!isInteractive) return;

    if (activeMode === 'countdown') {
      const hasRemaining = cd.remainingMs > 0;
      const isPausedMidway = !cd.running && hasRemaining && cd.remainingMs < cd.configuredMs;
      const startLabel = isPausedMidway ? 'Tiếp tục' : 'Bắt đầu';

      stageStartBtn.disabled = cd.running || !hasRemaining;
      stagePauseBtn.disabled = !cd.running;
      stageResetBtn.disabled = !cd.running && !cd.finished && cd.remainingMs === cd.configuredMs;

      if (stageStartText) {
        stageStartText.textContent = startLabel;
        stageStartText.dataset.text = startLabel;
      }
      return;
    }

    if (activeMode === 'pomodoro') {
      const { running, paused } = pomodoro.snapshot();
      stageStartBtn.disabled = running;
      stagePauseBtn.disabled = !running;
      stageResetBtn.disabled = false;
      const label = paused ? 'Tiếp tục' : 'Bắt đầu';
      stageStartText.textContent = label;
      stageStartText.dataset.text = label;
      return;
    }

    const elapsed = getStopwatchElapsedMs();
    const startLabel = !sw.running && elapsed > 0 ? 'Tiếp tục' : 'Bắt đầu';

    stageStartBtn.disabled = sw.running;
    stagePauseBtn.disabled = !sw.running;
    stageResetBtn.disabled = !sw.running && elapsed === 0 && sw.laps.length === 0;

    if (stageStartText) {
      stageStartText.textContent = startLabel;
      stageStartText.dataset.text = startLabel;
    }
  }

  function startCountdown() {
    if (cd.running) return;
    if (cd.remainingMs <= 0) {
      cd.configuredMs = readInputsToMs();
      cd.remainingMs = cd.configuredMs;
    }
    if (cd.remainingMs <= 0) return;
    cd.finished = false;
    cd.endPerfMs = performance.now() + cd.remainingMs;
    cd.running = true;
    renderCountdownControls();
    updateCountdown(false);
  }

  function pauseCountdown() {
    if (!cd.running) return;
    cd.remainingMs = Math.max(0, cd.endPerfMs - performance.now());
    cd.running = false;
    renderCountdownControls();
    updateCountdown(false);
  }

  function resetCountdown() {
    cd.running = false;
    cd.finished = false;
    cd.configuredMs = readInputsToMs();
    cd.remainingMs = cd.configuredMs;
    renderCountdownControls();
    updateCountdown(true);
  }

  function renderCountdownControls() {
    const canStart = cd.running || cd.remainingMs > 0;
    cdStartBtn.disabled = !canStart;
    if (cd.running) {
      cdStartLabel.textContent = 'Tạm dừng';
      setButtonIcon(cdStartBtn, Pause);
    } else {
      cdStartLabel.textContent = cd.remainingMs < cd.configuredMs && cd.remainingMs > 0 ? 'Tiếp tục' : 'Bắt đầu';
      setButtonIcon(cdStartBtn, Play);
    }
    setCountdownInputsLocked(cd.running);
    countdownAlert.classList.toggle('hidden', !cd.finished);
    renderStageControls();
  }

  function updateCountdown(animate = true) {
    if (cd.running) {
      cd.remainingMs = Math.max(0, cd.endPerfMs - performance.now());
      if (cd.remainingMs <= 0) {
        cd.running = false;
        cd.remainingMs = 0;
        cd.finished = true;
        if (cd.soundEnabled) playChime();
        renderCountdownControls();
      }
    }

    if (activeMode === 'countdown') {
      subBadge.classList.add('hidden');
      const parts = formatMsToHMS(cd.remainingMs, cd.running || cd.remainingMs > 0);
      flipClock.setTime(parts.hours, parts.minutes, parts.seconds, animate);
      syncWallpaperWithClock(animate && cd.running);
    }
  }

  // =========================================================
  // TAB 3: ĐỒNG HỒ BẤM GIỜ
  // =========================================================
  function getStopwatchElapsedMs() {
    return sw.running ? sw.accumulatedMs + (performance.now() - sw.startPerfMs) : sw.accumulatedMs;
  }

  function renderStopwatchLaps() {
    if (!sw.laps.length) {
      lapContainer.classList.add('hidden');
      lapList.innerHTML = '';
      return;
    }

    lapContainer.classList.remove('hidden');
    let fastest = Infinity;
    let slowest = -Infinity;
    if (sw.laps.length >= 2) {
      for (const lap of sw.laps) {
        if (lap.splitMs < fastest) fastest = lap.splitMs;
        if (lap.splitMs > slowest) slowest = lap.splitMs;
      }
    }

    lapList.innerHTML = '';
    for (let i = sw.laps.length - 1; i >= 0; i--) {
      const lap = sw.laps[i];
      const li = document.createElement('li');
      li.className = 'lap-row';
      if (sw.laps.length >= 2 && fastest !== slowest) {
        if (lap.splitMs === fastest) li.classList.add('is-fastest');
        else if (lap.splitMs === slowest) li.classList.add('is-slowest');
      }

      const numSpan = document.createElement('span');
      numSpan.textContent = `#${pad2(lap.num)}`;

      const splitSpan = document.createElement('span');
      splitSpan.textContent = `+${formatLapText(lap.splitMs)}`;

      const totalSpan = document.createElement('span');
      totalSpan.textContent = formatLapText(lap.totalMs);

      li.append(numSpan, splitSpan, totalSpan);
      lapList.appendChild(li);
    }
  }

  function startStopwatch() {
    if (sw.running) return;
    sw.startPerfMs = performance.now();
    sw.running = true;
    renderStopwatchControls();
    updateStopwatch(false);
  }

  function pauseStopwatch() {
    if (!sw.running) return;
    sw.accumulatedMs += performance.now() - sw.startPerfMs;
    sw.running = false;
    renderStopwatchControls();
    updateStopwatch(false);
  }

  function resetStopwatch() {
    sw.running = false;
    sw.accumulatedMs = 0;
    sw.startPerfMs = 0;
    sw.lastLapTotalMs = 0;
    sw.laps = [];
    renderStopwatchControls();
    renderStopwatchLaps();
    updateStopwatch(true);
  }

  function renderStopwatchControls() {
    const elapsed = getStopwatchElapsedMs();
    if (sw.running) {
      swStartLabel.textContent = 'Tạm dừng';
      setButtonIcon(swStartBtn, Pause);
    } else {
      swStartLabel.textContent = elapsed > 0 ? 'Tiếp tục' : 'Bắt đầu';
      setButtonIcon(swStartBtn, Play);
    }
    swLapBtn.disabled = !sw.running;
    renderStageControls();
  }

  function updateStopwatch(animate = true) {
    if (activeMode !== 'stopwatch') return;
    const elapsed = getStopwatchElapsedMs();
    const parts = formatMsToHMS(elapsed, false);
    flipClock.setTime(parts.hours, parts.minutes, parts.seconds, animate);
    syncWallpaperWithClock(animate && sw.running);
    subBadge.textContent = `.${parts.centiseconds}`;
    subBadge.classList.remove('hidden');
  }

  function startPomodoro() {
    if (pomodoro.settings.sound) unlockChime();
    pomodoroSettingsMessage.textContent = '';
    pomodoro.start();
  }

  function renderPomodoroControls() {
    const { phase, running, paused } = pomodoro.snapshot();
    const phaseName = phase === 'focus' ? 'Tập trung' : 'Nghỉ ngắn';
    const phaseLabel = paused ? `${phaseName} · Tạm dừng` : phaseName;
    if (pomodoroPhase.textContent !== phaseLabel) pomodoroPhase.textContent = phaseLabel;
    pomodoroPhase.dataset.phase = phase;
    pomodoroDurations.disabled = running;
    pomodoroStartLabel.textContent = running ? 'Tạm dừng' : paused ? 'Tiếp tục' : 'Bắt đầu';
    setButtonIcon(pomodoroStartBtn, running ? Pause : Play);
    renderStageControls();
  }

  function updatePomodoro(animate = true) {
    if (activeMode !== 'pomodoro') return;
    const { remainingMs, running } = pomodoro.snapshot();
    const parts = formatMsToHMS(remainingMs, true);
    flipClock.setTime(parts.hours, parts.minutes, parts.seconds, animate);
    syncWallpaperWithClock(animate && running);
    subBadge.classList.add('hidden');
  }

  // =========================================================
  // CHUYỂN TAB & VÒNG LẶP ĐỒNG BỘ
  // =========================================================
  function switchMode(nextMode) {
    if (!panels[nextMode] || activeMode === nextMode) return;
    activeMode = nextMode;

    modeTabs.forEach((tab) => {
      const isSelected = tab.dataset.mode === nextMode;
      tab.classList.toggle('active', isSelected);
      tab.setAttribute('aria-selected', String(isSelected));
      tab.tabIndex = isSelected ? 0 : -1;
    });
    quickModes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === nextMode)));

    Object.entries(panels).forEach(([key, panel]) => {
      panel.classList.toggle('hidden', key !== nextMode);
    });
    pomodoroPhase.classList.toggle('hidden', nextMode !== 'pomodoro');
    clockDate.classList.toggle('hidden', nextMode !== 'realtime');

    lastSyncedCycleSlot = null;
    lastWindSlot = null;
    if (nextMode === 'realtime') renderRealtime(false);
    else if (nextMode === 'countdown') updateCountdown(false);
    else if (nextMode === 'pomodoro') updatePomodoro(false);
    else updateStopwatch(false);

    renderStageControls();
  }

  let lastTick = 0;
  let lastSecond;
  function tickLoop(now) {
    requestAnimationFrame(tickLoop);
    // Only the running stopwatch displays fractions of a second.
    if (now - lastTick < 80 && !(activeMode === 'stopwatch' && sw.running)) return;
    lastTick = now;
    if (cd.running) updateCountdown(true);
    if (activeMode === 'realtime') {
      const second = Math.floor(timeService.getNowEpochMs() / 1000);
      if (second !== lastSecond) renderRealtime(true);
      lastSecond = second;
    }
    else if (activeMode === 'stopwatch') updateStopwatch(true);
    else if (activeMode === 'pomodoro') updatePomodoro(true);
  }

  async function syncVnClock() {
    syncClockBtn.disabled = true;
    syncClockLabel.textContent = 'Đang đồng bộ...';
    try {
      await timeService.sync();
      if (activeMode === 'realtime') renderRealtime(true);
    } finally {
      syncClockBtn.disabled = false;
      syncClockLabel.textContent = 'Đồng bộ giờ VN';
    }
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
        SlidersHorizontal,
        X,
        Home,
        Palette,
        Upload,
        Images,
        Maximize,
        Minimize,
        Ban,
        Flower2,
        Sun,
        Leaf,
        Snowflake,
        Wind,
        Clock,
        Hourglass,
        Timer,
        RefreshCw,
        Play,
        Pause,
        RotateCcw,
        Bell,
        BellOff,
        Flag,
        Target,
      },
    });

    populateTransitionSelect();
    loadBgState();
    applyBackground();
    syncFullscreenButton();

    // Hamburger, Fullscreen & Drawer interactions
    menuToggleBtn.addEventListener('click', () => setDrawerOpen(true));
    drawerCloseBtn.addEventListener('click', () => setDrawerOpen(false));
    fullscreenBtn.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', syncFullscreenButton);
    document.addEventListener('webkitfullscreenchange', syncFullscreenButton);

    glassMenuDrawer.addEventListener('cancel', (event) => {
      event.preventDefault();
      setDrawerOpen(false);
    });
    glassMenuDrawer.addEventListener('click', (event) => {
      if (event.target !== glassMenuDrawer) return;
      const box = glassMenuDrawer.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) setDrawerOpen(false);
    });

    ['mousemove', 'pointermove', 'touchstart', 'keydown'].forEach((evt) => {
      window.addEventListener(evt, wakeHud, { passive: true });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (drawerOpen) return; // Native dialog cancel handles Escape.
        if (getFullscreenElement()) {
          exitFullscreen();
        }
        return;
      }

      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest('input, select, textarea')) return;

      const lower = e.key.toLowerCase();
      if (lower === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (lower === 'm') {
        setDrawerOpen(!drawerOpen);
      } else if (e.code === 'Space' && !e.target.closest('button, a')) {
        if (activeMode === 'countdown') {
          e.preventDefault();
          cdStartBtn.click();
        } else if (activeMode === 'stopwatch') {
          e.preventDefault();
          swStartBtn.click();
        } else if (activeMode === 'pomodoro') {
          e.preventDefault();
          pomodoroStartBtn.click();
        }
      }
    });

    // Background customization
    swatchGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.swatch-btn');
      if (!btn) return;
      bgState.source = 'preset';
      bgState.preset = btn.dataset.preset || 'white';
      bgState.customImage = null;
      if (bgState.preset === 'white' && bgState.dim > 0) {
        bgState.dim = 0;
      }
      applyBackground();
      saveBgState();
    });

    hnAlbumBtn.addEventListener('click', () => {
      if (!HN_WALLPAPERS.length) return;
      bgState.source = 'hn';
      applyBackground();
      saveBgState();
    });

    hnNextBtn.addEventListener('click', () => {
      if (!HN_WALLPAPERS.length) return;
      if (bgState.source !== 'hn') {
        bgState.source = 'hn';
        applyBackground();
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
      applyBackground();
      saveBgState();
    });

    hnTransitionSelect.addEventListener('change', () => {
      const tx = hnTransitionSelect.value;
      if (!VALID_TRANSITIONS.has(tx)) return;
      bgState.hnTransition = tx;
      if (HN_WALLPAPERS.length) {
        bgState.source = 'hn';
        applyBackground();
        slideshow.nextNow(tx);
      }
      saveBgState();
    });

    bgFileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) processUploadedImage(file);
      e.target.value = '';
    });

    bgClearImgBtn.addEventListener('click', () => {
      bgState.customImage = null;
      bgState.source = 'preset';
      bgState.preset = 'white';
      bgState.blur = 0;
      bgState.dim = 0;
      applyBackground();
      saveBgState();
    });

    bgBlurRange.addEventListener('input', () => {
      bgState.blur = Number(bgBlurRange.value) || 0;
      applyBackground();
      saveBgState();
    });

    bgDimRange.addEventListener('input', () => {
      bgState.dim = Number(bgDimRange.value) || 0;
      applyBackground();
      saveBgState();
    });

    cardGlassRange.addEventListener('input', () => {
      bgState.cardGlass = Number(cardGlassRange.value);
      applyBackground();
      saveBgState();
    });

    digitGlassRange.addEventListener('input', () => {
      bgState.digitGlass = Number(digitGlassRange.value);
      applyBackground();
      saveBgState();
    });

    resetGlassBtn.addEventListener('click', () => {
      bgState.cardGlass = DEFAULT_CARD_GLASS;
      bgState.digitGlass = DEFAULT_DIGIT_GLASS;
      applyBackground();
      saveBgState();
    });

    if (seasonGrid) {
      seasonGrid.addEventListener('click', (e) => {
        const btn = e.target.closest('.season-btn');
        if (!btn) return;
        const nextSeason = btn.dataset.season;
        if (!SEASON_IDS.includes(nextSeason)) return;
        bgState.season = nextSeason;
        bgState.seasonCycle = false;
        applyBackground();
        saveBgState();
      });
    }

    if (seasonCycleBtn) {
      seasonCycleBtn.addEventListener('click', () => {
        bgState.seasonCycle = !bgState.seasonCycle;
        if (bgState.seasonCycle && bgState.season === 'none') {
          bgState.season = DEFAULT_SEASON;
        }
        applyBackground();
        saveBgState();
      });
    }

    if (windIntervalSelect) {
      windIntervalSelect.addEventListener('change', () => {
        const sec = Number(windIntervalSelect.value);
        if (!VALID_WIND_INTERVALS.has(sec)) return;
        bgState.windIntervalSec = sec;
        lastWindSlot = null;
        applyBackground();
        saveBgState();
      });
    }

    if (windTestBtn) {
      windTestBtn.addEventListener('click', triggerWindGust);
    }

    // Mode tabs
    quickModes.forEach(button => button.addEventListener('click', () => switchMode(button.dataset.mode)));
    modeTabs.forEach((tab, index) => {
      tab.tabIndex = index === 0 ? 0 : -1;
      tab.addEventListener('click', () => switchMode(tab.dataset.mode));
      tab.addEventListener('keydown', (event) => {
        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }[event.key];
        if (!delta) return;
        event.preventDefault();
        const next = modeTabs[(index + delta + modeTabs.length) % modeTabs.length];
        switchMode(next.dataset.mode);
        next.focus();
      });
    });

    // Tab 1: Realtime
    toggle24hBtn.addEventListener('click', () => {
      use24h = !use24h;
      toggle24hBtn.setAttribute('aria-pressed', String(use24h));
      format24hLabel.textContent = use24h ? 'Định dạng: 24 giờ' : 'Định dạng: 12 giờ';
      renderRealtime(true);
    });
    syncClockBtn.addEventListener('click', syncVnClock);

    // Tab 2: Countdown
    [inputHours, inputMinutes, inputSeconds].forEach((input) => {
      input.addEventListener('change', () => {
        if (cd.running) return;
        cd.configuredMs = readInputsToMs();
        cd.remainingMs = cd.configuredMs;
        cd.finished = false;
        renderCountdownControls();
        updateCountdown(true);
      });
    });

    presetChipBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (cd.running) return;
        const sec = Number(btn.dataset.seconds) || 0;
        cd.configuredMs = sec * 1000;
        cd.remainingMs = cd.configuredMs;
        cd.finished = false;
        syncInputsFromMs(cd.configuredMs);
        renderCountdownControls();
        updateCountdown(true);
      });
    });

    cdStartBtn.addEventListener('click', () => {
      if (cd.running) pauseCountdown();
      else startCountdown();
    });

    cdResetBtn.addEventListener('click', resetCountdown);

    dismissAlertBtn.addEventListener('click', () => {
      cd.finished = false;
      cd.remainingMs = cd.configuredMs;
      renderCountdownControls();
      updateCountdown(true);
    });

    cdSoundBtn.addEventListener('click', () => {
      cd.soundEnabled = !cd.soundEnabled;
      cdSoundBtn.classList.toggle('is-active', cd.soundEnabled);
      cdSoundBtn.setAttribute('aria-pressed', String(cd.soundEnabled));
      cdSoundLabel.textContent = cd.soundEnabled ? 'Chuông: Bật' : 'Chuông: Tắt';
      setButtonIcon(cdSoundBtn, cd.soundEnabled ? Bell : BellOff);
    });

    // Tab 3: Stopwatch
    swStartBtn.addEventListener('click', () => {
      if (sw.running) pauseStopwatch();
      else startStopwatch();
    });

    swLapBtn.addEventListener('click', () => {
      if (!sw.running) return;
      const totalMs = getStopwatchElapsedMs();
      const splitMs = totalMs - sw.lastLapTotalMs;
      sw.lastLapTotalMs = totalMs;
      sw.laps.push({
        num: sw.laps.length + 1,
        splitMs,
        totalMs,
      });
      renderStopwatchLaps();
    });

    swResetBtn.addEventListener('click', resetStopwatch);

    pomodoroFocus.value = pomodoro.settings.focus;
    pomodoroRest.value = pomodoro.settings.rest;
    pomodoroAutoRest.checked = pomodoro.settings.autoRest;
    pomodoroSound.checked = pomodoro.settings.sound;
    $('#pomodoroSettings').addEventListener('submit', (event) => {
      event.preventDefault();
      if (pomodoro.snapshot().running) return;
      const focus = pomodoroFocus.valueAsNumber;
      const rest = pomodoroRest.valueAsNumber;
      if (!validPomodoroMinutes(focus) || !validPomodoroMinutes(rest)) return;
      pomodoro.save({ focus, rest });
      pomodoro.reset();
      pomodoroSettingsMessage.textContent = 'Đã lưu và đặt lại phiên tập trung.';
    });
    pomodoroAutoRest.addEventListener('change', () => pomodoro.save({ autoRest: pomodoroAutoRest.checked }));
    pomodoroSound.addEventListener('change', () => {
      pomodoro.save({ sound: pomodoroSound.checked });
      if (pomodoroSound.checked) unlockChime();
    });
    pomodoroStartBtn.addEventListener('click', () => {
      if (pomodoro.snapshot().running) pomodoro.pause();
      else startPomodoro();
    });
    $('#pomodoroResetBtn').addEventListener('click', pomodoro.reset);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pomodoro.advance();
    });

    // Stage controls below the clock
    stageStartBtn.addEventListener('click', () => {
      if (activeMode === 'countdown') startCountdown();
      else if (activeMode === 'stopwatch') startStopwatch();
      else if (activeMode === 'pomodoro') startPomodoro();
    });

    stagePauseBtn.addEventListener('click', () => {
      if (activeMode === 'countdown') pauseCountdown();
      else if (activeMode === 'stopwatch') pauseStopwatch();
      else if (activeMode === 'pomodoro') pomodoro.pause();
    });

    stageResetBtn.addEventListener('click', () => {
      if (activeMode === 'countdown') resetCountdown();
      else if (activeMode === 'stopwatch') resetStopwatch();
      else if (activeMode === 'pomodoro') pomodoro.reset();
    });

    // Init
    renderRealtime(false);
    syncVnClock();
    renderCountdownControls();
    renderStopwatchControls();
    renderPomodoroControls();
    renderStageControls();
    scheduleHudHide();
    requestAnimationFrame(tickLoop);
  }

  bootstrap();
})();
