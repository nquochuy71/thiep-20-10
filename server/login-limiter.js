const windowMs = 60_000;
const maximum = 5;
const localAttempts = new Map();

function reserveLocally() {
  const now = Date.now();
  for (const [token, timestamp] of localAttempts) {
    if (timestamp <= now - windowMs) localAttempts.delete(token);
  }
  if (localAttempts.size >= maximum) {
    return { retryAfter: Math.max(1, Math.ceil((localAttempts.values().next().value + windowMs - now) / 1000)) };
  }
  const token = crypto.randomUUID();
  localAttempts.set(token, now);
  return { release: () => localAttempts.delete(token) };
}

async function bucketFor(request, secret) {
  // Vercel overwrites this header at its edge. Ignore user-controlled alternatives.
  const peer = request.headers.get('x-vercel-forwarded-for')?.split(',', 1)[0]?.trim() || 'unknown';
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(`thiep-login-v1:${peer.slice(0, 64)}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function reserveLoginAttempt(request, config, { local = false } = {}) {
  if (local && !config.serverKey) return reserveLocally();
  if (!config.serverKey) return { missingConfig: true };
  const bucket = await bucketFor(request, config.secret);
  const token = crypto.randomUUID();
  const headers = { apikey: config.serverKey, 'Content-Type': 'application/json' };
  if (config.serverKey.startsWith('eyJ')) headers.Authorization = `Bearer ${config.serverKey}`;
  const call = async (name) => {
    const response = await fetch(`${config.url}/rest/v1/rpc/${name}`, {
      method: 'POST', headers, signal: AbortSignal.timeout(6500), redirect: 'error',
      body: JSON.stringify({ p_bucket: bucket, p_attempt: token }),
    });
    if (!response.ok) throw new Error('Login limiter database request failed');
    return response;
  };

  const retryAfter = await (await call('thiep_reserve_login')).json();
  if (!Number.isInteger(retryAfter) || retryAfter < 0) throw new Error('Invalid login limiter result');
  return retryAfter ? { retryAfter } : { release: () => call('thiep_release_login').catch(() => {}) };
}
