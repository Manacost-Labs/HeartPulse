import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Server } from 'node:http';
import test, { after } from 'node:test';
import express, { type RequestHandler } from 'express';
import { createBattlegroundHeroRankingRouter } from '../server/battlegroundHeroRankingRoutes';
import { createBattlegroundHeroCatalogLoader } from '../server/battlegroundHeroRankingSource';
import { projectBattlegroundHeroRanking } from '../server/battlegroundHeroRankingProjection';
import { createBattlegroundProxyRouter } from '../server/battlegroundProxyRoutes';
import { registerPublicBattlegroundHeroRoute } from '../server/battlegroundHeroPublicRoutes';
import { createHeroStatsLoader } from '../server/battlegroundHeroStatsLoader';
import { projectBattlegroundHeroStats } from '../server/battlegroundHeroStatsProjection';
import { countHeroOwnFacts, isIndexableBattlegroundHero } from '../shared/battlegroundHeroIndexing';
import { heroStatsSummary, parsePublicBattlegroundHeroStats } from '../apps/public-web/lib/publicBattlegroundHeroStats';
import { parsePublicBattlegroundHeroesRanking } from '../apps/public-web/lib/publicBattlegroundHeroesData';
import { seoStructuredDataGraph } from '../src/seo/structuredData';
import { buildHeroCatalog, closedValues, HERO_COUNT, OPEN_ROWS, UPDATED_AT } from './helpers/battlegroundHeroesFixture';

// The open hero ranking: what a guest and a robot may read, and the sentinel check that nothing
// closed leaves with it. Every closed figure (the other rating ranges, single places, the adjusted
// placement, per-patch history) has a value of its own; the checks look for them in the projection,
// the route answers and the page's JSON-LD. Copying a closed field into the projection, or asking
// the service for another range, makes them fail.

const CLOSED = closedValues();
const leaks = (text: string) => CLOSED.filter(value => text.includes(value));

