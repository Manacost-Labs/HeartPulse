import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { startCredentialBackend } from './helpers/credentialBackend.mjs';

// On the real server: a revoked session is refused by the very next session
// check and paywall, the hp_viewer tag it carried is named in the guest answer
// (so the browser forgets the remembered viewer), and nothing about another
// account can be read or ended.
const sha = value => createHash('sha256').update(value).digest('hex');
const tag = token => createHash('sha256').update(`hearthpulse-viewer-session:${token}`).digest('base64url').slice(0, 22);
const CHROME_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

test('revoking a session ends it at once for the session check and the paywall', async () => {
  // Keep the real paywall and dataset route in the test, not the public
  // provider's response time.
  const source = http.createServer((request, response) => {
    if (new URL(request.url, 'http://fixture').pathname !== '/v1/hsguru/matchups') {
      return response.writeHead(404).end();
    }
    return response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
      data: {
        total_games: 1000,
        archetypes: [{ archetype: 'Fixture Mage', class: 'MAGE', games: 1000, winrate: 50 }],
        matchups: [{ archetype: 'Fixture Mage', opponent: 'Fixture Mage', games: 100, winrate: 50 }],
      },
    }));
  });
  source.listen(0, '127.0.0.1');
  await once(source, 'listening');
  let backend;
  try {
    backend = await startCredentialBackend({ externalOrigin: `http://127.0.0.1:${source.address().port}` });
    const now = new Date().toISOString();
    const addUser = id => backend.database.prepare(`INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at)
      VALUES (?, ?, ?, 'unused', 'user', ?, ?)`).run(id, `${id}@example.test`, id, now, now);
    const addSession = (token, userId) => backend.database.prepare(`INSERT INTO sessions (token_hash, user_id, email, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)`).run(sha(token), userId, `${userId}@example.test`, Date.now() + 3_600_000, now);
    addUser('reader');
    addUser('stranger');
    backend.database.prepare(`INSERT INTO manual_subscription_grants (user_id, active, entitlements_json, granted_by, granted_at, updated_at)
      VALUES ('reader', 1, '{"standard":true}', 'integration-test', ?, ?)`).run(now, now);
    for (const token of ['a1', 'a2', 'a3']) addSession(token, 'reader');
    addSession('s1', 'stranger');

    const as = (token, headers = {}) => ({ Cookie: `manacost_auth_token=${token}; hp_viewer=${tag(token)}`, 'User-Agent': CHROME_WINDOWS, ...headers });
    const get = (path, token, headers) => fetch(`${backend.origin}${path}`, { headers: as(token, headers), signal: AbortSignal.timeout(8000) });
    const post = (path, token, headers = { 'X-CSRF-Request': '1', Origin: backend.origin }) =>
      fetch(`${backend.origin}${path}`, { method: 'POST', headers: as(token, headers), signal: AbortSignal.timeout(8000) });
    const me = async token => (await get('/api/auth/me', token)).json();

    assert.equal((await me('a2')).user?.id, 'reader');
    const matchups = await get('/api/standard/matchups', 'a2');
    assert.equal(matchups.status, 200, 'the live session can read matchups');
    assert.equal((await matchups.json()).rows[0]?.archetype, 'Fixture Mage');
    const row = backend.database.prepare('SELECT last_seen_at, client, region FROM sessions WHERE token_hash = ?').get(sha('a2'));
    assert.ok(row.last_seen_at > 0, 'the session check records activity');
    assert.equal(row.client, 'Chrome · Windows');
    const columns = backend.database.prepare('PRAGMA table_info(sessions)').all().map(column => column.name);
    assert.ok(!columns.some(name => /ip|agent/i.test(name)), `no IP address or full user agent column: ${columns}`);

    const listed = await (await get('/api/account/sessions', 'a1')).json();
    assert.equal(listed.sessions.length, 3);
    assert.deepEqual(listed.sessions.filter(item => item.current).length, 1);
    assert.equal((await get('/api/account/sessions', 's1')).status, 200);
    const strangerIds = (await (await get('/api/account/sessions', 's1')).json()).sessions.map(item => item.id);
    assert.equal(strangerIds.length, 1, 'another account sees only its own session');
    assert.ok(!listed.sessions.some(item => strangerIds.includes(item.id)));

    // The site's CSRF rule guards revocation like every other cookie mutation.
    const a2Id = listed.sessions.find(item => !item.current && item.device === 'Chrome · Windows' && item.lastActiveAt)?.id;
    assert.ok(a2Id, 'the session that was just active is listed with its device');
    assert.equal((await post(`/api/account/sessions/${a2Id}/revoke`, 'a1', { Origin: backend.origin })).status, 403);
    assert.equal((await post(`/api/account/sessions/${a2Id}/revoke`, 'a1', { 'X-CSRF-Request': '1', Origin: 'https://evil.example' })).status, 403);
    // Deny by default: no spelling routing accepts (case, //, /./, %2F, a
    // trailing slash) lets a cross-site cookie mutation through, on any route.
    const crossSite = { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' };
    for (const [method, path] of [
      ...['revoke-others', `${a2Id}/revoke`].flatMap(tail => [
        ['POST', `/api/account/sessions/${tail}`],
        ['POST', `/api//account/sessions/${tail}`],
        ['POST', `/api/./account/sessions/${tail}`],
        ['POST', `/api/account%2Fsessions/${tail}`],
        ['POST', `/API/Account/SESSIONS/${tail}/`],
      ]),
      ['POST', '/API/AUTH/LOGOUT'],
      ['POST', '/api//auth/logout'],
      ['PATCH', '/Api/Auth/Profile/'],
      ['POST', '/api/articles/missing/vote'],
    ]) {
      const response = await fetch(`${backend.origin}${path}`, { method, headers: { ...as('a1', crossSite), 'Content-Type': 'application/json' },
        body: method === 'PATCH' ? '{"country":"Россия"}' : undefined, signal: AbortSignal.timeout(8000) });
      assert.equal(response.status, 403, `${method} ${path}`);
    }
    // A path that only normalises to an exempt endpoint is not exempt; refused before the rate limit, it spends none of it.
    for (const path of [...Array(21).fill('/api/account/sessions/..%2F..%2Fv1%2Foauth/revoke'),
      '/api/account/sessions/..%2f..%2fv1%2foauth/revoke', '/api/account/sessions/%2e%2e%2f%2e%2e%2fv1%2foauth/revoke',
      '/api/v1/oauth/revoke/..%2F..%2Faccount/sessions/revoke-others']) {
      const response = await fetch(`${backend.origin}${path}`, { method: 'POST',
        headers: as('a1', { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'same-site' }), signal: AbortSignal.timeout(8000) });
      assert.equal(response.status, 403, path);
    }
    for (const token of ['a1', 'a2', 'a3']) assert.equal((await me(token)).user?.id, 'reader', `${token} survives cross-site attempts`);
    // The cookie-free machine endpoints still answer other sites and servers (their own checks, never 403 here).
    for (const path of ['/api/newsletter/unsubscribe', '/api/v1/oauth/token', '/api/v1/oauth/device/code', '/api/v1/oauth/revoke',
      '/api/v1/tracker/events/batch', '/api/ecosystem/internal/subscription', '/api/auth/telegram/bot/webhook']) {
      const response = await fetch(`${backend.origin}${path}`, { method: 'POST', headers: { ...as('a1', crossSite), 'Content-Type': 'application/json' },
        body: '{}', signal: AbortSignal.timeout(8000) });
      const body = await response.text();
      assert.ok(!(response.status === 403 && /обновите страницу/.test(body)), `${path} is not refused by the CSRF rule: ${response.status} ${body}`);
    }
    // Same-site browser requests keep working without extra headers outside the protected list.
    const vote = await fetch(`${backend.origin}/api/articles/missing/vote`, { method: 'POST',
      headers: { ...as('a1', { Origin: backend.origin, 'Sec-Fetch-Site': 'same-origin' }), 'Content-Type': 'application/json' }, body: '{}' });
    assert.notEqual(vote.status, 403, 'a same-origin vote is not a CSRF refusal');
    assert.equal((await post(`/api/account/sessions/${a2Id}/revoke`, 's1')).status, 404, 'another account cannot end it');
    assert.equal((await me('a2')).user?.id, 'reader');

    assert.equal((await post(`/api/account/sessions/${a2Id}/revoke`, 'a1')).status, 200);
    const guest = await me('a2');
    assert.equal(guest.user, null, 'the next session check answers as a guest');
    assert.equal(guest.viewerSession, tag('a2'), 'and names the tag it carried, so the browser forgets the remembered viewer');
    assert.equal((await get('/api/standard/matchups', 'a2')).status, 401, 'the paywall refuses the ended session');
    assert.equal((await get('/api/subscription/status', 'a2')).status, 401);
    assert.equal((await me('a1')).user?.id, 'reader', 'the session that ended it stays signed in');

    // A session check that extends the session rewrites the store; activity survives it.
    backend.database.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(Date.now() + 60_000, sha('a1'));
    await me('a1');
    assert.equal(backend.database.prepare('SELECT client FROM sessions WHERE token_hash = ?').get(sha('a1')).client, 'Chrome · Windows');

    assert.deepEqual(await (await post('/api/account/sessions/revoke-others', 'a1')).json(), { revoked: 1 });
    assert.equal((await me('a3')).user, null);
    assert.equal((await me('a1')).user?.id, 'reader');
    assert.equal((await me('s1')).user?.id, 'stranger', 'another account keeps its sessions');
  } finally {
    try { await backend?.close(); }
    finally {
      source.closeAllConnections();
      await new Promise(resolve => source.close(resolve));
    }
  }
});

