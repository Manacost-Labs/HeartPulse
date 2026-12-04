import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { createBattlegroundHeroTrendRouter, createBattlegroundHeroTrendStore } from '../server/battlegroundHeroTrends.js';
import type { PublicBattlegroundHeroRanking } from '../server/battlegroundHeroRankingProjection.js';

const DAY = 86_400_000;
const start = Date.parse('2026-12-01T12:00:00Z');
const ranking = (places: Record<number, number>, extra: Partial<PublicBattlegroundHeroRanking> = {}): PublicBattlegroundHeroRanking => ({
  mode: 'solo', mmr: 'TOP_50_PERCENT', updatedAt: '2026-12-01T09:00:00Z', source: 'HSReplay',
  heroes: Object.entries(places).map(([dbfId, avgPlacement]) => ({
    dbfId: Number(dbfId), cardId: null, name: `Герой ${dbfId}`, image: null, tier: 'A', avgPlacement,
    top4Rate: null, pickRate: null, heroPowerName: null, heroPowerText: null, heroPowerImage: null, bestComposition: null, keyMinions: [],
  })),
  ...extra,
});

const directory = mkdtempSync(join(tmpdir(), 'bg-hero-trends-'));
try {
  const file = join(directory, 'trends.json');
  let now = start;
  const store = createBattlegroundHeroTrendStore({ file, now: () => now });
  assert.equal(await store.trends('solo'), null, 'no ranking read yet');

  // Day 0: the first snapshot; the same day's later reads take none.
  await store.record('solo', ranking({ 1: 4.0, 2: 3.5, 3: 4.2, 4: 3.9 }));
  await store.record('solo', ranking({ 1: 9, 2: 9, 3: 9, 4: 9 }));
  await store.flush();
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).modes.solo, [{ day: '2026-12-01', places: { 1: 4.0, 2: 3.5, 3: 4.2, 4: 3.9 } }]);
  // A history younger than three days says nothing yet.
  now = start + DAY;
  await store.record('solo', ranking({ 1: 3.9, 2: 3.5, 3: 4.2, 4: 3.9 }));
  assert.deepEqual(await store.trends('solo'), { mode: 'solo', since: null, updatedAt: '2026-12-01T09:00:00Z', rising: [], falling: [] });

  // A week on: the change against the snapshot a week old, the biggest first, noise under 0.02 left out.
  for (let day = 2; day <= 8; day += 1) {
    now = start + day * DAY;
    await store.record('solo', ranking({ 1: 3.6, 2: 3.9, 3: 4.21, 4: 3.7, 5: 3.0 }));
  }
  const trends = await store.trends('solo');
  // On December 9 the base is the snapshot of December 2, a week before.
  assert.equal(trends?.since, '2026-12-02');
  assert.deepEqual(trends?.rising.map(move => [move.dbfId, move.change]), [[1, 0.3], [4, 0.2]]);
  assert.deepEqual(trends?.falling.map(move => [move.dbfId, move.change]), [[2, -0.4]]);

  // The previous patch's figures while the source collects make no snapshot; a stale copy neither.
  now = start + 9 * DAY;
  await store.record('solo', ranking({ 1: 9 }, { collecting: true }));
  await store.record('solo', ranking({ 1: 9 }, { warning: 'stale' }));
  await store.flush();
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).modes.solo.some((snapshot: { day: string }) => snapshot.day === '2026-12-10'), false);

  // The history survives a restart; snapshots older than 21 days are dropped.
  now = start + 30 * DAY;
  const restarted = createBattlegroundHeroTrendStore({ file, now: () => now });
  await restarted.record('solo', ranking({ 1: 3.5 }));
  await restarted.flush();
  const days = JSON.parse(readFileSync(file, 'utf8')).modes.solo.map((snapshot: { day: string }) => snapshot.day);
  assert.ok(days.every((day: string) => day >= '2026-12-10'), days.join());

  // The route is for subscribers only, and answers 503 before the open ranking was read once.
  const guarded = express();
  const denied: express.RequestHandler = (_request, response) => { response.status(403).json({ error: 'locked' }); };
  guarded.use('/api', createBattlegroundHeroTrendRouter({ store: createBattlegroundHeroTrendStore({ file: null }), requireAccess: denied }));
  const open = express();
  const allowed: express.RequestHandler = (_request, _response, next) => next();
  const fresh = createBattlegroundHeroTrendStore({ file: null });
  open.use('/api', createBattlegroundHeroTrendRouter({ store: fresh, requireAccess: allowed }));
  const servers = [guarded.listen(0, '127.0.0.1'), open.listen(0, '127.0.0.1')];
  await Promise.all(servers.map(server => new Promise(resolve => server.once('listening', resolve))));
  const url = (index: number, query = '') => {
    const address = servers[index].address();
    assert.ok(address && typeof address === 'object');
    return `http://127.0.0.1:${address.port}/api/bg/heroes/trends${query}`;
  };
  try {
    assert.equal((await fetch(url(0))).status, 403);
    assert.equal((await fetch(url(1, '?mode=arena'))).status, 400);
    const cold = await fetch(url(1));
    assert.equal(cold.status, 503);
    assert.equal(cold.headers.get('cache-control'), 'private, no-store');
    await fresh.record('duos', ranking({ 1: 2.5 }, { mode: 'duos' }));
    const ready = await fetch(url(1, '?mode=duos'));
    assert.equal(ready.status, 200);
    assert.deepEqual((await ready.json()).rising, []);
  } finally {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
console.log('battleground hero trends tests passed');
