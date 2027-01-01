// Lightweight synthesized Web Audio SFX for Bóng nảy.

export function createBounceAudio() {
  let ctx = null;
  let enabled = true;
  let lastHitMs = 0;
  let lastWallMs = 0;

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

  function playHit() {
    const now = performance.now();
    if (now - lastHitMs < 95) return;
    lastHitMs = now;
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(320 + Math.random() * 60, t);
      osc.frequency.exponentialRampToValueAtTime(640, t + 0.055);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.1);
    } catch { /* Ignore blocked audio */ }
  }

  function playWall() {
    const now = performance.now();
    if (now - lastWallMs < 65) return;
    lastWallMs = now;
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(190, t);
      osc.frequency.exponentialRampToValueAtTime(115, t + 0.05);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.075, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.075);
    } catch { /* Ignore blocked audio */ }
  }

  function playServe() {
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const t = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(280, t);
      osc.frequency.exponentialRampToValueAtTime(560, t + 0.12);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.16);
    } catch { /* Ignore blocked audio */ }
  }

  function playGoal(isMeScored = false) {
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      const notes = isMeScored ? [440, 554.37, 659.25] : [300, 220];
      notes.forEach((freq, i) => {
        const t = audio.currentTime + i * 0.08;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = isMeScored ? 'triangle' : 'sawtooth';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(isMeScored ? 0.12 : 0.08, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start(t);
        osc.stop(t + 0.36);
      });
    } catch { /* Ignore blocked audio */ }
  }

  function playFinish() {
    const audio = ensure();
    if (!audio || audio.state !== 'running') return;
    try {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const t = audio.currentTime + idx * 0.11;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.44);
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
    playHit,
    playWall,
    playServe,
    playGoal,
    playFinish,
  };
}
