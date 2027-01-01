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
    playShoot: () => tone('triangle', 240, 540, 0.09, 0.12),
    playWall: () => tone('sine', 210, 130, 0.055, 0.065),
    playCrack: () => {
      const now = performance.now();
      if (now - lastCrackMs < 70) return;
      lastCrackMs = now;
      tone('square', 220, 110, 0.07, 0.06);
    },
    playBreak: () => {
      tone('sawtooth', 190, 62, 0.16, 0.095);
      tone('triangle', 420, 140, 0.1, 0.06, 0.02);
    },
    playFinish: () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        tone('triangle', freq, freq, 0.42, 0.1, idx * 0.11);
      });
    },
  };
}
