// Lightweight synthesized Web Audio SFX for Xây lâu đài bắn ná.

export function createCastleAudio() {
  let ctx = null;
  let enabled = true;
  let lastCrackMs = 0;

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

  function unlock() {
    ensure();
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    return enabled;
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
      gain.gain.linearRampToValueAtTime(vol, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.02);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    } catch { /* Ignore blocked audio */ }
  }

  return {
    isEnabled: () => enabled,
    setEnabled,
    unlock,
    playGrab: () => tone('triangle', 260, 420, 0.08, 0.1),
    playDrop: () => {
      tone('sine', 392, 523.25, 0.09, 0.1);
      tone('sine', 523.25, 659.25, 0.1, 0.09, 0.06);
    },
    playPlace: () => tone('triangle', 190, 120, 0.07, 0.09),
    playShoot: (power = 0.7) => {
      const p = Math.max(0.2, Math.min(1, power));
      tone('triangle', 200 + p * 80, 440 + p * 190, 0.085, 0.1 + p * 0.03);
    },
    playBounce: (intensity = 0.6) => {
      const k = Math.max(0.25, Math.min(1, intensity));
      tone('sine', 150 + k * 70, 90, 0.045, 0.045 * k);
    },
    playWall: () => tone('sine', 230, 140, 0.055, 0.07),
    playCrack: () => {
      const now = performance.now();
      if (now - lastCrackMs < 70) return;
      lastCrackMs = now;
      tone('square', 220, 110, 0.07, 0.06);
    },
    playTick: (go = false) => tone('sine', go ? 880 : 587, go ? 1175 : 587, go ? 0.22 : 0.09, go ? 0.12 : 0.08),
    playBreak: () => {
      tone('sawtooth', 190, 62, 0.16, 0.095);
      tone('triangle', 420, 140, 0.1, 0.06, 0.02);
    },
    playExplosion: () => {
      tone('sawtooth', 135, 36, 0.28, 0.14);
      tone('triangle', 260, 72, 0.22, 0.09, 0.02);
    },
    playReward: (rare = false) => {
      const notes = rare ? [587.33, 783.99, 987.77, 1318.5] : [523.25, 659.25, 880];
      notes.forEach((f, idx) => tone('triangle', f, f * 1.04, 0.15, 0.11, idx * 0.055));
    },
    playFinish: () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        tone('triangle', freq, freq, 0.42, 0.1, idx * 0.11);
      });
    },
  };
}
