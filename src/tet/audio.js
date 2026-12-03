const YOUTUBE_VIDEO_ID = 'bPrlvV2t_9c';

export function createTetAudioController(onStateChange = () => {}) {
  let ctx = null;
  let masterGain = null;
  let noiseBuffer = null;

  let sfxEnabled = true;
  let musicEnabled = false;
  let audioUnlocked = false;
  let lastBurstAudioTime = 0;

  let ytPlayer = null;
  let ytReady = false;
  let ytPendingPlay = false;
  let ytErrorCode = null;
  let ytScriptLoading = false;

  function emitState() {
    onStateChange({
      sfxEnabled,
      musicEnabled,
      audioUnlocked,
      ytReady,
      ytErrorCode,
    });
  }

  function ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!ctx) {
      ctx = new AudioCtx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-16, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, ctx.currentTime);
      compressor.release.setValueAtTime(0.22, ctx.currentTime);

      masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.75, ctx.currentTime);

      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      // 2 seconds of reusable white noise for launches, booms & crackles
      const length = ctx.sampleRate * 2;
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    if (ctx.state === 'suspended') {
      ctx.resume().then(() => {
        audioUnlocked = true;
        emitState();
      }).catch(() => {});
    } else if (ctx.state === 'running' && !audioUnlocked) {
      audioUnlocked = true;
      emitState();
    }

    return ctx;
  }

  function createPanner(xNorm) {
    if (!ctx || typeof ctx.createStereoPanner !== 'function') return masterGain;
    const panner = ctx.createStereoPanner();
    const clamped = Math.max(-0.75, Math.min(0.75, (xNorm - 0.5) * 1.4));
    panner.pan.setValueAtTime(clamped, ctx.currentTime);
    panner.connect(masterGain);
    return panner;
  }

  function playLaunchWhoosh(xNorm = 0.5) {
    if (!sfxEnabled || !ctx || ctx.state !== 'running' || !noiseBuffer) return;

    const now = ctx.currentTime;
    const out = createPanner(xNorm);

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.playbackRate.setValueAtTime(0.9 + Math.random() * 0.25, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(3.2, now);
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(1250, now + 0.55);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.028, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);

    src.start(now, Math.random() * 0.8, 0.6);
  }

  function triggerCrackle(delaySec, xNorm, out) {
    if (!ctx || !noiseBuffer) return;
    const start = ctx.currentTime + delaySec;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200 + Math.random() * 2400, start);
    filter.Q.setValueAtTime(4.5, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(0.045 + Math.random() * 0.03, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.075);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);

    src.start(start, Math.random() * 1.4, 0.09);
  }

  function playExplosionSound(type = 'peony', xNorm = 0.5) {
    if (!sfxEnabled || !ctx || ctx.state !== 'running' || !noiseBuffer) return;

    let now = ctx.currentTime;
    if (now - lastBurstAudioTime < 0.055) {
      now = lastBurstAudioTime + 0.055;
    }
    lastBurstAudioTime = now;

    const out = createPanner(xNorm);
    const isHeavy = type === 'peony' || type === 'chrysanthemum' || type === 'doubleRing';
    const hasCrackles =
      type === 'willow' || type === 'crossette' || type === 'blossom' || type === 'spiral';

    // 1. Soft aerial sub-thump
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isHeavy ? 112 : 138, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (isHeavy ? 0.28 : 0.19));

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(isHeavy ? 0.19 : 0.13, now + 0.012);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + (isHeavy ? 0.34 : 0.24));

    osc.connect(oscGain);
    oscGain.connect(out);
    osc.start(now);
    osc.stop(now + 0.38);

    // 2. Filtered aerial bloom noise
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.playbackRate.setValueAtTime(0.85 + Math.random() * 0.25, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isHeavy ? 1750 : 2100, now);
    filter.frequency.exponentialRampToValueAtTime(210, now + (isHeavy ? 0.65 : 0.45));

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.linearRampToValueAtTime(isHeavy ? 0.17 : 0.12, now + 0.015);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + (isHeavy ? 0.72 : 0.48));

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(out);
    noise.start(now, Math.random() * 0.9, 0.78);

    // 3. Staggered sparkles / crossette secondary pops
    if (hasCrackles) {
      const count = type === 'crossette' ? 6 : 4;
      for (let i = 0; i < count; i++) {
        triggerCrackle(0.16 + i * 0.085 + Math.random() * 0.05, xNorm, out);
      }
    }
  }

  function loadYouTubePlayer() {
    if (ytPlayer || ytScriptLoading) return;
    ytScriptLoading = true;

    let mount = document.getElementById('ytMusicHost');
    if (!mount) {
      mount = document.createElement('div');
      mount.id = 'ytMusicHost';
      mount.setAttribute('aria-hidden', 'true');
      mount.style.cssText =
        'position:fixed;bottom:0;left:0;width:200px;height:200px;opacity:0.001;pointer-events:none;z-index:-1;overflow:hidden;';
      document.body.appendChild(mount);
    }

    const createPlayer = () => {
      if (ytPlayer || !window.YT?.Player) return;
      ytPlayer = new window.YT.Player('ytMusicHost', {
        width: '200',
        height: '200',
        videoId: YOUTUBE_VIDEO_ID,
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          loop: 1,
          playlist: YOUTUBE_VIDEO_ID,
          playsinline: 1,
          rel: 0,
        },
        events: {
          onReady(e) {
            ytReady = true;
            ytErrorCode = null;
            e.target.setVolume(48);
            if (ytPendingPlay && musicEnabled) {
              e.target.playVideo();
            }
            emitState();
          },
          onStateChange(e) {
            // Ensure seamless loop fallback if YouTube player ends
            if (e.data === window.YT?.PlayerState?.ENDED && musicEnabled) {
              e.target.seekTo(0);
              e.target.playVideo();
            }
          },
          onError(e) {
            ytErrorCode = e.data;
            musicEnabled = false;
            ytPendingPlay = false;
            emitState();
          },
        },
      });
    };

    if (window.YT?.Player) {
      createPlayer();
      return;
    }

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      createPlayer();
    };

    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      ytErrorCode = 'network';
      musicEnabled = false;
      emitState();
    };
    document.head.appendChild(script);
  }

  function unlockOnGesture() {
    ensureAudioContext();
  }

  function toggleSfx() {
    ensureAudioContext();
    sfxEnabled = !sfxEnabled;
    emitState();
    return sfxEnabled;
  }

  function toggleMusic() {
    ensureAudioContext();
    loadYouTubePlayer();

    if (ytErrorCode) {
      // Retry initializing if previous embed failed
      ytErrorCode = null;
    }

    musicEnabled = !musicEnabled;
    if (musicEnabled) {
      if (ytReady && ytPlayer) {
        ytPlayer.setVolume(48);
        ytPlayer.playVideo();
      } else {
        ytPendingPlay = true;
      }
    } else {
      ytPendingPlay = false;
      if (ytReady && ytPlayer) {
        ytPlayer.pauseVideo();
      }
    }

    emitState();
    return musicEnabled;
  }

  function startMusicIfAllowed() {
    if (musicEnabled || ytErrorCode) return;
    loadYouTubePlayer();
    musicEnabled = true;
    ytPendingPlay = true;
    if (ytReady && ytPlayer) {
      ytPlayer.setVolume(48);
      ytPlayer.playVideo();
    }
    emitState();
  }

  return {
    unlockOnGesture,
    playLaunchWhoosh,
    playExplosionSound,
    toggleSfx,
    toggleMusic,
    startMusicIfAllowed,
    loadYouTubePlayer,
    getState: () => ({
      sfxEnabled,
      musicEnabled,
      audioUnlocked,
      ytReady,
      ytErrorCode,
    }),
  };
}
