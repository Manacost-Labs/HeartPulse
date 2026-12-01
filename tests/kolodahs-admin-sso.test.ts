import assert from 'node:assert/strict';
import express from 'express';
import {
  createCoverAdminSsoRouter, createKolodahsAdminSsoRouter, createMailAdminSsoRouter, kolodahsAdminSsoConfigFromEnv,
} from '../server/modules/coverAdminSso/public.js';

type User = { id: string; role: 'admin' | 'user' };
const users = new Map<string, User>([
  ['admin-1', { id: 'admin-1', role: 'admin' }],
  ['member-1', { id: 'member-1', role: 'user' }],
]);
let activeUser: User | null = null;
const clock = 1_700_000_000_000;
const redeemed = new Set<string>();
const sharedSecret = 'shared-signing-secret-'.repeat(2);
const kolodahsKey = 'kolodahs-proxy-key-'.repeat(3);
const coverKey = 'cover-proxy-key-'.repeat(3);
const mailKey = 'mail-proxy-key-'.repeat(3);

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
app.use('/api', createKolodahsAdminSsoRouter({ ...common, signingSecret: sharedSecret, proxyKey: kolodahsKey, kolodahsOrigin: 'https://kolodahs.ru' }));
const { server, base } = await listen(app);
const kolodahsHeaders = { 'X-Kolodahs-Sso-Key': kolodahsKey };
const coverHeaders = { 'X-Cover-Sso-Key': coverKey };
const mailHeaders = { 'X-Mail-Sso-Key': mailKey };
const cookieOf = (response: Response) => String(response.headers.get('set-cookie')).split(';')[0];
const ticketOf = (response: Response) => new URL(String(response.headers.get('location'))).searchParams.get('ticket')!;

