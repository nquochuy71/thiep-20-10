import test from 'node:test';
import assert from 'node:assert/strict';
import { handleSession, protectRequest } from '../server/session.js';
import { DAY, readSessionCookie, sealSession } from '../server/session-cookie.js';

const env = {
  SESSION_COOKIE_SECRET: 'ab'.repeat(32),
  SUPABASE_URL: 'https://auth.example.test',
  SUPABASE_PUBLISHABLE_KEY: 'test',
  SUPABASE_SECRET_KEY: 'test-server',
};
const origin = 'https://example.test';
const profile = { id: 'member', is_active: true };
const tokens = { user: profile, access_token: 'access', refresh_token: 'refresh', expires_in: 3600 };

function request(path, cookie = '', body) {
  return new Request(origin + path, {
    method: body ? 'POST' : 'GET', headers: { cookie, origin, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
}
const post = (action, cookie, fields) => handleSession(request('/api/session', cookie, { action, ...fields }), env);
const visit = (path, cookie) => protectRequest(request(path, cookie), env);
const login = (remember) => post('login', '', { username: 'member', password: 'dummy', remember });
const cookieOf = (response) => response.headers.get('set-cookie').split(';')[0];

function mockAuth(t, check = () => Response.json(profile)) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL(url).origin, env.SUPABASE_URL);
    const endpoint = url.split('/').at(-1);
    calls.push(endpoint);
    if (endpoint === 'thiep_check_active_profile') return check();
    if (endpoint === 'thiep_reserve_login') return Response.json(0);
    if (endpoint === 'thiep_release_login' || endpoint === 'logout?scope=local') return new Response(null);
    if (endpoint.startsWith('token?grant_type=')) return Response.json(tokens);
    throw new Error('Unexpected request');
  });
  return calls;
}

test('home admin link follows session role and cannot authorize a protected page', async t => {
  const user = { ...profile, role: 'admin' };
  mockAuth(t, () => Response.json(user));
  const cookie = cookieOf(await login(true));
  assert.equal((await (await post('status', cookie)).json()).isAdmin, true);
  user.role = 'player';
  assert.equal((await visit('/tai-khoan', cookie)).response.status, 303);
  const playerCookie = cookieOf(await login(true));
  assert.equal((await (await post('status', playerCookie)).json()).isAdmin, false);
});

