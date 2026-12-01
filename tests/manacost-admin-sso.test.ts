import assert from 'node:assert/strict';
import express from 'express';
import {
  createCoverAdminSsoRouter, createKolodahsAdminSsoRouter, createManacostAdminSsoRouter, isKeyedAdminSsoAuthorize, manacostAdminSsoConfigFromEnv,
} from '../server/modules/coverAdminSso/public.js';

type User = { id: string; name: string; role: 'admin' | 'user' };
const users = new Map<string, User>([
  ['admin-1', { id: 'admin-1', name: 'Мана Кост', role: 'admin' }],
  ['member-1', { id: 'member-1', name: 'Member', role: 'user' }],
]);
let activeUser: User | null = null;
const clock = 1_700_000_000_000;
const redeemed = new Set<string>();
const sharedSecret = 'shared-signing-secret-'.repeat(2);
const manacostKey = 'manacost-proxy-key-'.repeat(3);
const coverKey = 'cover-proxy-key-'.repeat(3);
const kolodahsKey = 'kolodahs-proxy-key-'.repeat(3);

const common = {
  authenticate: () => activeUser,
  resolveUser: (userId: string) => users.get(userId) ?? null,
  isAdmin: (user: User) => user.role === 'admin',
  redeemHandoff: (hash: string) => (redeemed.has(hash) ? false : Boolean(redeemed.add(hash))),
  setPrivateNoStore: (response: express.Response) => { response.set('Cache-Control', 'private, no-store'); },
  now: () => clock,
};

async function listen(app: express.Express) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, base: `http://127.0.0.1:${address.port}/api/auth` };
}

// Same signing secret on purpose: isolation must hold through the audience alone.
const app = express();
app.use('/api', createCoverAdminSsoRouter({ ...common, signingSecret: sharedSecret, proxyKey: coverKey, coverOrigin: 'https://cover.hs-manacost.ru' }));
app.use('/api', createKolodahsAdminSsoRouter({ ...common, signingSecret: sharedSecret, proxyKey: kolodahsKey, kolodahsOrigin: 'https://kolodahs.ru' }));
app.use('/api', createManacostAdminSsoRouter({ ...common, signingSecret: sharedSecret, proxyKey: manacostKey }));
const { server, base } = await listen(app);
const manacostHeaders = { 'X-Manacost-Sso-Key': manacostKey };
const coverHeaders = { 'X-Cover-Sso-Key': coverKey };
const cookieOf = (response: Response) => String(response.headers.get('set-cookie')).split(';')[0];
const ticketOf = (response: Response) => new URL(String(response.headers.get('location'))).searchParams.get('ticket')!;
const start = (site: string) => fetch(`${base}/manacost/start?site=${encodeURIComponent(site)}`, { redirect: 'manual' });