try {
  activeUser = null;
  const login = await fetch(`${base}/kolodahs/start`, { redirect: 'manual' });
  assert.equal(login.status, 303);
  assert.equal(login.headers.get('location'), '/?login&returnTo=%2Fapi%2Fauth%2Fkolodahs%2Fstart');

  activeUser = users.get('member-1')!;
  const member = await fetch(`${base}/kolodahs/start`, { redirect: 'manual' });
  assert.equal(member.status, 403);
  assert.equal(member.headers.get('set-cookie'), null);
  assert.deepEqual(await member.json(), { error: 'Доступ к kolodahs.ru разрешён только администраторам HearthPulse' });

  activeUser = users.get('admin-1')!;
  const start = await fetch(`${base}/kolodahs/start`, { redirect: 'manual' });
  assert.equal(start.status, 303);
  const callbackUrl = new URL(String(start.headers.get('location')));
  assert.equal(callbackUrl.origin, 'https://kolodahs.ru');
  assert.equal(callbackUrl.pathname, '/_hearthpulse/callback');
  const ticket = callbackUrl.searchParams.get('ticket')!;
  assert.ok(ticket);

  const coverTicket = ticketOf(await fetch(`${base}/cover/start`, { redirect: 'manual' }));
  const mailTicket = ticketOf(await fetch(`${base}/mail/start`, { redirect: 'manual' }));

  // Cover and mail tickets must not open a kolodahs session, even with the right kolodahs key, and back.
  for (const foreign of [coverTicket, mailTicket]) {
    const cross = await fetch(`${base}/kolodahs/callback?ticket=${encodeURIComponent(foreign)}`, { headers: kolodahsHeaders, redirect: 'manual' });
    assert.equal(cross.status, 400);
  }
  const kolodahsOnCover = await fetch(`${base}/cover/callback?ticket=${encodeURIComponent(ticket)}`, { headers: coverHeaders, redirect: 'manual' });
  assert.equal(kolodahsOnCover.status, 400);
  const kolodahsOnMail = await fetch(`${base}/mail/callback?ticket=${encodeURIComponent(ticket)}`, { headers: mailHeaders, redirect: 'manual' });
  assert.equal(kolodahsOnMail.status, 400);

  const noKey = await fetch(`${base}/kolodahs/callback?ticket=${encodeURIComponent(ticket)}`, { redirect: 'manual' });
  assert.equal(noKey.status, 404);
  for (const headers of [coverHeaders, mailHeaders]) {
    const foreignKey = await fetch(`${base}/kolodahs/callback?ticket=${encodeURIComponent(ticket)}`, { headers, redirect: 'manual' });
    assert.equal(foreignKey.status, 404);
  }

  const callback = await fetch(`${base}/kolodahs/callback?ticket=${encodeURIComponent(ticket)}`, { headers: kolodahsHeaders, redirect: 'manual' });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), '/');
  const setCookie = String(callback.headers.get('set-cookie'));
  assert.match(setCookie, /^kolodahs_admin_session=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Lax/);
  assert.match(setCookie, /Max-Age=28800/);
  assert.doesNotMatch(setCookie, /Domain=/);

  const replay = await fetch(`${base}/kolodahs/callback?ticket=${encodeURIComponent(ticket)}`, { headers: kolodahsHeaders, redirect: 'manual' });
  assert.equal(replay.status, 400);
  assert.deepEqual(await replay.json(), { error: 'Вход в kolodahs.ru уже использован' });

  const session = cookieOf(callback);
  const noKeyAuthorize = await fetch(`${base}/kolodahs/authorize`, { headers: { Cookie: session } });
  assert.equal(noKeyAuthorize.status, 404);
  const anonymous = await fetch(`${base}/kolodahs/authorize`, { headers: kolodahsHeaders });
  assert.equal(anonymous.status, 401);
  const authorized = await fetch(`${base}/kolodahs/authorize`, { headers: { ...kolodahsHeaders, Cookie: session } });
  assert.equal(authorized.status, 204);

  // Cover and mail sessions are not kolodahs sessions, even renamed to the kolodahs cookie.
  const coverSession = cookieOf(await fetch(`${base}/cover/callback?ticket=${encodeURIComponent(coverTicket)}`, { headers: coverHeaders, redirect: 'manual' }));
  const mailSession = cookieOf(await fetch(`${base}/mail/callback?ticket=${encodeURIComponent(mailTicket)}`, { headers: mailHeaders, redirect: 'manual' }));
  assert.match(coverSession, /^cover_admin_session=/);
  assert.match(mailSession, /^mail_admin_session=/);
  for (const foreign of [coverSession, mailSession]) {
    const asIs = await fetch(`${base}/kolodahs/authorize`, { headers: { ...kolodahsHeaders, Cookie: foreign } });
    assert.equal(asIs.status, 401);
    const renamed = foreign.replace(/^(cover|mail)_admin_session=/, 'kolodahs_admin_session=');
    const renamedOnKolodahs = await fetch(`${base}/kolodahs/authorize`, { headers: { ...kolodahsHeaders, Cookie: renamed } });
    assert.equal(renamedOnKolodahs.status, 401);
  }
  const kolodahsOnCoverAuthorize = await fetch(`${base}/cover/authorize`, { headers: { ...coverHeaders, Cookie: session.replace('kolodahs_admin_session=', 'cover_admin_session=') } });
  assert.equal(kolodahsOnCoverAuthorize.status, 401);
  const kolodahsOnMailAuthorize = await fetch(`${base}/mail/authorize`, { headers: { ...mailHeaders, Cookie: session.replace('kolodahs_admin_session=', 'mail_admin_session=') } });
  assert.equal(kolodahsOnMailAuthorize.status, 401);
  assert.equal((await fetch(`${base}/cover/authorize`, { headers: { ...coverHeaders, Cookie: coverSession } })).status, 204);
  assert.equal((await fetch(`${base}/mail/authorize`, { headers: { ...mailHeaders, Cookie: mailSession } })).status, 204);

  users.get('admin-1')!.role = 'user';
  const revoked = await fetch(`${base}/kolodahs/authorize`, { headers: { ...kolodahsHeaders, Cookie: session } });
  assert.equal(revoked.status, 403);
  users.get('admin-1')!.role = 'admin';
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
}

// Without secrets, or with a foreign origin, kolodahs is unavailable.
for (const config of [
  { signingSecret: '', proxyKey: kolodahsKey, kolodahsOrigin: 'https://kolodahs.ru' },
  { signingSecret: sharedSecret, proxyKey: 'short', kolodahsOrigin: 'https://kolodahs.ru' },
  { signingSecret: sharedSecret, proxyKey: kolodahsKey, kolodahsOrigin: 'https://www.kolodahs.ru' },
  { signingSecret: sharedSecret, proxyKey: kolodahsKey, kolodahsOrigin: 'http://kolodahs.ru' },
]) {
  const unconfigured = express();
  unconfigured.use('/api', createKolodahsAdminSsoRouter({ ...common, ...config }));
  const { server: s, base: b } = await listen(unconfigured);
  try {
    for (const path of ['start', 'callback', 'authorize']) {
      const response = await fetch(`${b}/kolodahs/${path}`, { headers: kolodahsHeaders, redirect: 'manual' });
      assert.equal(response.status, 503, `${path} without valid configuration`);
    }
  } finally {
    await new Promise<void>((resolve, reject) => s.close(error => (error ? reject(error) : resolve())));
  }
}

assert.deepEqual(kolodahsAdminSsoConfigFromEnv({}), { signingSecret: '', proxyKey: '', kolodahsOrigin: 'https://kolodahs.ru' });

console.log('Kolodahs administrator SSO contract tests passed');
