import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { isPublicHomeDocument, publicDocumentHeaders, PUBLIC_DOCUMENT_CACHE_CONTROL,
  PUBLIC_DOCUMENT_RESPONSE_HEADERS } from '../apps/public-web/documentCaching.mjs';

// Next matches `headers()` sources with this matcher (strict trailing slash).
const { getPathMatch } = createRequire(import.meta.url)('next/dist/shared/lib/router/utils/path-match');
const rules = publicDocumentHeaders().map(rule => ({ ...rule, match: getPathMatch(rule.source, { strict: true, removeUnnamedParams: true }) }));
const cached = path => rules.some(rule => rule.match(path) !== false);

test('anonymous public route families may be restored from the back/forward cache', () => {
  for (const rule of rules) {
    assert.deepEqual(rule.headers, [{ key: 'Cache-Control', value: 'private, no-cache' },
      { key: 'X-HearthPulse-Edge-Cache', value: 'anonymous' }]);
  }
  assert.equal(PUBLIC_DOCUMENT_CACHE_CONTROL, 'private, no-cache');
  // The edge (deploy/nginx/hearthpulse-shadow-app.conf) matches this exact value.
  assert.deepEqual(PUBLIC_DOCUMENT_RESPONSE_HEADERS, { 'Cache-Control': 'private, no-cache',
    'X-HearthPulse-Edge-Cache': 'anonymous' });
  for (const path of ['/articles/', '/contests/', '/leaderboards/', '/gallery/',
    '/reports/meta/', '/reports/meta/2026-11-23/',
    '/standard/', '/wild/',
    '/standard/meta/', '/standard/meta/standard/aggro-paladin/', '/standard/matchups/', '/standard/archetypes/',
    '/standard/archetypes/standard/aggro-paladin/', '/standard/cards/', '/standard/cards/standard/',
    '/standard/cards/standard/blizzard:12345/', '/standard/fun-decks/', '/standard/vicious-gold/', '/standard/decks/', '/standard/decks/paladin/',
    '/cosmetics/', '/cosmetics/card-backs/',
    '/cosmetics/card-backs/123/', '/guides-archive/', '/guides-archive/some-guide/']) {
    assert.ok(cached(path), `${path} must send ${PUBLIC_DOCUMENT_CACHE_CONTROL}`);
  }
});

test('cookie-dependent, account, API and prerendered documents keep their own caching', () => {
  for (const path of ['/', '/admin/', '/deck-builder/', '/archetypes/', '/archetypes/wild/', '/archetypes/12/',
    '/connect/', '/id/abc/', '/profiles/abc/', '/identity/telegram/', '/api/auth/me', '/api/bg/tier-lists/',
    '/_next/static/chunks/main.js', '/faq/', '/privacy/', '/terms/', '/developers/api/', '/health/next/',
    '/reports/', '/reports/meta', '/standard', '/standard/other/', '/wild/other/', '/no-such-page/',
    // Moved to hs-manacost.ru: the proxy answers them with a 301 before any page renders.
    '/tierlist/', '/tierlist/mage/', '/classes/', '/legendaries/', '/arena/', '/battlegrounds/', '/battlegrounds/tier-list/',
    '/heroes/', '/heroes/107183/', '/library/', '/library/minions/', '/library/minions/name-123/', '/library/archive/']) {
    assert.equal(cached(path), false, `${path} must keep the header Next or Nginx chooses`);
  }
});

test('live streamer documents and their RSC responses never opt in to anonymous edge caching', () => {
  assert.equal(cached('/streamers/'), false);
  assert.equal(cached('/streamers/nohandsgamer/'), false);
});

test('the home page is public, its login query is the account page', () => {
  assert.equal(isPublicHomeDocument('/', new URLSearchParams('')), true);
  assert.equal(isPublicHomeDocument('/', new URLSearchParams('utm_source=x')), true);
  assert.equal(isPublicHomeDocument('/', new URLSearchParams('login')), false);
  assert.equal(isPublicHomeDocument('/', new URLSearchParams('login=1')), false);
  assert.equal(isPublicHomeDocument('/standard/matchups/', new URLSearchParams('')), false);
});

// `private, no-cache` is safe only while the HTML of these routes is the same
// for every visitor. Walks the server modules of each listed route family
// (stopping at client components, which cannot read request cookies) and
// rejects any cookie read, header forwarding of cookies or the admin check.
const root = resolve(import.meta.dirname, '..');
const app = join(root, 'apps/public-web/app');
const FAMILY_DIRECTORIES = ['articles', 'contests', 'gallery', 'leaderboards', 'cosmetics',
  'guides-archive', 'standard/archetypes', 'standard/cards', 'standard/decks', 'standard/fun-decks',
  'standard/matchups', 'standard/meta', 'standard/vicious-gold', 'wild', 'reports/meta'];
// The Standard hub is the root page of a directory that holds other families.
const FAMILY_PAGES = ['standard/page.tsx'];
const COOKIE_READ = [/\bcookies\s*\(/, /adminAccess/, /get\(\s*['"]cookie['"]\s*\)/, /\bheaders\.cookie\b/, /\bdraftMode\s*\(/];

function files(directory) {
  return readdirSync(directory).flatMap(name => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? files(path) : /\.(?:ts|tsx|mjs)$/.test(name) ? [path] : [];
  });
}

function resolveImport(from, specifier) {
  const base = specifier.startsWith('@/') ? join(root, specifier.slice(2))
    : specifier.startsWith('.') ? resolve(dirname(from), specifier) : null;
  if (!base) return null;
  return ['', '.ts', '.tsx', '.mjs', '/index.ts', '/index.tsx'].map(suffix => base + suffix)
    .find(path => existsSync(path) && statSync(path).isFile()) ?? null;
}

test('the cached route families render the same HTML for every visitor', () => {
  const pending = ['page.tsx', 'layout.tsx'].map(name => join(app, name)).filter(existsSync)
    .concat(FAMILY_DIRECTORIES.flatMap(directory => files(join(app, directory))))
    .concat(FAMILY_PAGES.map(page => join(app, page)));
  const seen = new Set();
  const offenders = [];
  while (pending.length) {
    const file = pending.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    if (/^\s*['"]use client['"]/.test(source)) continue;
    for (const pattern of COOKIE_READ) {
      if (pattern.test(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))) offenders.push(`${relative(root, file)} ${pattern}`);
    }
    for (const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*)['"]([^'"]+)['"]/g)) {
      const target = resolveImport(file, match[1]);
      if (target) pending.push(target);
    }
  }
  assert.ok(seen.size > 40, `the walk must reach the route modules (${seen.size})`);
  assert.deepEqual(offenders, [], 'a cached public document must not depend on the visitor\'s cookies');
});
