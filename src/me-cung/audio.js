// Lightweight synthesized Web Audio SFX for Xe tăng mê cung.
// Unlocked on first user gesture; toggleable at any time.

export function createMazeAudio() {
  let ctx = null;
  let enabled = true;
  let lastShotMs = 0;
  let lastHitMs = 0;
  let lastBlockMs = 0;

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

  function playShot(isMine = false) {
    const now = performance.now();
    if (!isMine && now - lastShotMs < 140) return;
    lastShotMs = now;
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(isMine ? 360 : 280, t);
      osc.frequency.exponentialRampToValueAtTime(95, t + 0.085);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(isMine ? 0.075 : 0.032, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.095);
    } catch { /* Ignore blocked audio */ }
  }

  function playHit(isVictimMe = false) {
    const now = performance.now();
    if (now - lastHitMs < 65) return;
    lastHitMs = now;
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = isVictimMe ? 'sawtooth' : 'square';
      osc.frequency.setValueAtTime(isVictimMe ? 210 : 420, t);
      osc.frequency.exponentialRampToValueAtTime(isVictimMe ? 78 : 165, t + 0.11);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(isVictimMe ? 0.08 : 0.045, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.125);
    } catch { /* Ignore blocked audio */ }
  }

  function playBlocked() {
    const now = performance.now();
    if (now - lastBlockMs < 90) return;
    lastBlockMs = now;
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(680, t);
      osc.frequency.exponentialRampToValueAtTime(980, t + 0.07);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.055, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.095);
    } catch { /* Ignore blocked audio */ }
  }

  function playGift() {
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const notes = [523.25, 659.25, 880];
      notes.forEach((freq, i) => {
        const t = audio.currentTime + i * 0.06;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.08, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start(t);
        osc.stop(t + 0.17);
      });
    } catch { /* Ignore blocked audio */ }
  }

  function playElim() {
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, t);
      osc.frequency.exponentialRampToValueAtTime(48, t + 0.42);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.46);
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
    playShot,
    playHit,
    playBlocked,
    playGift,
    playElim,
    playFinish,
  };
}
