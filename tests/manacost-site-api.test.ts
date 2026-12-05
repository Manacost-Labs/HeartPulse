import assert from 'node:assert/strict';
import express from 'express';
// @ts-ignore: node:sqlite is available in the production Node 22 runtime.
import { DatabaseSync } from 'node:sqlite';
import { registerArchetypeTranslations } from '../server/app/registerArchetypeTranslations.js';
import { createManacostAdminSsoRouter, createManacostSiteApiAuth } from '../server/modules/coverAdminSso/public.js';

// archetype.manacost.app reaches the archetype translation API only through its
// Nginx: zone gateway key + zone session cookie + a current administrator.
type User = { id: string; name: string; role: 'admin' | 'user'; blocked?: boolean };
const users = new Map<string, User>([
  ['admin-1', { id: 'admin-1', name: 'Мана Кост', role: 'admin' }],
  ['member-1', { id: 'member-1', name: 'Member', role: 'user' }],
]);
let activeUser: User | null = null;
let clock = 1_700_000_000_000;
const redeemed = new Set<string>();
const signingSecret = 'manacost-signing-secret-'.repeat(2);
const proxyKey = 'manacost-proxy-key-'.repeat(3);
const noStore = (response: express.Response) => { response.set('Cache-Control', 'private, no-store'); };
const common = {
  resolveUser: (userId: string) => users.get(userId) ?? null,
  isAdmin: (user: User) => user.role === 'admin' && !user.blocked,
  setPrivateNoStore: noStore,
  now: () => clock,
};

const database = new DatabaseSync(':memory:');
database.exec(`
  CREATE TABLE archetype_translations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    blizzcore_id INTEGER UNIQUE,
    name_en TEXT NOT NULL,
    name_en_key TEXT NOT NULL UNIQUE,
    name_ru TEXT NOT NULL,
    name_ru_key TEXT NOT NULL,
    source TEXT NOT NULL CHECK(source IN ('blizzcore', 'manual')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    synced_at TEXT,
    updated_by TEXT
  );
`);
const audit: string[] = [];

const app = express();
app.use(express.json());
app.use('/api', createManacostAdminSsoRouter({
  ...common,
  authenticate: () => activeUser,
  redeemHandoff: (hash: string) => (redeemed.has(hash) ? false : Boolean(redeemed.add(hash))),
  signingSecret,
  proxyKey,
}));
// Both doors share one table: the HearthPulse admin (its own guard) and the manacost.app site.
registerArchetypeTranslations({
  app,
  adminGuard: (request, response, next) => (request.headers['x-test-admin'] === '1' ? next() : response.status(401).end()),
  adminAuth: request => (request.headers['x-test-admin'] === '1' ? { id: 'hp-admin' } : null),
  manacostSite: { resolveUser: common.resolveUser, isAdmin: common.isAdmin, now: common.now, signingSecret, proxyKey },
  getDatabase: () => database,
  loadUpstream: async () => [],
  loadObservedArchetypes: async () => [{ nameEn: 'Control Warrior', rank: 'Легенда' }, { nameEn: 'Tempo Mage', rank: 'Легенда' }],
  setPrivateNoStore: noStore,
  invalidateTranslations: () => {},
  recordAudit: (actor, action) => { audit.push(`${actor.id}:${action}`); },
  // Deck codes: one is known, one lookup is slow (still running when the request gives up), one fails.
  resolveDeckCode: async nameEn => {
    deckLookups.push(nameEn);
    if (nameEn === 'Slow Mage') return new Promise(resolve => setTimeout(() => resolve('AAECAf0ECs'), 200));
    if (nameEn === 'Broken Mage') throw new Error('upstream down');
    return nameEn === 'Tempo Mage' ? 'AAECAf0EBO0F7AeVrwSitgUN' : null;
  },
  deckCodeWaitMs: 50,
});
const deckLookups: string[] = [];

const server = app.listen(0, '127.0.0.1');
await new Promise<void>(resolve => server.once('listening', resolve));
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = `http://127.0.0.1:${address.port}/api`;
const key = { 'X-Manacost-Sso-Key': proxyKey };
const api = `${base}/manacost/admin/archetype-translations`;

