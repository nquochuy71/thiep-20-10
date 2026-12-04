import { pad2 } from './lunar.js';
import { createFestiveEffects } from './effects.js';
import { createTimeSyncService } from './timeSync.js';
import { createTetAudioController } from './audio.js';

(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);

  const marqueeBg = $('#marqueeBg');
  const fxCanvas = $('#fxCanvas');
  const tabSolarBtn = $('#tabSolar');
  const tabLunarBtn = $('#tabLunar');
  const tabSolarSub = $('#tabSolarSub');
  const tabLunarSub = $('#tabLunarSub');
  const countdownPanel = $('#countdownPanel');
  const targetBadge = $('#targetBadge');
  const targetTitle = $('#targetTitle');
  const targetDateText = $('#targetDateText');
  const celebrationBanner = $('#celebrationBanner');

  const flipCards = {
    days: $('#flipDays'),
    hours: $('#flipHours'),
    minutes: $('#flipMinutes'),
    seconds: $('#flipSeconds'),
  };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const summarySolarBtn = $('#summarySolarBtn');
  const summaryLunarBtn = $('#summaryLunarBtn');
  const summarySolarValue = $('#summarySolarValue');
  const summaryLunarValue = $('#summaryLunarValue');

  const syncDot = $('#syncDot');
  const vnNowClock = $('#vnNowClock');
  const vnNowDates = $('#vnNowDates');
  const resyncBtn = $('#resyncBtn');

  const musicToggleBtn = $('#musicToggleBtn');
  const musicBtnLabel = $('#musicBtnLabel');
  const sfxToggleBtn = $('#sfxToggleBtn');
  const sfxBtnLabel = $('#sfxBtnLabel');

  let activeTab = 'solar'; // 'solar' | 'lunar'
  let lastRenderedSecond = -1;
  let lastValues = { days: null, hours: null, minutes: null, seconds: null };
  let lastTabTargetMs = { solar: null, lunar: null };
  let hiddenAtMs = 0;

  function buildMarqueeBackground() {
    if (!marqueeBg) return;
    marqueeBg.innerHTML = '';

    const phrases = ['Chúc mừng năm mới', 'Happy New Year'];
    const laneCount = 5;

    for (let i = 0; i < laneCount; i++) {
      const lane = document.createElement('div');
      lane.className = `marquee-lane${i % 2 === 1 ? ' is-reverse' : ''}`;
      lane.style.setProperty('--lane-size', `${17 + (i % 3) * 4}px`);
      lane.style.setProperty('--lane-duration', `${115 + (i % 3) * 24}s`);
      lane.style.setProperty('--lane-opacity', `${(0.13 + (i % 2) * 0.04).toFixed(3)}`);

      const track = document.createElement('div');
      track.className = 'marquee-track';
      track.style.animationDelay = `${-(i * 14)}s`;

      const createGroup = () => {
        const group = document.createElement('div');
        group.className = 'marquee-group';
        for (let r = 0; r < 3; r++) {
          for (const text of phrases) {
            const span = document.createElement('span');
            span.className = 'marquee-item';
            span.textContent = `${text} ✦`;
            group.appendChild(span);
          }
        }
        return group;
      };

      track.appendChild(createGroup());
      track.appendChild(createGroup());
      lane.appendChild(track);
      marqueeBg.appendChild(lane);
    }
  }

  function setCardImmediate(card, text) {
    card.classList.toggle('is-wide', text.length >= 3);
    card.querySelectorAll('.flip-half span, .flip-flap span').forEach((span) => {
      span.textContent = text;
    });
  }

  function updateFlipCard(key, nextText) {
    const card = flipCards[key];
    if (!card) return;
    const prevText = lastValues[key];
    if (prevText === nextText) return;
    lastValues[key] = nextText;

    if (prevText === null || reducedMotion) {
      setCardImmediate(card, nextText);
      return;
    }

    if (card._flipTimer) {
      clearTimeout(card._flipTimer);
      card._flipTimer = null;
    }

    const topSpan = card.querySelector('.flip-top span');
    const bottomSpan = card.querySelector('.flip-bottom span');
    const flapTopSpan = card.querySelector('.flip-flap-top span');
    const flapBottomSpan = card.querySelector('.flip-flap-bottom span');

    card.classList.remove('is-flipping');
    card.classList.toggle('is-wide', nextText.length >= 3);

    topSpan.textContent = nextText;
    flapTopSpan.textContent = prevText;
    bottomSpan.textContent = prevText;
    flapBottomSpan.textContent = nextText;

    // Force reflow so rapid consecutive flips restart cleanly
    void card.offsetWidth;
    card.classList.add('is-flipping');

    card._flipTimer = setTimeout(() => {
      bottomSpan.textContent = nextText;
      flapTopSpan.textContent = nextText;
      card.classList.remove('is-flipping');
      card._flipTimer = null;
    }, 590);
  }

  function formatCompactRemaining(rem) {
    return `${rem.days} ngày ${pad2(rem.hours)}:${pad2(rem.minutes)}:${pad2(rem.seconds)}`;
  }

  function renderSyncMeta(sync) {
    syncDot.classList.remove('is-synced', 'is-offline');
    if (sync.status === 'synced' || sync.status === 'partial') {
      syncDot.classList.add('is-synced');
      syncDot.title = `Nguồn giờ: ${sync.sourceLabel}`;
    } else if (sync.status === 'offline') {
      syncDot.classList.add('is-offline');
      syncDot.title = 'Đang dùng giờ thiết bị (Offline)';
    } else {
      syncDot.title = 'Đang đồng bộ thời gian qua API...';
    }
  }

  function renderCountdown(fx, timeService, force = false) {
    const { sync, countdown } = timeService.getSnapshot();
    const secStamp = Math.floor(countdown.epochMs / 1000);
    if (!force && secStamp === lastRenderedSecond) return;
    lastRenderedSecond = secStamp;

    const target = activeTab === 'solar' ? countdown.solar : countdown.lunar;

    // Trigger celebratory fireworks if a target year rolls over while the page is open
    if (
      lastTabTargetMs.solar !== null &&
      lastTabTargetMs.solar !== countdown.solar.targetEpochMs
    ) {
      fx.launchSalvo(window.innerWidth * 0.25, window.innerHeight * 0.25, 4);
      fx.launchSalvo(window.innerWidth * 0.75, window.innerHeight * 0.25, 4);
    }
    if (
      lastTabTargetMs.lunar !== null &&
      lastTabTargetMs.lunar !== countdown.lunar.targetEpochMs
    ) {
      fx.launchSalvo(window.innerWidth * 0.25, window.innerHeight * 0.25, 5);
      fx.launchSalvo(window.innerWidth * 0.75, window.innerHeight * 0.25, 5);
    }
    lastTabTargetMs.solar = countdown.solar.targetEpochMs;
    lastTabTargetMs.lunar = countdown.lunar.targetEpochMs;

    // Tab subtitles (kept concise on 1 line for balanced height)
    tabSolarSub.textContent = `01/01/${countdown.solar.targetYear} · Dương lịch`;
    tabLunarSub.textContent = `${countdown.lunar.targetDateStr} · ${countdown.lunar.canChi}`;

    // Active header
    if (activeTab === 'solar') {
      targetBadge.textContent = 'ĐẾM NGƯỢC TẾT TÂY · 1/1 DƯƠNG LỊCH';
      targetTitle.textContent = countdown.solar.title;
      targetDateText.textContent = `${countdown.solar.targetWeekday}, ${countdown.solar.targetDateStr} · 00:00:00 (UTC+7)`;
    } else {
      targetBadge.textContent = `ĐẾM NGƯỢC TẾT TA · NĂM ${countdown.lunar.canChi.toUpperCase()}`;
      targetTitle.textContent = countdown.lunar.title;
      targetDateText.textContent = `Mùng 1 tháng Giêng Âm lịch · ${countdown.lunar.targetWeekday}, ${countdown.lunar.targetDateStr} (UTC+7)`;
    }

    // Celebration banner if today is 1/1 Solar or 1/1 Lunar
    if (activeTab === 'solar' && countdown.isTodaySolarNewYear) {
      celebrationBanner.textContent = `🎉 Hôm nay là Tết Dương lịch 01/01/${countdown.currentSolar.year}! Đang đếm ngược đến Tết Dương lịch ${countdown.solar.targetYear}.`;
      celebrationBanner.classList.remove('hidden');
    } else if (activeTab === 'lunar' && countdown.isTodayLunarNewYear) {
      celebrationBanner.textContent = `🧧 Hôm nay là Mùng 1 Tết ${countdown.currentLunar.canChi}! Đang đếm ngược đến Tết ${countdown.lunar.canChi}.`;
      celebrationBanner.classList.remove('hidden');
    } else {
      celebrationBanner.classList.add('hidden');
    }

    // Main 4 red 3D flip countdown cards
    const rem = target.remaining;
    updateFlipCard('days', String(rem.days).padStart(2, '0'));
    updateFlipCard('hours', pad2(rem.hours));
    updateFlipCard('minutes', pad2(rem.minutes));
    updateFlipCard('seconds', pad2(rem.seconds));

    // Dual quick comparison strip
    summarySolarValue.textContent = formatCompactRemaining(countdown.solar.remaining);
    summaryLunarValue.textContent = formatCompactRemaining(countdown.lunar.remaining);

    // Verified Vietnam current time readout
    vnNowClock.textContent = countdown.currentSolar.timeStr;
    vnNowDates.textContent = `${countdown.currentSolar.weekdayName}, ${countdown.currentSolar.dateStr} · Âm lịch: ${countdown.currentLunar.dateStr} (${countdown.currentLunar.canChi})`;

    renderSyncMeta(sync);
  }

  function switchTab(nextTab, fx, timeService) {
    if (nextTab !== 'solar' && nextTab !== 'lunar') return;
    if (activeTab === nextTab) return;
    activeTab = nextTab;

    const isSolar = activeTab === 'solar';
    tabSolarBtn.classList.toggle('active', isSolar);
    tabSolarBtn.setAttribute('aria-selected', String(isSolar));
    tabLunarBtn.classList.toggle('active', !isSolar);
    tabLunarBtn.setAttribute('aria-selected', String(!isSolar));

    summarySolarBtn.classList.toggle('active', isSolar);
    summaryLunarBtn.classList.toggle('active', !isSolar);
    countdownPanel.setAttribute('aria-labelledby', isSolar ? 'tabSolar' : 'tabLunar');

    // Smoothly flip cards from current tab numbers to the newly selected tab numbers
    renderCountdown(fx, timeService, true);

    fx.launchSalvo(
      isSolar ? window.innerWidth * 0.25 : window.innerWidth * 0.75,
      window.innerHeight * 0.24,
      2
    );
  }

  async function triggerSync(fx, timeService) {
    resyncBtn.disabled = true;
    resyncBtn.textContent = 'Đang đồng bộ...';
    try {
      await timeService.sync();
      renderCountdown(fx, timeService, true);
    } finally {
      resyncBtn.disabled = false;
      resyncBtn.textContent = '↻ Đồng bộ API';
    }
  }

  function renderAudioControls(state) {
    if (musicToggleBtn && musicBtnLabel) {
      musicToggleBtn.classList.toggle('is-on', state.musicEnabled);
      musicToggleBtn.classList.toggle('is-error', Boolean(state.ytErrorCode));
      musicToggleBtn.setAttribute('aria-pressed', String(state.musicEnabled));
      if (state.ytErrorCode) {
        musicBtnLabel.textContent = 'Nhạc YouTube bị chặn nhúng';
      } else {
        musicBtnLabel.textContent = state.musicEnabled ? 'Nhạc Tết: Bật' : 'Bật nhạc Tết';
      }
    }

    if (sfxToggleBtn && sfxBtnLabel) {
      sfxToggleBtn.classList.toggle('is-on', state.sfxEnabled);
      sfxToggleBtn.setAttribute('aria-pressed', String(state.sfxEnabled));
      sfxBtnLabel.textContent = state.sfxEnabled ? 'Pháo hoa: Bật' : 'Pháo hoa: Tắt';
    }
  }

  function bootstrap() {
    buildMarqueeBackground();
    const audio = createTetAudioController(renderAudioControls);
    renderAudioControls(audio.getState());

    const fx = createFestiveEffects(fxCanvas, {
      onLaunch: (xNorm) => audio.playLaunchWhoosh(xNorm),
      onBurst: (type, xNorm) => audio.playExplosionSound(type, xNorm),
    });
    const timeService = createTimeSyncService();

    // Render immediately with monotonic clock while API verification finishes
    renderCountdown(fx, timeService, true);
    triggerSync(fx, timeService);

    // Smooth 150ms poll to keep seconds crisp on second boundaries
    setInterval(() => renderCountdown(fx, timeService, false), 150);

    // Periodic background re-sync every 5 minutes
    setInterval(() => triggerSync(fx, timeService), 5 * 60 * 1000);

    // Re-sync if tab was hidden for more than 90 seconds
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        hiddenAtMs = Date.now();
      } else if (hiddenAtMs && Date.now() - hiddenAtMs > 90 * 1000) {
        triggerSync(fx, timeService);
      }
    });

    tabSolarBtn.addEventListener('click', () => switchTab('solar', fx, timeService));
    tabLunarBtn.addEventListener('click', () => switchTab('lunar', fx, timeService));
    summarySolarBtn.addEventListener('click', () => switchTab('solar', fx, timeService));
    summaryLunarBtn.addEventListener('click', () => switchTab('lunar', fx, timeService));

    // Keyboard arrow support on tablist
    [tabSolarBtn, tabLunarBtn].forEach((btn) => {
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const next = activeTab === 'solar' ? 'lunar' : 'solar';
          switchTab(next, fx, timeService);
          (next === 'solar' ? tabSolarBtn : tabLunarBtn).focus();
        }
      });
    });

    resyncBtn.addEventListener('click', () => triggerSync(fx, timeService));

    if (musicToggleBtn) {
      musicToggleBtn.addEventListener('click', () => {
        audio.toggleMusic();
      });
    }

    if (sfxToggleBtn) {
      sfxToggleBtn.addEventListener('click', () => {
        audio.toggleSfx();
      });
    }

    // Unlock firework Web Audio on first user gesture anywhere
    ['pointerdown', 'keydown'].forEach((evt) => {
      window.addEventListener(
        evt,
        () => {
          audio.unlockOnGesture();
        },
        { once: true, passive: true }
      );
    });

    // Interactive firework bursts on background pointerdown
    document.addEventListener(
      'pointerdown',
      (e) => {
        audio.unlockOnGesture();
        if (e.target.closest('button, a')) return;
        fx.launchSalvo(e.clientX, e.clientY, 3);
      },
      { passive: true }
    );
  }

  bootstrap();
})();
