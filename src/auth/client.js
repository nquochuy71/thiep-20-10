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

crossTab?.addEventListener('message', ({ data }) => { if (data === 'signed-out') invalidate(); });

export async function requestSession(action, fields = {}) {
  const send = async () => {
    const response = await fetch('/api/session', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...fields, action }) });
    const data = await response.json().catch(() => ({}));
    if ((action === 'status' || action === 'access') && [401, 403].includes(response.status)) return null;
    if (!response.ok) throw new Error(data.error || 'auth_unavailable');
    return data;
  };
  return navigator.locks ? navigator.locks.request('thiep-session', send) : send();
}

export async function getAccessToken() {
  if (expired) return null;
  if (access && Date.now() < access.checkAfter && Date.now() < access.accessExpiresAt) return access.accessToken;
  if (!accessRequest) {
    const version = sessionVersion;
    accessRequest = requestSession('access').then((data) => {
      if (version !== sessionVersion) return null;
      if (!data) { invalidate(); return null; }
      access = { ...data, checkAfter: Math.min(Date.now() + 60_000, data.accessExpiresAt - 15_000) };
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

export function watchPublicSession(onChange = () => {}) {
  let signedIn;
  let statusRequest;
  let statusVersion = 0;
  const refresh = () => {
    if (document.hidden || statusRequest) return;
    const version = statusVersion;
    statusRequest = requestSession('status').then((session) => {
      if (version !== statusVersion || Boolean(session) === signedIn) return;
      signedIn = Boolean(session);
      onChange(signedIn);
    }).catch(() => {}).finally(() => { statusRequest = null; });
  };

  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', ({ persisted }) => { if (persisted) refresh(); });
  window.addEventListener('thiep-session-expired', () => {
    statusVersion += 1;
    signedIn = false;
    onChange(false);
  });
  setInterval(() => { if (signedIn !== false) refresh(); }, 60_000);
  refresh();
}

export function guardProtectedPage({ needsAccess = false } = {}) {
  removeLegacySession();
  window.addEventListener('thiep-session-expired', requireLogin, { once: true });
  let expiryTimer;
  let statusRequest;
  function check() {
    if (statusRequest) return statusRequest;
    statusRequest = (needsAccess ? getAccessToken().then((token) => token ? access : null) : requestSession('status'))
      .then((session) => {
        if (!session) { invalidate(); return null; }
        clearTimeout(expiryTimer);
        expiryTimer = setTimeout(() => invalidate(), Math.max(0, session.expiresAt - Date.now()));
        return session;
      }).finally(() => { statusRequest = null; });
    return statusRequest;
  }
  const recheck = () => { if (!document.hidden) void check().catch(() => {}); };
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('pageshow', ({ persisted }) => { if (persisted) recheck(); });
  setInterval(recheck, 60_000);
  return check();
}
