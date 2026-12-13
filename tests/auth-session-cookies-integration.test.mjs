import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { after, before, test } from 'node:test';
import { startCredentialBackend } from './helpers/credentialBackend.mjs';

// The production server (an https APP_URL) on temporary state: which session
// and Telegram cookies a browser receives, and how the server treats them.
// Telegram itself is never called: these routes stop before any upstream read.
const APP_URL = 'https://hearthpulse.test';
const reader = 'https://hs-manacost.ru';
const staging = 'https://test.hs-manacost.ru';
const readerClient = { id: 'manacost-reader-production', secret: randomBytes(32).toString('base64url'), redirectUri: reader + '/reader-auth/callback' };
const stagingClient = { id: 'manacost-reader-staging', secret: randomBytes(32).toString('base64url'), redirectUri: staging + '/reader-auth/callback' };
const identityEnvironment = {
  BROWSER_IDENTITY_ENABLED: '1', BROWSER_IDENTITY_TRUST_PROXY: '1', BROWSER_IDENTITY_DEPLOYMENT: 'production', BROWSER_IDENTITY_ISSUER: 'https://hearthpulse.net/identity',
  BROWSER_IDENTITY_ENCRYPTION_KEY: randomBytes(32).toString('base64url'),
  BROWSER_IDENTITY_COOKIE_KEYS: JSON.stringify([randomBytes(32).toString('base64url')]),
  BROWSER_IDENTITY_JWKS: JSON.stringify({ keys: [generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'jwk' })] }),
  BROWSER_IDENTITY_CLIENTS: JSON.stringify([readerClient, stagingClient]), BROWSER_IDENTITY_ALLOW_STAGING_CLIENT: '1',
};
const sha = value => createHash('sha256').update(value).digest('hex');
let backend;
let sessionToken = '';
let signInCookies = [];

function emailedCode(body) {
  const plain = body.match(/\b(\d{6})\b/);
  if (plain) return plain[1];
  for (const part of body.split(/\r?\n\r?\n/)) {
    const decoded = Buffer.from(part.replace(/\s+/g, ''), 'base64').toString('utf8').match(/\b(\d{6})\b/);
    if (decoded) return decoded[1];
  }
  return assert.fail('the e-mail carries no six-digit code');
}

