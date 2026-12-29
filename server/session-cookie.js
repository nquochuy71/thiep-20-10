const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decode(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (character) => character.charCodeAt(0));
}

export function validSessionSecret(secret) {
  return /^[0-9a-f]{64}$/i.test(secret ?? '');
}

async function encryptionKey(secret) {
  if (!validSessionSecret(secret)) throw new Error('Missing or invalid SESSION_COOKIE_SECRET');
  const bytes = Uint8Array.from(secret.match(/../g), (byte) => parseInt(byte, 16));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function sealSession(session, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionKey(secret),
    encoder.encode(JSON.stringify(session)));
  return `v1.${encode(iv)}.${encode(new Uint8Array(ciphertext))}`;
}

function cookieName(url) {
  return url.protocol === 'https:' ? '__Host-thiep_session' : 'thiep_session_dev';
}

export async function readSessionCookie(request, secret, now = Date.now()) {
  const name = cookieName(new URL(request.url));
  const prefix = `${name}=`;
  const value = request.headers.get('cookie')?.split(';').map((entry) => entry.trim())
    .find((entry) => entry.startsWith(prefix))?.slice(prefix.length);
  if (!value || value.length > 4096) return null;

  const parts = value.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  try {
    const iv = decode(parts[1]);
    if (iv.byteLength !== 12) return null;
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await encryptionKey(secret), decode(parts[2]));
    const session = JSON.parse(decoder.decode(plaintext));
    if (typeof session.accessToken !== 'string' || typeof session.refreshToken !== 'string'
      || !Number.isFinite(session.accessExpiresAt) || !Number.isFinite(session.expiresAt)
      || session.expiresAt <= now || session.expiresAt > now + 7 * DAY) return null;
    return session;
  } catch {
    return null;
  }
}

export function sessionCookie(request, value = '', expiresAt = 0, persistent = true) {
  const url = new URL(request.url);
  const lifetime = persistent ? `; Max-Age=${Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))}` : '';
  return `${cookieName(url)}=${value}; Path=/; HttpOnly; SameSite=Lax${lifetime}${url.protocol === 'https:' ? '; Secure' : ''}`;
}
