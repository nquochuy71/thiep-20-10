import { ArrowLeft, ChevronRight, createIcons, Headphones, MoonStar, Music, RefreshCw, Sparkles, Sun, Volume2 } from 'lucide';
import { pad2 } from './lunar.js';
import { createFestiveEffects } from './effects.js';
import { createTimeSyncService } from './timeSync.js';
import { createTetAudioController } from './audio.js';

(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);

  const fxCanvas = $('#fxCanvas');
  const tabSolarBtn = $('#tabSolar');
  const tabLunarBtn = $('#tabLunar');
  const tabSolarSub = $('#tabSolarSub');
  const tabLunarSub = $('#tabLunarSub');
  const countdownPanel = $('#countdownPanel');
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

  const compareTarget = $('#compareTarget');
  const otherTarget = $('#otherTarget');
  const otherTime = $('#otherTime');
  const vnLunar = $('#vnLunar');

  const syncDot = $('#syncDot');
  const syncStatus = $('#syncStatus');
  const vnNowClock = $('#vnNowClock');
  const vnNowDates = $('#vnNowDates');
  const resyncBtn = $('#resyncBtn');
  const resyncLabel = $('#resyncLabel');
  const launchFireworks = $('#launchFireworks');

  const musicToggleBtn = $('#musicToggleBtn');
  const musicBtnLabel = $('#musicBtnLabel');
  const sfxToggleBtn = $('#sfxToggleBtn');
  const sfxBtnLabel = $('#sfxBtnLabel');

  let activeTab = 'solar'; // 'solar' | 'lunar'
  let lastRenderedSecond = -1;
  let lastValues = { days: null, hours: null, minutes: null, seconds: null };
  let lastTabTargetMs = { solar: null, lunar: null };
  let hiddenAtMs = 0;

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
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
    card.querySelector('.sr-only').textContent = nextText;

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
    const hasRemoteTime = sync.status === 'synced' || sync.status === 'partial';
    syncDot.classList.toggle('is-synced', hasRemoteTime);
    syncDot.classList.toggle('is-offline', sync.status === 'offline');
    setText(syncStatus, hasRemoteTime ? 'Đã đồng bộ' : sync.status === 'offline' ? 'Đang dùng giờ thiết bị' : 'Đang đồng bộ');
    syncStatus.title = sync.sourceLabel;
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
    setText(tabSolarSub, countdown.solar.targetDateStr);
    setText(tabLunarSub, countdown.lunar.targetDateStr);

    // Active header
    if (activeTab === 'solar') {
      setText(targetTitle, `Tết Dương lịch\n${countdown.solar.targetYear}`);
      setText(targetDateText, `00:00 · ${countdown.solar.targetWeekday}, ${countdown.solar.targetDateStr}`);
    } else {
      setText(targetTitle, `Tết Nguyên đán\n${countdown.lunar.canChi} ${countdown.lunar.targetYear}`);
      setText(targetDateText, `Mùng 1 tháng Giêng · ${countdown.lunar.targetDateStr}`);
    }

    // Celebration banner if today is 1/1 Solar or 1/1 Lunar
    if (activeTab === 'solar' && countdown.isTodaySolarNewYear) {
      setText(celebrationBanner, `Hôm nay là Tết Dương lịch ${countdown.currentSolar.year}. Chúc mừng năm mới!`);
      celebrationBanner.classList.remove('hidden');
    } else if (activeTab === 'lunar' && countdown.isTodayLunarNewYear) {
      setText(celebrationBanner, `Hôm nay là mùng 1 Tết ${countdown.currentLunar.canChi}. Chúc mừng năm mới!`);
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

    const other = activeTab === 'solar' ? countdown.lunar : countdown.solar;
    setText(otherTarget, activeTab === 'solar' ? 'Tết Nguyên đán' : 'Tết Dương lịch');
    setText(otherTime, formatCompactRemaining(other.remaining));

    // Verified Vietnam current time readout
    vnNowClock.textContent = countdown.currentSolar.timeStr;
    setText(vnNowDates, `${countdown.currentSolar.weekdayName}, ${countdown.currentSolar.dateStr}`);
    setText(vnLunar, `Âm lịch · ${countdown.currentLunar.dateStr} · ${countdown.currentLunar.canChi}`);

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
    tabSolarBtn.tabIndex = isSolar ? 0 : -1;
    tabLunarBtn.tabIndex = isSolar ? -1 : 0;

    countdownPanel.setAttribute('aria-labelledby', isSolar ? 'tabSolar' : 'tabLunar');

    // Smoothly flip cards from current tab numbers to the newly selected tab numbers
    renderCountdown(fx, timeService, true);

  }

  async function triggerSync(fx, timeService) {
    if (resyncBtn.disabled) return;
    resyncBtn.disabled = true;
    resyncLabel.textContent = 'Đang đồng bộ…';
    try {
      await timeService.sync();
      renderCountdown(fx, timeService, true);
    } finally {
      resyncBtn.disabled = false;
      resyncLabel.textContent = 'Đồng bộ giờ';
    }
  }

  function renderAudioControls(state) {
    if (musicToggleBtn && musicBtnLabel) {
      musicToggleBtn.setAttribute('aria-pressed', String(state.musicEnabled));
      if (state.ytErrorCode) {
        musicBtnLabel.textContent = 'Chưa phát được · bấm để thử lại';
      } else {
        musicBtnLabel.textContent = state.musicEnabled ? 'Đang bật' : 'Đang tắt';
      }
    }

    if (sfxToggleBtn && sfxBtnLabel) {
      sfxToggleBtn.setAttribute('aria-pressed', String(state.sfxEnabled));
      sfxBtnLabel.textContent = state.sfxEnabled ? 'Đang bật' : 'Đang tắt';
    }
  }

  function bootstrap() {
    createIcons({ icons: { ArrowLeft, ChevronRight, Headphones, MoonStar, Music, RefreshCw, Sparkles, Sun, Volume2 } });
    const audio = createTetAudioController(renderAudioControls);
    renderAudioControls(audio.getState());

    const fx = createFestiveEffects(fxCanvas, {
      ambient: false,
      onLaunch: (xNorm) => audio.playLaunchWhoosh(xNorm),
      onBurst: (type, xNorm) => audio.playExplosionSound(type, xNorm),
    });
    const timeService = createTimeSyncService();

    // Render immediately with monotonic clock while API verification finishes
    renderCountdown(fx, timeService, true);
    triggerSync(fx, timeService);

    // Schedule the next visible second against the synchronized clock.
    let tickTimer;
    function tick() {
      clearTimeout(tickTimer);
      if (document.hidden) return;
      renderCountdown(fx, timeService);
      tickTimer = setTimeout(tick, 1005 - timeService.getNowEpochMs() % 1000);
    }
    tick();

    // Periodic background re-sync every 5 minutes
    setInterval(() => { if (!document.hidden) triggerSync(fx, timeService); }, 5 * 60 * 1000);

    // Re-sync if tab was hidden for more than 90 seconds
    document.addEventListener('visibilitychange', () => {
      tick();
      if (document.hidden) {
        hiddenAtMs = Date.now();
      } else if (hiddenAtMs && Date.now() - hiddenAtMs > 90 * 1000) {
        triggerSync(fx, timeService);
      }
    });

    tabSolarBtn.addEventListener('click', () => switchTab('solar', fx, timeService));
    tabLunarBtn.addEventListener('click', () => switchTab('lunar', fx, timeService));
    compareTarget.addEventListener('click', () => {
      switchTab(activeTab === 'solar' ? 'lunar' : 'solar', fx, timeService);
      (activeTab === 'solar' ? tabSolarBtn : tabLunarBtn).focus({ preventScroll: true });
    });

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

    const soundMenu = document.querySelector('.tet-audio');
    document.addEventListener('pointerdown', event => {
      if (!soundMenu.contains(event.target)) soundMenu.open = false;
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && soundMenu.open) {
        soundMenu.open = false;
        soundMenu.querySelector('summary').focus();
      }
    });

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

    launchFireworks.addEventListener('click', () => {
      audio.unlockOnGesture();
      fx.launchSalvo(window.innerWidth * .5, window.innerHeight * .25, 4);
    });
  }

  bootstrap();
})();