const get = (path, headers = {}) => fetch(`${backend.origin}${path}`, { headers, redirect: 'manual', signal: AbortSignal.timeout(8000) });
const post = (path, headers = {}) => fetch(`${backend.origin}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: '{}', redirect: 'manual', signal: AbortSignal.timeout(8000),
});

before(async () => {
  backend = await startCredentialBackend({ externalOrigin: 'http://127.0.0.1:1', env: {
    CODEX_TEST_READER_OAUTH: '1',
    APP_URL, ...identityEnvironment,
    ...Object.fromEntries(['GOOGLE', 'DISCORD', 'YANDEX'].flatMap(name => [
      [name + '_OAUTH_CLIENT_ID', 'fixture'], [name + '_OAUTH_CLIENT_SECRET', randomBytes(32).toString('hex')],
    ])),
    TELEGRAM_OIDC_CLIENT_ID: '123456',
    TELEGRAM_OIDC_CLIENT_SECRET: 'integration-oidc-client-secret-0123456789',
    TELEGRAM_AUTH_BOT_TOKEN: '123456:integration-bot-token',
    TELEGRAM_AUTH_BOT_USERNAME: '@manacost_auth_bot',
  } });
  const email = 'cookies@example.test';
  const registration = backend.request('/api/auth/register',
    { email, password: 'test-password-123', name: 'Cookie Reader', country: 'Россия', newsletterOptIn: false }, { Origin: APP_URL });
  const delivery = await backend.smtp.delivery(email);
  delivery.accept();
  assert.equal((await registration).status, 200);
  const verified = await backend.request('/api/auth/verify', { email, code: emailedCode(delivery.body) }, { Origin: APP_URL });
  assert.equal(verified.status, 200, await verified.text());
  signInCookies = verified.headers.getSetCookie();
  sessionToken = signInCookies.find(cookie => cookie.startsWith('__Host-manacost_auth_token='))?.split(';')[0].split('=')[1] ?? '';
});

after(async () => { await backend?.close(); });

test('sign-in on the production host sets a host-bound session cookie and clears the old one', () => {
  assert.match(sessionToken, /^[a-f0-9]{64}$/);
  assert.deepEqual(signInCookies.filter(cookie => /auth_token=/.test(cookie)), [
    'manacost_auth_token=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0',
    `__Host-manacost_auth_token=${sessionToken}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=34560000`,
  ]);
});

test('the host-bound cookie signs the reader in', async () => {
  const me = await (await get('/api/auth/me', { Cookie: `__Host-manacost_auth_token=${sessionToken}` })).json();
  assert.equal(me.user?.email, 'cookies@example.test');
});

test('a cross-site request carrying the session cookie cannot sign the reader out', async () => {
  const cookie = `__Host-manacost_auth_token=${sessionToken}`;
  const forged = await post('/api/auth/logout', { Cookie: cookie, Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' });
  assert.equal(forged.status, 403);
  const me = await (await get('/api/auth/me', { Cookie: cookie })).json();
  assert.equal(me.user?.email, 'cookies@example.test', 'the session survives the forged request');
});

test('Telegram sign-in keeps its state and intent in host-bound cookies', async () => {
  const started = await get('/api/auth/telegram/start');
  assert.equal(started.status, 302);
  assert.match(started.headers.get('location') ?? '', /^https:\/\/oauth\.telegram\.org\/auth\?client_id=123456&/);
  assert.ok(started.headers.getSetCookie().some(cookie => /^__Host-manacost_tg_oidc=[^;]+; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/.test(cookie)));

  const configured = await get('/api/auth/telegram/config');
  assert.ok(configured.headers.getSetCookie().some(cookie => /^__Host-manacost_tg_intent=[^;]+; Path=\/; Max-Age=600; HttpOnly; SameSite=Lax; Secure$/.test(cookie)));
});

test('with OIDC and the bot both configured the widget still gets a fresh legacy intent', async () => {
  const before = Date.now();
  const config = await (await get('/api/auth/telegram/config')).json();
  assert.equal(config.mode, 'oidc');
  assert.equal(config.authUrl, `${APP_URL}/api/auth/telegram/start`);
  assert.equal(config.botUsername, 'manacost_auth_bot');
  assert.match(config.legacyIntent, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(config.callbackUrl, `${APP_URL}/api/auth/telegram/callback?intent=${config.legacyIntent}`);
  assert.ok(config.legacyIntentExpiresAt >= before + 9 * 60_000 && config.legacyIntentExpiresAt <= Date.now() + 10 * 60_000,
    'the widget learns when its intent expires so it can refresh it');
});

test('a forged or broken Telegram state cookie ends the callback with a sign-in error', async () => {
  for (const cookie of ['__Host-manacost_tg_oidc=garbage', '__Host-manacost_tg_oidc=a.b.c', '__Host-manacost_tg_oidc=%E0%A4%A', '']) {
    const callback = await get('/api/auth/telegram/callback?code=upstream-code&state=forged', { Cookie: cookie });
    assert.equal(callback.status, 302, `cookie ${JSON.stringify(cookie)}`);
    assert.equal(callback.headers.get('location'), '/?login&telegram=error');
  }
});

test('a bot link code is long and bound to the session that asked for it', async () => {
  const issued = await post('/api/auth/telegram/link-code',
    { Cookie: `__Host-manacost_auth_token=${sessionToken}`, Origin: APP_URL, 'X-CSRF-Request': '1' });
  assert.equal(issued.status, 200);
  const body = await issued.json();
  assert.match(body.code, /^TG-[A-Za-z0-9_-]{24}$/, '18 random bytes: more than 128 bits');
  assert.equal(body.botUrl, `https://t.me/manacost_auth_bot?start=${body.code}`);
  const stored = backend.database.prepare('SELECT session_token_hash FROM telegram_link_tokens').all();
  assert.deepEqual(stored.map(row => row.session_token_hash), [sha(sessionToken)]);
  assert.equal((await post('/api/auth/telegram/link-code', { Origin: APP_URL, 'X-CSRF-Request': '1' })).status, 401);
});