// Every server is closed after the tests, so a failed assertion cannot leave one open and hang `node --test`.
const opened: Server[] = [];
after(async () => { await Promise.all(opened.map(server => close(server))); });
const listen = async (app: express.Express) => {
  const server = app.listen(0, '127.0.0.1');
  opened.push(server);
  await once(server, 'listening');
  return { server, origin: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
};
const close = (server: Server) => new Promise<void>(done => { server.closeAllConnections(); server.close(() => done()); });

test('the sentinel list is not vacuous: it holds other ranges, single places and the adjusted placement', () => {
  for (const mark of ['4.4321', '12.3456', '3.9876']) assert.ok(CLOSED.some(value => value.includes(mark)), mark);
  assert.ok(CLOSED.length > 40, `${CLOSED.length} closed values`);
  const raw = JSON.stringify(buildHeroCatalog('TOP_50_PERCENT', 'solo'));
  assert.ok(leaks(raw).length > 40, 'the raw base catalog leaks them');
});

test('the projection is the ranked heroes with open figures only, best average place first', () => {
  for (const mode of ['solo', 'duos'] as const) {
    const ranking = projectBattlegroundHeroRanking(buildHeroCatalog('TOP_50_PERCENT', mode), mode)!;
    assert.deepEqual(Object.keys(ranking).sort(), ['heroes', 'mmr', 'mode', 'source', 'updatedAt']);
    assert.equal(ranking.mmr, 'TOP_50_PERCENT');
    assert.equal(ranking.updatedAt, new Date(UPDATED_AT).toISOString());
    assert.equal(ranking.heroes.length, HERO_COUNT, 'an unrated hero has no place in the ranking');
    assert.deepEqual(ranking.heroes.map(({ dbfId, name, tier, avgPlacement, top4Rate, pickRate }) => ({ dbfId, name, tier, avgPlacement, top4Rate, pickRate })),
      OPEN_ROWS(mode));
    assert.deepEqual(Object.keys(ranking.heroes[0]).sort(), ['avgPlacement', 'bestComposition', 'cardId', 'dbfId', 'heroPowerImage', 'heroPowerName',
      'heroPowerText', 'image', 'keyMinions', 'name', 'pickRate', 'tier', 'top4Rate']);
    assert.equal(ranking.heroes[0].image, '/api/public-resource/wiki/images/BG_SENT_HERO_0.png');
    assert.equal(ranking.heroes[0].heroPowerName, 'Сила 0');
    assert.equal(ranking.heroes[0].heroPowerText, 'Текст силы 0');
    assert.equal(ranking.heroes[0].heroPowerImage, '/api/public-resource/hsjson/v1/bgs/latest/ruRU/512x/BG_SENT_HERO_0p.png');
    assert.equal(ranking.heroes[0].bestComposition, 'Сборка 0');
    assert.deepEqual(ranking.heroes[0].keyMinions, ['Существо 0a', 'Существо 0b']);
    assert.deepEqual(leaks(JSON.stringify(ranking)), [], `no closed value in the ${mode} projection`);
  }
});

test('a sample size passes only when the row carries one; odd rows are skipped', () => {
  const catalog = buildHeroCatalog('TOP_50_PERCENT', 'solo') as { view: { heroes: Array<Record<string, unknown>> } };
  catalog.view.heroes[0].games = 12_345;
  catalog.view.heroes.push({ hero: 'Дубль', dbfId: catalog.view.heroes[1].dbfId, tier: 'A', avg_placement: '3.00' },
    { hero: 'Нулевой', dbfId: 0, tier: 'A', avg_placement: '3.00' }, { hero: 'Плохой', dbfId: 5, tier: 'Z', avg_placement: '3.00' },
    { hero: 'Далёкий', dbfId: 6, tier: 'A', avg_placement: '9.5' });
  const ranking = projectBattlegroundHeroRanking(catalog, 'solo')!;
  assert.equal(ranking.heroes.length, HERO_COUNT);
  assert.equal(ranking.heroes.find(hero => hero.dbfId === 1003)?.games, 12_345);
  assert.equal(ranking.heroes.filter(hero => 'games' in hero).length, 1);
  assert.equal(projectBattlegroundHeroRanking({ ok: false }, 'solo'), null);
  assert.equal(projectBattlegroundHeroRanking({ view: { heroes: [] } }, 'solo'), null);
  assert.equal(projectBattlegroundHeroRanking(null, 'solo'), null);
});

test('the page parser copies only the whitelisted fields, caps the list and drops odd values', () => {
  const ranking = projectBattlegroundHeroRanking(buildHeroCatalog('TOP_50_PERCENT', 'solo'), 'solo')!;
  const dirty = structuredClone(ranking) as typeof ranking & Record<string, unknown>;
  dirty.ranges = { TOP_1_PERCENT: { avgPlacement: 4.4321 } };
  dirty.heroes.forEach((hero, index) => Object.assign(hero, {
    placementDistribution: ['12.3456%'], adjustedAvgPlacement: 3.9876, anomalyAdjusted: true, avgPlacement1: 4.4321, top4Rate: index ? hero.top4Rate : 140,
  }));
  const parsed = parsePublicBattlegroundHeroesRanking(dirty, 'solo')!;
  assert.equal(parsed.heroes.length, HERO_COUNT);
  assert.deepEqual(Object.keys(parsed.heroes[0]).sort(), ['avgPlacement', 'bestComposition', 'dbfId', 'games', 'heroPowerImage', 'heroPowerName',
    'heroPowerText', 'image', 'keyMinions', 'name', 'pickRate', 'tier', 'top4Rate']);
  assert.equal(parsed.heroes[0].top4Rate, null, 'a share over 100 is dropped');
  assert.deepEqual(leaks(JSON.stringify(parsed)), []);
  assert.equal(parsePublicBattlegroundHeroesRanking(ranking, 'duos'), null, 'the mode must match');
  for (const bad of [null, [], 'x', {}, { mode: 'solo', heroes: [] }, { mode: 'solo', heroes: [{ dbfId: 1, name: 'A', tier: 'A', avgPlacement: 12 }] }]) {
    assert.equal(parsePublicBattlegroundHeroesRanking(bad, 'solo'), null, JSON.stringify(bad));
  }
});

test('the JSON-LD of /heroes names the closed part, has an ItemList equal to the table and no closed value', async () => {
  const ranking = projectBattlegroundHeroRanking(buildHeroCatalog('TOP_50_PERCENT', 'solo'), 'solo')!;
  const items = ranking.heroes.map(hero => ({ name: hero.name, url: `https://hearthpulse.net/heroes/${hero.dbfId}/` }));
  const graph = (await seoStructuredDataGraph('/heroes', { dateModified: ranking.updatedAt, items }))!['@graph'];
  const dataset = graph.find(node => node['@type'] === 'Dataset')!;
  assert.equal(dataset.isAccessibleForFree, false);
  assert.deepEqual(dataset.hasPart, { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.paywalled-heroes' });
  assert.equal('license' in dataset, false);
  assert.equal('creator' in dataset, false);
  const list = graph.find(node => node['@type'] === 'ItemList') as { numberOfItems: number; itemListElement: Array<{ name: string; url: string }> };
  assert.equal(list.numberOfItems, HERO_COUNT);
  assert.deepEqual(list.itemListElement.map(({ name, url }) => ({ name, url })), items);
  assert.deepEqual(leaks(JSON.stringify(graph)), []);
});

function startService(state: { reads: string[]; down: boolean }) {
  const app = express();
  app.get('/api/bg/heroes', (request, response) => {
    state.reads.push(request.originalUrl);
    if (state.down) return response.status(500).json({ error: 'secret upstream failure' });
    const mmr = String(request.query.mmr ?? 'TOP_50_PERCENT');
    return response.json(buildHeroCatalog(mmr, String(request.query.mode ?? 'solo')));
  });
  return listen(app);
}

test('the open route serves the base range only, caches, goes stale and answers 503 without a copy', async () => {
  const state = { reads: [] as string[], down: false };
  const service = await startService(state);
  let clock = 1_000;
  const app = express();
  app.use('/api', createBattlegroundHeroRankingRouter({
    loadCatalog: createBattlegroundHeroCatalogLoader({ baseUrl: `${service.origin}/api/bg/heroes` }),
    now: () => clock, onError: () => undefined,
  }));
  const api = await listen(app);
  const get = (query: string, headers: Record<string, string> = {}) => fetch(`${api.origin}/api/bg/heroes/public${query}`, { headers });
  try {
    for (const mode of ['solo', 'duos']) {
      const response = await get(`?mode=${mode}`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('cache-control') ?? '', /^public, max-age=300/);
      assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/);
      const text = await response.text();
      assert.deepEqual(leaks(text), [], `no closed value in the ${mode} answer`);
      const body = JSON.parse(text);
      assert.equal(body.mode, mode);
      assert.equal(body.heroes.length, HERO_COUNT);
    }
    assert.deepEqual(state.reads, ['/api/bg/heroes?mode=solo&mmr=TOP_50_PERCENT', '/api/bg/heroes?mode=duos&mmr=TOP_50_PERCENT'],
      'the server asks for the base range itself, one read per mode');
    assert.equal((await get('')).status, 200, 'solo by default');

    for (const query of ['?mmr=TOP_1_PERCENT', '?mode=solo&mmr=TOP_20_PERCENT', '?mode=solo&mmr=TOP_50_PERCENT', '?mode=arena', '?mode=solo&mode=duos']) {
      const response = await get(query);
      assert.equal(response.status, 400, query);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.equal(state.reads.length, 2, 'a refused request never reaches the service');

    const first = await get('?mode=solo');
    const etag = first.headers.get('etag')!;
    assert.equal((await get('?mode=solo', { 'If-None-Match': etag })).status, 304);

    // Expired and the service down: the last known copy, flagged stale; no cookies or sessions play a part.
    clock += 400_000;
    state.down = true;
    const stale = await get('?mode=solo', { Cookie: 'session=subscriber' });
    assert.equal(stale.status, 200);
    const staleText = await stale.text();
    assert.equal(JSON.parse(staleText).warning, 'stale');
    assert.deepEqual(leaks(staleText), []);
    assert.doesNotMatch(staleText, /secret upstream failure/);
  } finally {
    await close(api.server);
  }

  // No copy at all: 503 with Retry-After, never an empty ranking.
  const empty = express();
  empty.use('/api', createBattlegroundHeroRankingRouter({ loadCatalog: async () => { throw new Error('down'); }, onError: () => undefined, retryAfterSeconds: 45 }));
  const emptyApi = await listen(empty);
  try {
    const response = await fetch(`${emptyApi.origin}/api/bg/heroes/public?mode=duos`);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('retry-after'), '45');
    assert.equal(response.headers.get('cache-control'), 'no-store');
  } finally {
    await close(emptyApi.server);
  }
  const noHeroes = express();
  noHeroes.use('/api', createBattlegroundHeroRankingRouter({ loadCatalog: async () => ({ ok: true, view: { heroes: [] } }), onError: () => undefined }));
  const noHeroesApi = await listen(noHeroes);
  try {
    assert.equal((await fetch(`${noHeroesApi.origin}/api/bg/heroes/public`)).status, 503, 'an empty catalog is no 200');
  } finally {
    await close(noHeroesApi.server);
    await close(service.server);
  }
});

test('the guarded /api/bg/heroes stays closed to a guest for every range and open to a subscriber', async () => {
  const upstream: string[] = [];
  const requireAccess: RequestHandler = (request, response, next) => {
    if (request.headers['x-test-access'] !== 'subscriber') return response.status(401).json({ error: 'authentication required' });
    return next();
  };
  const app = express();
  app.use('/api', createBattlegroundProxyRouter({
    requireAccess,
    proxyLegacy: () => undefined,
    proxyApp: (request, response, path) => { upstream.push(`${path}?${new URLSearchParams(request.query as Record<string, string>)}`); response.json({ ok: true }); },
    proxyExtraLibrary: () => undefined,
    enrichHeroPayload: payload => payload,
  }));
  const api = await listen(app);
  try {
    for (const range of ['TOP_50_PERCENT', 'TOP_20_PERCENT', 'TOP_5_PERCENT', 'TOP_1_PERCENT']) {
      assert.equal((await fetch(`${api.origin}/api/bg/heroes?mode=solo&mmr=${range}`)).status, 401, `${range} is closed to a guest`);
      assert.equal((await fetch(`${api.origin}/api/bg/heroes?mode=solo&mmr=${range}`, { headers: { 'x-test-access': 'subscriber' } })).status, 200);
    }
    assert.equal((await fetch(`${api.origin}/api/bg/heroes/1000/details`)).status, 401);
    assert.equal((await fetch(`${api.origin}/api/bg/heroes/compositions`)).status, 401);
    assert.equal(upstream.length, 4, 'only the four subscriber reads reached the service');
  } finally {
    await close(api.server);
  }
});

test('the hero routes print HearthstoneJSON\'s hero power texts: the source loses their numbers', async () => {
  const text = 'Текст силы 0: (Еще 4!)';
  const powers = new Map([[1001, { cardId: 'BG_SENT_HERO_0p', name: 'Сила 0', text, image: 'https://art.example.test/p.png' }]]);
  const app = express();
  app.use('/api', createBattlegroundProxyRouter({
    requireAccess: (_request, _response, next) => next(),
    proxyLegacy: () => undefined,
    proxyApp: async (_request, response, _path, enrich) => {
      const payload = buildHeroCatalog('TOP_50_PERCENT', 'solo');
      response.json(enrich ? await enrich(payload) : payload);
    },
    proxyExtraLibrary: () => undefined,
    enrichHeroPayload: payload => payload,
    loadHeroRankingCatalog: async mode => buildHeroCatalog('TOP_50_PERCENT', mode),
    heroPowers: async () => powers,
  }));
  const api = await listen(app);
  const powerText = (payload: unknown) => JSON.stringify(payload).includes(JSON.stringify(text));
  const ranking = await (await fetch(`${api.origin}/api/bg/heroes/public?mode=solo`)).json();
  assert.equal(ranking.heroes.find((hero: { dbfId: number }) => hero.dbfId === 1000).heroPowerText, text, 'the open ranking');
  assert.ok(powerText(await (await fetch(`${api.origin}/api/bg/heroes?mode=solo`)).json()), 'the subscriber ranking');
  assert.ok(powerText(await (await fetch(`${api.origin}/api/bg/heroes/1000/details`)).json()), 'the subscriber hero detail');
  await close(api.server);
});

// OL2b (#384): the open statistics of one hero on /api/bg/heroes/public/:dbfId and /heroes/<id>/.

const rankingOf = (mode: 'solo' | 'duos') => projectBattlegroundHeroRanking(buildHeroCatalog('TOP_50_PERCENT', mode), mode)!;

test('the hero statistics are the hero row of the base range in both modes, open figures only', () => {
  const stats = projectBattlegroundHeroStats(1000, { solo: rankingOf('solo'), duos: rankingOf('duos') })!;
  assert.deepEqual(Object.keys(stats).sort(), ['heroPowerName', 'mmr', 'modes', 'source', 'updatedAt']);
  assert.equal(stats.heroPowerName, 'Сила 0');
  assert.equal(stats.mmr, 'TOP_50_PERCENT');
  assert.deepEqual(Object.keys(stats.modes.solo!).sort(), ['avgPlacement', 'bestComposition', 'keyMinions', 'of', 'pickRate', 'rank', 'tier', 'top4Rate']);
  assert.deepEqual({ rank: stats.modes.solo!.rank, of: stats.modes.solo!.of, tier: stats.modes.solo!.tier }, { rank: 1, of: HERO_COUNT, tier: 'A' });
  assert.equal(stats.modes.duos!.top4Rate, null, 'duos has no top-4');
  assert.equal(projectBattlegroundHeroStats(1005, { solo: rankingOf('solo'), duos: rankingOf('duos') })!.modes.solo!.rank, HERO_COUNT);
  assert.deepEqual(leaks(JSON.stringify(stats)), [], 'no closed value in the statistics');
  assert.equal(projectBattlegroundHeroStats(2001, { solo: rankingOf('solo'), duos: rankingOf('duos') }), null, 'an unrated hero has no statistics');
  assert.equal(projectBattlegroundHeroStats(1000, { solo: null, duos: null }), null);
  assert.equal(projectBattlegroundHeroStats(1000, { solo: { ...rankingOf('solo'), warning: 'stale' } })!.warning, 'stale');
});

test('the indexing rule needs both modes, then counts the open facts', () => {
  const both = projectBattlegroundHeroStats(1000, { solo: rankingOf('solo'), duos: rankingOf('duos') })!;
  const facts = (stats: typeof both) => ({ ...stats.modes, heroPowerName: stats.heroPowerName });
  assert.equal(countHeroOwnFacts(facts(both)), 1 + 1 + 8 + 7);
  assert.equal(isIndexableBattlegroundHero(facts(both)), true);
  const bareSolo = { solo: { tier: 'A', avgPlacement: 4, top4Rate: 50, pickRate: 9, bestComposition: null, keyMinions: [], rank: 3 } };
  assert.equal(countHeroOwnFacts(bareSolo), 6);
  assert.equal(isIndexableBattlegroundHero(bareSolo), false);
  assert.equal(isIndexableBattlegroundHero({}), false);
  assert.equal(isIndexableBattlegroundHero({ solo: null, duos: null }), false);
  // Regression: a hero rated in ONE mode with every field filled (sample, build, three minions) has well over
  // ten facts and must still not be indexable: both modes are required before the threshold is read.
  const fullSolo = { solo: { tier: 'S', avgPlacement: 3.2, top4Rate: 70, pickRate: 11, games: 5000, bestComposition: 'Нежить', keyMinions: ['А', 'Б', 'В'], rank: 1 }, heroPowerName: 'Сила' };
  assert.ok(countHeroOwnFacts(fullSolo) >= 10, `${countHeroOwnFacts(fullSolo)} facts`);
  assert.equal(isIndexableBattlegroundHero(fullSolo), false, 'one mode is never enough');
  assert.equal(isIndexableBattlegroundHero({ duos: fullSolo.solo, heroPowerName: 'Сила' }), false);
  // Live shape (no build names, no sample): ten facts with the hero power, one of margin.
  const live = { ...both.modes, solo: { ...both.modes.solo!, bestComposition: null, keyMinions: [] }, duos: { ...both.modes.duos!, bestComposition: null, keyMinions: [] }, heroPowerName: 'Сила' };
  assert.equal(countHeroOwnFacts(live), 11);
  assert.equal(isIndexableBattlegroundHero(live), true);
  // Margin: the source stops giving one figure (pick rate in solo) and the page stays indexable; two are too many.
  assert.equal(isIndexableBattlegroundHero({ ...live, solo: { ...live.solo, top4Rate: null } }), true);
  assert.equal(isIndexableBattlegroundHero({ ...live, solo: { ...live.solo, top4Rate: null, pickRate: null } }), false);
  assert.equal(isIndexableBattlegroundHero({ ...live, heroPowerName: null, solo: { ...live.solo, top4Rate: null } }), false);
});

test('the hero page parser copies the whitelisted fields only', () => {
  const stats = projectBattlegroundHeroStats(1002, { solo: rankingOf('solo'), duos: rankingOf('duos') })!;
  const dirty = structuredClone(stats) as unknown as Record<string, any>;
  dirty.ranges = { TOP_1_PERCENT: { avgPlacement: 4.4321 } };
  for (const mode of ['solo', 'duos']) Object.assign(dirty.modes[mode], {
    placementDistribution: ['12.3456%'], adjustedAvgPlacement: 3.9876, compositions: [{ name: 'SENTINEL_PATCH_9' }], history: [{ avg: 4.6666 }],
  });
  assert.notDeepEqual(leaks(JSON.stringify(dirty)), [], 'mutation: the dirty answer does carry closed values, so the check below is not vacuous');
  const parsed = parsePublicBattlegroundHeroStats(dirty)!;
  assert.deepEqual(Object.keys(parsed).sort(), ['heroPowerName', 'modes', 'source', 'updatedAt']);
  assert.deepEqual(Object.keys(parsed.modes.solo!).sort(), ['avgPlacement', 'bestComposition', 'games', 'keyMinions', 'of', 'pickRate', 'rank', 'tier', 'top4Rate']);
  assert.deepEqual(leaks(JSON.stringify(parsed)), []);
  assert.equal(parsePublicBattlegroundHeroStats({ ...dirty, modes: { solo: { ...dirty.modes.solo, tier: 'Z' }, duos: { ...dirty.modes.duos, avgPlacement: 12 } } }), null);
  for (const bad of [null, [], 'x', {}, { modes: {} }]) assert.equal(parsePublicBattlegroundHeroStats(bad), null, JSON.stringify(bad));
  assert.match(heroStatsSummary('Герой 2', parsed)!, /^Герой 2 в рейтинге «Топ 50%», Соло: тир B, среднее место 3,95, топ-4 /);
  assert.equal(heroStatsSummary('Герой', null), null);
});

test('GET /bg/heroes/public/:dbfId carries the statistics, keeps the last copy and answers 503 on a cold start without a source', async () => {
  const state = { reads: [] as string[], down: false };
  const service = await startService(state);
  const heroes = new Map([[1000, 'Герой 0'], [2001, 'Без оценки']]);
  const build = () => {
    const router = express.Router();
    registerPublicBattlegroundHeroRoute(router, {
      loadHero: async id => {
        if (id === '777') throw new Error('catalog down');
        const name = heroes.get(Number(id));
        return name ? { dbfId: Number(id), cardId: null, name, image: null, heroPower: null } : null;
      },
      loadStats: createHeroStatsLoader({
        fetchImpl: ((url: string | URL, init?: RequestInit) => fetch(String(url).replace('http://127.0.0.1:3108', service.origin), init)) as typeof fetch,
        onError: () => undefined,
      }),
      imageUrl: () => 'https://hearthpulse.net/assets/og-preview.png', retryAfterSeconds: 45, onError: () => undefined,
    });
    const app = express();
    app.use(router);
    return listen(app);
  };
  const api = await build();
  try {
    const ok = await fetch(`${api.origin}/api/bg/heroes/public/1000`);
    assert.equal(ok.status, 200);
    const text = await ok.text();
    const body = JSON.parse(text);
    assert.equal(body.hero.name, 'Герой 0');
    assert.equal(body.stats.mmr, 'TOP_50_PERCENT');
    assert.equal(body.stats.heroPowerName, 'Сила 0');
    assert.equal(body.stats.modes.solo.tier, 'A');
    assert.deepEqual(leaks(text), [], 'no closed value in the hero answer');
    const unrated = await (await fetch(`${api.origin}/api/bg/heroes/public/2001`)).json();
    assert.equal(unrated.stats, null, 'an unrated hero answers without statistics');
    state.down = true;
    const warm = await fetch(`${api.origin}/api/bg/heroes/public/1000`);
    assert.equal(warm.status, 200, 'a source that fails after a good read keeps serving the copy');
    assert.equal((await warm.json()).stats.modes.duos.rank, 1);
    assert.equal((await fetch(`${api.origin}/api/bg/heroes/public/999`)).status, 404);
    const outage = await fetch(`${api.origin}/api/bg/heroes/public/777`);
    assert.equal(outage.status, 503);
    assert.equal(outage.headers.get('retry-after'), '45');
  } finally {
    await close(api.server);
  }
  // Cold start with the source down: never a 200 without figures (that would make an indexable page noindex).
  const cold = await build();
  try {
    const response = await fetch(`${cold.origin}/api/bg/heroes/public/1000`);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('retry-after'), '45');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    state.down = false;
    assert.equal((await fetch(`${cold.origin}/api/bg/heroes/public/1000`)).status, 200, 'it recovers with the source');
  } finally {
    await close(cold.server);
    await close(service.server);
  }
});

test('a source that kept its last full ranking for lack of figures (as right after a patch) marks the ranking collecting', () => {
  const withStatus = (status: Record<string, unknown>) => ({ ...buildHeroCatalog('TOP_50_PERCENT', 'solo'), status });
  const collecting = projectBattlegroundHeroRanking(withStatus({ cached_after_failure: true, serving_cached_dataset: true,
    last_refresh_error: 'source contract failed: avg_placement fill rate 6.78% below 70%; tier fill rate 6.78% below 70%' }), 'solo')!;
  assert.equal(collecting.collecting, true);
  assert.equal(parsePublicBattlegroundHeroesRanking(collecting, 'solo')?.collecting, true, 'the page keeps the mark');
  // A refresh that failed for another reason (the source did not answer) says nothing about the patch.
  const failed = projectBattlegroundHeroRanking(withStatus({ cached_after_failure: true, last_refresh_error: 'HTTP 503' }), 'solo')!;
  assert.equal('collecting' in failed, false);
  assert.equal('collecting' in projectBattlegroundHeroRanking(withStatus({ cached_after_failure: false,
    last_refresh_error: 'fill rate 6.78% below 70%' }), 'solo')!, false, 'a fresh ranking is not marked');
  assert.equal(parsePublicBattlegroundHeroesRanking(failed, 'solo')?.collecting, undefined);
});
