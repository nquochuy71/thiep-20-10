import test from 'node:test';
import assert from 'node:assert/strict';
import { clearView, saveView } from '../src/auth/view.js';

function mockBrowser(t) {
  const globals = ['window','document','location','BroadcastChannel'];
  const old = globals.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  const channel = new EventTarget();
  globalThis.BroadcastChannel = class { constructor() { return channel; } };
  globalThis.window = new EventTarget();
  globalThis.document = { cookie:'' };
  globalThis.location = { protocol:'https:' };
  t.after(() => globals.forEach((name,i) => {
    if (old[i]) Object.defineProperty(globalThis, name, old[i]);
    else delete globalThis[name];
  }));
  return channel;
}

const sample = {
  userId:'member', accessToken:'test-access', serverNow:2000, accessExpiresAt:3620000, expiresAt:86402000,
  isAdmin:false, persistent:true, features:{ games:true, clock:true, tet:false, wheel:true },
};

test('the layout cookie carries only visibility and expiry, respects shared devices and clears on logout', t => {
  mockBrowser(t);
  const session = { ...sample, deadline:performance.now()+60000 };
  saveView(session);
  assert.match(document.cookie, /^h9_view=01001\.\d+; Path=\/; SameSite=Lax; Max-Age=\d+; Secure$/);
  saveView({ ...session, persistent:false }, { ...sample.features, visible:true });
  assert.match(document.cookie, /^h9_view=01101\.\d+; Path=\/; SameSite=Lax; Secure$/);
  clearView();
  assert.match(document.cookie, /Max-Age=0/);
});

test('early loading and concurrent API reads share a single access request', async t => {
  mockBrowser(t);
  const client = await import('../src/auth/client.js?shared');
  const fetch = t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.deepEqual(JSON.parse(options.body), {action:'access'});
    return Response.json(sample);
  });
  client.warmSession();
  client.warmSession();
  const tokens = await Promise.all([client.getAccessToken(), client.getAccessToken()]);
  assert.deepEqual(tokens, ['test-access','test-access']);
  assert.equal(await client.getAccessToken(), 'test-access');
  assert.equal(fetch.mock.callCount(), 1);
});

test('a delayed response cannot restore access after another tab signs out', async t => {
  const channel = mockBrowser(t);
  const client = await import('../src/auth/client.js?signout');
  let complete;
  const response = new Promise(resolve => { complete = resolve; });
  t.mock.method(globalThis, 'fetch', () => response);
  client.warmSession();
  const read = client.getAccessToken();
  channel.dispatchEvent(new MessageEvent('message', {data:'signed-out'}));
  complete(Response.json(sample));
  await assert.rejects(read, /session_changed/);
  assert.equal(await client.getAccessToken(), null);
  assert.match(document.cookie, /Max-Age=0/);
});

test('a token refresh cannot run the previous user’s operation under a new account', async t => {
  mockBrowser(t);
  const client = await import('../src/auth/client.js?switch');
  let account = { ...sample, accessExpiresAt:sample.serverNow+5000 };
  t.mock.method(globalThis, 'fetch', async () => Response.json(account));
  assert.equal(await client.getAccessToken(), sample.accessToken);
  account = { ...sample, userId:'other', accessToken:'second' };
  await assert.rejects(client.getAccessToken(), /session_changed/);
  assert.equal(await client.getAccessToken(), 'second');
});
