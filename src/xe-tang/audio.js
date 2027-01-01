// Lightweight synthesized Web Audio SFX for Xe tăng cán bóng.
// Unlocked on first user gesture; toggleable at any time.

export function createTankAudio() {
  let ctx = null;
  let enabled = true;
  let lastSpawnMs = 0;
  let lastPopMs = 0;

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

  function playSpawn() {
    const nowMs = performance.now();
    if (nowMs - lastSpawnMs < 180) return;
    lastSpawnMs = nowMs;
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, t);
      osc.frequency.exponentialRampToValueAtTime(520, t + 0.08);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.06, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.11);
    } catch { /* Ignore blocked audio */ }
  }

  function playPop(isMineVictim = false) {
    const nowMs = performance.now();
    if (nowMs - lastPopMs < 55) return;
    lastPopMs = nowMs;
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = isMineVictim ? 'sawtooth' : 'triangle';
      const base = isMineVictim ? 220 : 620 + Math.random() * 140;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(isMineVictim ? 90 : 190, t + 0.09);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(isMineVictim ? 0.08 : 0.14, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.11);
    } catch { /* Ignore blocked audio */ }
  }

  function playTick() {
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.055, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.085);
    } catch { /* Ignore blocked audio */ }
  }

  function playFinish() {
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const t = audio.currentTime + idx * 0.12;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start(t);
        osc.stop(t + 0.48);
      });
    } catch { /* Ignore blocked audio */ }
  }

  return {
    isEnabled: () => enabled,
    setEnabled,
    unlock,
    playSpawn,
    playPop,
    playTick,
    playFinish,
  };
}
