import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import express from 'express';
import { archetypeFallbackTranslations, archetypeLabel } from '../server/modules/constructedArchetypes/public.ts';
import { createMetaReportRouter, type MetaReportSnapshot } from '../server/modules/metaReport/public.ts';
import { relabelMetaReportArchetypes } from '../server/metaReportSnapshotSources.ts';
import { PAID_SENTINELS, recordMetaReportWeeks } from './helpers/metaReportFixture.ts';

/*
 * GET /api/meta-reports and /api/meta-reports/:date (docs/specs/meta-report-snapshots.md, «HTTP»)
 * over snapshots the real job recorded into a real SQLite file.
 */

async function serve(t: test.TestContext, snapshots: Parameters<typeof createMetaReportRouter>[0]) {
  const app = express();
  app.use('/api', createMetaReportRouter(snapshots));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test('the archive lists the recorded Mondays newest first and answers each snapshot as stored', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'meta-report-api-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const snapshots = await recordMetaReportWeeks(directory);
  t.after(() => snapshots.close());
  const origin = await serve(t, snapshots);

  const list = await fetch(`${origin}/api/meta-reports`);
  assert.equal(list.status, 200);
  assert.equal(list.headers.get('cache-control'), 'public, max-age=300');
  assert.deepEqual(await list.json(), { dates: ['2026-12-07', '2026-11-30', '2026-11-23'] });

  const report = await fetch(`${origin}/api/meta-reports/2026-11-30`);
  assert.equal(report.status, 200);
  assert.equal(report.headers.get('cache-control'), 'public, max-age=3600');
  const text = await report.text();
  const body = JSON.parse(text);
  assert.equal(body.date, '2026-11-30');
  assert.equal(body.recordedAt, '2026-11-30T06:40:00.000Z');
  assert.equal(body.sections.standard.data.period, 'patch_37.0.2');
  assert.deepEqual(body.sections.standard.data.items[0], {
    slug: 'zoo-warlock', archetype: 'Zoo Warlock', name: 'Зоо Чернокнижник', classKey: 'warlock', winrate: 56.9, popularity: 10.4, games: 26000,
  });
  assert.deepEqual(PAID_SENTINELS.filter(value => text.includes(value)), []);
});

test('an unknown, malformed or impossible date is a 404 that is not cached', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'meta-report-api-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const snapshots = await recordMetaReportWeeks(directory);
  t.after(() => snapshots.close());
  const origin = await serve(t, snapshots);

  for (const date of ['2026-11-24', '2026-02-30', 'latest', '2026-11-23x']) {
    const response = await fetch(`${origin}/api/meta-reports/${date}`);
    assert.equal(response.status, 404, date);
    assert.equal(response.headers.get('cache-control'), 'no-store', date);
    assert.deepEqual(await response.json(), { error: 'Meta report not found' }, date);
  }
});

test('an empty archive lists no dates; an unreadable store is a 503, not an empty archive', async t => {
  const empty = await serve(t, { list: () => [], get: () => null });
  assert.deepEqual(await (await fetch(`${empty}/api/meta-reports`)).json(), { dates: [] });

  const errors: unknown[] = [];
  const broken = await serve(t, {
    list: () => { throw new Error('disk gone'); },
    get: () => { throw new Error('disk gone'); },
    onError: error => errors.push(error),
  });
  for (const path of ['/api/meta-reports', '/api/meta-reports/2026-11-23']) {
    const response = await fetch(`${broken}${path}`);
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get('cache-control'), 'no-store', path);
  }
  assert.equal(errors.length, 2);
});