test('explicit Telegram linking binds its state to the initiating session', async () => {
  const started = await post('/api/auth/telegram/link-start',
    { Cookie: `__Host-manacost_auth_token=${sessionToken}`, Origin: APP_URL, 'X-CSRF-Request': '1' });
  assert.equal(started.status, 200);
  const stateCookie = started.headers.getSetCookie().find(cookie => cookie.startsWith('__Host-manacost_tg_oidc='));
  const payload = JSON.parse(Buffer.from(stateCookie.split(';')[0].split('=')[1].split('.')[0], 'base64url').toString('utf8'));
  assert.equal(payload.states.at(-1).purpose, 'link');
  assert.equal(payload.states.at(-1).linkSessionHash, sha(sessionToken));
});

test('the account page learns which sign-in methods the account already uses', async () => {
  const cookie = { Cookie: `__Host-manacost_auth_token=${sessionToken}` };
  const before = await (await get('/api/account/linked-providers', cookie)).json();
  const userId = backend.database.prepare("SELECT id FROM users WHERE email = 'cookies@example.test'").get().id;
  backend.database.prepare(`INSERT INTO identities (user_id, provider, provider_user_id, created_at, updated_at)
    VALUES (?, 'telegram_oidc', 'tg-42', '2026-10-27', '2026-10-27')`).run(userId);
  const after = await (await get('/api/account/linked-providers', cookie)).json();
  assert.deepEqual(before.providers.filter(provider => provider !== 'email'), []);
  assert.deepEqual(after.providers.filter(provider => provider !== 'email'), ['telegram']);
  assert.equal((await get('/api/account/linked-providers')).status, 401);
});

const intent = 'a1'.repeat(32);
const readerVerify = '/api/auth/reader/verify';

test('Reader preflight allows only JSON credential requests from the two exact sites', async () => {
  const options = (path, origin, method = 'POST', headers = 'content-type') => fetch(backend.origin + path, {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': headers },
  });
  for (const [path, origin] of [['/api/auth/login', reader], ['/api/auth/register', staging]]) {
    const response = await options(path, origin);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    assert.equal(response.headers.get('access-control-allow-methods'), 'POST');
    assert.equal(response.headers.get('access-control-allow-headers'), 'Content-Type');
    assert.equal(response.headers.has('access-control-allow-credentials'), false);
    assert.match(response.headers.get('vary'), /Origin/i);
  }
  for (const args of [
    ['/api/auth/login', 'https://hs-manacost.com'], ['/api/auth/login', reader + '.example.org'],
    ['/api/auth/login/', reader], ['/api/auth/me', reader], [readerVerify, reader], ['/api/auth/verify', reader],
    ['/api/auth/login', reader, 'PUT'], ['/api/auth/register', reader, 'POST', 'content-type,authorization'],
  ]) assert.equal((await options(...args)).headers.has('access-control-allow-origin'), false);
});