test('feature permissions apply to direct URLs and admin tools', async t => {
  const user = { ...profile, role: 'player', can_clock: false, can_tet: false, can_wheel: false, can_loto: false };
  mockAuth(t, () => Response.json(user));
  const cookie = cookieOf(await login(true));
  for (const path of ['/dong-ho/index.html','/dem-nguoc-tet','/quay-so.html','/tro-choi-tet','/bau-cua','/tai-khoan']) {
    const { response } = await visit(path, cookie);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/');
  }
  assert.equal((await visit('/api/time', cookie)).response.status, 403);
  user.can_bau = true;
  assert.equal((await visit('/tro-choi-tet',cookie)).response, undefined);
  assert.equal((await visit('/bau-cua.html',cookie)).response, undefined);
  user.can_bau = false;
  assert.equal((await visit('/bau-cua',cookie)).response.status, 303);
  assert.equal((await visit('/rut-tham',cookie)).response.status, 303);
  user.can_draw = true;
  assert.equal((await visit('/tro-choi-tet',cookie)).response, undefined);
  assert.equal((await visit('/rut-tham.html',cookie)).response, undefined);
  user.can_draw = false;
  assert.equal((await visit('/rut-tham',cookie)).response.status, 303);
  assert.equal((await visit('/tien-len',cookie)).response.status, 303);
  user.can_tien_len = true;
  assert.equal((await visit('/tro-choi-tet',cookie)).response, undefined);
  assert.equal((await visit('/tien-len.html',cookie)).response, undefined);
  user.can_tien_len = false;
  assert.equal((await visit('/tien-len',cookie)).response.status, 303);
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response.status, 303);
  assert.equal((await visit('/xe-tang',cookie)).response.status, 303);
  user.can_xe_tang = true;
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response, undefined);
  assert.equal((await visit('/xe-tang.html',cookie)).response, undefined);
  user.can_xe_tang = false;
  assert.equal((await visit('/xe-tang',cookie)).response.status, 303);
  assert.equal((await visit('/bong-nay',cookie)).response.status, 303);
  user.can_bong_nay = true;
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response, undefined);
  assert.equal((await visit('/bong-nay.html',cookie)).response, undefined);
  assert.equal((await visit('/xe-tang',cookie)).response.status, 303);
  user.can_bong_nay = false;
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response.status, 303);
  assert.equal((await visit('/me-cung',cookie)).response.status, 303);
  user.can_me_cung = true;
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response, undefined);
  assert.equal((await visit('/me-cung.html',cookie)).response, undefined);
  assert.equal((await visit('/bong-nay',cookie)).response.status, 303);
  user.can_me_cung = false;
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response.status, 303);
  assert.equal((await visit('/lau-dai',cookie)).response.status, 303);
  user.can_lau_dai = true;
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response, undefined);
  assert.equal((await visit('/lau-dai.html',cookie)).response, undefined);
  assert.equal((await visit('/me-cung',cookie)).response.status, 303);
  user.can_lau_dai = false;
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response.status, 303);
  assert.equal((await visit('/bat-dong-vat',cookie)).response.status, 303);
  user.can_bat_dong_vat = true;
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response, undefined);
  assert.equal((await visit('/bat-dong-vat.html',cookie)).response, undefined);
  assert.equal((await visit('/lau-dai',cookie)).response.status, 303);
  user.can_bat_dong_vat = false;
  assert.equal((await visit('/tro-choi-vui-ve',cookie)).response.status, 303);
  user.can_clock = true;
  assert.equal((await visit('/dong-ho',cookie)).response, undefined);
  user.role = 'admin';
  assert.equal((await visit('/tai-khoan',cookie)).response, undefined);
});

test('remembered login reuses the initial profile check only for status', async (t) => {
  const calls = mockAuth(t);
  const response = await login(true);
  assert.equal(response.status, 200);
  const header = response.headers.get('set-cookie');
  assert.match(header, /^__Host-thiep_session=.*HttpOnly; SameSite=Lax; Max-Age=(604800|604799);/);
  assert.match(header, /; Secure$/);
  const cookie = cookieOf(response);
  const status = await (await post('status', cookie)).json();
  assert.ok(status.expiresAt - status.serverNow <= 7 * DAY && status.expiresAt - status.serverNow > 6 * DAY);
  assert.equal(status.accessToken, undefined);
  assert.equal(calls.length, 4);
  assert.equal((await visit('/dong-ho', cookie)).response, undefined);
  assert.equal((await (await post('access', cookie)).json()).accessToken, 'access');
  assert.equal(calls.filter(name => name === 'thiep_check_active_profile').length, 3);
});

test('session-only cookies remain session-only after rotation and logout clears them', async (t) => {
  const calls = mockAuth(t);
  const response = await login(false);
  assert.doesNotMatch(response.headers.get('set-cookie'), /Max-Age|Expires/i);
  const session = await readSessionCookie(request('/', cookieOf(response)), env.SESSION_COOKIE_SECRET);
  assert.ok(session.expiresAt <= Date.now() + DAY);
  session.accessExpiresAt = Date.now();
  const cookie = '__Host-thiep_session=' + await sealSession(session, env.SESSION_COOKIE_SECRET);
  const refreshed = await post('status', cookie);
  assert.equal(refreshed.status, 200);
  assert.ok(calls.includes('token?grant_type=refresh_token'));
  assert.doesNotMatch(refreshed.headers.get('set-cookie'), /Max-Age|Expires/i);
  const logout = await post('logout', cookieOf(refreshed));
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.ok(calls.includes('logout?scope=local'));
});

