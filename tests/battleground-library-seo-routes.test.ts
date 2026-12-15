import assert from 'node:assert/strict';
import express from 'express';
import { createBattlegroundLibrarySeoRouter } from '../server/battlegroundLibrarySeoRoutes.js';
import './battleground-library-open.check';

const privateSentinels = [
  'QA_BG_PRIVATE_WINRATE_99_99',
  'QA_BG_PRIVATE_POPULARITY_88_88',
  'QA_BG_PRIVATE_PAYWALL_PAYLOAD',
];

const minion = {
  id: 15,
  card_id: 'BG26_146',
  dbf: 98582,
  card_type: { slug: 'minion', name_ru: 'Существо' },
  name: { ru: 'Баюбот <script>alert("x")</script>', en: 'Lullabot & Friends' },
  tavern_tier: 1,
  creature_type: { slug: 'mech', name_ru: 'Механизм' },
  attack: 2,
  health: 2,
  in_pool: true,
  mechanics: [
    { slug: 'MAGNETIC', name_ru: 'Магнетизм' },
    { slug: 'MAGNETIC', name_ru: 'Магнетизм' },
    { slug: 'END_OF_TURN_TRIGGER', name_ru: 'В конце хода' },
    'BACON_BLOOD_GEM_TOOLTIP',
    'BACON_REFRESH_TOOLTIP',
    'IMMUNE',
    'BACON_PASS_TOOLTIP',
    'BACON_UNKNOWN_TOOLTIP',
  ],
  text: {
    ru: 'Магнетизм. <b>В конце хода</b> получает +1 к здоровью.',
    en: 'Magnetic. At the end of your turn, gain +1 Health.',
  },
  text_ru: 'SHOULD_NOT_OVERRIDE_STRUCTURED_TEXT',
  images: {
    card: '/images/bg/BG26_146.png',
    golden: 'https://cdn.example.test/BG26_146_G.png',
    art: 'javascript:alert(1)',
    framed: 'data:image/svg+xml,unsafe',
  },
  artist: 'Крис Ран <img src=x onerror=alert(1)>',
  impact: privateSentinels[0],
  winrate: privateSentinels[0],
  popularity: privateSentinels[1],
  games: 123456,
  avg_placement: privateSentinels[2],
  statsAccess: privateSentinels[2],
  raw_stats: { marker: privateSentinels[0] },
};

const archivedMinion = {
  ...minion,
  id: 16,
  card_id: 'BG26_147',
  dbf: 98583,
  name: { ru: 'Старый механизм', en: 'Old Mech' },
  in_pool: false,
};

const spell = {
  id: 2955,
  card_id: 'BG28_897',
  dbf: 105752,
  card_type: { slug: 'spell', name_ru: 'Заклинание' },
  name: { ru: 'Банан в меню', en: 'Tavern Dish Banana' },
  tavern_tier: 1,
  creature_type: null,
  attack: null,
  health: null,
  in_pool: true,
  mechanics: [],
  text_ru: 'Существо получает +2/+2.\nМеханики: HIDDEN_RAW_TAG\nEN: Give a minion +2/+2.',
  images: {
    card: 'https://api.kolodahearthstone.com/uploads/cards/BG28_897.png',
    golden: null,
    art: 'https://api.kolodahearthstone.com/uploads/art/BG28_897.jpg',
    framed: null,
  },
  artist: null,
  combat_winrate: privateSentinels[0],
  total_played: privateSentinels[1],
};

const archivedSpell = {
  ...spell,
  id: 3009,
  card_id: 'BGDUO_124',
  dbf: 107943,
  name: { ru: 'План по вербовке', en: 'Recruitment Program' },
  in_pool: false,
};

const catalogs = new Map<string, unknown>([
  ['minion:1', { data: [minion] }],
  ['minion:0', { data: [archivedMinion] }],
  ['spell:1', { data: [spell] }],
  ['spell:0', { data: [archivedSpell] }],
]);

// The base statistics slice of hs-data-api: its average place and popularity are open (owner decision of E21), the
// impact and the combat win rate stay closed and carry their own marks.
const CLOSED_STATS = ['QA_BG_CLOSED_IMPACT_77_77', 'QA_BG_CLOSED_WINRATE_66_66'];
const statsPayload = {
  latest_run: { mmr_percentile: 'TOP_50_PERCENT', completed_at: '2026-11-19T02:45:13Z' },
  minions: [{ dbf_id: 98582, avg_placement_with: 3.9, avg_placement_without: 4.2, popularity: 7.5, games_with_minion: 1200,
    impact: CLOSED_STATS[0], combat_winrate: CLOSED_STATS[1] }],
};