test('Reader requests cannot use a session from headers or the legacy token field', async () => {
  const input = { email: 'cookies@example.test', password: 'test-password-123' };
  const cookie = '__Host-manacost_auth_token=' + sessionToken;
  for (const headers of [{ Cookie: cookie }, { Authorization: 'Bearer ' + sessionToken }, { 'Content-Type': 'text/plain' }]) {
    const response = await backend.request('/api/auth/login', input, { Origin: reader, ...headers });
    assert.equal(response.status, 403);
    assert.equal(response.headers.has('set-cookie'), false);
  }
  const response = await backend.request('/api/auth/login', { ...input, token: sessionToken }, { Origin: reader });
  assert.equal(response.status, 400);
  assert.equal(response.headers.has('set-cookie'), false);
  const denied = await backend.request('/api/auth/login', { ...input, password: 'wrong' }, { Origin: reader });
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get('access-control-allow-origin'), reader);
  assert.equal(denied.headers.has('set-cookie'), false);
});

// A form navigation carries different Fetch Metadata from programmatic fetch().
async function submitCode(origin, fields, headers = {}, target = backend, path = readerVerify) {
  return new Promise((resolve, reject) => {
    const req = request(target.origin + path, { method: 'POST', signal: AbortSignal.timeout(8000), headers: {
      Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'cross-site',
      'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', ...headers,
    } }, response => {
      response.resume();
      response.once('end', () => resolve(response));
    });
    req.on('error', reject);
    req.end(new URLSearchParams(fields).toString());
  });
}

test('Reader verification accepts only the native form and no caller-supplied return URL', async () => {
  const fields = { email: 'form@example.test', code: '123456', intent };
  for (const args of [
    ['null', fields], [reader + '.example.org', fields], ['https://hs-manacost.com', fields],
    [reader, fields, { 'Sec-Fetch-Mode': 'cors' }], [reader, fields, { 'Sec-Fetch-Dest': 'iframe' }],
    [reader, { ...fields, returnTo: 'https://example.org/' }], [reader, { ...fields, intent: 'bad' }],
    [reader, [...Object.entries(fields), ['intent', intent]]],
  ]) {
    const response = await submitCode(...args);
    assert.ok([400, 403].includes(response.statusCode));
    assert.equal(response.headers.location, undefined);
    assert.equal(response.headers['set-cookie'], undefined);
  }
});

test('Reader registration verifies once and redirects without disclosing identity or sessions', async () => {
  const email = 'reader@example.test';
  const registration = backend.request('/api/auth/register',
    { email, password: 'reader-password-123', name: 'Reader', country: 'Россия', newsletterOptIn: false }, { Origin: reader });
  const delivery = await backend.smtp.delivery(email);
  delivery.accept();
  const response = await registration;
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), reader);
  assert.equal(response.headers.has('set-cookie'), false);
  assert.equal((await response.json()).success, true);
  const fields = { email, code: emailedCode(delivery.body), intent };
  const verified = await submitCode(reader, fields);
  assert.equal(verified.statusCode, 303);
  assert.equal(verified.headers.location, reader + '/account/#reader-email=ok.' + intent);
  assert.equal(verified.headers['access-control-allow-origin'], undefined);
  assert.match(verified.headers['cache-control'], /no-store/);
  const cookie = verified.headers['set-cookie'].find(value => value.startsWith('__Host-manacost_auth_token='));
  assert.ok(cookie?.includes('HttpOnly; SameSite=Lax; Secure'));
  const me = await get('/api/auth/me', { Cookie: cookie.split(';')[0] });
  assert.equal((await me.json()).user.email, email);
  const replay = await submitCode(reader, fields);
  assert.equal(replay.headers.location, reader + '/account/#reader-email=invalid.' + intent);
  assert.equal(replay.headers['set-cookie'], undefined);
});

test('Reader login sends a code and a subsequent block prevents session creation', async () => {
  const email = 'reader-login@example.test';
  backend.database.prepare(`INSERT INTO users (id, email, name, password_hash, created_at, updated_at)
    SELECT 'reader-login', ?, name, password_hash, created_at, updated_at FROM users WHERE email = ?`)
    .run(email, 'cookies@example.test');
  const login = backend.request('/api/auth/login', { email, password: 'test-password-123' }, { Origin: staging });
  const delivery = await backend.smtp.delivery(email);
  delivery.accept();
  const response = await login;
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), staging);
  assert.equal(response.headers.has('set-cookie'), false);
  assert.equal((await response.json()).success, true);
  backend.database.prepare('UPDATE users SET blocked_at = ? WHERE email = ?').run(new Date().toISOString(), email);
  const blocked = await submitCode(staging, { email, code: emailedCode(delivery.body), intent });
  assert.equal(blocked.statusCode, 303);
  assert.equal(blocked.headers.location, staging + '/account/#reader-email=blocked.' + intent);
  assert.equal(blocked.headers['set-cookie'], undefined);
});

