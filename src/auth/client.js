import { signInPath } from '../../server/routes.js';
import { clearView, saveView } from './view.js';

let access;
let warmup;
let started = false;
let accessRequest;
let expired = false;
let sessionVersion = 0;
const crossTab = typeof BroadcastChannel === 'function' ? new BroadcastChannel('thiep-auth-v1') : null;

export function removeLegacySession() {
  try {
    const project = new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split('.')[0];
    localStorage.removeItem(`sb-${project}-auth-token`);
  } catch { /* The browser may block access to local storage. */ }
}

function invalidate(notify = true) {
  access = null;
  accessRequest = warmup = null;
  clearView();
  sessionVersion += 1;
  if (!expired) {
    expired = true;
    if (notify) window.dispatchEvent(new Event('thiep-session-expired'));
  }
}

function announce(change) {
  if (crossTab) crossTab.postMessage(change);
  else {
    try { localStorage.setItem('thiep-auth-event', change + ':' + Date.now()); } catch { /* Polling remains available. */ }
  }
}

function receive(change) {
  if (change === 'signed-out') invalidate();
  if (change === 'signed-in') {
    sessionVersion += 1;
    access = null;
    accessRequest = warmup = null;
    expired = false;
    window.dispatchEvent(new Event('thiep-session-started'));
  }
}
crossTab?.addEventListener('message', ({ data }) => receive(data));
if (!crossTab) window.addEventListener('storage', event => {
  if (event.key === 'thiep-auth-event') receive(event.newValue?.split(':')[0]);
});

export async function requestSession(action, fields = {}) {
  const send = async () => {
    const read = action === 'status' || action === 'access';
    const response = await fetch('/api/session', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      signal: AbortSignal.timeout?.(read ? 18_000 : 30_000), redirect: 'error',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...fields, action }) });
    const data = await response.json();
    if (read && ((response.status === 401 && ['not_signed_in', 'invalid_credentials'].includes(data.error))
      || (response.status === 403 && data.error === 'account_inactive'))) return null;
    if (!response.ok) throw new Error(data.error || 'auth_unavailable');
    if (read) {
      if (!data.userId || !Number.isFinite(data.expiresAt) || !Number.isFinite(data.serverNow)
        || (action === 'access' && (!data.accessToken || !Number.isFinite(data.accessExpiresAt)))) {
        throw new Error('auth_unavailable');
      }
    }
    if (read || action === 'login') {
      // Keep client timers independent of the device's wall clock.
      const now = performance.now();
      data.deadline = now + (data.expiresAt - data.serverNow);
      if (action === 'access') data.tokenDeadline = now + (data.accessExpiresAt - data.serverNow);
    }
    if (action === 'login') {
      saveView(data);
      announce('signed-in');
    }
    return data;
  };
  return navigator.locks ? navigator.locks.request('thiep-session', send) : send();
}

// Start the session round trip while the larger game and UI modules download.
// The guard consumes this promise and owns redirects, including on an early 401.
export function warmSession() {
  if (started || warmup || expired) return;
  warmup = requestSession('access');
  warmup.catch(() => {});
}

function accessSession(force = false) {
  started = true;
  if (accessRequest) return accessRequest;
  if (!force && access && performance.now() < access.checkAfter) return Promise.resolve(access);
  const version = sessionVersion;
  const read = warmup ? warmup.then(data => {
    // A background tab may not consume its preload until much later.
    if (version !== sessionVersion) throw new Error('session_changed');
    if (data && data.tokenDeadline <= performance.now()) {
      return requestSession('access');
    }
    return data;
  }) : requestSession('access');
  warmup = null;
  const pending = read.then(data => {
    if (version !== sessionVersion) throw new Error('session_changed');
    if (!data) {
      invalidate();
      return null;
    }
    if (access && access.userId !== data.userId) {
      // Never continue an in-flight operation under another account.
      receive('signed-in');
      throw new Error('session_changed');
    }
    expired = false;
    access = { ...data, checkAfter: Math.min(data.deadline, performance.now() + 60_000, data.tokenDeadline - 15_000) };
    return access;
  }).finally(() => {
    if (accessRequest === pending) accessRequest = null;
  });
  accessRequest = pending;
  return pending;
}

export async function getAccessToken() {
  if (expired) return null;
  return (await accessSession())?.accessToken ?? null;
}

export function rememberMenu(menu) {
  if (access && !expired) saveView(access, menu);
}

export async function signOut() {
  await requestSession('logout');
  invalidate(false);
  announce('signed-out');
  location.replace('/');
}

export function requireLogin() {
  location.replace(signInPath(location.pathname));
}

export function watchPublicSession(onChange = () => {}, onError = () => {}) {
  let signedIn;
  let statusRequest;
  let refreshAgain = false;
  let expiryTimer;
  const refresh = (force = false) => {
    if (document.hidden) return;
    if (statusRequest) {
      if (force === true) refreshAgain = true;
      return;
    }
    const version = sessionVersion;
    statusRequest = accessSession(force === true).then(session => {
      if (version !== sessionVersion || !session) return;
      signedIn = true;
      clearTimeout(expiryTimer);
      expiryTimer = setTimeout(() => {
        if (!document.hidden) refresh(true);
      }, Math.max(1000, session.deadline - performance.now()));
      onChange(true, session.isAdmin === true, session.features, session.fun === true);
    }).catch(() => {
      if (version === sessionVersion) onError();
    }).finally(() => {
      statusRequest = null;
      if (refreshAgain) {
        refreshAgain = false;
        refresh(true);
      }
    });
  };

  document.addEventListener('visibilitychange', () => refresh());
  window.addEventListener('online', () => refresh(true));
  window.addEventListener('thiep-session-started', () => refresh(true));
  window.addEventListener('pageshow', ({ persisted }) => { if (persisted) refresh(true); });
  window.addEventListener('thiep-session-expired', () => {
    clearTimeout(expiryTimer);
    signedIn = false;
    onChange(false);
  });
  setInterval(() => { if (signedIn !== false) refresh(); }, 60_000);
  refresh();
  return () => refresh(true);
}

export function guardProtectedPage({ needsAccess = false } = {}) {
  removeLegacySession();
  window.addEventListener('thiep-session-expired', requireLogin, { once: true });
  if (needsAccess) window.addEventListener('thiep-session-started', () => location.reload(), { once: true });
  let expiryTimer;
  let statusRequest;
  function check() {
    if (statusRequest) return statusRequest;
    statusRequest = (needsAccess ? getAccessToken().then((token) => token ? access : null) : requestSession('status'))
      .then((session) => {
        if (!session) { invalidate(); return null; }
        clearTimeout(expiryTimer);
        expiryTimer = setTimeout(recheck, Math.max(1000, session.deadline - performance.now()));
        return session;
      }).finally(() => { statusRequest = null; });
    return statusRequest;
  }
  const recheck = () => { if (!document.hidden) void check().catch(() => {}); };
  window.addEventListener('online', recheck);
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return;
    if (access) access.checkAfter = 0;
    recheck();
  });
  setInterval(recheck, 60_000);
  return check();
}
