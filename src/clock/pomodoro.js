const storageKey = 'thiep_pomodoro_v1';
const minute = 60_000;
const defaults = { focus: 25, rest: 2, autoRest: true, sound: true };

export function validPomodoroMinutes(value) {
  return Number.isInteger(value) && value >= 1 && value <= 120;
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey)) ?? {};
    return {
      focus: validPomodoroMinutes(saved.focus) ? saved.focus : defaults.focus,
      rest: validPomodoroMinutes(saved.rest) ? saved.rest : defaults.rest,
      autoRest: typeof saved.autoRest === 'boolean' ? saved.autoRest : defaults.autoRest,
      sound: typeof saved.sound === 'boolean' ? saved.sound : defaults.sound,
    };
  } catch {
    return { ...defaults };
  }
}

export function createPomodoro({ onChange, onComplete }) {
  const settings = loadSettings();
  let phase = 'focus';
  let availableMs = settings.focus * minute;
  let deadline = null;
  let timeout;

  function remaining() {
    return deadline === null ? availableMs : Math.max(0, deadline - Date.now());
  }

  function snapshot() {
    const remainingMs = remaining();
    return {
      phase, remainingMs, running: deadline !== null,
      paused: deadline === null && remainingMs < settings[phase] * minute,
    };
  }

  function armTimeout() {
    clearTimeout(timeout);
    if (deadline !== null) timeout = setTimeout(advance, remaining());
  }

  function advance() {
    if (deadline === null) return;
    if (remaining() > 0) {
      armTimeout();
      return;
    }
    const completed = phase;
    phase = completed === 'focus' ? 'rest' : 'focus';
    availableMs = settings[phase] * minute;

    if (completed === 'focus' && settings.autoRest) {
      deadline += availableMs;
      if (deadline <= Date.now()) {
        // The entire break elapsed while the browser was asleep. Prepare the next focus.
        phase = 'focus';
        availableMs = settings.focus * minute;
        deadline = null;
      }
    } else {
      deadline = null;
    }
    armTimeout();
    onComplete(completed, snapshot());
    onChange();
  }

  function start() {
    if (deadline !== null) return;
    deadline = Date.now() + availableMs;
    armTimeout();
    onChange();
  }

  function pause() {
    if (deadline === null) return;
    const remainingMs = remaining();
    if (remainingMs === 0) {
      advance();
      return;
    }
    availableMs = remainingMs;
    deadline = null;
    armTimeout();
    onChange();
  }

  function reset() {
    phase = 'focus';
    availableMs = settings.focus * minute;
    deadline = null;
    armTimeout();
    onChange();
  }

  function save(patch) {
    Object.assign(settings, patch);
    try { localStorage.setItem(storageKey, JSON.stringify(settings)); }
    catch { /* Settings remain available while the page is open. */ }
  }

  return { settings, snapshot, start, pause, reset, advance, save };
}
