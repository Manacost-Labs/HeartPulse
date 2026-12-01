import express from 'express';
import { once } from 'node:events';
import { createConstructedCardRouter } from '../server/constructedCardRoutes.js';
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { setImmediate as flush } from 'node:timers/promises';
import { createConstructedCardCatalogReaders, createConstructedCardReader } from '../server/modules/constructedCards/public.js';

type CatalogPorts = Parameters<typeof createConstructedCardCatalogReaders>[0];
function snapshot(version: string, cardId = 'CARD_1') {
  return {
    document: { cards: [{ card_id: cardId, dbf: 10, name: { ru: 'Карта' }, class: 'MAGE', card_set: 'CORE',
      card_type: { slug: 'MINION' }, rarity: 'COMMON', collectible: true, mana_cost: 1, mechanics: [] }],
    datasetVersion: version, verifiedAt: '2026-10-19', publishedAt: '2026-10-18' },
    cacheSource: 'fresh' as const, dataStatus: 'fresh' as const, warning: null,
  };
}
function catalogHarness(ttlMs = 1_000) {
  const state = { time: 0, generation: 0, reads: 0, stats: 0, history: 0 };
  const cache: CatalogPorts['cache'] = new Map(), jobs: CatalogPorts['jobs'] = new Map();
  let source: CatalogPorts['catalog'] = async () => snapshot('one');
  const readers = createConstructedCardCatalogReaders({
    catalog: format => { state.reads++; return source(format); }, patch: async () => '36.6.3',
    statistics: async () => { state.stats++; return { view: { cards: [] } }; },
    period: id => ({ id, label: id, patch: '36.6.3', timeRange: null }),
    rank: id => ({ id, label: id, rankRange: id }), record: () => { state.history++; },
    cache, jobs, generation: () => state.generation, now: () => state.time,
    ttlMs, origin: 'https://source.example.test',
  });
  return { state, cache, jobs, readers, setSource(value: CatalogPorts['catalog']) { source = value; } };
}
function pendingCatalog() {
  let resolve!: (value: ReturnType<typeof snapshot>) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<ReturnType<typeof snapshot>>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

test('a collection on the last good copy is rebuilt within 30 s; a stale but loaded catalog keeps its window (#396)', async () => {
  const fallback = catalogHarness(300_000);
  fallback.setSource(async () => ({ ...snapshot('lkg'), cacheSource: 'LKG', dataStatus: 'stale', fallback: true }));
  await fallback.readers.loadCards('standard');
  fallback.state.time = 31_000;
  await fallback.readers.loadCards('standard');
  assert.equal(fallback.state.stats, 2, 'the copy after a failed refresh: rebuilt after 30 s');
  const degraded = catalogHarness(300_000);
  degraded.setSource(async () => ({ ...snapshot('degraded'), cacheSource: 'LKG', dataStatus: 'stale' }));
  await degraded.readers.loadCards('standard');
  degraded.state.time = 31_000;
  await degraded.readers.loadCards('standard');
  assert.equal(degraded.state.stats, 1, 'a loaded catalog stored without a backup: no rebuild every 30 s');
});

test('a stale copy shows the stale-library notice only when the source has not confirmed it for an hour', async () => {
  const verified = Date.parse('2026-10-19');
  for (const [loadedAfter, notice] of [[0, false], [56 * 60_000, true]] as const) {
    const h = catalogHarness(300_000);
    h.state.time = verified + loadedAfter;
    await h.readers.loadPublicCards('standard');
    // The warm result expired: the request that starts the refresh, and those during it, get the warm copy.
    const blocked = pendingCatalog(); h.setSource(() => blocked.promise); h.state.time += 300_001;
    const served = await h.readers.loadPublicCards('standard');
    assert.equal(served.dataStatus, 'stale'); assert.equal(served.cacheSource, 'LKG');
    const age = Math.round((h.state.time - verified) / 60_000);
    assert.equal(/последняя сохранённая версия/.test(served.warning ?? ''), notice, `verified ${age} min ago`);
    blocked.resolve(snapshot('two')); await flush();
  }
  const failed = catalogHarness();
  failed.state.time = verified + 5 * 60_000;
  failed.setSource(async () => ({ ...snapshot('lkg'), cacheSource: 'LKG', dataStatus: 'stale', fallback: true }));
  assert.equal((await failed.readers.loadPublicCards('standard')).warning, null, 'a fallback verified 5 min ago is the current library');
  failed.state.time = verified + 2 * 60 * 60_000;
  failed.cache.clear();
  assert.match((await failed.readers.loadPublicCards('standard')).warning ?? '', /последняя сохранённая версия/);
});

test('warm public identities remain readable while one expired catalog refresh is blocked', async () => {
  const h = catalogHarness();
  const original = await h.readers.loadPublicCards('wild');
  const blocked = pendingCatalog(); h.setSource(() => blocked.promise); h.state.time = 1_000;
  let returned = false;
  const pending = Promise.all(Array.from({ length: 10 }, () => h.readers.loadPublicCards('wild')));
  void pending.then(() => { returned = true; });
  await flush();
  assert.equal(returned, true, 'verified public identities must not wait for upstream revalidation');
  const values = await pending;
  assert.equal(h.state.reads, 2, 'one refresh serves every concurrent reader');
  for (const value of values) {
    assert.equal(value.cards, original.cards);
    assert.equal(value.dataStatus, 'stale'); assert.equal(value.cacheSource, 'LKG');
    assert.equal(value.updatedAt, original.updatedAt); assert.equal(value.datasetVersion, 'one');
  }
  const identity = createConstructedCardReader({ loadCards: h.readers.loadPublicCards,
    loadCardDetail: async () => null, includeDetail: false });
  assert.equal((await identity('wild', 'CARD_1'))?.card_id, 'CARD_1');
  await assert.rejects(identity('wild', 'UNKNOWN_CARD'), /Stale catalog cannot confirm absence/);
  blocked.resolve(snapshot('two', 'CARD_2')); await flush();
  assert.equal((await h.readers.loadPublicCards('wild')).datasetVersion, 'two');
  assert.equal(await identity('wild', 'CARD_1'), null, 'a refreshed removal replaces the old identity');
  assert.equal((await identity('wild', 'CARD_2'))?.card_id, 'CARD_2');
  assert.equal(h.state.stats, 0); assert.equal(h.state.history, 0);
});

test('public refresh failure has a cooldown and cannot extend the stale deadline', async () => {
  const h = catalogHarness(); await h.readers.loadPublicCards('standard');
  h.state.time = 1_000; h.setSource(async () => { throw new Error('source unavailable'); });
  assert.equal((await h.readers.loadPublicCards('standard')).dataStatus, 'stale'); await flush();
  for (let index = 0; index < 10; index++) await h.readers.loadPublicCards('standard');
  assert.equal(h.state.reads, 2, 'failed upstream refreshes do not restart for every page');
  h.state.time = 4_001;
  await assert.rejects(h.readers.loadPublicCards('standard'), /source unavailable/);
  assert.equal(h.state.reads, 2, 'cooldown fails fast once the bounded snapshot expires');
  h.state.time = 31_001; h.setSource(async () => snapshot('recovered'));
  assert.equal((await h.readers.loadPublicCards('standard')).datasetVersion, 'recovered');
  assert.equal(h.state.reads, 3);
});

test('expired full statistics still wait while anonymous identity reuses its snapshot', async () => {
  const h = catalogHarness();
  await h.readers.loadPublicCards('standard'); await h.readers.loadCards('standard');
  h.state.time = 1_000; const blocked = pendingCatalog(); h.setSource(() => blocked.promise);
  let fullReturned = false;
  const full = h.readers.loadCards('standard').then(value => { fullReturned = true; return value; });
  const anonymous = await h.readers.loadPublicCards('standard'); await flush();
  assert.equal(anonymous.dataStatus, 'stale'); assert.equal(fullReturned, false);
  assert.equal(h.state.stats, 1, 'a pending catalog refresh starts no extra statistics read');
  blocked.resolve(snapshot('new')); const value = await full;
  assert.equal(value.datasetVersion, 'new'); assert.equal(h.state.stats, 2);
  assert.equal(anonymous.cards[0].stats, null, 'the public snapshot contains no paid statistics');
});

test('late public refresh completion cannot replace a new generation or install its cooldown', async () => {
  for (const fail of [false, true]) {
    const h = catalogHarness(); await h.readers.loadPublicCards('standard');
    const old = pendingCatalog(); h.state.time = 1_000; h.setSource(() => old.promise);
    await h.readers.loadPublicCards('standard');
    h.state.generation++; h.cache.clear(); h.jobs.clear(); h.setSource(async () => snapshot('new'));
    assert.equal((await h.readers.loadPublicCards('standard')).datasetVersion, 'new');
    if (fail) old.reject(new Error('old generation failed')); else old.resolve(snapshot('old'));
    await flush();
    assert.equal((await h.readers.loadPublicCards('standard')).datasetVersion, 'new');
    h.state.time = 2_000; h.setSource(async () => snapshot('next'));
    await h.readers.loadPublicCards('standard'); await flush();
    assert.equal((await h.readers.loadPublicCards('standard')).datasetVersion, 'next');
  }
});

test('public card catalogs do not start or wait for statistics; paid readers retain isolated statistics and history', async () => {
  let time = 0, generation = 0, statsReads = 0, historyWrites = 0;
  let finish!: (value: Record<string, unknown>) => void;
  let source = new Promise<Record<string, unknown>>(resolve => { finish = resolve; });
  const cache = new Map(), jobs = new Map();
  const readers = createConstructedCardCatalogReaders({
    catalog: async () => ({ document: { cards: [{ card_id: 'CARD_1', dbf: 10, name: { ru: 'Карта' } }], datasetVersion: 'test', verifiedAt: '2026-10-19', publishedAt: '2026-10-18' }, cacheSource: 'fresh', dataStatus: 'fresh', warning: null }),
    patch: async () => '36.6.3',
    statistics: async () => { statsReads++; return source; },
    period: (id, payload) => ({ id, label: id, patch: String(payload.patch), timeRange: null }),
    rank: id => ({ id, label: id, rankRange: id }),
    record: () => { historyWrites++; }, now: () => time, generation: () => generation,
    cache, jobs, ttlMs: 100, origin: 'https://source.example.test',
  });
  const full = readers.loadCards('standard');
  const publicRows = await readers.loadPublicCards('standard');
  assert.equal(statsReads, 1, 'only the full reader starts statistics');
  assert.equal(publicRows.cards[0].stats, null);
  assert.equal(publicRows.updatedAt, '2026-10-18');
  assert.equal(publicRows.period?.patch, '36.6.3');
  assert.equal(historyWrites, 0);
  finish({ fetched_at: '2026-10-19', view: { cards: [{ id: 'CARD_1', dbfId: 10, times_played: 1000, deck_winrate: 53, deck_popularity: 12.5 }] } });
  const paid = await full;
  assert.equal((paid.cards[0].stats as Record<string, unknown>)?.timesPlayed, 1000);
  assert.equal(historyWrites, 1);
  assert.equal(await readers.loadCards('standard'), paid);
  assert.equal(await readers.loadPublicCards('standard'), publicRows);
  assert.equal(statsReads, 1);
  time = 100; source = Promise.reject(new Error('statistics unavailable')); void source.catch(() => {});
  const unavailable = await readers.loadCards('standard');
  assert.match(unavailable.warning ?? '', /Статистика карт временно недоступна/);
  assert.doesNotMatch((await readers.loadPublicCards('standard')).warning ?? '', /Статистика карт временно недоступна/,
    'public identity does not inherit a statistics outage');
  generation++; cache.clear(); jobs.clear();
  await readers.loadPublicCards('wild'); await flush();
  assert.equal(statsReads, 2, 'another public format still starts no statistics');
});

test('HTTP catalog chooses public identity for guests and full statistics for entitled viewers', async () => {
  const row = { card_id: 'CARD_1', dbf: 10, name: { ru: 'Карта' }, class: 'MAGE', card_set: 'CORE',
    card_type: { slug: 'MINION' }, rarity: 'COMMON', collectible: true, mana_cost: 1, mechanics: [] };
  const common = { cards: [row], updatedAt: null, sourceUrl: '', cacheSource: 'fresh' as const,
    dataStatus: 'fresh' as const, partial: false as const, datasetVersion: 'test', catalogVerifiedAt: '', catalogPublishedAt: '' };
  let publicReads = 0, paidReads = 0;
  const app = express();
  app.use('/api', createConstructedCardRouter({
    loadPublicCards: async () => { publicReads++; return common; },
    loadCards: async () => { paidReads++; return { ...common, cards: [{ ...row, stats: { timesPlayed: 1000 } }] }; },
    loadCardDetail: async () => null, loadCardHistory: async () => [],
    getCatalogHealth: () => { throw new Error('unused'); },
    adminGuard: (_request, response) => { response.sendStatus(403); },
    canAccessStats: request => request.headers['x-fixture-access'] === 'allowed',
    setPrivateNoStore: response => { response.set('Cache-Control', 'no-store'); },
  }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/api/constructed-cards?format=standard`;
  try {
    const guest = await fetch(url); const guestBody = await guest.json() as any;
    assert.equal(guest.status, 200); assert.equal(guestBody.statsAccess, false);
    assert.deepEqual([publicReads, paidReads], [1, 0]);
    const paid = await fetch(url, { headers: { 'X-Fixture-Access': 'allowed' } });
    const paidBody = await paid.json() as any;
    assert.equal(paid.status, 200); assert.equal(paidBody.statsAccess, true);
    assert.equal(paidBody.cards[0].stats.timesPlayed, 1000);
    assert.deepEqual([publicReads, paidReads], [1, 1]);
    assert.equal(guest.headers.get('cache-control'), 'no-store');
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

// The stored catalog parsed from disk is ~90 MB of heap for Wild (#630 review):
// it must not outlive a catalog in memory or 30 s without use.
setFlagsFromString('--expose-gc');
const collectGarbage = runInNewContext('gc') as () => void;
async function collected(target: WeakRef<object>) {
  await flush();
  collectGarbage();
  return target.deref() === undefined;
}
function storedCatalogReaders() {
  const h = catalogHarness();
  let stored: WeakRef<object> | null = null;
  const readers = createConstructedCardCatalogReaders({
    catalog: async () => snapshot('fresh'), patch: async () => null, statistics: async () => ({ view: { cards: [] } }),
    period: id => ({ id, label: id, patch: null, timeRange: null }), rank: id => ({ id, label: id, rankRange: id }),
    record: () => {}, cache: new Map(), jobs: new Map(), generation: () => 0, now: () => h.state.time,
    ttlMs: 1_000, origin: 'https://source.example.test',
    lastKnown: () => { const copy = snapshot('stored'); stored = new WeakRef(copy.document); return copy; },
  });
  return { readers, stored: () => stored! };
}

test('the stored catalog copy is released once a catalog for the format is in memory', async () => {
  const { readers, stored } = storedCatalogReaders();
  assert.equal(readers.peekPublicCards('standard')?.datasetVersion, 'stored');
  assert.equal((await readers.loadPublicCards('standard')).datasetVersion, 'fresh');
  assert.equal(await collected(stored()), true);
});

test('the stored catalog copy is released 30 s after it was read', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { readers, stored } = storedCatalogReaders();
    assert.equal(readers.peekPublicCards('wild')?.datasetVersion, 'stored');
    mock.timers.tick(29_000);
    assert.equal(await collected(stored()), false, 'kept while it may still be reused');
    mock.timers.tick(1_000);
    assert.equal(await collected(stored()), true);
  } finally {
    mock.timers.reset();
  }
});
