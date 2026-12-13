import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import express from 'express';

const source = readFileSync(new URL('../server/socialOAuthRoutes.ts', import.meta.url), 'utf8');

assert.match(source, /Array\.isArray\(decoded\?\.states\) \? decoded\.states : \[decoded\]/);
assert.match(source, /\[\.\.\.states\(dependencies, request, provider\), value\]\.slice\(-4\)/);
assert.match(source, /states\(dependencies, request, provider\)\.filter\(item => item\.state !== state\.state\)/);
assert.match(source, /if \(result\.changes !== 1\) throw new Error/);

const identityWrite = source.indexOf('const result = dependencies.database().prepare(`INSERT INTO identities');
const sessionWrite = source.indexOf('const token = dependencies.createAuthSession(store, user);', identityWrite);
assert.ok(identityWrite >= 0 && sessionWrite > identityWrite, 'identity must be reserved before the auth session is created');

// The account may have appeared in another tab between the guest lookup and navigation.
process.env.GOOGLE_OAUTH_CLIENT_ID = 'fixture';
process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'fixture';
const { registerSocialOAuthRoutes } = await import('../server/socialOAuthRoutes.js');
const app = express();
const { encodeSignedStateCookie } = await import('../server/authRedirect.js');
const signed = encodeSignedStateCookie({ states: [{
  state: 'xyz', codeVerifier: 'fixture', returnTo: '/identity/reader/social', expiresAt: Date.now() + 60_000,
}] }, 'fixture');
let takeCalls = 0;
registerSocialOAuthRoutes(app, {
  cookieValue: () => signed, cookieSecure: () => true, cookieDomain: () => '',
  takeReaderSocial() { takeCalls++; throw new Error('simulated unavailable Reader storage'); },
  setPrivateNoStore() {}, userAuth: () => ({ id: 'existing' }),
} as unknown as Parameters<typeof registerSocialOAuthRoutes>[1]);
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/google/start?readerLogin=1`, { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/?login');
  assert.equal(response.headers.get('set-cookie'), null);
  const failed = await fetch(`http://127.0.0.1:${address.port}/api/auth/google/callback?state=xyz&code=fixture`,
    { redirect: 'manual', signal: AbortSignal.timeout(2000) });
  assert.equal(takeCalls, 1);
  assert.equal(failed.headers.get('location'), 'https://hs-manacost.ru/account/?login=failed');
} finally { server.close(); }

console.log('social OAuth server security contract passed');
