import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { createAdminArchetypeTranslationRouter } from '../server/adminArchetypeTranslationRoutes.js';
import { fetchKolodaArchetypeDictionary } from '../server/kolodaArchetypeTranslationsClient.js';

function createDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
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
  return db;
}

async function main() {
  // 1. Dictionary client handles 200 and ETag 304
  const seenHeaders: Array<Record<string, string>> = [];
  const fakeFetch: typeof fetch = async (_url, init) => {
    const hdrs = (init?.headers ?? {}) as Record<string, string>;
    seenHeaders.push(hdrs);
    if (hdrs['If-None-Match'] === '"at-r5-abc"') {
      return new Response(null, { status: 304, headers: { ETag: '"at-r5-abc"' } });
    }
    return new Response(JSON.stringify({
      success: true,
      revision: 5,
      updated_at: '2026-12-05T12:00:00Z',
      items: [
        { id: 10, blizzcore_id: 77, name_en: 'Dragon Warrior', name_ru: 'Воин на драконах', source: 'manual', created_at: '', updated_at: '' },
        { id: 11, blizzcore_id: '', name_en: 'Control Priest', name_ru: 'Контроль Жрец', source: 'blizzcore', created_at: '', updated_at: '' },
      ],
      layered_map: { 'dragon warrior': 'Воин на драконах', 'control priest': 'Контроль Жрец' },
      duplicates: [],
      stats: { total: 2, manual: 1, blizzcore: 1, last_synced_at: null },
    }), { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"at-r5-abc"' } });
  };

  const first = await fetchKolodaArchetypeDictionary({ origin: 'https://api.kolodahearthstone.com', fetchImpl: fakeFetch });
  assert.equal(first.notModified, false);
  if ('dictionary' in first) {
    assert.equal(first.dictionary.revision, 5);
    assert.equal(first.dictionary.items[0].blizzcoreId, 77);
    assert.equal(first.dictionary.items[1].blizzcoreId, null);
    assert.equal(first.dictionary.layeredMap['dragon warrior'], 'Воин на драконах');
  }
  const second = await fetchKolodaArchetypeDictionary({
    origin: 'https://api.kolodahearthstone.com',
    etag: '"at-r5-abc"',
    fetchImpl: fakeFetch,
  });
  assert.equal(second.notModified, true);
  assert.equal(seenHeaders[1]['If-None-Match'], '"at-r5-abc"');

  // 2. Admin router proxies list, coverage, create, patch, sync, actor headers, errors, and blizzcore_id rename mirror
  const db = createDb();
  // Seed an existing local SQLite row with blizzcore_id=77 under an OLD name_en to test rename collision mirroring!
  db.prepare(`
    INSERT INTO archetype_translations (
      blizzcore_id, name_en, name_en_key, name_ru, name_ru_key, source, created_at, updated_at, synced_at, updated_by
    ) VALUES (77, 'Old Blizzcore Warrior', 'old blizzcore warrior', 'Старый Воин', 'старый воин', 'blizzcore', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', NULL, 'seed')
  `).run();

  const requests: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  let invalidated = 0;
  let failList = false;
  const apiFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const hdrs = (init?.headers ?? {}) as Record<string, string>;
    requests.push({ url, method, headers: hdrs });
    if (url.endsWith('/translate/archetype/dictionary')) {
      if (failList) return new Response(JSON.stringify({ detail: 'down' }), { status: 503 });
      return new Response(JSON.stringify({
        success: true,
        revision: 6,
        items: [
          { id: 10, blizzcore_id: 77, name_en: 'Dragon Warrior', name_ru: 'Воин на драконах', source: 'manual', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z' },
          { id: 11, blizzcore_id: null, name_en: 'Control Priest', name_ru: 'Контроль Жрец', source: 'blizzcore', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z' },
        ],
        layered_map: { 'dragon warrior': 'Воин на драконах', 'control priest': 'Контроль Жрец' },
        duplicates: [],
        stats: { total: 2, manual: 1, blizzcore: 1, last_synced_at: null },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.endsWith('/translate/archetype/coverage')) {
      return new Response(JSON.stringify({
        items: [{ nameEn: 'New Shaman', ranks: ['Легенда'] }],
        partial: [],
        totalObserved: 10,
        translated: 9,
        exact: 9,
        missing: 1,
        coveragePercent: 90,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.endsWith('/translate/archetype/items') && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.name_en === 'Dup Mage') {
        return new Response(JSON.stringify({ detail: { code: 'CONFLICT', message: 'Уже существует' } }), { status: 409 });
      }
      if (body.name_en === 'Bad Mage') {
        return new Response(JSON.stringify({ detail: { code: 'VALIDATION', message: 'Невалидно' } }), { status: 422 });
      }
      return new Response(JSON.stringify({
        success: true,
        item: { id: 99, blizzcore_id: null, name_en: body.name_en, name_ru: body.name_ru, source: 'manual', created_at: '2026-12-05T00:00:00Z', updated_at: '2026-12-05T00:00:00Z' },
      }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.endsWith('/translate/archetype/items/404') && method === 'PATCH') {
      return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 });
    }
    if (url.endsWith('/translate/archetype/items/10') && method === 'PATCH') {
      const body = JSON.parse(String(init?.body || '{}'));
      return new Response(JSON.stringify({
        success: true,
        item: { id: 10, blizzcore_id: 77, name_en: body.name_en, name_ru: body.name_ru, source: 'manual', created_at: '2026-12-05T00:00:00Z', updated_at: '2026-12-05T01:00:00Z' },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ detail: 'not found' }), { status: 404 });
  };

  const app = express();
  app.use(express.json());
  app.use(createAdminArchetypeTranslationRouter({
    adminGuard: (_req, _res, next) => next(),
    adminAuth: () => ({ id: 'admin-1', name: 'Владелец Сайта' }),
    getDatabase: () => db,
    loadUpstream: async () => [],
    kolodaApi: { origin: 'https://api.kolodahearthstone.com', adminKey: 'khs_v1_test', fetchImpl: apiFetch },
    setPrivateNoStore: res => { res.setHeader('Cache-Control', 'private, no-store'); },
    invalidateTranslations: () => { invalidated += 1; },
  }));
  // Second mount with missing adminKey to verify fail-closed 503 (never silent SQLite split-brain!)
  app.use('/no-key', createAdminArchetypeTranslationRouter({
    adminGuard: (_req, _res, next) => next(),
    adminAuth: () => ({ id: 'admin-1', name: 'Владелец' }),
    getDatabase: () => db,
    loadUpstream: async () => [],
    kolodaApi: { origin: 'https://api.kolodahearthstone.com', adminKey: '', fetchImpl: apiFetch },
    setPrivateNoStore: res => { res.setHeader('Cache-Control', 'private, no-store'); },
    invalidateTranslations: () => {},
  }));

  const server = app.listen(0);
  const addr = server.address();
  assert(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const listRes = await fetch(`${base}/admin/archetype-translations?source=manual&q=dragon`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json() as any;
    assert.equal(listJson.total, 1);
    assert.equal(listJson.items[0].nameEn, 'Dragon Warrior');

    // Outage on admin list fails closed with 502 (never serves mismatched local SQLite IDs)
    failList = true;
    assert.equal((await fetch(`${base}/admin/archetype-translations`)).status, 502);
    failList = false;

    const covRes = await fetch(`${base}/admin/archetype-translations/untranslated`);
    assert.equal(covRes.status, 200);
    assert.equal((await covRes.json() as any).missing, 1);

    const createRes = await fetch(`${base}/admin/archetype-translations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nameEn: 'New Shaman', nameRu: 'Новый Шаман' }),
    });
    assert.equal(createRes.status, 201);
    assert.equal((await createRes.json() as any).translation.id, 99);
    const createReq = requests.find(r => r.url.endsWith('/translate/archetype/items') && r.method === 'POST')!;
    assert.equal(createReq.headers.Authorization, 'Bearer khs_v1_test');
    assert.equal(createReq.headers['X-Actor-Id'], 'admin-1');
    assert.equal(decodeURIComponent(createReq.headers['X-Actor-Name']), 'Владелец Сайта');

    // Error status mapping: 409 -> 409, 422 -> 400, 404 -> 404
    assert.equal((await fetch(`${base}/admin/archetype-translations`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nameEn: 'Dup Mage', nameRu: 'Дубль' }),
    })).status, 409);
    assert.equal((await fetch(`${base}/admin/archetype-translations`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nameEn: 'Bad Mage', nameRu: 'Плохой' }),
    })).status, 400);
    assert.equal((await fetch(`${base}/admin/archetype-translations/404`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nameEn: 'Any Mage', nameRu: 'Любой' }),
    })).status, 404);

    // PATCH renaming a blizzcore_id=77 row updates SQLite mirror cleanly without UNIQUE(blizzcore_id) failure
    const patchRes = await fetch(`${base}/admin/archetype-translations/10`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nameEn: 'Renamed Dragon Warrior', nameRu: 'Обновлённый Воин' }),
    });
    assert.equal(patchRes.status, 200);
    const mirroredRenamed = db.prepare('SELECT name_en, name_ru FROM archetype_translations WHERE blizzcore_id = 77').get() as any;
    assert.equal(mirroredRenamed.name_en, 'Renamed Dragon Warrior');
    assert.equal(mirroredRenamed.name_ru, 'Обновлённый Воин');

    // Sync replaces authoritative SQLite mirror cleanly even when blizzcore_id=77 changed name_en
    const syncRes = await fetch(`${base}/admin/archetype-translations/sync`, { method: 'POST' });
    assert.equal(syncRes.status, 200);
    assert.equal((await syncRes.json() as any).rows, 2);
    const mirroredAll = db.prepare('SELECT name_en FROM archetype_translations ORDER BY name_en').all() as Array<{ name_en: string }>;
    assert.deepEqual(mirroredAll.map(r => r.name_en), ['Control Priest', 'Dragon Warrior']);

    // Missing adminKey fails closed with 503 on POST/PATCH/coverage (never writes to SQLite!)
    assert.equal((await fetch(`${base}/no-key/admin/archetype-translations`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nameEn: 'Ghost Mage', nameRu: 'Призрак' }),
    })).status, 503);
    assert.equal((await fetch(`${base}/no-key/admin/archetype-translations/10`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nameEn: 'Ghost Mage', nameRu: 'Призрак' }),
    })).status, 503);
    assert.equal((await fetch(`${base}/no-key/admin/archetype-translations/untranslated`)).status, 503);

    assert.equal(invalidated, 3);
  } finally {
    server.close();
    db.close();
  }
  console.log('koloda-archetype-translations-client tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