try {
  // A site outside the zone, deeper than the wildcard certificate, or missing never gets a ticket or a login loop.
  activeUser = users.get('admin-1')!;
  for (const site of ['evil.example', 'manacost.app.evil.example', 'a.b.manacost.app', 'PHOTOSHOP.manacost.app', '-x.manacost.app', 'x.manacost.app:444', 'x.manacost.app/']) {
    const refused = await start(site);
    assert.equal(refused.status, 400, site);
    assert.deepEqual(await refused.json(), { error: 'Неизвестный сайт manacost.app' });
  }
  assert.equal((await fetch(`${base}/manacost/start`, { redirect: 'manual' })).status, 400);
  activeUser = null;
  assert.equal((await start('evil.example')).status, 400);

  // Anonymous visitors resume the same site after the HearthPulse login.
  const login = await start('photoshop.manacost.app');
  assert.equal(login.status, 303);
  assert.equal(login.headers.get('location'), '/?login&returnTo=%2Fapi%2Fauth%2Fmanacost%2Fstart%3Fsite%3Dphotoshop.manacost.app');

  activeUser = users.get('member-1')!;
  const member = await start('photoshop.manacost.app');
  assert.equal(member.status, 403);
  assert.equal(member.headers.get('set-cookie'), null);
  assert.deepEqual(await member.json(), { error: 'Доступ к сайтам manacost.app разрешён только администраторам HearthPulse' });

  activeUser = users.get('admin-1')!;
  const apex = new URL(String((await start('manacost.app')).headers.get('location')));
  assert.equal(apex.origin, 'https://manacost.app');
  const handoff = await start('photoshop.manacost.app');
  assert.equal(handoff.status, 303);
  const callbackUrl = new URL(String(handoff.headers.get('location')));
  assert.equal(callbackUrl.origin, 'https://photoshop.manacost.app');
  assert.equal(callbackUrl.pathname, '/_hearthpulse/callback');
  const ticket = callbackUrl.searchParams.get('ticket')!;
  assert.ok(ticket);

  // Cover and kolodahs tickets do not open a manacost.app session, and back.
  const coverTicket = ticketOf(await fetch(`${base}/cover/start`, { redirect: 'manual' }));
  const cross = await fetch(`${base}/manacost/callback?ticket=${encodeURIComponent(coverTicket)}`, { headers: manacostHeaders, redirect: 'manual' });
  assert.equal(cross.status, 400);
  const manacostOnCover = await fetch(`${base}/cover/callback?ticket=${encodeURIComponent(ticket)}`, { headers: coverHeaders, redirect: 'manual' });
  assert.equal(manacostOnCover.status, 400);
  const foreignKey = await fetch(`${base}/manacost/callback?ticket=${encodeURIComponent(ticket)}`, { headers: coverHeaders, redirect: 'manual' });
  assert.equal(foreignKey.status, 404);

  const callback = await fetch(`${base}/manacost/callback?ticket=${encodeURIComponent(ticket)}`, { headers: manacostHeaders, redirect: 'manual' });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), '/');
  const setCookie = String(callback.headers.get('set-cookie'));
  assert.match(setCookie, /^manacost_admin_session=/);
  // Zone-wide: one login serves every manacost.app site.
  assert.match(setCookie, /; Domain=manacost\.app;/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.match(setCookie, /Max-Age=28800/);

  const replay = await fetch(`${base}/manacost/callback?ticket=${encodeURIComponent(ticket)}`, { headers: manacostHeaders, redirect: 'manual' });
  assert.equal(replay.status, 400);
  assert.deepEqual(await replay.json(), { error: 'Вход на manacost.app уже использован' });

  const session = cookieOf(callback);
  assert.equal((await fetch(`${base}/manacost/authorize`, { headers: { Cookie: session } })).status, 404);
  assert.equal((await fetch(`${base}/manacost/authorize`, { headers: manacostHeaders })).status, 401);
  const authorized = await fetch(`${base}/manacost/authorize`, { headers: { ...manacostHeaders, Cookie: session } });
  assert.equal(authorized.status, 204);
  assert.equal(authorized.headers.get('x-hearthpulse-user-id'), 'admin-1');
  assert.equal(decodeURIComponent(String(authorized.headers.get('x-hearthpulse-user-name'))), 'Мана Кост');

  // Existing apps keep their identity private and do not accept the manacost.app session.
  const coverSession = cookieOf(await fetch(`${base}/cover/callback?ticket=${encodeURIComponent(coverTicket)}`, { headers: coverHeaders, redirect: 'manual' }));
  const coverAuthorized = await fetch(`${base}/cover/authorize`, { headers: { ...coverHeaders, Cookie: coverSession } });
  assert.equal(coverAuthorized.status, 204);
  assert.equal(coverAuthorized.headers.get('x-hearthpulse-user-id'), null);
  const renamedCover = coverSession.replace(/^cover_admin_session=/, 'manacost_admin_session=');
  assert.equal((await fetch(`${base}/manacost/authorize`, { headers: { ...manacostHeaders, Cookie: renamedCover } })).status, 401);
  const manacostOnCoverAuthorize = await fetch(`${base}/cover/authorize`, { headers: { ...coverHeaders, Cookie: session.replace('manacost_admin_session=', 'cover_admin_session=') } });
  assert.equal(manacostOnCoverAuthorize.status, 401);

  users.get('admin-1')!.role = 'user';
  const revoked = await fetch(`${base}/manacost/authorize`, { headers: { ...manacostHeaders, Cookie: session } });
  assert.equal(revoked.status, 403);
  assert.equal(revoked.headers.get('x-hearthpulse-user-id'), null);
  users.get('admin-1')!.role = 'admin';
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
}

// Without secrets the manacost.app routes are unavailable.
for (const config of [
  { signingSecret: '', proxyKey: manacostKey },
  { signingSecret: sharedSecret, proxyKey: 'short' },
]) {
  const unconfigured = express();
  unconfigured.use('/api', createManacostAdminSsoRouter({ ...common, ...config }));
  const { server: s, base: b } = await listen(unconfigured);
  try {
    for (const path of ['start?site=photoshop.manacost.app', 'callback', 'authorize']) {
      const response = await fetch(`${b}/manacost/${path}`, { headers: manacostHeaders, redirect: 'manual' });
      assert.equal(response.status, 503, `${path} without valid configuration`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => s.close(error => (error ? reject(error) : resolve())));
  }
}

assert.deepEqual(manacostAdminSsoConfigFromEnv({}), { signingSecret: '', proxyKey: '' });

// Only a correctly keyed internal authorize GET skips the public API rate budget.
const mailKey = 'mail-proxy-key-'.repeat(3);
const proxyKeys = { mail: mailKey, kolodahs: kolodahsKey, manacost: manacostKey };
const keyed = (method: string, path: string, headers: Record<string, string>, keys = proxyKeys) => isKeyedAdminSsoAuthorize(
  { method, path, headers } as unknown as express.Request, keys,
);
assert.equal(keyed('GET', '/auth/mail/authorize', { 'x-mail-sso-key': mailKey }), true);
assert.equal(keyed('GET', '/auth/kolodahs/authorize', { 'x-kolodahs-sso-key': kolodahsKey }), true);
assert.equal(keyed('GET', '/auth/manacost/authorize', { 'x-manacost-sso-key': manacostKey }), true);
assert.equal(keyed('POST', '/auth/manacost/authorize', { 'x-manacost-sso-key': manacostKey }), false);
assert.equal(keyed('GET', '/auth/manacost/start', { 'x-manacost-sso-key': manacostKey }), false);
assert.equal(keyed('GET', '/auth/manacost/authorize', { 'x-mail-sso-key': mailKey }), false);
assert.equal(keyed('GET', '/auth/manacost/authorize', { 'x-manacost-sso-key': kolodahsKey }), false);
assert.equal(keyed('GET', '/auth/cover/authorize', { 'x-cover-sso-key': coverKey }), false);
assert.equal(keyed('GET', '/auth/manacost/authorize', { 'x-manacost-sso-key': 'short' }, { ...proxyKeys, manacost: 'short' }), false);
assert.equal(keyed('GET', '/auth/manacost/authorize', {}, { ...proxyKeys, manacost: '' }), false);

console.log('manacost.app administrator SSO contract tests passed');