type FetchCall = { url: string; init?: RequestInit };
const calls: FetchCall[] = [];
const catalogFetch: typeof fetch = async (url, init) => {
  calls.push({ url: String(url), init });
  const parsed = new URL(String(url));
  if (parsed.pathname === '/api/bg/library/minion-stats') {
    return new Response(JSON.stringify(statsPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  const key = `${parsed.searchParams.get('card_type')}:${parsed.searchParams.get('in_pool')}`;
  const payload = catalogs.get(key);
  return new Response(JSON.stringify(payload ?? { data: [] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

function assertNoPrivateData(html: string, label: string, openStats = false): void {
  assert.doesNotMatch(
    html,
    openStats
      ? /\b(?:impact|winrate|games|avg_placement|combat_winrate|total_played|statsAccess|raw_stats)\b/i
      : /\b(?:impact|winrate|popularity|games|avg_placement|combat_winrate|total_played|statsAccess|raw_stats)\b/i,
    `${label} must not expose private or statistical field names`,
  );
  for (const sentinel of [...privateSentinels, ...CLOSED_STATS]) {
    assert.equal(html.includes(sentinel), false, `${label} leaked ${sentinel}`);
  }
}

async function startApp(fetchImpl: typeof fetch, options: {
  timeout?: number;
  retryAfter?: number;
  cacheTtl?: number;
  now?: () => number;
} = {}) {
  const app = express();
  app.use(createBattlegroundLibrarySeoRouter({
    fetchImpl,
    catalogTimeoutMs: options.timeout,
    retryAfterSeconds: options.retryAfter,
    catalogCacheTtlMs: options.cacheTtl,
    now: options.now,
    onError: () => {
      throw new Error('QA diagnostics callback failure');
    },
  }));
  app.use((_request, response) => response.status(299).send('DOWNSTREAM_SHELL'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

const app = await startApp(catalogFetch);
try {
  const publicCard = await fetch(`${app.origin}/api/bg/library/public/minion/98582`, {
    headers: { Cookie: 'session=private', Authorization: 'Bearer ignored' },
  });
  assert.equal(publicCard.status, 200);
  assert.match(publicCard.headers.get('cache-control') || '', /no-store/);
  const publicJson = await publicCard.text();
  assertNoPrivateData(publicJson, 'public card projection', true);
  const projection = JSON.parse(publicJson);
  // The open layer: the base statistics of the minion (by name) and related cards by tags; nothing closed with them.
  assert.deepEqual(projection.stats, { avgPlacementWith: 3.9, avgPlacementWithout: 4.2, popularity: 7.5, gamesWith: 1200,
    updatedAt: '2026-11-19T02:45:13.000Z' });
  assert.deepEqual(projection.related, [], 'the only mechanical minion is the card itself');
  assert.equal(projection.card.dbfId, 98582);
  assert.equal(projection.card.kind, 'minion');
  assert.equal(projection.canonicalPath, '/library/minions/баюбот-alert-x-98582/');
  const archivedProjection = await fetch(`${app.origin}/api/bg/library/public/archive/minion/98583`);
  assert.equal(archivedProjection.status, 200);
  assert.equal((await archivedProjection.json()).canonicalPath,
    '/library/archive/minions/старый-механизм-98583/');
  assert.equal((await fetch(`${app.origin}/api/bg/library/public/archive/minion/98582`)).status, 404);
  for (const path of ['/api/bg/library/public/minion/999999',
    '/api/bg/library/public/minion/0', '/api/bg/library/public/unknown/98582']) {
    assert.equal((await fetch(`${app.origin}${path}`)).status, 404);
  }

  // The card pages moved to hs-manacost.ru (docs/specs/external-page-redirects.md): this router answers none of them.
  for (const untouchedPath of [
    '/library/minions/баюбот-alert-x-98582/',
    '/library/spells/банан-в-меню-105752/',
    '/library/minions/',
    '/library/spells/',
    '/library/anomalies/example-123/',
    '/library/archive/minions/example-123/',
  ]) {
    const untouched = await fetch(`${app.origin}${untouchedPath}`);
    assert.equal(untouched.status, 299, `${untouchedPath} must stay owned by the downstream shell`);
    assert.equal(await untouched.text(), 'DOWNSTREAM_SHELL');
  }
} finally {
  await app.close();
}

let cacheNow = 1_000;
let cacheFetches = 0;
let cacheRefreshFails = false;
const cacheApp = await startApp(async url => {
  if (String(url).includes('/cards/by-dbf/')) return new Response('not supported', { status: 502 });
  if (String(url).endsWith('/minion-stats')) return new Response(JSON.stringify(statsPayload));
  cacheFetches += 1;
  await new Promise(resolve => setTimeout(resolve, 15));
  const parsed = new URL(String(url));
  const inPool = parsed.searchParams.get('in_pool') === '1';
  if (cacheRefreshFails && !inPool) return new Response('refresh failed', { status: 500 });
  return new Response(JSON.stringify({ data: [inPool ? minion : archivedMinion] }), { status: 200 });
}, { cacheTtl: 100, now: () => cacheNow });
try {
  const cachePath = `${cacheApp.origin}/api/bg/library/public/minion/98582`;
  const concurrent = await Promise.all([
    fetch(cachePath),
    fetch(cachePath, { headers: { Cookie: 'identity-must-not-split-cache' } }),
    fetch(cachePath, { method: 'HEAD' }),
  ]);
  assert.deepEqual(concurrent.map(response => response.status), [200, 200, 200]);
  assert.equal(cacheFetches, 2, 'concurrent detail requests must share one active/archive fetch pair');

  assert.equal((await fetch(cachePath)).status, 200);
  assert.equal(cacheFetches, 2, 'a request within the TTL must use the validated projected catalog');

  const absentPath = `${cacheApp.origin}/api/bg/library/public/minion/999999999`;
  cacheNow += 101;
  assert.equal((await fetch(cachePath)).status, 200);
  assert.equal((await fetch(absentPath)).status, 404, 'absence waits for the refreshed catalog');
  assert.equal(cacheFetches, 4, 'concurrent refresh uses one active/archive pair');

  cacheRefreshFails = true;
  cacheNow += 101;
  assert.equal((await fetch(cachePath)).status, 200, 'a known card survives a background source failure');
  assert.equal((await fetch(absentPath)).status, 503, 'stale absence cannot become a false 404');
  assert.equal(cacheFetches, 6);
  assert.equal((await fetch(cachePath)).status, 200);
  assert.equal(cacheFetches, 6, 'a source failure has a retry cooldown');

  cacheRefreshFails = false;
  cacheNow += 30_001;
  assert.equal((await fetch(cachePath)).status, 200);
  assert.equal((await fetch(absentPath)).status, 404);
  assert.equal(cacheFetches, 8);
  cacheRefreshFails = true;
  cacheNow += 100 + 15 * 60_000;
  assert.equal((await fetch(cachePath)).status, 503, 'the last-good snapshot has a hard maximum age');

} finally {
  await cacheApp.close();
}

async function assertUnavailable(
  label: string,
  fetchImpl: typeof fetch,
  expectedRetryAfter = '300',
): Promise<void> {
  const unavailableApp = await startApp(fetchImpl, {
    timeout: label === 'timeout' ? 10 : 1_000,
    retryAfter: Number(expectedRetryAfter),
  });
  try {
    const publicCard = await fetch(`${unavailableApp.origin}/api/bg/library/public/minion/98582`);
    assert.equal(publicCard.status, 503);
    assert.equal(publicCard.headers.get('retry-after'), expectedRetryAfter);
    assertNoPrivateData(await publicCard.text(), `${label} public projection`);

  } finally {
    await unavailableApp.close();
  }
}

await assertUnavailable('HTTP failure', async url => {
  const parsed = new URL(String(url));
  if (parsed.searchParams.get('in_pool') === '0') return new Response('private upstream error', { status: 500 });
  return new Response(JSON.stringify({ data: [minion] }), { status: 200 });
});
await assertUnavailable('invalid payload', async () => new Response(JSON.stringify({ data: 'broken' }), { status: 200 }));
await assertUnavailable('empty catalog', async () => new Response(JSON.stringify({ data: [] }), { status: 200 }));
await assertUnavailable('timeout', () => new Promise<Response>(() => {}), '15');

let singleReads = 0, bulkReads = 0;
const identityApp = await startApp(async url => {
  if (String(url).endsWith('/cards/by-dbf/98582')) {
    singleReads++;
    return new Response(JSON.stringify(minion));
  }
  if (String(url).endsWith('/minion-stats')) return new Response(JSON.stringify(statsPayload));
  bulkReads++;
  return new Promise<Response>(() => {});
}, { timeout: 40 });
try {
  for (const path of ['/api/bg/library/public/minion/98582', '/api/bg/library/public/minion/98582']) {
    const result = await fetch(`${identityApp.origin}${path}`);
    assert.equal(result.status, 200, 'one known card must not wait for every active/archive catalog page');
    assertNoPrivateData(await result.text(), 'single-card projection', path.startsWith('/api/'));
  }
  assert.equal(singleReads, 1, 'repeated reads share the validated identity snapshot');
  // The bulk read never answers here: the related cards are awaited only up to a deadline, then the card goes without them.
  assert.ok(bulkReads <= 2, 'at most the pair of reads for the related cards');
} finally { await identityApp.close(); }

console.log('battleground library SEO route tests passed');
