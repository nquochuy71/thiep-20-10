import { signInPath } from '../../server/routes.js';

let access;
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
  sessionVersion += 1;
  if (!expired) {
    expired = true;
    if (notify) window.dispatchEvent(new Event('thiep-session-expired'));
  }
}

crossTab?.addEventListener('message', ({ data }) => {
  if (data === 'signed-out') invalidate();
  if (data === 'signed-in') {
    sessionVersion += 1;
    access = null;
    expired = false;
    window.dispatchEvent(new Event('thiep-session-started'));
  }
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
      // Keep client timers independent of the device's wall clock.
      data.deadline = performance.now() + (data.expiresAt - data.serverNow);
    }
    if (action === 'login') crossTab?.postMessage('signed-in');
    return data;
  };
  return navigator.locks ? navigator.locks.request('thiep-session', send) : send();
}

export async function getAccessToken() {
  if (expired) return null;
  if (access && performance.now() < access.checkAfter) return access.accessToken;
  if (!accessRequest) {
    const version = sessionVersion;
    accessRequest = requestSession('access').then((data) => {
      if (version !== sessionVersion) return null;
      if (!data) { invalidate(); return null; }
      if (access && access.userId !== data.userId) {
        invalidate(false);
        location.reload();
        return null;
      }
      access = { ...data, checkAfter: performance.now() + Math.min(60_000, data.accessExpiresAt - data.serverNow - 15_000) };
      return data.accessToken;
    }).finally(() => { accessRequest = null; });
  }
  return accessRequest;
}

export async function signOut() {
  await requestSession('logout');
  invalidate(false);
  crossTab?.postMessage('signed-out');
  location.replace('/');
}

export function requireLogin() {
  location.replace(signInPath(location.pathname));
}

export function watchPublicSession(onChange = () => {}, onError = () => {}) {
  let signedIn;
  let statusRequest;
  let statusVersion = 0;
  const refresh = () => {
    if (document.hidden || statusRequest) return;
    const version = statusVersion;
    statusRequest = requestSession('status').then((session) => {
      if (version !== statusVersion) return;
      signedIn = Boolean(session);
      onChange(signedIn, session?.isAdmin === true);
    }).catch(() => {
      if (version === statusVersion) onError();
    }).finally(() => {
      statusRequest = null;
      if (version !== statusVersion) refresh();
    });
  };

  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('thiep-session-started', () => {
    statusVersion += 1;
    refresh();
  });
  window.addEventListener('pageshow', ({ persisted }) => { if (persisted) refresh(); });
  window.addEventListener('thiep-session-expired', () => {
    statusVersion += 1;
    signedIn = false;
    onChange(false);
  });
  setInterval(() => { if (signedIn !== false) refresh(); }, 60_000);
  refresh();
  return refresh;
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
