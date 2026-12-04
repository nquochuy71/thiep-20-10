import {
  createIcons,
  createElement,
  Menu,
  X,
  Home,
  Palette,
  Upload,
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
} from 'lucide';
import { pad2 } from '../tet/lunar.js';
import { createTimeSyncService } from '../tet/timeSync.js';
import { createFlipClock } from './flipClock.js';

(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const STORAGE_KEY = 'thiep_clock_bg_v1';
  const HUD_IDLE_MS = 10000;

  const BG_PRESETS = {
    white: { css: '#ffffff', isDark: false, isDefaultWhite: true },
    mist: { css: 'linear-gradient(135deg, #e0f2fe 0%, #f1f5f9 50%, #cbd5e1 100%)', isDark: false },
    silk: { css: 'linear-gradient(135deg, #fef3c7 0%, #fce7f3 50%, #ede9fe 100%)', isDark: false },
    forest: { css: 'linear-gradient(135deg, #0f766e 0%, #115e59 50%, #134e4a 100%)', isDark: true },
    night: { css: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #312e81 100%)', isDark: true },
  };

  // DOM Elements
  const bgLayer = $('#bgLayer');
  const menuToggleBtn = $('#menuToggleBtn');
  const glassMenuDrawer = $('#glassMenuDrawer');
  const drawerCloseBtn = $('#drawerCloseBtn');

  const swatchGrid = $('#swatchGrid');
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

  const modeTabs = Array.from(document.querySelectorAll('.mode-tab'));
  const panels = {
    realtime: $('#panelRealtime'),
    countdown: $('#panelCountdown'),
    stopwatch: $('#panelStopwatch'),
  };
  const subBadge = $('#subBadge');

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

  const flipClock = createFlipClock({
    hoursEl: $('#clockHours'),
    minutesEl: $('#clockMinutes'),
    secondsEl: $('#clockSeconds'),
  });

  const timeService = createTimeSyncService();

  // State
  let activeMode = 'realtime'; // 'realtime' | 'countdown' | 'stopwatch'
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

  let bgState = {
    preset: 'white',
    customImage: null,
    imageIsDark: false,
    blur: 0,
    dim: 0,
    cardGlass: DEFAULT_CARD_GLASS,
    digitGlass: DEFAULT_DIGIT_GLASS,
  };

  let chimeCtx = null;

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
    glassMenuDrawer.classList.toggle('hidden', !drawerOpen);
    menuToggleBtn.setAttribute('aria-expanded', String(drawerOpen));
    menuToggleBtn.classList.toggle('hidden', drawerOpen);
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
  function playChime() {
    if (!cd.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!chimeCtx) chimeCtx = new AudioCtx();
      if (chimeCtx.state === 'suspended') chimeCtx.resume();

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
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        bgState = {
          preset: parsed.preset && BG_PRESETS[parsed.preset] ? parsed.preset : 'white',
          customImage: typeof parsed.customImage === 'string' ? parsed.customImage : null,
          imageIsDark: Boolean(parsed.imageIsDark),
          blur: Number.isFinite(parsed.blur) ? Math.max(0, Math.min(24, parsed.blur)) : 0,
          dim: Number.isFinite(parsed.dim) ? Math.max(0, Math.min(60, parsed.dim)) : 0,
          cardGlass: Number.isFinite(parsed.cardGlass)
            ? Math.max(0, Math.min(100, parsed.cardGlass))
            : DEFAULT_CARD_GLASS,
          digitGlass: Number.isFinite(parsed.digitGlass)
            ? Math.max(0, Math.min(100, parsed.digitGlass))
            : DEFAULT_DIGIT_GLASS,
        };
      }
    } catch {
      // Ignore malformed storage
    }
  }

  function applyBackground() {
    const hasCustom = Boolean(bgState.customImage);
    const presetObj = BG_PRESETS[bgState.preset] || BG_PRESETS.white;
    const isBackdrop = hasCustom || !presetObj.isDefaultWhite;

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

    const cardRatio = bgState.cardGlass / 100;
    const digitRatio = bgState.digitGlass / 100;
    document.documentElement.style.setProperty('--bg-blur', `${bgState.blur}px`);
    document.documentElement.style.setProperty('--bg-dim', (bgState.dim / 100).toFixed(2));
    document.documentElement.style.setProperty('--card-frost', cardRatio.toFixed(2));
    document.documentElement.style.setProperty('--card-glass-blur', `${(1 + cardRatio * 27).toFixed(1)}px`);
    document.documentElement.style.setProperty('--digit-frost', digitRatio.toFixed(2));

    const isDark = (hasCustom ? bgState.imageIsDark : presetObj.isDark) || bgState.dim >= 34;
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
    bgClearImgBtn.classList.toggle('hidden', !hasCustom);

    swatchGrid.querySelectorAll('.swatch-btn').forEach((btn) => {
      btn.classList.toggle('active', !hasCustom && btn.dataset.preset === bgState.preset);
    });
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
  function renderRealtime(animate = true) {
    const { sync, countdown } = timeService.getSnapshot();
    const now = countdown.currentSolar;

    let displayHour = now.hour;
    let period = '';
    if (!use24h) {
      period = now.hour >= 12 ? 'PM' : 'AM';
      displayHour = now.hour % 12 || 12;
    }

    flipClock.setTime(pad2(displayHour), pad2(now.minute), pad2(now.second), animate);

    if (activeMode === 'realtime') {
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
  }

  function updateCountdown(animate = true) {
    if (cd.running) {
      cd.remainingMs = Math.max(0, cd.endPerfMs - performance.now());
      if (cd.remainingMs <= 0) {
        cd.running = false;
        cd.remainingMs = 0;
        cd.finished = true;
        playChime();
        renderCountdownControls();
      }
    }

    if (activeMode === 'countdown') {
      subBadge.classList.add('hidden');
      const parts = formatMsToHMS(cd.remainingMs, cd.running || cd.remainingMs > 0);
      flipClock.setTime(parts.hours, parts.minutes, parts.seconds, animate);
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
  }

  function updateStopwatch(animate = true) {
    if (activeMode !== 'stopwatch') return;
    const elapsed = getStopwatchElapsedMs();
    const parts = formatMsToHMS(elapsed, false);
    flipClock.setTime(parts.hours, parts.minutes, parts.seconds, animate);
    subBadge.textContent = `.${parts.centiseconds}`;
    subBadge.classList.remove('hidden');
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
    });

    Object.entries(panels).forEach(([key, panel]) => {
      panel.classList.toggle('hidden', key !== nextMode);
    });

    if (nextMode === 'realtime') renderRealtime(false);
    else if (nextMode === 'countdown') updateCountdown(false);
    else updateStopwatch(false);
  }

  function tickLoop() {
    if (cd.running) updateCountdown(true);
    if (activeMode === 'realtime') renderRealtime(true);
    else if (activeMode === 'stopwatch') updateStopwatch(true);
    requestAnimationFrame(tickLoop);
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

  function bootstrap() {
    createIcons({
      icons: {
        Menu,
        X,
        Home,
        Palette,
        Upload,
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
      },
    });

    loadBgState();
    applyBackground();

    // Hamburger & Drawer interactions
    menuToggleBtn.addEventListener('click', () => setDrawerOpen(true));
    drawerCloseBtn.addEventListener('click', () => setDrawerOpen(false));

    document.addEventListener('pointerdown', (e) => {
      wakeHud();
      if (drawerOpen && !glassMenuDrawer.contains(e.target) && !menuToggleBtn.contains(e.target)) {
        setDrawerOpen(false);
      }
    });

    ['mousemove', 'pointermove', 'touchstart', 'keydown'].forEach((evt) => {
      window.addEventListener(evt, wakeHud, { passive: true });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && drawerOpen) {
        setDrawerOpen(false);
      } else if (e.key.toLowerCase() === 'm' && !e.target.closest('input')) {
        setDrawerOpen(!drawerOpen);
      } else if (e.code === 'Space' && !e.target.closest('input, button, a')) {
        if (activeMode === 'countdown') {
          e.preventDefault();
          cdStartBtn.click();
        } else if (activeMode === 'stopwatch') {
          e.preventDefault();
          swStartBtn.click();
        }
      }
    });

    // Background customization
    swatchGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.swatch-btn');
      if (!btn) return;
      bgState.preset = btn.dataset.preset || 'white';
      bgState.customImage = null;
      if (bgState.preset === 'white' && bgState.dim > 0) {
        bgState.dim = 0;
      }
      applyBackground();
      saveBgState();
    });

    bgFileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) processUploadedImage(file);
      e.target.value = '';
    });

    bgClearImgBtn.addEventListener('click', () => {
      bgState.customImage = null;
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

    // Mode tabs
    modeTabs.forEach((tab) => {
      tab.addEventListener('click', () => switchMode(tab.dataset.mode));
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
      if (cd.running) {
        cd.remainingMs = Math.max(0, cd.endPerfMs - performance.now());
        cd.running = false;
      } else {
        if (cd.remainingMs <= 0) {
          cd.configuredMs = readInputsToMs();
          cd.remainingMs = cd.configuredMs;
        }
        if (cd.remainingMs <= 0) return;
        cd.finished = false;
        cd.endPerfMs = performance.now() + cd.remainingMs;
        cd.running = true;
      }
      renderCountdownControls();
      updateCountdown(false);
    });

    cdResetBtn.addEventListener('click', () => {
      cd.running = false;
      cd.finished = false;
      cd.configuredMs = readInputsToMs();
      cd.remainingMs = cd.configuredMs;
      renderCountdownControls();
      updateCountdown(true);
    });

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
      if (sw.running) {
        sw.accumulatedMs += performance.now() - sw.startPerfMs;
        sw.running = false;
      } else {
        sw.startPerfMs = performance.now();
        sw.running = true;
      }
      renderStopwatchControls();
      updateStopwatch(false);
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

    swResetBtn.addEventListener('click', () => {
      sw.running = false;
      sw.accumulatedMs = 0;
      sw.startPerfMs = 0;
      sw.lastLapTotalMs = 0;
      sw.laps = [];
      renderStopwatchControls();
      renderStopwatchLaps();
      updateStopwatch(true);
    });

    // Init
    renderRealtime(false);
    syncVnClock();
    renderCountdownControls();
    renderStopwatchControls();
    scheduleHudHide();
    requestAnimationFrame(tickLoop);
  }

  bootstrap();
})();