test('absolute-form targets keep the header rule, and refused cross-site mutations spend no API budget', async () => {
  const backend = await startCredentialBackend();
  try {
    const now = new Date().toISOString();
    backend.database.prepare(`INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at)
      VALUES ('reader', 'reader@example.test', 'reader', 'unused', 'user', ?, ?)`).run(now, now);
    for (const token of ['b1', 'b2']) backend.database.prepare(`INSERT INTO sessions (token_hash, user_id, email, expires_at, created_at)
      VALUES (?, 'reader', 'reader@example.test', ?, ?)`).run(sha(token), Date.now() + 3_600_000, now);
    const { port } = new URL(backend.origin);
    // A proxy-style request line: POST http://host/api/… (fetch cannot send one).
    const absolute = (path, headers) => new Promise((resolve, reject) => {
      const request = http.request({ host: '127.0.0.1', port, method: 'POST', path: `${backend.origin}${path}`, headers }, response => {
        response.resume();
        response.on('end', () => resolve(response.statusCode));
      });
      request.on('error', reject);
      request.end();
    });
    const sameOrigin = { Cookie: 'manacost_auth_token=b1', Origin: backend.origin, 'Sec-Fetch-Site': 'same-origin' };
    assert.equal(await absolute('/api/account/sessions/revoke-others', sameOrigin), 403, 'no X-CSRF-Request: refused');
    assert.equal(await absolute('/api/auth/logout', sameOrigin), 403);
    const alive = token => backend.database.prepare('SELECT 1 AS live FROM sessions WHERE token_hash = ?').get(sha(token))?.live === 1;
    assert.ok(alive('b1') && alive('b2'), 'nothing was ended');
    assert.equal(await absolute('/api/account/sessions/revoke-others', { ...sameOrigin, 'X-CSRF-Request': '1' }), 200);
    assert.ok(alive('b1') && !alive('b2'));

    // The shared per-IP API limit (120/min) does not count refused cross-site mutations.
    const client = { 'X-Forwarded-For': '203.0.113.7' };
    for (let attempt = 0; attempt < 125; attempt += 1) {
      const refused = await fetch(`${backend.origin}/api/articles/missing/vote`, { method: 'POST',
        headers: { ...client, Cookie: 'manacost_auth_token=b1', Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' } });
      assert.equal(refused.status, 403);
    }
    const legit = await fetch(`${backend.origin}/api/auth/me`, { headers: { ...client, Cookie: 'manacost_auth_token=b1' } });
    assert.equal(legit.status, 200, 'the visitor\'s own next request is not rate limited');
    assert.equal((await legit.json()).user?.id, 'reader');
  } finally {
    await backend.close();
  }
});