async function zoneSession(user: User): Promise<string> {
  activeUser = user;
  const start = await fetch(`${base}/auth/manacost/start?site=archetype.manacost.app`, { redirect: 'manual' });
  const ticket = new URL(String(start.headers.get('location'))).searchParams.get('ticket')!;
  const callback = await fetch(`${base}/auth/manacost/callback?ticket=${encodeURIComponent(ticket)}`, { headers: key, redirect: 'manual' });
  assert.equal(callback.status, 303);
  activeUser = null;
  return String(callback.headers.get('set-cookie')).split(';')[0];
}

const create = (headers: Record<string, string>, nameEn = 'Control Warrior') => fetch(api, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ translation: { nameEn, nameRu: `${nameEn} по-русски` } }),
});

try {
  const adminSession = await zoneSession(users.get('admin-1')!);
  // Login needs an administrator: the member signs in while still one, then loses the role.
  users.get('member-1')!.role = 'admin';
  const memberSession = await zoneSession(users.get('member-1')!);
  users.get('member-1')!.role = 'user';
  const admin = { ...key, Cookie: adminSession, 'X-CSRF-Request': '1' };

  // Without the gateway key the routes look absent, even with a valid session.
  for (const headers of [{}, { Cookie: adminSession }, { 'X-Manacost-Sso-Key': 'x'.repeat(57), Cookie: adminSession }]) {
    const response = await fetch(api, { headers });
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
  assert.equal((await create({ Cookie: adminSession, 'X-CSRF-Request': '1' })).status, 404);

  // Keyed, but no zone session or a forged one.
  assert.equal((await fetch(api, { headers: key })).status, 401);
  const forged = adminSession.replace(/\.[^.]+$/, '.AAAA');
  assert.equal((await fetch(api, { headers: { ...key, Cookie: forged } })).status, 401);
  // A hand-off ticket (purpose «handoff») is not a session, even correctly signed.
  activeUser = users.get('admin-1')!;
  const ticketStart = await fetch(`${base}/auth/manacost/start?site=archetype.manacost.app`, { redirect: 'manual' });
  activeUser = null;
  const ticket = new URL(String(ticketStart.headers.get('location'))).searchParams.get('ticket')!;
  const asCookie = `manacost_admin_session=${encodeURIComponent(ticket)}`;
  assert.equal((await fetch(api, { headers: { ...key, Cookie: asCookie } })).status, 401);
  // An identity header is never trusted.
  assert.equal((await fetch(api, { headers: { ...key, 'X-HearthPulse-User-Id': 'admin-1' } })).status, 401);

  // A signed-in non-admin is refused, also for mutations.
  const member = await fetch(api, { headers: { ...key, Cookie: memberSession } });
  assert.equal(member.status, 403);
  assert.equal((await create({ ...key, Cookie: memberSession, 'X-CSRF-Request': '1' })).status, 403);

  // The admin reads the table and the coverage.
  const list = await fetch(api, { headers: { ...key, Cookie: adminSession } });
  assert.equal(list.status, 200);
  assert.equal((await list.json()).total, 0);
  const coverage = await fetch(`${api}/untranslated`, { headers: { ...key, Cookie: adminSession } });
  assert.equal(coverage.status, 200);
  assert.equal((await coverage.json()).missing, 2);

  // Mutations need X-CSRF-Request: 1 (a sibling manacost.app page cannot send it cross-origin).
  const noCsrf = await create({ ...key, Cookie: adminSession });
  assert.equal(noCsrf.status, 403);
  assert.deepEqual(await noCsrf.json(), { error: 'Запрос отклонён: обновите страницу' });
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM archetype_translations').get().n, 0);

  const syncNoCsrf = await fetch(`${api}/sync`, { method: 'POST', headers: { ...key, Cookie: adminSession } });
  assert.equal(syncNoCsrf.status, 403);

  const created = await create(admin);
  assert.equal(created.status, 201);
  const row = (await created.json()).translation;
  assert.equal(row.nameEn, 'Control Warrior');
  assert.equal(row.updatedBy, 'admin-1');
  assert.deepEqual(audit, ['admin-1:archetype-translation.created']);

  const patchNoCsrf = await fetch(`${api}/${row.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...key, Cookie: adminSession },
    body: JSON.stringify({ translation: { nameEn: 'Control Warrior', nameRu: 'Подмена' } }),
  });
  assert.equal(patchNoCsrf.status, 403);
  assert.equal(database.prepare('SELECT name_ru FROM archetype_translations WHERE id = ?').get(row.id).name_ru, 'Control Warrior по-русски');

  const patched = await fetch(`${api}/${row.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...admin },
    body: JSON.stringify({ translation: { nameEn: 'Control Warrior', nameRu: 'Контроль-воин' } }),
  });
  assert.equal(patched.status, 200);
  assert.equal((await patched.json()).translation.nameRu, 'Контроль-воин');

  // The HearthPulse admin door sees the same row; the zone session does not open it.
  const hearthpulse = await fetch(`${base}/admin/archetype-translations`, { headers: { 'X-Test-Admin': '1' } });
  assert.equal((await hearthpulse.json()).items[0].nameRu, 'Контроль-воин');
  assert.equal((await fetch(`${base}/admin/archetype-translations`, { headers: { ...key, Cookie: adminSession } })).status, 401);

  // A likely deck code for any name, through either door; the zone door needs the zone session.
  const deckCode = (name: string, headers: Record<string, string>, prefix = '/manacost') => fetch(
    `${base}${prefix}/admin/archetype-translations/deck-code?name=${encodeURIComponent(name)}`, { headers },
  );
  const viaSite = await deckCode('Tempo  Mage', { ...key, Cookie: adminSession });
  assert.equal(viaSite.status, 200);
  assert.equal(viaSite.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await viaSite.json(), { nameEn: 'Tempo Mage', deckCode: 'AAECAf0EBO0F7AeVrwSitgUN' });
  assert.deepEqual(await (await deckCode('Unknown Mage', { 'X-Test-Admin': '1' }, '')).json(), { nameEn: 'Unknown Mage', deckCode: null });
  assert.deepEqual(await (await deckCode('Slow Mage', { ...key, Cookie: adminSession })).json(), { nameEn: 'Slow Mage', deckCode: null, pending: true });
  assert.equal((await deckCode('Broken Mage', { ...key, Cookie: adminSession })).status, 502);
  for (const invalid of ['', 'Воин', 'x'.repeat(121)]) {
    assert.equal((await deckCode(invalid, { ...key, Cookie: adminSession })).status, 400, `name «${invalid.slice(0, 10)}»`);
  }
  assert.equal((await deckCode('Tempo Mage', { Cookie: adminSession })).status, 404);
  assert.equal((await deckCode('Tempo Mage', key)).status, 401);
  assert.equal((await deckCode('Tempo Mage', { ...key, Cookie: memberSession })).status, 403);
  assert.deepEqual(deckLookups, ['Tempo Mage', 'Unknown Mage', 'Slow Mage', 'Broken Mage']);

  // Losing the role or being blocked closes the API at once, before the session expires.
  users.get('admin-1')!.blocked = true;
  assert.equal((await fetch(api, { headers: { ...key, Cookie: adminSession } })).status, 403);
  users.get('admin-1')!.blocked = false;

  // Secrets below the minimum length switch the API off (404), even when the key and session match them.
  for (const config of [{ signingSecret: signingSecret.slice(0, 31), proxyKey }, { signingSecret, proxyKey: 'short' }]) {
    const weak = express();
    const weakAuth = createManacostSiteApiAuth({ ...common, ...config });
    weak.get('/probe', weakAuth.guard, (_request, response) => { response.status(200).end(); });
    const weakServer = weak.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => weakServer.once('listening', resolve));
    const weakAddress = weakServer.address();
    assert.ok(weakAddress && typeof weakAddress === 'object');
    try {
      const probe = await fetch(`http://127.0.0.1:${weakAddress.port}/probe`, {
        headers: { 'X-Manacost-Sso-Key': config.proxyKey, Cookie: adminSession },
      });
      assert.equal(probe.status, 404, `weak ${config.proxyKey === 'short' ? 'proxy key' : 'signing secret'}`);
    } finally {
      await new Promise<void>((resolve, reject) => weakServer.close(error => (error ? reject(error) : resolve())));
    }
  }

  // An expired zone session needs a new login.
  clock += 9 * 60 * 60_000;
  assert.equal((await fetch(api, { headers: { ...key, Cookie: adminSession } })).status, 401);
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
}

// Without both secrets configured nothing authenticates, even with the configured key.
const asRequest = (headers: Record<string, string>) => ({ path: '/x', headers, method: 'GET' }) as unknown as express.Request;
for (const config of [{ signingSecret: '', proxyKey }, { signingSecret, proxyKey: 'short' }]) {
  const unconfigured = createManacostSiteApiAuth({ ...common, ...config });
  assert.equal(unconfigured.authenticate(asRequest({ 'x-manacost-sso-key': config.proxyKey })), null);
}

console.log('manacost.app site API contract tests passed');
