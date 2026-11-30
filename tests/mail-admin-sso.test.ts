import assert from 'node:assert/strict';
import express from 'express';
import { createCoverAdminSsoRouter, createMailAdminSsoRouter, isKeyedMailAuthorize, mailAdminSsoConfigFromEnv } from '../server/modules/coverAdminSso/public.js';

type User = { id: string; role: 'admin' | 'user' };
const users = new Map<string, User>([
  ['admin-1', { id: 'admin-1', role: 'admin' }],
  ['member-1', { id: 'member-1', role: 'user' }],
]);
let activeUser: User | null = null;
const clock = 1_700_000_000_000;
const redeemed = new Set<string>();
const sharedSecret = 'shared-signing-secret-'.repeat(2);
const mailKey = 'mail-proxy-key-'.repeat(3);
const coverKey = 'cover-proxy-key-'.repeat(3);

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
app.use('/api', createMailAdminSsoRouter({ ...common, signingSecret: sharedSecret, proxyKey: mailKey, mailOrigin: 'https://inbox.hs-manacost.ru' }));
const { server, base } = await listen(app);
const mailHeaders = { 'X-Mail-Sso-Key': mailKey };
const coverHeaders = { 'X-Cover-Sso-Key': coverKey };
const cookieOf = (response: Response) => String(response.headers.get('set-cookie')).split(';')[0];

try {
  activeUser = null;
  const login = await fetch(`${base}/mail/start`, { redirect: 'manual' });
  assert.equal(login.status, 303);
  assert.equal(login.headers.get('location'), '/?login&returnTo=%2Fapi%2Fauth%2Fmail%2Fstart');

  activeUser = users.get('member-1')!;
  const member = await fetch(`${base}/mail/start`, { redirect: 'manual' });
  assert.equal(member.status, 403);
  assert.equal(member.headers.get('set-cookie'), null);
  assert.deepEqual(await member.json(), { error: 'Доступ к почте разрешён только администраторам HearthPulse' });

  activeUser = users.get('admin-1')!;
  const start = await fetch(`${base}/mail/start`, { redirect: 'manual' });
  assert.equal(start.status, 303);
  const callbackUrl = new URL(String(start.headers.get('location')));
  assert.equal(callbackUrl.origin, 'https://inbox.hs-manacost.ru');
  assert.equal(callbackUrl.pathname, '/_hearthpulse/callback');
  const ticket = callbackUrl.searchParams.get('ticket')!;
  assert.ok(ticket);

  const coverStart = await fetch(`${base}/cover/start`, { redirect: 'manual' });
  const coverTicket = new URL(String(coverStart.headers.get('location'))).searchParams.get('ticket')!;

  // A Cover ticket must not open a mail session, even with the right mail key.
  const crossTicket = await fetch(`${base}/mail/callback?ticket=${encodeURIComponent(coverTicket)}`, { headers: mailHeaders, redirect: 'manual' });
  assert.equal(crossTicket.status, 400);
  // And a mail ticket must not open a Cover session.
  const crossTicketBack = await fetch(`${base}/cover/callback?ticket=${encodeURIComponent(ticket)}`, { headers: coverHeaders, redirect: 'manual' });
  assert.equal(crossTicketBack.status, 400);

  const noKey = await fetch(`${base}/mail/callback?ticket=${encodeURIComponent(ticket)}`, { redirect: 'manual' });
  assert.equal(noKey.status, 404);
  const coverKeyOnMail = await fetch(`${base}/mail/callback?ticket=${encodeURIComponent(ticket)}`, { headers: coverHeaders, redirect: 'manual' });
  assert.equal(coverKeyOnMail.status, 404);

  const callback = await fetch(`${base}/mail/callback?ticket=${encodeURIComponent(ticket)}`, { headers: mailHeaders, redirect: 'manual' });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), '/');
  const setCookie = String(callback.headers.get('set-cookie'));
  assert.match(setCookie, /^mail_admin_session=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.match(setCookie, /Max-Age=28800/);
  assert.doesNotMatch(setCookie, /Domain=/);

  const replay = await fetch(`${base}/mail/callback?ticket=${encodeURIComponent(ticket)}`, { headers: mailHeaders, redirect: 'manual' });
  assert.equal(replay.status, 400);
  assert.deepEqual(await replay.json(), { error: 'Вход в почту уже использован' });

  const session = cookieOf(callback);
  const noKeyAuthorize = await fetch(`${base}/mail/authorize`, { headers: { Cookie: session } });
  assert.equal(noKeyAuthorize.status, 404);
  const authorized = await fetch(`${base}/mail/authorize`, { headers: { ...mailHeaders, Cookie: session } });
  assert.equal(authorized.status, 204);

  // A Cover session cookie is not a mail session (different cookie name, and different audience if renamed).
  const coverCallback = await fetch(`${base}/cover/callback?ticket=${encodeURIComponent(coverTicket)}`, { headers: coverHeaders, redirect: 'manual' });
  const coverSession = cookieOf(coverCallback);
  assert.match(coverSession, /^cover_admin_session=/);
  const noMailCookie = await fetch(`${base}/mail/authorize`, { headers: { ...mailHeaders, Cookie: coverSession } });
  assert.equal(noMailCookie.status, 401);
  const renamed = coverSession.replace('cover_admin_session=', 'mail_admin_session=');
  const renamedOnMail = await fetch(`${base}/mail/authorize`, { headers: { ...mailHeaders, Cookie: renamed } });
  assert.equal(renamedOnMail.status, 401);
  const mailOnCover = await fetch(`${base}/cover/authorize`, { headers: { ...coverHeaders, Cookie: session.replace('mail_admin_session=', 'cover_admin_session=') } });
  assert.equal(mailOnCover.status, 401);
  const coverStillWorks = await fetch(`${base}/cover/authorize`, { headers: { ...coverHeaders, Cookie: coverSession } });
  assert.equal(coverStillWorks.status, 204);

  users.get('admin-1')!.role = 'user';
  const revoked = await fetch(`${base}/mail/authorize`, { headers: { ...mailHeaders, Cookie: session } });
  assert.equal(revoked.status, 403);
  users.get('admin-1')!.role = 'admin';
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
}