test('Reader confirms email and consent once, then exchanges the bound authorization code without a second UI', async () => {
  const email = 'reader-code@example.test';
  const registration = backend.request('/api/auth/register',
    { email, password: 'reader-password-123', name: 'Verified Reader', country: 'Россия', newsletterOptIn: false }, { Origin: reader });
  const delivery = await backend.smtp.delivery(email);
  delivery.accept();
  assert.equal((await registration).status, 200);
  const verifier = randomBytes(32).toString('base64url');
  const fields = { email, code: emailedCode(delivery.body), intent, consent: 'reader-30d',
    state: randomBytes(32).toString('base64url'), nonce: randomBytes(32).toString('base64url'),
    codeChallenge: createHash('sha256').update(verifier).digest('base64url') };
  for (const bad of [{ ...fields, consent: '' }, { ...fields, nonce: 'bad' }, { ...fields, codeChallenge: 1 },
    { ...fields, state: 'x'.repeat(44) }, { ...fields, redirect_uri: readerClient.redirectUri },
    [...Object.entries(fields), ['state', fields.state]]]) {
    const rejected = await submitCode(reader, bad);
    assert.equal(rejected.headers.location, reader + '/account/?login=failed');
    assert.equal(rejected.headers['set-cookie'], undefined);
  }
  const verified = await submitCode(reader, fields);
  assert.equal(verified.statusCode, 303);
  const url = new URL(verified.headers.location);
  assert.equal(url.origin + url.pathname, identityEnvironment.BROWSER_IDENTITY_ISSUER + '/auth');
  assert.equal(url.searchParams.get('redirect_uri'), readerClient.redirectUri);
  assert.equal(url.searchParams.get('client_id'), readerClient.id);
  assert.equal(url.searchParams.get('code_challenge'), fields.codeChallenge);
  assert.equal(url.searchParams.get('nonce'), fields.nonce);
  assert.equal(url.searchParams.get('state'), fields.state);
  assert.ok(!url.href.includes(encodeURIComponent(email)) && !url.searchParams.has('code'));
  const cookie = verified.headers['set-cookie'].find(value => value.startsWith('__Host-manacost_auth_token=')).split(';')[0];
  const navigate = async (target, session) => {
    const jar = new Map();
    const send = async location => {
      const current = new URL(location, url);
      assert.equal(current.origin, url.origin);
      const response = await get(current.pathname + current.search, {
        'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': url.host,
        Cookie: [session, ...jar.values()].filter(Boolean).join('; '),
      });
      for (const item of response.headers.getSetCookie()) jar.set(item.split('=')[0], item.split(';')[0]);
      assert.equal(response.status, 303, 'the verified login should only use redirects');
      return response.headers.get('location');
    };
    const interaction = await send(target);
    const resume = await send(interaction);
    return resume === reader + '/account/?login=failed' ? resume : send(resume);
  };
  const failed = reader + '/account/?login=failed';
  for (const param of ['state', 'nonce', 'code_challenge']) {
    const modified = new URL(url);
    modified.searchParams.set(param, randomBytes(32).toString('base64url'));
    assert.equal(await navigate(modified, cookie), failed);
  }
  assert.equal(await navigate(url, ''), failed);
  assert.equal(await navigate(url, '__Host-manacost_auth_token=' + sessionToken), failed);
  const callback = new URL(await navigate(url, cookie));
  assert.equal(callback.origin + callback.pathname, readerClient.redirectUri);
  assert.equal(callback.searchParams.get('state'), fields.state);
  assert.ok(callback.searchParams.get('code'));
  assert.equal(await navigate(url, cookie), failed, 'the same proof cannot authorize a second interaction');
  const exchange = await fetch(backend.origin + '/identity/token', { method: 'POST',
    headers: { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': url.host,
      Authorization: 'Basic ' + Buffer.from(readerClient.id + ':' + readerClient.secret).toString('base64') },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: callback.searchParams.get('code'),
      redirect_uri: readerClient.redirectUri, code_verifier: verifier }) });
  assert.equal(exchange.status, 200);
  const tokens = await exchange.json();
  assert.ok(tokens.refresh_token && tokens.access_token);
  const claims = JSON.parse(Buffer.from(tokens.id_token.split('.')[1], 'base64url'));
  assert.equal(claims.nonce, fields.nonce);
  assert.equal(claims.sub, backend.database.prepare('SELECT id FROM users WHERE email = ?').get(email).id);
  assert.equal((await submitCode(reader, fields)).headers.location, reader + '/account/#reader-email=invalid.' + intent);
});

