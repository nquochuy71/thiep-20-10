import { DAY, readSessionCookie, sealSession, sessionCookie, validSessionSecret } from './session-cookie.js';
import { protectedRoute, safeReturnPath, signInPath } from './routes.js';
import { reserveLoginAttempt } from './login-limiter.js';

const NO_STORE = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

function configuration(env) {
  const secret = env.SESSION_COOKIE_SECRET;
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const apiKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!validSessionSecret(secret) || !url || !apiKey) return null;
  try {
    const origin = new URL(url);
    if (origin.protocol !== 'https:' || origin.username || origin.password) return null;
    return { secret, url: origin.origin, apiKey,
      serverKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY };
  } catch { return null; }
}

async function upstream(config, path, { body, token, method = 'GET' } = {}) {
  return fetch(`${config.url}${path}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { apikey: config.apiKey, ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function exchange(config, grant, credentials, expiresAt) {
  const response = await upstream(config, `/auth/v1/token?grant_type=${grant}`, { method: 'POST', body: credentials });
  if (response.status === 429) return { error: 'too_many_attempts', status: 429 };
  if ([400, 401, 403, 422].includes(response.status)) return { error: 'invalid_credentials', status: 401 };
  if (!response.ok) throw new Error('Auth token exchange failed');

  const data = await response.json();
  if (!data.access_token || !data.refresh_token || !data.user?.id || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    throw new Error('Invalid Auth session response');
  }
  return { session: { accessToken: data.access_token, refreshToken: data.refresh_token, userId: data.user.id,
    accessExpiresAt: Date.now() + data.expires_in * 1000, expiresAt } };
}

async function loadActiveProfile(config, session) {
  const response = await upstream(config, '/rest/v1/rpc/thiep_check_active_profile', {
    token: session.accessToken, method: 'POST', body: {},
  });
  if (!response.ok) throw new Error('Auth profile check failed');
  const profile = await response.json();
  if (profile === null || profile?.is_active === false) return null;
  if (profile?.is_active !== true || profile.id !== session.userId) throw new Error('Invalid profile response');
  return profile;
}

async function currentSession(request, config, { minimumValidity = 30_000, checkProfile = true, statusOnly = false } = {}) {
  const original = await readSessionCookie(request, config.secret);
  if (!original) return { error: 'not_signed_in', status: 401 };
  let session = original;
  if (session.accessExpiresAt <= Date.now() + minimumValidity) {
    const refreshed = await exchange(config, 'refresh_token', { refresh_token: session.refreshToken }, original.expiresAt);
    if (!refreshed.session) return refreshed;
    session = refreshed.session;
    session.persistent = original.persistent;
    if (session.userId !== original.userId || session.expiresAt <= Date.now()) return { error: 'not_signed_in', status: 401 };
  }
  // Only the public UI may reuse the recent login check. Never skip authorization
  // on protected routes or when releasing an access token.
  if (statusOnly && Date.now() - session.loginCheckedAt < 15_000) return { session };
  const profile = checkProfile ? await loadActiveProfile(config, session) : null;
  if (session.expiresAt <= Date.now()) return { error: 'not_signed_in', status: 401 };
  if (checkProfile && !profile) return { error: 'account_inactive', status: 403 };
  return { session, profile, cookie: session !== original ? await saveSession(request, config, session) : null };
}

async function saveSession(request, config, session) {
  return sessionCookie(request, await sealSession(session, config.secret), session.expiresAt, session.persistent !== false);
}

function json(status, data, cookie) {
  return Response.json(data, { status, headers: { ...NO_STORE, ...(cookie ? { 'Set-Cookie': cookie } : {}) } });
}

// Presentation only. Route permissions and token releases still use a live profile.
function presentation(session, profile) {
  const isAdmin = profile ? profile.role === 'admin' : session.adminHint === true;
  const data = {
    expiresAt: session.expiresAt, serverNow: Date.now(), persistent: session.persistent !== false, isAdmin,
  };
  if (profile) {
    data.features = {
      games: isAdmin || profile.can_loto !== false || !!(profile.can_bau || profile.can_draw || profile.can_tien_len),
      tet: isAdmin || profile.can_tet !== false,
      clock: isAdmin || profile.can_clock !== false,
      wheel: isAdmin || profile.can_wheel !== false,
    };
    data.fun = isAdmin || profile.can_xe_tang === true || profile.can_bong_nay === true || profile.can_me_cung === true || profile.can_lau_dai === true || profile.can_bat_dong_vat === true;
  }
  return data;
}

async function revokeSession(config, session) {
  const response = await upstream(config, '/auth/v1/logout?scope=local', { method: 'POST', token: session.accessToken });
  if (!response.ok && ![401, 403, 404].includes(response.status)) throw new Error('Auth logout failed');
}

export async function handleSession(request, env, options = {}) {
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (request.headers.get('origin') !== new URL(request.url).origin) return json(403, { error: 'invalid_origin' });
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) return json(415, { error: 'invalid_request' });
  const config = configuration(env);
  if (!config) return json(503, { error: 'auth_not_configured' });

  let input;
  try {
    const text = await request.text();
    if (text.length > 4096) return json(413, { error: 'invalid_request' });
    input = JSON.parse(text);
  } catch { return json(400, { error: 'invalid_request' }); }

  try {
    if (input?.action === 'login') {
      const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
      if (!/^[a-z0-9_.-]{3,32}$/.test(username) || typeof input.password !== 'string'
        || !input.password || input.password.length > 128) return json(400, { error: 'invalid_credentials' });

      const attempt = await reserveLoginAttempt(request, config, options);
      if (attempt.missingConfig) return json(503, { error: 'login_limit_not_configured' });
      if (attempt.retryAfter) return Response.json({ error: 'too_many_attempts', retryAfter: attempt.retryAfter }, {
        status: 429, headers: { ...NO_STORE, 'Retry-After': String(attempt.retryAfter) },
      });

      const expiresAt = Date.now() + (input.remember === true ? 7 : 1) * DAY;
      let result;
      try {
        result = await exchange(config, 'password', { email: `${username}@tet.local`, password: input.password }, expiresAt);
      } catch (error) {
        await attempt.release();
        throw error;
      }
      if (!result.session) {
        if (result.status !== 401) await attempt.release();
        return json(result.status, { error: result.error });
      }
      const [profile] = await Promise.all([loadActiveProfile(config, result.session), attempt.release()]);
      if (!profile) {
        await revokeSession(config, result.session);
        return json(403, { error: 'account_inactive' });
      }
      result.session.persistent = input.remember === true;
      // Display hint for the short status cache only. Protected routes always check the live profile.
      result.session.adminHint = profile.role === 'admin';
      result.session.loginCheckedAt = Date.now();
      return json(200, presentation(result.session, profile), await saveSession(request, config, result.session));
    }
    if (input?.action === 'logout') {
      const result = await currentSession(request, config, { minimumValidity: 0, checkProfile: false });
      if (result.session) await revokeSession(config, result.session);
      else if (result.status === 429) return json(429, { error: result.error });
      return json(200, { ok: true }, sessionCookie(request));
    }
    if (input?.action !== 'status' && input?.action !== 'access') return json(400, { error: 'invalid_request' });

    const result = await currentSession(request, config, { statusOnly: input.action === 'status' });
    // A late response from a previous tab must not clear a newer login cookie.
    if (!result.session) return json(result.status, { error: result.error });
    const { session } = result;
    const data = { userId: session.userId, ...presentation(session, result.profile) };
    if (input.action === 'access') Object.assign(data, {
      accessToken: session.accessToken, accessExpiresAt: Math.min(session.accessExpiresAt, session.expiresAt),
    });
    return json(200, data, result.cookie);
  } catch {
    return json(503, { error: 'auth_unavailable' });
  }
}

export async function protectRequest(request, env) {
  const url = new URL(request.url);
  const route = protectedRoute(url.pathname);
  const login = /^\/dang-nhap(?:\.html)?\/?$/.test(url.pathname);
  if (!route && !login) return {};
  const config = configuration(env);
  const unavailable = () => new Response('Máy chủ chưa thể xác minh phiên đăng nhập. Vui lòng thử lại.', {
    status: 503, headers: { ...NO_STORE, 'Content-Type': 'text/plain; charset=utf-8' },
  });
  if (!config) return login ? { headers: NO_STORE } : { response: unavailable() };

  try {
    const result = await currentSession(request, config);
    if (login && result.session) {
      return { response: new Response(null, { status: 303, headers: { ...NO_STORE,
        Location: safeReturnPath(url.searchParams.get('next')), ...(result.cookie ? { 'Set-Cookie': result.cookie } : {}) } }) };
    }
    if (result.session) {
      const headers = { ...NO_STORE, ...(result.cookie ? { 'Set-Cookie': result.cookie } : {}) };
      const permission = {
        '/dong-ho': 'can_clock', '/dem-nguoc-tet': 'can_tet', '/api/time': 'can_tet',
        '/tro-choi-tet': 'can_loto', '/quay-so': 'can_wheel', '/bau-cua': 'can_bau',
        '/rut-tham': 'can_draw', '/tien-len': 'can_tien_len',
        '/xe-tang': 'can_xe_tang', '/bong-nay': 'can_bong_nay', '/me-cung': 'can_me_cung', '/lau-dai': 'can_lau_dai', '/bat-dong-vat': 'can_bat_dong_vat',
      }[route];
      const otherGames = result.profile.can_bau || result.profile.can_draw || result.profile.can_tien_len;
      const canFun = result.profile.can_xe_tang === true || result.profile.can_bong_nay === true || result.profile.can_me_cung === true || result.profile.can_lau_dai === true || result.profile.can_bat_dong_vat === true;
      const denied = route === '/tro-choi-vui-ve' ? !canFun
        : ['/bau-cua','/rut-tham','/tien-len','/xe-tang','/bong-nay','/me-cung','/lau-dai','/bat-dong-vat'].includes(route) ? result.profile[permission] !== true
        : result.profile[permission] === false && !(route === '/tro-choi-tet' && otherGames);
      if (result.profile.role !== 'admin' && (route === '/tai-khoan' || denied)) {
        if (route === '/api/time') return { response: json(403, { error: 'forbidden' }, result.cookie) };
        return { response: new Response(null, { status: 303, headers: { ...headers, Location: '/' } }) };
      }
      return { headers };
    }
    if (result.status === 429) return { response: json(429, { error: result.error }) };
    if (login) return { headers: NO_STORE };
    if (route === '/api/time') return { response: json(401, { error: 'not_signed_in' }) };
    return { response: new Response(null, { status: 303, headers: { ...NO_STORE,
      Location: signInPath(route) } }) };
  } catch {
    return { response: unavailable() };
  }
}