test('login redirects members before rendering and accepts only local member routes', async (t) => {
  mockAuth(t);
  const cookie = cookieOf(await login(true));
  for (const [next, expected] of [['/dong-ho', '/dong-ho'], ['https://evil.test', '/'], ['/api/time', '/']]) {
    const { response } = await visit('/dang-nhap?next=' + encodeURIComponent(next), cookie);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), expected);
    assert.match(response.headers.get('cache-control'), /no-store/);
  }
  assert.equal((await visit('/dang-nhap')).response, undefined);
  const guest = (await visit('/dong-ho')).response;
  assert.equal(guest.headers.get('location'), '/dang-nhap?next=%2Fdong-ho');
  assert.equal(guest.headers.has('set-cookie'), false);
  assert.equal((await post('status')).headers.has('set-cookie'), false);
});

test('temporary upstream errors do not revoke sessions or authorize protected pages', async (t) => {
  let check = () => Response.json(profile);
  mockAuth(t, () => check());
  const cookie = cookieOf(await login(true));
  check = () => new Response(null, { status: 503 });
  assert.equal((await visit('/dong-ho', cookie)).response.status, 503);
  const failed = await post('access', cookie);
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.has('set-cookie'), false);
  check = () => Response.json(null);
  assert.equal((await post('access', cookie)).status, 403);
  assert.equal((await visit('/tro-choi-tet', cookie)).response.status, 303);
});

test('expired and malformed cookies cannot open member pages or return an access token', async (t) => {
  const calls = mockAuth(t);
  const expired = await sealSession({ userId: 'member', accessToken: 'access', refreshToken: 'refresh',
    accessExpiresAt: Date.now() + DAY, expiresAt: Date.now() - 1000 }, env.SESSION_COOKIE_SECRET);
  for (const value of [expired, 'invalid']) {
    const cookie = '__Host-thiep_session=' + value;
    assert.equal((await visit('/dong-ho', cookie)).response.status, 303);
    assert.equal((await post('access', cookie)).status, 401);
    assert.equal((await visit('/dang-nhap', cookie)).response, undefined);
  }
  assert.equal(calls.length, 0);
});

test('session endpoint rejects requests from a different origin before contacting Supabase', async (t) => {
  const calls = mockAuth(t);
  const req = request('/api/session', '', { action: 'login', username: 'member', password: 'dummy' });
  req.headers.set('origin', 'https://other.test');
  assert.equal((await handleSession(req, env)).status, 403);
  assert.equal(calls.length, 0);
});

test('login and access return display flags without using them to authorize requests', async t => {
  const user = { ...profile, role:'player', can_loto:false, can_tien_len:true,
    can_clock:false, can_tet:true, can_wheel:false };
  mockAuth(t, () => Response.json(user));
  const response = await login(false);
  const data = await response.json();
  assert.equal(data.persistent, false);
  assert.equal(data.isAdmin, false);
  assert.equal(data.accessToken, undefined);
  assert.equal(data.refreshToken, undefined);
  assert.deepEqual(data.features, { games:true, clock:false, tet:true, wheel:false });
  const cookie = cookieOf(response);
  user.role = 'admin';
  const access = await (await post('access', cookie)).json();
  assert.equal(access.isAdmin, true);
  assert.equal(access.persistent, false);
  assert.deepEqual(access.features, { games:true, clock:true, tet:true, wheel:true });
  assert.equal(access.refreshToken, undefined);

  const view = 'h9_view=11111.' + (Date.now() + DAY);
  user.role = 'player';
  assert.equal((await visit('/tai-khoan', cookie+'; '+view)).response.headers.get('location'), '/');
  assert.equal((await post('access',view)).status, 401);
  assert.equal((await visit('/tien-len',view)).response.headers.get('location'), '/dang-nhap?next=%2Ftien-len');
});