test('Reader and ordinary verification share one attempt budget and keep their own error formats', async () => {
  const fields = { email: 'ratelimit@example.test', code: '123456', intent };
  for (let i = 0; i < 30; i++) {
    const response = await backend.request('/api/auth/verify', fields, { Origin: APP_URL });
    assert.equal(response.status, 401);
  }
  const limited = await submitCode(staging, fields);
  assert.equal(limited.statusCode, 303);
  assert.equal(limited.headers.location, staging + '/account/#reader-email=limited.' + intent);
  assert.equal(limited.headers['set-cookie'], undefined);
  const sameOrigin = await backend.request('/api/auth/verify', fields, { Origin: APP_URL });
  assert.equal(sameOrigin.status, 429);
  assert.match((await sameOrigin.json()).error, /Слишком много/);
});

for (const [mode, overrides, denied] of [
  ['identity disabled', { BROWSER_IDENTITY_ENABLED: '0' }, [reader, staging]],
  ['production only', { BROWSER_IDENTITY_CLIENTS: JSON.stringify([readerClient]), BROWSER_IDENTITY_ALLOW_STAGING_CLIENT: '0' }, [staging]],
  ['bridge enabled without a staging client', { BROWSER_IDENTITY_CLIENTS: JSON.stringify([readerClient]) }, [staging]],
  ['unreserved client on the staging host', { BROWSER_IDENTITY_DEPLOYMENT: 'staging', BROWSER_IDENTITY_ALLOW_STAGING_CLIENT: '0',
    BROWSER_IDENTITY_ISSUER: 'https://hearthpulse.test/identity',
    BROWSER_IDENTITY_CLIENTS: JSON.stringify([{ ...stagingClient, id: 'unrelated' }]) }, [reader, staging]],
]) {
  test('Reader code requests and verification require the configured client — ' + mode, async () => {
    const target = await startCredentialBackend({ env: { APP_URL, ...identityEnvironment, ...overrides } });
    try {
      for (const origin of denied) {
        const headers = { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' };
        const options = await fetch(target.origin + '/api/auth/login', { method: 'OPTIONS', headers });
        assert.equal(options.headers.has('access-control-allow-origin'), false);
        const credentials = await target.request('/api/auth/register', {}, { Origin: origin });
        assert.equal(credentials.status, 403);
        assert.equal(credentials.headers.has('access-control-allow-origin'), false);
        const alias = await target.request('/api/auth/login?alias', { email: 'blocked@example.test', password: 'bad' }, { Origin: origin });
        assert.equal(alias.status, 400, 'an alias must not reach credential processing');
        const verify = await submitCode(origin, { email: 'blocked@example.test', code: '123456', intent }, {}, target);
        assert.equal(verify.statusCode, 403);
        assert.equal(verify.headers.location, undefined);
        assert.equal(verify.headers['set-cookie'], undefined);
      }
    } finally { await target.close(); }
  });
}

test('Reader provider buttons bypass the HearthPulse chooser and cancellation returns to the right site', async () => {
  const hosts = { google: 'accounts.google.com', discord: 'discord.com', telegram: 'oauth.telegram.org', yandex: 'oauth.yandex.ru' };
  const cookie = '__Host-manacost_auth_token=' + sessionToken;
  for (const [method, host] of Object.entries(hosts)) {
    const origin = method === 'yandex' ? staging : reader;
    const start = await submitCode(origin, { method, consent: 'reader-30d', state: randomBytes(32).toString('base64url'),
      nonce: randomBytes(32).toString('base64url'), codeChallenge: randomBytes(32).toString('base64url') },
    { Cookie: cookie }, backend, '/identity/reader/social');
    assert.equal(start.statusCode, 303);
    const provider = new URL(start.headers.location);
    assert.equal(provider.hostname, host);
    assert.equal(provider.searchParams.get('redirect_uri'), APP_URL + '/api/auth/' + method + '/callback');
    const flow = start.headers['set-cookie'].find(value => value.includes('Max-Age=600;'));
    assert.ok(flow);
    const payload = JSON.parse(Buffer.from(decodeURIComponent(flow.split(';')[0].split('=')[1]).split('.')[0], 'base64url'));
    const signed = payload.states.at(-1);
    assert.equal(signed.state, provider.searchParams.get('state'));
    assert.equal(signed.returnTo, origin === staging ? '/identity/reader/social/staging' : '/identity/reader/social');
    assert.ok(!signed.linkUserId);
    if (method === 'telegram') assert.equal(signed.purpose, 'sign-in');
    const cancel = await get('/api/auth/' + method + '/callback?error=access_denied&state=' + signed.state,
      { Cookie: cookie + '; ' + flow.split(';')[0] });
    assert.equal(cancel.headers.get('location'), origin + '/account/?login=failed');
    assert.ok(!cancel.headers.getSetCookie().some(value => value.includes('auth_token=')));
  }
});

test('Reader requires a top-level form and a fresh Google profile even with an existing HearthPulse session', async () => {
  const prior = '__Host-manacost_auth_token=' + sessionToken;
  const state = randomBytes(32).toString('base64url');
  const begin = (dest, mode) => submitCode(reader, { method: 'google', consent: 'reader-30d', state,
    nonce: randomBytes(32).toString('base64url'), codeChallenge: randomBytes(32).toString('base64url') },
  { Cookie: prior, 'Sec-Fetch-Dest': dest, 'Sec-Fetch-Mode': mode }, backend, '/identity/reader/social');
  assert.equal((await begin('iframe', 'navigate')).statusCode, 403);
  assert.equal((await begin('document', 'cors')).statusCode, 403);
  const started = await begin('document', 'navigate');
  const providerState = new URL(started.headers.location).searchParams.get('state');
  const flow = started.headers['set-cookie'].find(value => value.startsWith('manacost_google_oauth=')).split(';')[0];
  const callback = () => get('/api/auth/google/callback?code=local-code&state=' + providerState, { cookie: prior + '; ' + flow });
  const result = await callback();
  const next = new URL(result.headers.get('location'));
  assert.equal(next.origin + next.pathname, 'https://hearthpulse.net/identity/auth');
  assert.equal(next.searchParams.get('state'), state);
  const fresh = result.headers.getSetCookie().find(value => value.startsWith('__Host-manacost_auth_token=')).split(';')[0];
  assert.ok(fresh !== prior);
  const profile = await (await get('/api/auth/me', { cookie: fresh })).json();
  assert.equal(profile.user?.name, 'Google Reader');
  assert.equal((await callback()).headers.get('location'), reader + '/account/?login=failed');
});