test('a report names its archetypes as the site does today, distinct within each list; figures stay as stored', async t => {
  const section = <T>(data: T) => ({ status: 'fresh' as const, source: 'hsguru', updatedAt: null, fetchedAt: '2026-11-30T06:40:00.000Z', data });
  const cells = [{ opponent: 'Zee Shaman', winrate: 48.8, games: 90 }, { opponent: 'Mug Shaman', winrate: 50, games: 40 }];
  // Recorded on 2026-11-30, when Mug Shaman and Zee Shaman were both «Граб'Зи Шаман».
  const stored: MetaReportSnapshot = {
    schemaVersion: 1, date: '2026-11-30', recordedAt: '2026-11-30T06:40:00.000Z',
    sections: {
      standard: section({ format: 'standard', rank: 'diamond_to_legend', period: 'patch_37.0.2', currentPatchPeriod: null,
        minGames: 100, totalGames: null, items: [
          { slug: 'zee-shaman', archetype: 'Zee Shaman', name: "Граб'Зи Шаман (Zee Shaman)", classKey: 'shaman', winrate: 57.7, popularity: 2.9, games: 154647 },
          { slug: 'mug-shaman', archetype: 'Mug Shaman', name: "Граб'Зи Шаман", classKey: 'shaman', winrate: 55.4, popularity: 5.2, games: 277391 },
        ] }),
      matchups: section({ format: 'standard', rank: 'all', period: null, minGames: 25, totalGames: null,
        columns: ['Zee Shaman', 'Mug Shaman'].map(name => ({ name, label: "Граб'Зи Шаман", classKey: 'shaman', popularity: null, games: null })),
        rows: [
          { archetype: 'Zee Shaman', archetypeLabel: "Граб'Зи Шаман", classKey: 'shaman', winrate: 59.5, games: 1000, cells },
          { archetype: 'Mug Shaman', archetypeLabel: "Граб'Зи Шаман", classKey: 'shaman', winrate: 51.2, games: 900, cells },
        ] }),
      arena: { status: 'missing', source: null, updatedAt: null, fetchedAt: '2026-11-30T06:40:00.000Z', data: null },
      battlegrounds: { status: 'missing', source: null, updatedAt: null, fetchedAt: '2026-11-30T06:40:00.000Z', data: null },
      patch: { status: 'missing', source: null, updatedAt: null, fetchedAt: '2026-11-30T06:40:00.000Z', data: null },
    },
  };
  const translations = archetypeFallbackTranslations();
  const shown = relabelMetaReportArchetypes(stored, name => archetypeLabel(name, translations));
  assert.deepEqual(shown.sections.standard.data?.items.map(item => item.name), ["Граб'Зи Шаман", "Граб'Зи Шаман без существ"]);
  assert.deepEqual(shown.sections.matchups.data?.columns.map(column => column.label), ["Граб'Зи Шаман", "Граб'Зи Шаман без существ"]);
  assert.deepEqual(shown.sections.matchups.data?.rows.map(row => [row.archetypeLabel, row.winrate, row.cells]),
    [["Граб'Зи Шаман", 59.5, cells], ["Граб'Зи Шаман без существ", 51.2, cells]]);
  // Names a translation still gives two archetypes alike get the English name in brackets.
  const alike = relabelMetaReportArchetypes(stored, () => "Граб'Зи Шаман");
  assert.deepEqual(alike.sections.matchups.data?.rows.map(row => row.archetypeLabel), ["Граб'Зи Шаман (Zee Shaman)", "Граб'Зи Шаман"]);
  assert.equal(stored.sections.standard.data?.items[1].name, "Граб'Зи Шаман", 'the stored snapshot is not changed');

  const errors: unknown[] = [];
  const relabelled = await serve(t, {
    list: () => ['2026-11-30'], get: () => stored, onError: error => errors.push(error),
    present: async snapshot => relabelMetaReportArchetypes(snapshot, name => archetypeLabel(name, translations)),
  });
  const body = await (await fetch(`${relabelled}/api/meta-reports/2026-11-30`)).json();
  assert.equal(body.sections.matchups.data.rows[1].archetypeLabel, "Граб'Зи Шаман без существ");
  const failing = await serve(t, {
    list: () => ['2026-11-30'], get: () => stored, onError: error => errors.push(error),
    present: async () => { throw new Error('translations unavailable'); },
  });
  const asStored = await fetch(`${failing}/api/meta-reports/2026-11-30`);
  assert.equal(asStored.status, 200, 'a failed relabel answers the snapshot as stored');
  assert.equal((await asStored.json()).sections.matchups.data.rows[1].archetypeLabel, "Граб'Зи Шаман");
  assert.equal(errors.length, 1);
});