// Without secrets, or with a foreign origin, mail is unavailable.
for (const config of [
  { signingSecret: '', proxyKey: mailKey, mailOrigin: 'https://inbox.hs-manacost.ru' },
  { signingSecret: sharedSecret, proxyKey: 'short', mailOrigin: 'https://inbox.hs-manacost.ru' },
  { signingSecret: sharedSecret, proxyKey: mailKey, mailOrigin: 'https://cover.hs-manacost.ru' },
]) {
  const unconfigured = express();
  unconfigured.use('/api', createMailAdminSsoRouter({ ...common, ...config }));
  const { server: s, base: b } = await listen(unconfigured);
  try {
    for (const path of ['start', 'callback', 'authorize']) {
      const response = await fetch(`${b}/mail/${path}`, { headers: mailHeaders, redirect: 'manual' });
      assert.equal(response.status, 503, `${path} without valid configuration`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => s.close(error => (error ? reject(error) : resolve())));
  }
}

// The API limiter bypass applies only to the keyed internal authorize GET.
const keyed = (method: string, path: string, headers: Record<string, string>) => ({ method, path, headers }) as unknown as express.Request;
assert.equal(isKeyedMailAuthorize(keyed('GET', '/auth/mail/authorize', { 'x-mail-sso-key': mailKey }), mailKey), true);
assert.equal(isKeyedMailAuthorize(keyed('GET', '/auth/mail/authorize', { 'x-mail-sso-key': coverKey }), mailKey), false);
assert.equal(isKeyedMailAuthorize(keyed('GET', '/auth/mail/authorize', {}), mailKey), false);
assert.equal(isKeyedMailAuthorize(keyed('GET', '/auth/mail/callback', { 'x-mail-sso-key': mailKey }), mailKey), false);
assert.equal(isKeyedMailAuthorize(keyed('POST', '/auth/mail/authorize', { 'x-mail-sso-key': mailKey }), mailKey), false);
assert.equal(isKeyedMailAuthorize(keyed('GET', '/auth/mail/authorize', { 'x-mail-sso-key': 'short' }), 'short'), false);
assert.deepEqual(mailAdminSsoConfigFromEnv({}), { signingSecret: '', proxyKey: '', mailOrigin: 'https://inbox.hs-manacost.ru' });

console.log('Mail administrator SSO contract tests passed');
