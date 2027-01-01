// Synthesized Web Audio SFX for Bắt động vật (lasso whoosh, snare, rising tug tap, catch fanfare).

export function createSafariAudio() {
  let ctx = null;
  let enabled = true;
  let lastTugMs = 0;

  function ensure() {
    if (!enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      ctx ??= new AudioCtx();
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  }

  function tone(type, startFreq, endFreq, dur, vol, delay = 0) {
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime + delay;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, t);
      if (endFreq !== startFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.02);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    } catch { /* Ignore blocked audio */ }
  }

  return {
    isEnabled: () => enabled,
    setEnabled(next) {
      enabled = Boolean(next);
      return enabled;
    },
    unlock: () => ensure(),
    playThrow: () => {
      tone('sine', 260, 620, 0.09, 0.1);
      tone('triangle', 420, 240, 0.08, 0.06, 0.04);
    },
    playHook: () => {
      tone('triangle', 340, 680, 0.08, 0.12);
      tone('sine', 680, 880, 0.09, 0.09, 0.05);
    },
    playTug: (progress = 0.3) => {
      const now = performance.now();
      if (now - lastTugMs < 42) return;
      lastTugMs = now;
      const base = 240 + Math.max(0, Math.min(1, progress)) * 340;
      tone('triangle', base, base * 1.18, 0.045, 0.09);
    },
    playRelease: () => tone('sine', 340, 170, 0.1, 0.08),
    playCatch: (points = 10) => {
      const big = points >= 30;
      const notes = big ? [523.25, 659.25, 783.99, 1046.5] : [440, 587.33, 783.99];
      notes.forEach((f, idx) => tone('triangle', f, f * 1.02, 0.16, 0.11, idx * 0.065));
    },
    playFinish: () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        tone('triangle', freq, freq, 0.4, 0.1, idx * 0.11);
      });
    },
  };
}
