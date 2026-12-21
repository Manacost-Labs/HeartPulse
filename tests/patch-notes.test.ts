import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parsePatchArticle, splitStatedCard, statedChanges } from '../server/modules/patchNotes/parser.js';
import {
  buildPatchNotesSnapshot, createCardNameResolver, createPatchCardResolver, createPatchNotesService, dropForeignArticleBuilds,
} from '../server/modules/patchNotes/service.js';
import { encode } from '@manacost-labs/deckstrings';
import { buildsDbfIds } from '../server/deckCardData.js';
import { buildPatchMetaIndex } from '../server/modules/patchNotes/metaImpact.js';
import { PatchArchetypeSnapshotStore, patchDay, previousDay, snapshotFromCatalog } from '../server/modules/patchNotes/archetypeSnapshots.js';
import { createArtworkLookup, createDbfLookup, withHistory } from '../server/modules/patchNotes/enrichment.js';
import {
  createBattlegroundCatalogLoader, createBattlegroundNameResolver, loadBattlegroundCatalog, type BattlegroundCatalogCard,
} from '../server/modules/patchNotes/battlegroundCatalog.js';
import { pickVersionPair } from '../server/modules/patchNotes/cardVersions.js';
import { createPatchNotesRouter } from '../server/modules/patchNotes/routes.js';
import { shortPatchVersion } from '../server/modules/patchNotes/contract.js';

// Shapes copied from the stored hs-manacost.ru articles of 36.6.3 and 36.4.2.
const article = [
  'Обновление Hearthstone 36.6.3 , выход которого состоялся 1 октября.',
  'Изменения Hearthstone ',
  'Комментарий разработчиков: Мы думаем, что мету можно назвать здоровой.',
  'Змей ветреных вершин ',
  'Комментарий разработчиков: Родня срабатывала слишком рано.',
  'До изменения: Боевой клич: наносит 5 ед. урона. Родня: стоит на (3) меньше. ',
  'После : Боевой клич: наносит 5 ед. урона. Родня: стоит на (2) меньше . ',
  'Сейсмопод ',
  'До изменения: [Стоимость 9] 9 атаки, 9 здоровья ',
  'После : [Стоимость 8] 8 атаки, 8 здоровья ',
  'Новая карта ',
  'После: Призывает древня 2/2. ',
  'Изменения Полей сражений ',
  'Броня следующих героев была уменьшена : ',
  'Герой Обычная игра Дуэты Рено Джексон 16 → 12 14 → 10 Инге Стальной Гимн 17 → 10 15 → 8 ',
  'Алчная гиена ',
  'До изменения: [5-й уровень] 5 атаки, 6 здоровья ',
  'После : [4-й уровень] 4 атаки , 6 здоровья ',
  'ИЗМЕНЕНИЯ СТОИМОСТИ МАЛЫХ АКСЕССУАРОВ ',
  'Стоимость следующих малых аксессуаров была увеличена : ',
  'Нажмите, чтобы открыть ',
  'Hammer of Twilight: 1 → 2 ',
  'ИЗМЕНЕНИЯ СТОИМОСТИ БОЛЬШИХ АКСЕССУАРОВ ',
  'Hammer of Twilight: 1 → 3 ',
  'ИЗМЕНЕНИЯ СУЩЕСТВ ',
  'ИЗМЕНЕНИЯ БОЛЬШИХ АКСЕССУАРОВ ',
  'ОБЩИЕ ИЗМЕНЕНИЯ ',
  'Аберрации больше не встречаются в каждом матче. ',
  'Наша группа Вконтакте: 1 → 2 ',
].join('\n');
const sections = [
  { level: 'h2', title: 'Изменения Hearthstone' },
  { level: 'h4', title: 'Змей ветреных вершин' },
  { level: 'h2', title: 'Изменения Полей сражений' },
  { level: 'h4', title: 'ИЗМЕНЕНИЯ СТОИМОСТИ МАЛЫХ АКСЕССУАРОВ' },
  { level: 'h4', title: 'ИЗМЕНЕНИЯ СТОИМОСТИ БОЛЬШИХ АКСЕССУАРОВ' },
  { level: 'h4', title: 'ИЗМЕНЕНИЯ СУЩЕСТВ' },
  { level: 'h4', title: 'ИЗМЕНЕНИЯ БОЛЬШИХ АКСЕССУАРОВ' },
  { level: 'h4', title: 'ОБЩИЕ ИЗМЕНЕНИЯ' },
];
const battlegroundCards: BattlegroundCatalogCard[] = [
  { id: 'BG36_MagicItem_403', ru: 'Молот Сумерек', en: 'Hammer of Twilight', cardType: 'trinket', group: 'lesser', timewarped: false,
    renderUrl: 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/BG36_MagicItem_403.png' },
  { id: 'BG36_MagicItem_403t', ru: 'Молот Сумерек', en: 'Hammer of Twilight', cardType: 'trinket', group: 'greater', timewarped: false,
    renderUrl: null },
  { id: 'BG34_Giant_009', ru: 'Алчная гиена', en: 'Greedy Hyena', cardType: 'minion', group: null, timewarped: true, renderUrl: null },
  { id: 'BG21_009', ru: 'Алчная гиена', en: 'Greedy Hyena', cardType: 'minion', group: null, timewarped: false, renderUrl: null },
  { id: 'TB_BaconShop_HERO_41', ru: 'Рено Джексон', en: 'Reno Jackson', cardType: 'hero', group: null, timewarped: false, renderUrl: null },
];
const resolver = createPatchCardResolver({
  TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR', type: 'MINION' },
  CORE_TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR', type: 'MINION' },
  A: { name: 'Двойник', playerClass: 'MAGE' },
  B: { name: 'Двойник', playerClass: 'ROGUE' },
}, battlegroundCards);

test('stated cards split into cost, tier, stats and rule text', () => {
  assert.deepEqual(splitStatedCard('[Стоимость 9] [5-й уровень] 9 атаки , 9 здоровья. Рывок .'),
    { cost: 9, tier: 5, attack: 9, health: 9, text: 'Рывок.' });
  assert.deepEqual(statedChanges('1 атаки, 3 здоровья', '1 атаки, 2 здоровья'),
    [{ label: 'Здоровье', before: 3, after: 2, better: 'higher' }]);
  assert.deepEqual(statedChanges(null, 'Призывает древня.'), [{ label: 'Текст', after: 'Призывает древня.' }]);
});

test('articles become per-card changes with their notes, modes and resolved cards', () => {
  const { entries, missingBefore, pictureSections, generalChanges } = parsePatchArticle(article, sections, resolver);
  assert.equal(missingBefore, 1, 'a new value without a before value is counted, not invented');
  const serpent = entries.find(entry => entry.name === 'Змей ветреных вершин');
  assert.deepEqual(serpent, {
    id: 'constructed-змей-ветреных-вершин', name: 'Змей ветреных вершин', sourceName: null, mode: 'constructed',
    cardId: 'TLC_600', cardClass: 'WARRIOR', cardType: 'minion', renderUrl: null, artwork: null, beforeRenderUrl: null, afterRenderUrl: null, format: null,
    archetypes: [], history: [],
    subtitle: null,
    note: 'Родня срабатывала слишком рано.',
    changes: [{ label: 'Текст', before: 'Боевой клич: наносит 5 ед. урона. Родня: стоит на (3) меньше.',
      after: 'Боевой клич: наносит 5 ед. урона. Родня: стоит на (2) меньше.' }],
  });
  assert.deepEqual(entries.find(entry => entry.name === 'Сейсмопод')?.changes.map(change => change.label),
    ['Стоимость', 'Атака', 'Здоровье']);
  assert.deepEqual(entries.find(entry => entry.name === 'Новая карта')?.changes,
    [{ label: 'Текст', after: 'Призывает древня 2/2.' }]);
  const hyena = entries.find(entry => entry.name === 'Алчная гиена');
  assert.equal(hyena?.mode, 'battlegrounds');
  assert.equal(hyena?.cardId, 'BG21_009', 'a regular Battlegrounds card wins over its Timewarped copy');
  assert.equal(hyena?.sourceName, null);
  assert.deepEqual(hyena?.changes[0], { label: 'Уровень таверны', before: '5', after: '4' });
  assert.deepEqual(entries.filter(entry => entry.subtitle === 'Броня героя').map(entry => [entry.name, entry.cardId, entry.changes]), [
    ['Рено Джексон', 'TB_BaconShop_HERO_41', [{ label: 'Броня, соло', before: 16, after: 12, better: 'higher' },
      { label: 'Броня, дуэты', before: 14, after: 10, better: 'higher' }]],
    ['Инге Стальной Гимн', null, [{ label: 'Броня, соло', before: 17, after: 10, better: 'higher' },
      { label: 'Броня, дуэты', before: 15, after: 8, better: 'higher' }]],
  ]);
  const trinkets = entries.filter(entry => entry.sourceName === 'Hammer of Twilight');
  assert.deepEqual(trinkets.map(entry => [entry.name, entry.subtitle, entry.cardId, entry.cardType, entry.changes[0].after]), [
    ['Молот Сумерек', 'Малый аксессуар', 'BG36_MagicItem_403', 'trinket', 2],
    ['Молот Сумерек', 'Большой аксессуар', 'BG36_MagicItem_403t', 'trinket', 3],
  ], 'English trinket names take the Russian catalog name; the list heading picks lesser or greater');
  assert.equal(trinkets[0].renderUrl, 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/BG36_MagicItem_403.png');
  assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length);
  assert.equal(entries.some(entry => entry.name.includes('Вконтакте')), false, 'cost lines outside a trinket list are ignored');
  assert.deepEqual(pictureSections, [
    { mode: 'battlegrounds', title: 'ИЗМЕНЕНИЯ СУЩЕСТВ' }, { mode: 'battlegrounds', title: 'ИЗМЕНЕНИЯ БОЛЬШИХ АКСЕССУАРОВ' },
  ], 'change headings with nothing under them are the article\'s picture-only changes');
  assert.deepEqual(generalChanges, [{ mode: 'battlegrounds', lines: ['Аберрации больше не встречаются в каждом матче.'] }]);
});

test('older article shapes: "До изменений", hero-power owners, stated new costs and side modes', () => {
  const older = [
    'Изменения карт Hearthstone',
    'Демоническая динамика',
    'До изменений: [Стоимость 3]',
    'После: [Стоимость 2]',
    'Изменения Дуэлей',
    'Выслеживание ящеров',
    '(Бранн Бронзобород)',
    'До изменения: Вы раскапываете зверя.',
    'После : Вы раскапываете зверя вашего класса .',
    'Поля сражений',
    'Загадочный куб',
    'Новая стоимость: 0',
    'Кровоточащее сердце',
    'Новая стоимость: 6',
    'До изменения: После того как погибает 8 ваших существ.',
    'После : После того как погибает 9 ваших существ.',
  ].join('\n');
  const { entries, missingBefore } = parsePatchArticle(older, [
    { level: 'h2', title: 'Изменения карт Hearthstone' }, { level: 'h2', title: 'Изменения Дуэлей' }, { level: 'h3', title: 'Поля сражений' },
  ], resolver);
  assert.deepEqual(entries.map(entry => [entry.name, entry.mode, entry.subtitle, entry.changes.map(change => change.label)]), [
    ['Демоническая динамика', 'constructed', null, ['Стоимость']],
    ['Выслеживание ящеров', 'other', 'Дуэли · Бранн Бронзобород', ['Текст']],
    ['Загадочный куб', 'battlegrounds', null, ['Стоимость']],
    ['Кровоточащее сердце', 'battlegrounds', null, ['Стоимость', 'Текст']],
  ]);
  assert.equal(missingBefore, 1, 'only the cost without any before statement lacks a before value');
});

test('Battlegrounds catalog: paged lists, Russian and English names, last good copy on failure', async () => {
  const requested: string[] = [];
  let down = false;
  const fetchJson = async (url: string) => {
    requested.push(url);
    if (down) throw new Error('down');
    if (url.startsWith('https://kolodahs.test/trinkets')) {
      const page = Number(new URL(url).searchParams.get('page'));
      return { data: [{ card_id: `T${page}`, name: { ru: `Аксессуар ${page}`, en: `Trinket ${page}` }, group: { slug: 'lesser' },
        images: { card: page === 1 ? 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/T1.png' : 'javascript:alert(1)' } }],
      pagination: { has_next: page < 2 } };
    }
    if (url.startsWith('https://kolodahs.test/cards')) {
      return { data: [{ card_id: 'S1', name: { ru: 'Банан', en: 'Banana' }, card_type: { slug: 'spell' } }, { card_id: '', name: {} }] };
    }
    if (url.startsWith('https://kolodahs.test/heroes')) {
      return { data: [{ card_id: 'H1', name: { ru: 'Герой' }, images: { card: 'https://attacker.invalid/v1/x.png', hero: 'https://attacker.invalid/hero.png' } }] };
    }
    return { data: [] };
  };
  const cards = await loadBattlegroundCatalog(fetchJson, 'https://kolodahs.test');
  assert.deepEqual(cards.map(card => [card.id, card.cardType, card.group, card.renderUrl]), [
    ['S1', 'spell', null, null],
    ['T1', 'trinket', 'lesser', 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/T1.png'],
    ['T2', 'trinket', 'lesser', null],
    ['H1', 'hero', null, null],
  ]);
  assert.ok(!JSON.stringify(cards).includes('attacker.invalid'), 'a host the image proxy does not serve never leaves the catalog parser');
  assert.ok(requested.includes('https://kolodahs.test/trinkets?per_page=200&page=2'));
  const resolve = createBattlegroundNameResolver(cards);
  assert.equal(resolve('trinket  2', { mode: 'battlegrounds', subtitle: null })?.name, 'Аксессуар 2');
  assert.equal(resolve('Неизвестно', { mode: 'battlegrounds', subtitle: null }), null);

  let clock = 0;
  const load = createBattlegroundCatalogLoader({ fetchJson, baseUrl: 'https://kolodahs.test', ttlMs: 1000, now: () => clock });
  assert.equal((await load()).length, 4);
  const calls = requested.length;
  await load();
  assert.equal(requested.length, calls, 'a fresh copy is reused');
  clock = 2000; down = true;
  assert.equal((await load()).length, 4, 'a failed reload keeps the last good copy');
});

test('Constructed entries carry today\'s format from the Standard catalog, reprints included', () => {
  const snapshot = buildPatchNotesSnapshot(rows, resolver, 'x', { standard: new Set(['CORE_TLC_600']) });
  assert.equal(snapshot.patches.find(patch => patch.version === '36.6.3')?.entries.find(entry => entry.cardId === 'TLC_600')?.format, 'standard');
  const wild = buildPatchNotesSnapshot(rows, resolver, 'x', { standard: new Set(['OTHER']) });
  assert.equal(wild.patches.find(patch => patch.version === '36.6.3')?.entries.find(entry => entry.cardId === 'TLC_600')?.format, 'wild');
  assert.equal(buildPatchNotesSnapshot(rows, resolver, 'x').patches[1].entries.every(entry => entry.format === null), true,
    'no Standard catalog, no format');
});

test('Constructed entries carry the wiki full art of the catalog, reprints included; Battlegrounds entries do not', () => {
  const art = (url: unknown, width: unknown = 2048, height: unknown = 1536) => ({ images: { art: url, art_metadata: { width, height } } });
  const artwork = createArtworkLookup([
    { card_id: 'CORE_TLC_600', ...art('https://api.kolodahearthstone.com/uploads/constructed-related-wiki-full-art/TLC_600.jpg') },
    { card_id: 'SMALL', ...art('https://api.kolodahearthstone.com/small.jpg', 'x', 0) },
    { card_id: 'UNSAFE', ...art('javascript:alert(1)') },
  ]);
  assert.deepEqual(artwork('TLC_600'), {
    url: 'https://api.kolodahearthstone.com/uploads/constructed-related-wiki-full-art/TLC_600.jpg', width: 2048, height: 1536,
  }, 'the original id finds the art of its CORE_ reprint');
  assert.deepEqual(artwork('SMALL'), { url: 'https://api.kolodahearthstone.com/small.jpg', width: null, height: null },
    'unknown dimensions stay unknown');
  assert.equal(artwork('UNSAFE'), null, 'only http(s) art reaches the page');
  const snapshot = buildPatchNotesSnapshot(rows, resolver, 'x', { artwork });
  const entries = snapshot.patches.find(patch => patch.version === '36.6.3')?.entries ?? [];
  assert.equal(entries.find(entry => entry.cardId === 'TLC_600')?.artwork?.width, 2048);
  assert.equal(entries.filter(entry => entry.mode === 'battlegrounds').every(entry => entry.artwork === null), true);
  assert.equal(buildPatchNotesSnapshot(rows, resolver, 'x').patches[1].entries.every(entry => entry.artwork === null), true,
    'no catalog, no art');
});

test('a slow art catalog never holds the patch snapshot back; its art joins once it arrives', async () => {
  let release: (cards: Record<string, unknown>[]) => void = () => undefined;
  const service = createPatchNotesService({
    fetchJson: async () => ({ patches: rows }), patchesUrl: 'x', ttlMs: 60_000,
    loadCardNames: async () => ({ TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR' } }),
    loadCardArtwork: () => new Promise(resolve => { release = resolve; }),
  });
  const serpent = (snapshot: Awaited<ReturnType<typeof service.load>>) => snapshot.patches
    .flatMap(patch => patch.entries).find(entry => entry.cardId === 'TLC_600');
  assert.equal(serpent(await service.load())?.artwork, null, 'the first snapshot does not wait for the art');
  release([{ card_id: 'TLC_600', images: { art: 'https://api.kolodahearthstone.com/uploads/a.jpg', art_metadata: { width: 1600, height: 900 } } }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(serpent(await service.load())?.artwork?.width, 1600, 'the same snapshot gains the art without a refetch');
});

const deck = (dbfs: number[]) => encode({ cards: dbfs.map(dbf => [dbf, 2]), heroes: [7], format: 2 });
const standardCatalog = (updatedAt: string, slug = 'dragon-warrior') => ({
  format: 'standard' as const, period: 'black_empire', updatedAt, items: [
    { slug, archetypeLabel: 'Воин на драконах', classKey: 'warrior', popularity: 4.2, winrate: 52.1, games: 900,
      builds: buildsDbfIds([{ deckCode: deck([100, 1]) }, { deckCode: deck([200, 1]) }, { deckCode: 'broken' }]) },
    { slug: 'control-warrior', archetypeLabel: 'Контроль Воин', classKey: 'warrior', popularity: 9,
      builds: buildsDbfIds([{ deckCode: deck([1]) }, { deckCode: deck([2]) }]) },
    { slug: 'zoolock', archetypeLabel: 'Зоолок', classKey: 'warlock', popularity: 1.3, builds: buildsDbfIds([{ deckCode: deck([3]) }]) },
  ],
});
const serpentDbfs = createDbfLookup({
  TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR', dbf: 100 },
  CORE_TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR', dbf: 200 },
  OTHER: { name: 'Змей ветреных вершин', playerClass: 'MAGE', dbf: 300 },
});

test('meta impact: archetypes of a pinned snapshot whose builds play any print of a changed card', () => {
  const snapshot = snapshotFromCatalog(standardCatalog('2026-09-30T20:00:00Z'), 0);
  assert.equal(snapshot.day, '2026-09-30');
  assert.deepEqual(snapshot.items[0].builds.map(build => [...build].sort((a, b) => a - b)), [[1, 100], [1, 200]],
    'a broken deck code is skipped');
  const meta = buildPatchMetaIndex([snapshot]);
  const parsed = buildPatchNotesSnapshot(rows, resolver, 'x', { dbfs: serpentDbfs }, ({ version }) => (version === '36.6.3' ? meta : null));
  const patch = parsed.patches.find(item => item.version === '36.6.3');
  const serpent = patch?.entries.find(entry => entry.cardId === 'TLC_600');
  assert.deepEqual(serpent?.archetypes.map(use => [use.slug, use.decks, use.totalDecks]), [['dragon-warrior', 2, 2]], 'both prints count');
  assert.deepEqual(patch?.meta, { day: '2026-09-30', period: 'black_empire', updatedAt: '2026-09-30T20:00:00.000Z', formats: ['standard'], missing: ['wild'] });
  assert.equal(patch?.entries.find(entry => entry.mode === 'battlegrounds')?.archetypes.length, 0);
  assert.equal(parsed.patches.find(item => item.version === '35.6.2')?.meta, null, 'a patch without a snapshot has no meta');
  assert.equal(buildPatchMetaIndex([]), null);
});

test('a patch day is its Moscow date; a timestamp without an offset is Moscow time', () => {
  assert.equal(patchDay('2026-10-01T15:55:00Z'), '2026-10-01');
  assert.equal(patchDay('2026-09-03T22:30:00Z'), '2026-09-04', '01:30 in Moscow is the next day');
  assert.equal(patchDay('2026-09-04T00:48:51'), '2026-09-04');
  assert.equal(patchDay(null), null);
  assert.equal(previousDay('2026-10-01'), '2026-09-30');
  assert.equal(previousDay('2026-03-01'), '2026-02-28');
});

test('the snapshot store pins the day before a patch once and keeps it while later days are recorded', () => {
  const directory = mkdtempSync(join(tmpdir(), 'patch-archetypes-'));
  let now = Date.parse('2026-09-30T21:30:00Z');
  const store = new PatchArchetypeSnapshotStore({ stateDirectory: directory, now: () => now, retentionDays: 30 });
  try {
    store.record(snapshotFromCatalog(standardCatalog('2026-09-30T10:00:00Z', 'morning'), now));
    store.record(snapshotFromCatalog(standardCatalog('2026-09-30T20:00:00Z', 'evening'), now));
    store.record(snapshotFromCatalog(standardCatalog('2026-09-30T08:00:00Z', 'stale'), now));
    store.pin('36.6.3', '2026-09-29');
    assert.deepEqual(store.pinned('36.6.3'), [], 'no snapshot of that day, nothing pinned');
    store.pin('36.6.3', '2026-09-30');
    assert.deepEqual(store.pinned('36.6.3').map(item => [item.day, item.items[0].slug]), [['2026-09-30', 'evening']],
      'the latest read of the day wins; an older copy never replaces it');
    now = Date.parse('2026-10-01T12:00:00Z');
    store.record(snapshotFromCatalog(standardCatalog('2026-10-01T11:00:00Z', 'after-patch'), now));
    store.pin('36.6.3', '2026-10-01');
    assert.deepEqual(store.pinned('36.6.3').map(item => item.items[0].slug), ['evening'], 'a pinned format never changes');
    now = Date.parse('2026-12-01T12:00:00Z');
    store.record(snapshotFromCatalog(standardCatalog('2026-12-01T11:00:00Z', 'december'), now));
    store.pin('37.0.0', '2026-10-01');
    assert.deepEqual(store.pinned('37.0.0'), [], 'daily snapshots past the retention are gone');
    assert.deepEqual(store.pinned('36.6.3').map(item => item.items[0].slug), ['evening'], 'pins outlive the retention');
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the service records today, pins the day before each released patch and shows no archetypes without that day', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'patch-archetypes-'));
  // The store keeps 45 days by its own clock: a fixed one, or the row of 30 September expires with the calendar.
  const clock = () => Date.parse('2026-10-21T09:00:00Z');
  const store = new PatchArchetypeSnapshotStore({ stateDirectory: directory, now: clock });
  try {
    store.record(snapshotFromCatalog(standardCatalog('2026-09-30T20:00:00Z'), 0));
    const loaded: string[] = [];
    const service = createPatchNotesService({
      fetchJson: async () => ({ patches: rows }), patchesUrl: 'x', ttlMs: 60_000, now: () => Date.parse('2026-10-21T09:00:00Z'),
      loadCardNames: async () => ({
        TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR', dbf: 100 },
        CORE_TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR', dbf: 200 },
      }),
      loadArchetypeCatalog: async format => {
        loaded.push(format);
        if (format === 'wild') throw new Error('down');
        return standardCatalog('2026-10-21T08:00:00Z', 'today');
      },
      archetypeSnapshots: store,
    });
    const snapshot = await service.load();
    assert.deepEqual(loaded.sort(), ['standard', 'wild']);
    const released = snapshot.patches.find(patch => patch.version === '36.6.3');
    assert.equal(released?.meta?.day, '2026-09-30');
    assert.deepEqual(released?.entries.find(entry => entry.cardId === 'TLC_600')?.archetypes.map(use => use.slug), ['dragon-warrior'],
      'the archetypes of the day before, not today\'s');
    const old = snapshot.patches.find(patch => patch.version === '35.6.2');
    assert.equal(old?.meta, null, 'an old patch without a snapshot of its day before gets none, not today\'s');
    assert.equal(old?.entries.every(entry => entry.archetypes.length === 0), true);
    assert.deepEqual(store.pinned('37.0.0'), [], 'the day before 37.0.0 was never recorded');
    const today = new PatchArchetypeSnapshotStore({ stateDirectory: directory, now: clock });
    today.pin('future', '2026-10-21');
    assert.deepEqual(today.pinned('future').map(item => item.items[0].slug), ['today'], 'today\'s read is on record for a future patch');
    today.close();
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('history links a card to earlier patches that changed it, newest first', () => {
  const patch = (version: string, ids: string[]) => ({
    version, build: version, title: version, publishedAt: null, sourceUrl: null, officialUrl: null, changeCount: ids.length,
    summary: null, missingBefore: 0, pictureSections: [], generalChanges: [], meta: null,
    entries: ids.map(id => ({ id: `e-${id}-${version}`, name: id, sourceName: null, mode: 'constructed' as const, cardId: id,
      cardClass: null, cardType: null, renderUrl: null, artwork: null, beforeRenderUrl: null, afterRenderUrl: null, format: null, archetypes: [], history: [], subtitle: null, changes: [], note: null })),
  });
  const [newest, middle, oldest] = withHistory([patch('3.0.0', ['A', 'B']), patch('2.0.0', ['A']), patch('1.0.0', ['A', 'B'])]);
  assert.deepEqual(newest.entries[0].history.map(item => [item.version, item.entryId]), [['2.0.0', 'e-A-2.0.0'], ['1.0.0', 'e-A-1.0.0']]);
  assert.deepEqual(newest.entries[1].history.map(item => item.version), ['1.0.0']);
  assert.deepEqual(middle.entries[0].history.map(item => item.version), ['1.0.0']);
  assert.deepEqual(oldest.entries[0].history, []);
});

test('pre-release builds matched to a modern article are dropped from the archive', () => {
  const shared = { match_state: 'matched', source_url: 'https://hs-manacost.ru/28-2-3/', title: 'Обновление 28.2.3 уже в игре' };
  assert.deepEqual(dropForeignArticleBuilds([
    { ...shared, version: '28.2.3.191554' }, { ...shared, version: '2.3.0.8108' },
    { match_state: 'matched', source_url: 'https://hs-manacost.ru/x/', title: '(Дополнено 12.11) Без версии', version: '24.6.2.155409' },
    { match_state: 'matched', source_url: 'https://hs-manacost.ru/x/', title: '(Дополнено 12.11) Без версии', version: '4.6.0.1' },
  ]).map(row => row.version), ['28.2.3.191554', '24.6.2.155409']);
});

test('ambiguous card names stay unresolved and reprints prefer the original id', () => {
  const collectible = createCardNameResolver({
    TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR', type: 'MINION' },
    CORE_TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR', type: 'MINION' },
    A: { name: 'Двойник', playerClass: 'MAGE' },
    B: { name: 'Двойник', playerClass: 'ROGUE' },
  });
  assert.deepEqual(collectible('змей  ветреных вершин'), { id: 'TLC_600', cardClass: 'WARRIOR', cardType: 'minion' });
  assert.equal(collectible('Двойник'), null);
  assert.equal(shortPatchVersion('Patch 36.6.3.253932'), '36.6.3');
});

const rows = [
  { version: '35.6.2.244584', hs_manacost_version: '35.6.2', title: 'Старая сборка', match_state: 'matched',
    official_published_at: '2025-11-01T10:00:00Z', content_text: 'Карта\nДо изменения: 1 атаки, 1 здоровья\nПосле: 2 атаки, 1 здоровья' },
  { version: '35.6.2.245096', hs_manacost_version: '35.6.2', title: 'Новая сборка', match_state: 'matched',
    official_published_at: '2025-11-01T10:00:00Z', content_text: 'Карта\nДо изменения: 1 атаки, 1 здоровья\nПосле: 2 атаки, 1 здоровья' },
  { version: '36.6.3.253932', hs_manacost_version: '36.6.3', title: 'Обновление 36.6.3', match_state: 'matched',
    official_published_at: '2026-10-01T15:55:00Z', source_url: 'https://hs-manacost.ru/36-6-3/', content_text: article, sections },
  { version: '37.0.0.254477', title: 'Без статьи', match_state: 'missing_manacost', official_published_at: '2026-10-12T16:55:00Z',
    official_url: 'javascript:alert(1)' },
];

test('the snapshot keeps the newest build of each version, newest patch first', () => {
  const snapshot = buildPatchNotesSnapshot(rows, resolver, '2026-10-21T00:00:00.000Z');
  assert.deepEqual(snapshot.patches.map(patch => [patch.version, patch.build, patch.changeCount > 0]), [
    ['37.0.0', '37.0.0.254477', false], ['36.6.3', '36.6.3.253932', true], ['35.6.2', '35.6.2.245096', true],
  ]);
  assert.equal(snapshot.patches[0].officialUrl, null, 'only http(s) links reach the page');
  assert.equal(snapshot.patches[1].sourceUrl, 'https://hs-manacost.ru/36-6-3/');
});

test('routes serve the archive, the latest patch with changes and one version; failures keep the last snapshot', async () => {
  let clock = 0; let fail = false; let reads = 0;
  const service = createPatchNotesService({
    fetchJson: async () => { reads += 1; if (fail) throw new Error('down'); return { patches: rows }; },
    patchesUrl: 'https://example.test/api/patches', ttlMs: 1000, now: () => clock,
    loadCardNames: async () => ({ TLC_600: { name: 'Змей ветреных вершин', playerClass: 'WARRIOR' } }),
  });
  const app = express().use('/api', createPatchNotesRouter({ load: service.load }));
  const server = app.listen(0);
  try {
    const { port } = server.address() as { port: number };
    const get = (path: string) => fetch(`http://127.0.0.1:${port}/api${path}`);
    const archive = await get('/patch-notes');
    assert.equal(archive.headers.get('cache-control'), 'public, max-age=600, stale-while-revalidate=1800');
    assert.deepEqual((await archive.json()).patches.map((patch: { version: string }) => patch.version), ['36.6.3', '35.6.2']);
    const latest = await (await get('/patch-notes/latest')).json();
    assert.equal(latest.version, '36.6.3');
    assert.equal(latest.entries.find((entry: { cardId: string | null }) => entry.cardId)?.cardId, 'TLC_600');
    assert.equal((await (await get('/patch-notes/36.6.3.253932')).json()).title, 'Обновление 36.6.3');
    assert.equal((await get('/patch-notes/1.2.3')).status, 404);
    assert.equal((await get('/patch-notes/latest-and-greatest')).status, 400);
    clock = 5000; fail = true;
    assert.equal((await get('/patch-notes')).status, 200, 'an expired snapshot is served while it refreshes');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reads, 2);
    assert.equal((await get('/patch-notes')).status, 200);
    assert.equal(reads, 2, 'a failed refresh waits for the retry delay instead of refetching per request');
    clock = 5000 + 61_000; fail = false;
    await get('/patch-notes');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reads, 3);
  } finally {
    server.close();
  }
  const empty = createPatchNotesService({ fetchJson: async () => { throw new Error('down'); }, patchesUrl: 'x',
    ttlMs: 1000, loadCardNames: async () => ({}) });
  const failing = express().use('/api', createPatchNotesRouter({ load: empty.load }));
  const second = failing.listen(0);
  try {
    const { port } = second.address() as { port: number };
    const response = await fetch(`http://127.0.0.1:${port}/api/patch-notes`);
    assert.equal(response.status, 502);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  } finally {
    second.close();
  }
});

test('the page groups cards by mode, class or type and derives kinds only from directed numbers', async () => {
  const {
    toPatchView, filterPatchView, patchGroupOptions, patchHighlights, normalizePatchVersion, patchNotesHref, sentenceCase,
  } = await import('../src/modules/patchNotes/public');
  const { entries } = parsePatchArticle(article, sections, resolver);
  const view = toPatchView({ entries: entries.map(entry => entry.cardId === 'TLC_600' ? { ...entry, format: 'standard' as const } : entry) });
  assert.deepEqual(view.sections.map(section => [section.id, section.count]), [['standard', 1], ['constructed', 2], ['battlegrounds', 5]],
    'cards of unknown format stay under "Стандарт и Вольный"');
  assert.deepEqual(view.groups.map(group => group.title),
    ['Воин', 'Карты не из коллекции', 'Существа', 'Броня героя', 'Малый аксессуар', 'Большой аксессуар']);
  const serpent = view.groups.flatMap(group => group.entries).find(entry => entry.name === 'Змей ветреных вершин');
  assert.equal(serpent?.thumb, '/api/card-image/TLC_600/thumb.webp');
  assert.equal(serpent?.typeLabel, 'Существо · Воин');
  assert.equal(serpent?.kind, 'rework', 'a text change carries no direction');
  assert.equal(serpent?.hasText, true);
  assert.equal(serpent?.cardUrl, '/standard/cards/standard/TLC_600/');
  assert.equal(serpent?.anchor, 'card-constructed-змей-ветреных-вершин');
  assert.deepEqual(view.groups.map(group => group.icon).slice(0, 3), [{ classKey: 'warrior' }, { cardType: null }, { cardType: 'minion' }]);
  const use = (slug: string, popularity: number) => ({ format: 'standard' as const, slug, name: slug, classKey: 'warrior', popularity, decks: 1, totalDecks: 2 });
  const withMeta = toPatchView({ entries: entries.map(entry => (entry.cardId === 'TLC_600'
    ? { ...entry, archetypes: [use('control', 2), use('dragon', 9)], history: [{ version: '36.4.2', entryId: 'x', publishedAt: null }] }
    : entry)) });
  assert.deepEqual(withMeta.groups[0].entries[0].archetypes.map(use => use.href),
    ['/standard/archetypes/standard/control/', '/standard/archetypes/standard/dragon/']);
  assert.equal(withMeta.groups[0].entries[0].history[0].href, '/standard/patches/?version=36.4.2#card-x');
  assert.deepEqual(patchHighlights(view), [], 'eight changes are read whole; highlights would only repeat them');
  const longer = toPatchView({ entries: [...view.groups.flatMap(group => group.entries).map(card => entries.find(entry => entry.id === card.id)!),
    ...entries.filter(entry => entry.mode === 'battlegrounds').map(entry => ({ ...entry, id: `${entry.id}-again` }))] });
  assert.deepEqual(patchHighlights(longer).map(card => card.name), ['Рено Джексон', 'Рено Джексон', 'Молот Сумерек', 'Молот Сумерек'],
    'four at most; short sections (one Standard card) are read whole below; then the largest number moves first');
  const cards = view.groups.flatMap(group => group.entries);
  const hammer = cards.find(entry => entry.cardId === 'BG36_MagicItem_403');
  assert.deepEqual([hammer?.name, hammer?.sourceName, hammer?.art, hammer?.kind, hammer?.changes[0].direction],
    ['Молот Сумерек', 'Hammer of Twilight', 'square', 'nerf', 'nerf'], 'a higher trinket cost is a nerf');
  assert.equal(cards.find(entry => entry.name === 'Рено Джексон')?.art, 'hero');
  assert.equal(cards.find(entry => entry.name === 'Алчная гиена')?.kind, 'nerf', 'stats went down; the tier move has no direction');
  assert.equal(cards.find(entry => entry.name === 'Новая карта')?.kind, 'rework');
  assert.deepEqual(view.kinds, { buff: 0, nerf: 5, rework: 3 }, 'mixed cost and stat moves (Сейсмопод) are a rework');

  const nerfs = filterPatchView(view, { section: 'battlegrounds', kind: 'nerf', group: 'all', query: '' });
  assert.equal(nerfs.flatMap(group => group.entries).length, 5);
  const found = filterPatchView(view, { section: 'all', kind: 'all', group: 'all', query: 'hammer  ТВИЛАЙТ' });
  assert.deepEqual(found.flatMap(group => group.entries).map(entry => entry.id), [],
    'every word must match; nothing is spelt "твилайт"');
  assert.equal(filterPatchView(view, { section: 'all', kind: 'all', group: 'all', query: 'twilight' })
    .flatMap(group => group.entries).length, 2, 'English names are searchable');
  assert.equal(filterPatchView(view, { section: 'all', kind: 'all', group: 'all', query: 'стоит на (2)' }).length, 1,
    'change text is searchable');
  assert.deepEqual(patchGroupOptions(view, 'constructed').map(option => [option.title, option.count]), [['Карты не из коллекции', 2]]);
  assert.equal(sentenceCase('ИЗМЕНЕНИЯ ТЕМНЫХ ДАРОВ'), 'Изменения темных даров');
  assert.equal(sentenceCase('Изменения Арены'), 'Изменения Арены');
  assert.equal(normalizePatchVersion('36.6.3.253932'), '36.6.3');
  assert.equal(normalizePatchVersion('37.0'), '37.0.0');
  assert.equal(normalizePatchVersion('../etc'), '');
  assert.equal(patchNotesHref('36.6.3'), '/standard/patches/?version=36.6.3');
  assert.equal(patchNotesHref(null), '/standard/patches/');
});

test('presentation: the expansion of a version, the hero lead, wide art and the archive by expansion', async () => {
  const { toPatchView, patchExpansionCode, patchHeroLead, patchFeaturedArtwork, patchArchiveByExpansion, patchHeadline } =
    await import('../src/modules/patchNotes/public');
  assert.equal(patchHeadline('Обновление 36.6.3: балансные изменения Стандарта и Полей сражений'), 'Балансные изменения Стандарта и Полей сражений');
  assert.equal(patchHeadline('Обновление 36.4.2 уже в игре: баланс Стандарта, Арены и Полей сражений'), 'Баланс Стандарта, Арены и Полей сражений');
  assert.equal(patchHeadline('Обновление 30.2 уже в игре! Аксессуары на Полях сражений и новый сезон Арены'), 'Аксессуары на Полях сражений и новый сезон Арены');
  assert.equal(patchHeadline('Обновление 29.2: Дуэты на Полях сражений, баланс Стандарта — уже в игре'), 'Дуэты на Полях сражений, баланс Стандарта');
  assert.equal(patchHeadline('(Дополнено 12.11) Обновление 24.6.2: баланс Полей сражений и Арены'), 'Баланс Полей сражений и Арены');
  assert.equal(patchHeadline('Обновление 37.0: «Власть Темной Империи», предрелизная потасовка'), '«Власть Темной Империи», предрелизная потасовка');
  assert.equal(patchHeadline('Обновление 18.2 — уже в игре!'), null, 'a title that only names the version adds nothing to the version');
  assert.equal(patchHeadline('Обновление 37.0'), null);
  assert.equal(patchHeadline('Большой патч баланса'), 'Большой патч баланса', 'a title in another shape is kept whole');
  assert.equal(patchExpansionCode('35.0.3'), 'CATACLYSM');
  assert.equal(patchExpansionCode('37.0.0'), 'BE');
  assert.equal(patchExpansionCode('19.0.0'), null, 'a cycle the archive does not name stays unknown');
  const { entries } = parsePatchArticle(article, sections, resolver);
  const wide = { url: 'https://api.kolodahearthstone.com/uploads/a.jpg', width: 2048, height: 1536 };
  const view = toPatchView({ entries: entries.map(entry => (entry.cardId === 'TLC_600' ? { ...entry, format: 'standard' as const, artwork: wide } : entry)) });
  assert.deepEqual(patchHeroLead(view), { mode: 'battlegrounds' }, 'five Battlegrounds changes outweigh three Constructed ones');
  const constructed = toPatchView({ entries: entries.filter(entry => entry.mode !== 'battlegrounds') });
  assert.deepEqual(patchHeroLead(constructed), { classKey: 'warrior' }, 'the class with most changes leads; unmatched cards have none');
  assert.deepEqual(patchHeroLead(toPatchView({ entries: [] })), null);
  const cards = view.groups.flatMap(group => group.entries);
  assert.equal(patchFeaturedArtwork(cards)?.card.cardId, 'TLC_600');
  assert.equal(patchFeaturedArtwork(cards.map(card => ({ ...card, artwork: card.artwork && { ...card.artwork, width: 600 } }))), null,
    'art narrower than a featured plate is left out');
  const summary = (version: string, publishedAt: string) => ({ version, build: version, title: version, publishedAt, sourceUrl: null, officialUrl: null, changeCount: 3 });
  assert.deepEqual(patchArchiveByExpansion([summary('36.0.3', '2026-07-21'), summary('35.6.2', '2026-06-11'), summary('35.0.3', '2026-04-02'),
    summary('19.2.0', '2021-01-01')]).map(group => [group.code, group.patches.map(patch => patch.version)]),
  [['ESCAPEFROM_VIOLET_HOLD', ['36.0.3']], ['CATACLYSM', ['35.6.2', '35.0.3']], [null, ['19.2.0']]]);
});

test('meta flow: changed cards to the archetypes whose builds play them, weighted by those builds', async () => {
  const { toPatchView, patchMetaFlow } = await import('../src/modules/patchNotes/public');
  const { entries } = parsePatchArticle(article, sections, resolver);
  const use = (slug: string, popularity: number, decks: number) => ({
    format: 'standard' as const, slug, name: `Архетип ${slug}`, classKey: 'warrior', popularity, decks, totalDecks: 12,
  });
  const view = toPatchView({ entries: entries.map(entry => (entry.cardId === 'TLC_600'
    ? { ...entry, format: 'standard' as const, archetypes: [use('dragon', 4.2, 12), use('control', 1.1, 3), use('rare', 0.1, 1)] }
    : entry)) });
  const flow = patchMetaFlow(view, { archetypes: 2 });
  assert.deepEqual(flow.links.map(link => [link.source, link.target, link.value]), [
    ['card:card-constructed-змей-ветреных-вершин', 'archetype:standard:dragon', 12],
    ['card:card-constructed-змей-ветреных-вершин', 'archetype:standard:control', 3],
  ], 'the most popular archetypes only; the flow is the number of their builds with the card');
  assert.deepEqual(flow.nodes.map(node => [node.kind, node.label, node.href]), [
    ['card', 'Змей ветреных вершин', '/standard/cards/standard/TLC_600/'],
    ['archetype', 'Архетип dragon', '/standard/archetypes/standard/dragon/'],
    ['archetype', 'Архетип control', '/standard/archetypes/standard/control/'],
  ]);
  assert.equal(flow.nodes[0].cardKind, 'rework');
  assert.deepEqual(patchMetaFlow(toPatchView({ entries })), { nodes: [], links: [] }, 'no meta, no flow');
});

test('a word diff reads as whole old and new phrases, not alternating words', async () => {
  const { patchDiffHunks } = await import('../src/modules/patchNotes/public');
  const { wordDiff } = await import('../src/vendor/varylo-ui/gaming/patch');
  const render = (before: string, after: string) => patchDiffHunks(wordDiff(before, after))
    .map(token => token.op === 'same' ? token.text : token.op === 'remove' ? `[-${token.text}-]` : `{+${token.text}+}`).join('');
  assert.equal(render('вы получаете копию этого заклинания».', 'вы получаете случайное заклинание природы».'),
    'вы получаете [-копию этого заклинания».-] {+случайное заклинание природы».+}');
  assert.equal(render('Родня: стоит на (3) меньше.', 'Родня: стоит на (2) меньше.'), 'Родня: стоит на [-(3)-] {+(2)+} меньше.');
  assert.equal(render('наносит 5 ед. урона.', 'наносит 5 ед. урона. Вы получаете 5 ед. брони.'),
    'наносит 5 ед. урона.{+ Вы получаете 5 ед. брони.+}');
  assert.equal(render('a b', 'a b'), 'a b');
});

test('a group reads nerfs, buffs, then reworks, and only a long mixed group is split by kind', async () => {
  const { patchKindBlocks } = await import('../src/modules/patchNotes/public');
  const row = (id: string, kind: 'buff' | 'nerf' | 'rework') => ({ id, kind }) as Parameters<typeof patchKindBlocks>[0][number];
  const shape = (blocks: ReturnType<typeof patchKindBlocks>) => blocks.map(block => [block.kind, block.entries.map(entry => entry.id).join('')]);
  assert.deepEqual(shape(patchKindBlocks([row('a', 'rework'), row('b', 'buff'), row('c', 'nerf')])), [[null, 'cba']],
    'a short group is one block, reordered');
  assert.deepEqual(shape(patchKindBlocks(['a', 'b', 'c', 'd', 'e', 'f'].map(id => row(id, 'buff')))), [[null, 'abcdef']],
    'one kind needs no kind heading');
  assert.deepEqual(shape(patchKindBlocks([row('a', 'buff'), row('b', 'rework'), row('c', 'nerf'), row('d', 'buff'), row('e', 'nerf'), row('f', 'buff')])),
    [['nerf', 'ce'], ['buff', 'adf'], ['rework', 'b']], 'the article order is kept inside each kind');
});

test('picture-only headings become one sentence without the mode parent heading or repeats', async () => {
  const { patchPictureNote } = await import('../src/modules/patchNotes/public');
  const titles = ['Изменения Полей сражений', 'Изменения брони героев', 'Изменения существ', 'Изменения Аксессуаров', 'Изменения Аксессуаров'];
  assert.equal(patchPictureNote(titles, { hasCards: true }), 'Изменения брони героев, существ, аксессуаров');
  assert.equal(patchPictureNote(['Изменения Hearthstone'], { hasCards: true }), null, 'the mode parent heading of listed changes says nothing');
  assert.equal(patchPictureNote(['Изменения Арены'], { hasCards: false }), 'Изменения Арены', 'a mode without listed changes keeps it');
  assert.equal(patchPictureNote(['ИЗМЕНЕНИЯ ТЕМНЫХ ДАРОВ', 'Стоимость аксессуаров'], { hasCards: true }),
    'Изменения темных даров; Стоимость аксессуаров');
  assert.equal(patchPictureNote([], { hasCards: false }), null);
});

test('the header digest names the cards of a short section and counts the kinds of a long one', async () => {
  const { patchDigest } = await import('../src/modules/patchNotes/public');
  const card = (id: string, kind: 'buff' | 'nerf' | 'rework', section: 'standard' | 'battlegrounds') => ({ id, name: id, kind, section });
  const view = {
    sections: [
      { id: 'standard' as const, mode: 'constructed' as const, title: 'Стандарт', count: 3, kinds: { buff: 1, nerf: 1, rework: 1 } },
      { id: 'battlegrounds' as const, mode: 'battlegrounds' as const, title: 'Поля сражений', count: 5, kinds: { buff: 3, nerf: 2, rework: 0 } },
    ],
    groups: [
      { id: 'druid', section: 'standard', entries: [card('Сейсмопод', 'rework', 'standard'), card('Паучок', 'nerf', 'standard')] },
      { id: 'warlock', section: 'standard', entries: [card('Агамагган', 'buff', 'standard')] },
      { id: 'minions', section: 'battlegrounds', entries: ['a', 'b', 'c', 'd', 'e'].map((id, index) => card(id, index < 2 ? 'nerf' : 'buff', 'battlegrounds')) },
    ],
  } as unknown as Parameters<typeof patchDigest>[0];
  assert.deepEqual(patchDigest(view), [
    { section: 'standard', title: 'Стандарт', parts: [
      { kind: 'nerf', count: 1, names: ['Паучок'] }, { kind: 'buff', count: 1, names: ['Агамагган'] }, { kind: 'rework', count: 1, names: ['Сейсмопод'] },
    ] },
    { section: 'battlegrounds', title: 'Поля сражений', parts: [{ kind: 'nerf', count: 2, names: null }, { kind: 'buff', count: 3, names: null }] },
  ]);
});

test('official notes fill a missing patch until a parsed Russian article arrives', async () => {
  let clock = Date.parse('2026-11-03T18:00:00Z');
  let upstream: Record<string, unknown>[] = [{ version: '37.0.2.255000', match_state: 'missing_manacost' }];
  const official = { version: '37.0.2', match_state: 'matched', title: 'Обновление 37.0.2',
    official_url: 'https://hearthstone.blizzard.com/en-us/news/24307311',
    official_published_at: '2026-11-03T17:00:00Z',
    content_text: 'Изменения Hearthstone\nМАТРИАРХ\nДо изменения: [Стоимость 9]\nПосле: [Стоимость 10]' };
  upstream.push({ ...official, version: '37.0.2.254000' });
  const service = createPatchNotesService({
    fetchJson: async () => ({ patches: upstream }), patchesUrl: 'patches', ttlMs: 1000, now: () => clock,
    loadCardNames: async () => ({ BE_036: { name: 'МАТРИАРХ', playerClass: 'NEUTRAL' } }),
    officialArticles: [official],
  });
  const initial = await service.load();
  assert.equal(initial.patches.length, 1);
  assert.equal(initial.patches[0].changeCount, 1);
  assert.equal(initial.patches[0].sourceUrl, null);
  assert.equal(initial.patches[0].officialUrl, official.official_url);
  assert.equal(initial.patches[0].entries[0].cardId, 'BE_036');
  upstream = [{ ...official, version: '37.0.2.255000', source_url: 'https://hs-manacost.ru/obnovlenie-37-0-2/',
    content_text: official.content_text + '\nНовая карта\nДо изменения: [Стоимость 3]\nПосле: [Стоимость 2]' }];
  clock += 2000;
  await service.load();
  await new Promise(resolve => setImmediate(resolve));
  const refreshed = await service.load();
  assert.equal(refreshed.patches.length, 1);
  assert.equal(refreshed.patches[0].changeCount, 2);
  assert.equal(refreshed.patches[0].sourceUrl, upstream[0].source_url);
});

test('37.0.2 contains every official before/after pair and trinket cost, with Russian names', async () => {
  const { official3702 } = await import('../server/modules/patchNotes/data/official3702.js');
  const snapshot = buildPatchNotesSnapshot([official3702], () => null, '2026-11-03T18:00:00Z');
  const patch = snapshot.patches[0];
  // Blizzard lists 98 pairs and 35 trinket costs; Khelos and the Wild quest have prose changes.
  assert.equal(patch.changeCount, 135);
  assert.equal(patch.missingBefore, 0);
  assert.deepEqual(patch.pictureSections, []);
  assert.equal(patch.sourceUrl, null);
  assert.equal(patch.officialUrl, 'https://hearthstone.blizzard.com/en-us/news/24307311');
  assert.equal(patch.entries.filter(entry => entry.mode === 'constructed').length, 32);
  assert.equal(patch.entries.filter(entry => entry.mode === 'battlegrounds').length, 103);
  assert.ok(patch.generalChanges.some(group => group.mode === 'arena' && group.lines.some(line => line.includes('Кит\'икс'))));
  const mother = patch.entries.find(entry => entry.name === 'МАТРИАРХ');
  assert.deepEqual(mother?.changes, [{ label: 'Стоимость', before: 9, after: 10, better: 'lower' }]);
  const greaterGlass = patch.entries.find(entry => entry.name === 'Бокал свежего взгляда' && entry.subtitle?.includes('Большой'));
  assert.deepEqual(greaterGlass?.changes, [{ label: 'Стоимость', before: 3, after: 4, better: 'lower' }]);
});

test('37.2.0 includes all official card changes, pool rotations (resolved via BG catalog) and structured sections', async () => {
  const { official372 } = await import('../server/modules/patchNotes/data/official372/index.js');
  const bgResolver = createPatchCardResolver({}, [
    ...battlegroundCards,
    { id: 'BG26_001', ru: 'Воздушный баллист', en: 'Air Baller', cardType: 'minion', group: null, timewarped: false, tier: 4,
      renderUrl: 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/BG26_001.png' },
    { id: 'TB_BaconShop_HERO_38', ru: 'Король Мукла', en: 'King Mukla', cardType: 'hero', group: null, timewarped: false, tier: null, renderUrl: null },
  ]);
  const snapshot = buildPatchNotesSnapshot([official372], bgResolver, '2026-11-23T18:00:00Z');
  const patch = snapshot.patches[0];
  assert.equal(patch.version, '37.2.0');
  assert.equal(patch.changeCount, 69);
  assert.equal(patch.sourceUrl, null);
  assert.match(patch.officialUrl ?? '', /24316976/);
  assert.ok(patch.generalChanges.some(group => group.mode === 'arena'));
  assert.equal(patch.entries.find(entry => entry.name === 'Король Мукла')?.cardId, 'TB_BaconShop_HERO_38');
  assert.deepEqual(patch.poolChanges?.map(group => [group.id, group.removed?.length ?? 0, group.added?.length ?? 0, group.returning?.length ?? 0]), [
    ['bg-minions', 108, 66, 23],
    ['bg-spells', 9, 9, 2],
    ['bg-minor-timewarp', 8, 37, 48],
    ['bg-major-timewarp', 16, 44, 53],
    ['bg-trinkets', 20, 0, 1],
  ]);
  const airBaller = patch.poolChanges?.[0]?.removed?.find(item => item.sourceName === 'Air Baller');
  assert.equal(airBaller?.cardId, 'BG26_001');
  assert.equal(airBaller?.renderUrl, 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/BG26_001.png');
  assert.equal(patch.sections?.length, 9);
  assert.equal(patch.sections?.find(section => section.id === 'bg-season-15-rewards')?.rows?.length, 40);
  const bugFixes = patch.sections?.find(section => section.id === 'other-bug-fixes');
  assert.equal(bugFixes?.items?.reduce((sum, item) => sum + (item.bullets?.length ?? 0), 0), 33);
});

test('37.2.0 shows pictures: translated illustrations, heroes and skins by id, new cards with official renders until the catalog lists them', async () => {
  const { official372 } = await import('../server/modules/patchNotes/data/official372/index.js');
  const resolver = createPatchCardResolver({}, [
    ...battlegroundCards,
    // A namesake hero must not replace the hero the data names by id.
    { id: 'BG99_HERO_999', ru: 'Синдрагоса', en: 'Sindragosa', cardType: 'minion', group: null, timewarped: false, tier: 3, renderUrl: null },
    // The library lists a new card: its render (with Russian text) replaces the stored article art.
    { id: 'BG37_005', ru: 'Стойкий охотник Скверны', en: 'Hardy Felhound', cardType: 'minion', group: null, timewarped: false, tier: 2,
      renderUrl: 'https://api.kolodahearthstone.com/uploads/cards/BG37_005.png' },
    { id: 'BG32_201', ru: 'Острозубый цепкохват', en: 'Sharptooth Snapper', cardType: 'minion', group: null, timewarped: false, tier: 5,
      renderUrl: 'https://api.kolodahearthstone.com/uploads/cards/BG32_201.png' },
  ]);
  const patch = buildPatchNotesSnapshot([official372], resolver, '2026-11-23T18:00:00Z').patches[0];
  const added = patch.poolChanges?.[0]?.added ?? [];
  assert.equal(added.find(item => item.sourceName === 'Hardy Felhound')?.renderUrl, 'https://api.kolodahearthstone.com/uploads/cards/BG37_005.png');
  // Until the catalog lists them, new cards carry the official library's Russian name, text and render.
  const crewman = added.find(item => item.sourceName === 'Cut-rate Crewman');
  assert.equal(crewman?.name, 'Дешевый матрос');
  assert.equal(crewman?.text, 'Провокация. Это существо стоит (2).');
  assert.equal(crewman?.renderUrl, '/assets/patch-notes/37-2/cards/cut-rate-crewman.webp');
  const stored = patch.poolChanges?.flatMap(group => group.added ?? []).filter(item => item.renderUrl?.startsWith('/assets/')) ?? [];
  assert.equal(stored.length, 155, 'every new card but the one the test catalog lists uses a stored render');
  for (const item of stored) assert.ok(existsSync(new URL(`../public${item.renderUrl}`, import.meta.url)), `${item.renderUrl} is stored with the site`);
  assert.equal(added.find(item => item.sourceName === 'Nonchalant Napper')?.name, 'Невозмутимый соня');
  assert.ok(patch.poolChanges?.every(group => (group.added ?? []).every(item => item.renderUrl)), 'all 156 new cards have a render');

  const items = patch.sections?.flatMap(section => section.items ?? []) ?? [];
  const lobby = items.find(item => item.title === 'Изменения пулов и лобби героев');
  assert.deepEqual(lobby?.cards?.find(card => card.name === 'Синдрагоса'),
    { name: 'Синдрагоса', cardId: 'TB_BaconShop_HERO_27', cardType: 'hero', renderUrl: '/assets/patch-notes/37-2/heroes/sindragosa.webp',
      text: 'Теперь заблокирована в лобби с пиратами' });
  for (const card of lobby?.cards ?? []) {
    assert.ok(card.renderUrl && existsSync(new URL(`../public${card.renderUrl}`, import.meta.url)), `${card.name} shows its original portrait`);
  }
  assert.equal(lobby?.bullets, undefined);
  const functionality = items.find(item => item.title === 'Эффекты «При появлении места в бою»');
  assert.equal(functionality?.cards?.length, 13);
  assert.equal(functionality?.cards?.find(card => card.sourceName === 'Sharptooth Snapper')?.cardId, 'BG32_201');
  assert.equal(functionality?.cards?.find(card => card.cardId === 'BG23_HERO_201p')?.name, 'Чаща щупалец');
  assert.equal(functionality?.cards?.find(card => card.cardId === 'BG22_HERO_000p_Alt')?.renderUrl,
    'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/BG22_HERO_000p_Alt.png', 'a hero power shows its Russian render, not a drawn card');
  const skins = items.filter(item => item.cards?.some(card => card.cardType === 'hero-skin')).flatMap(item => item.cards ?? []);
  assert.equal(skins.length, 30);
  assert.ok(skins.every(card => card.renderUrl?.startsWith('https://api.kolodahearthstone.com/uploads/hero-skins/static/')));
  assert.equal(skins.find(card => card.sourceName === 'Poxi')?.name, 'Чирия');

  const pictures = [
    ...(patch.sections ?? []).flatMap(section => (section.banner ? [section.banner] : [])),
    ...items.flatMap(item => item.images ?? []),
  ];
  assert.ok(pictures.length >= 17);
  for (const picture of pictures) {
    assert.match(picture.url, /^\/assets\/patch-notes\/37-2\/[a-z0-9-]+\.webp$/);
    assert.ok(existsSync(new URL(`../public${picture.url}`, import.meta.url)), `${picture.url} is stored with the site`);
    assert.ok(picture.alt && picture.width && picture.height);
  }
  assert.ok(items.find(item => item.title === 'Вечнос')?.images?.some(image => image.url.endsWith('/ru-hero-eternus.webp')));
  const transcription = JSON.stringify(official372);
  assert.ok(!transcription.includes('искажени'), 'Timewarp is «хрономалия» in the Russian client');
  assert.ok(!/Миссия:|Устойчивость/.test(transcription), 'Mission is «Цель», Resilient is «Стойкость» in the Russian client');
});

// Before/after pictures: the card history of the data API, as it answered on 2026-11-19 (trimmed to the picture fields).
const cardHistory = JSON.parse(readFileSync(new URL('./fixtures/card-history-37-0-2-20261119.json', import.meta.url), 'utf8')) as
  Record<string, { data: { versions: unknown[] } }>;
const ARCHIVE = 'https://api.kolodahearthstone.com/uploads/card-history-media/';
const patch3702 = { from: Date.parse('2026-11-03T15:55:00+00:00'), until: null };

test('card versions: "before" is the last archived picture before the patch, "after" the first different one inside it', () => {
  const pictures = (pair: ReturnType<typeof pickVersionPair>) => pair && { before: pair.before, after: pair.after };
  assert.deepEqual(pictures(pickVersionPair(cardHistory.BE_036.data.versions, 'image_url', patch3702, 'https://api.kolodahearthstone.com')), {
    before: `${ARCHIVE}f1d0a999db274d35cbe0007314c676ce0712b33fa8332c3d1ae4aaeab0224958.png`,
    after: `${ARCHIVE}9a947b36a7df4bb529a5e06e51ee2262d2f65663178fd88497aa15e7eb6bbfbc.png`,
  }, 'M.O.T.H.E.R.: 9 mana before, 10 after');
  assert.deepEqual(pictures(pickVersionPair(cardHistory.BG36_362.data.versions, 'card_image', patch3702, 'https://api.kolodahearthstone.com')), {
    before: `${ARCHIVE}6acc7c499a8c7fca0fd53930bcfed62888c7bcbb09b01ed6584017330b44e99f.png`,
    after: `${ARCHIVE}c5a1e1ead804ed3f8c173eec57e2bf43dc293d3abbd225de8e8af960f00e296e.png`,
  });
  // 37.0.0 came out on 2026-10-12 16:55: the history starts a day earlier, but nothing after it before 37.0.2 differs from the next.
  const v3700 = { from: Date.parse('2026-10-12T16:55:00+00:00'), until: patch3702.from };
  assert.equal(pickVersionPair(cardHistory.BE_036.data.versions, 'image_url', v3700, 'https://api.kolodahearthstone.com')?.after,
    `${ARCHIVE}f1d0a999db274d35cbe0007314c676ce0712b33fa8332c3d1ae4aaeab0224958.png`);
  // The window ends at the next patch: a change after it is not this patch's.
  const narrow = { from: patch3702.from, until: Date.parse('2026-11-03T20:00:00Z') };
  assert.equal(pickVersionPair(cardHistory.BE_036.data.versions, 'image_url', narrow, 'https://api.kolodahearthstone.com'), null);
  // A patch older than the history has no "before"; the unverified baseline is never a picture.
  assert.equal(pickVersionPair(cardHistory.BE_036.data.versions, 'image_url',
    { from: Date.parse('2026-10-01T15:55:00+00:00'), until: Date.parse('2026-10-12T16:55:00+00:00') }, 'https://api.kolodahearthstone.com'), null);
  assert.equal(pickVersionPair('nope', 'image_url', patch3702, 'https://api.kolodahearthstone.com'), null);
});

test('card versions: pairs reach the patch entries; an unreachable history leaves every card single and the route answers 200', async () => {
  const entry = (id: string, name: string, mode: 'constructed' | 'battlegrounds', cardId: string | null) => ({
    id, name, sourceName: null, mode, cardId, cardClass: null, cardType: null, renderUrl: null, artwork: null, beforeRenderUrl: null,
    afterRenderUrl: null, format: null, archetypes: [], history: [], subtitle: null, changes: [], note: null,
  });
  const entries = [entry('a', 'Матриарх', 'constructed', 'BE_036'), entry('b', 'Страж', 'battlegrounds', 'BG36_362'),
    entry('c', 'Без карты', 'constructed', null), entry('d', 'Аксессуар', 'battlegrounds', 'BG36_MagicItem_403')];
  const detail = (version: string, publishedAt: string) => ({
    version, build: `${version}.1`, title: `Патч ${version}`, publishedAt, sourceUrl: null, officialUrl: null, changeCount: entries.length,
    summary: null, entries, missingBefore: 0, pictureSections: [], generalChanges: [], meta: null,
  });
  const archive = [detail('37.0.2', '2026-11-03T15:55:00+00:00'), detail('37.0.0', '2026-10-12T16:55:00+00:00')];
  const snapshot = { patches: archive, updatedAt: '2026-11-19T00:00:00.000Z' };
  let active = 0; let peak = 0; const requested: string[] = [];
  const service = createPatchNotesService({
    fetchJson: async () => ({ patches: [] }), patchesUrl: 'x', ttlMs: 1000, loadCardNames: async () => ({}),
    cardHistoryBaseUrl: 'https://api.kolodahearthstone.com/api/v1',
    fetchCardHistory: async url => {
      requested.push(url); active += 1; peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active -= 1;
      const id = url.split('/').pop() as string;
      if (!cardHistory[id]) throw Object.assign(new Error('not found'), { status: 404 });
      return cardHistory[id];
    },
  });
  const [latest] = await service.withCardVersions(snapshot, [archive[0]]);
  const picture = (value: string | null) => value?.slice(ARCHIVE.length, ARCHIVE.length + 8) ?? null;
  assert.deepEqual(latest.entries.map(item => [item.id, picture(item.beforeRenderUrl), picture(item.afterRenderUrl)]), [
    ['a', 'f1d0a999', '9a947b36'], ['b', '6acc7c49', 'c5a1e1ea'], ['c', null, null], ['d', null, null],
  ]);
  assert.deepEqual(requested.filter(url => url.includes('/card-history/')).sort(), [
    'https://api.kolodahearthstone.com/api/v1/card-history/card/BG36_362',
    'https://api.kolodahearthstone.com/api/v1/card-history/card/BG36_MagicItem_403',
    'https://api.kolodahearthstone.com/api/v1/card-history/constructed_card/BE_036',
  ], 'Constructed cards read their own history, Battlegrounds cards theirs; a card without an id is not asked');
  assert.ok(peak >= 2 && peak <= 4, 'requests overlap, but never more than four at once');
  assert.equal(requested.filter(url => url.includes('/card-catalog?')).length, 1, 'a card the dictionary lacks is looked up in the catalog, once');
  await service.withCardVersions(snapshot, [archive[0]]);
  assert.equal(requested.length, 4, 'a patch does not change once out: the pairs and the catalog answers are kept');

  // The history is down: no pictures, no failure, and the patch is asked again later.
  const failing = createPatchNotesService({
    fetchJson: async () => ({ patches: [] }), patchesUrl: 'x', ttlMs: 1000, loadCardNames: async () => ({}),
    cardHistoryBaseUrl: 'https://api.kolodahearthstone.com/api/v1', fetchCardHistory: async () => { throw new Error('down'); },
  });
  const app = express().use('/api', createPatchNotesRouter({ load: async () => snapshot, withCardVersions: failing.withCardVersions }));
  const server = app.listen(0);
  try {
    const { port } = server.address() as { port: number };
    const response = await fetch(`http://127.0.0.1:${port}/api/patch-notes/recent`);
    assert.equal(response.status, 200);
    const body = await response.json() as { patches: { version: string; entries: { beforeRenderUrl: string | null; afterRenderUrl: string | null }[] }[] };
    assert.deepEqual(body.patches.map(patch => patch.version), ['37.0.2', '37.0.0']);
    assert.ok(body.patches.every(patch => patch.entries.every(item => item.beforeRenderUrl === null && item.afterRenderUrl === null)));
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/patch-notes/37.0.0`)).status, 200);
  } finally {
    server.close();
  }
});

test('the page is the two newest patches: each card before → after, no search, filters, contents or version switcher', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { PatchNotesView } = await import('../src/features/PatchNotesView.js');
  const entry = (id: string, name: string, cardId: string | null, mode: 'constructed' | 'battlegrounds', changes: object[], pair = false) => ({
    id, name, sourceName: null, mode, cardId, cardClass: null, cardType: mode === 'battlegrounds' ? 'minion' : 'minion', renderUrl: null,
    artwork: null, format: mode === 'constructed' ? 'standard' : null, archetypes: [], history: [], subtitle: null, note: id === 'matriarch' ? 'Слишком рано.' : null,
    changes, beforeRenderUrl: pair ? `${ARCHIVE}f1d0a999db274d35cbe0007314c676ce0712b33fa8332c3d1ae4aaeab0224958.png` : null,
    afterRenderUrl: pair ? `${ARCHIVE}9a947b36a7df4bb529a5e06e51ee2262d2f65663178fd88497aa15e7eb6bbfbc.png` : null,
  });
  const patch = (version: string, entries: ReturnType<typeof entry>[]) => ({
    version, build: `${version}.1`, title: `Обновление ${version}: балансные изменения`, publishedAt: '2026-11-03T15:55:00+00:00',
    sourceUrl: 'https://hs-manacost.ru/37-0-2/', officialUrl: null, changeCount: entries.length, summary: null, entries, missingBefore: 0,
    pictureSections: [], generalChanges: [{ mode: 'battlegrounds' as const, lines: ['Аберрации больше не встречаются в каждом матче.'] }], meta: null,
  });
  const html = renderToStaticMarkup(createElement(PatchNotesView, { patches: [
    patch('37.0.2', [
      entry('matriarch', 'Матриарх', 'BE_036', 'constructed', [{ label: 'Стоимость', before: 9, after: 10, better: 'lower' }], true),
      entry('hyena', 'Алчная гиена', 'BG21_009', 'battlegrounds', [{ label: 'Уровень таверны', before: 4, after: 5 }]),
      entry('ghost', 'Карта вне каталога', null, 'constructed', [{ label: 'Атака', before: 5, after: 6, better: 'higher' }]),
    ]),
    patch('37.0.0', []),
  ] as never }));
  assert.deepEqual([...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map(match => match[1]), ['Патч 37.0.2', 'Патч 37.0.0']);
  assert.match(html, /<h1[^>]*>Патчноуты Hearthstone<\/h1>/);
  const pair = html.slice(html.indexOf('data-variant="pair"'), html.indexOf('data-variant="single"'));
  assert.match(pair, /<figcaption>До<\/figcaption><img src="\/api\/public-resource\/db\/uploads\/card-history-media\/f1d0a999[^"]*" alt="Матриарх до патча" width="404" height="558"/);
  assert.match(pair, /<figcaption>После<\/figcaption><img src="\/api\/public-resource\/db\/uploads\/card-history-media\/9a947b36/);
  assert.match(pair, /Мана<\/span><span class="hp-plate__values"><s><span class="sr-only">было <\/span>9<\/s>[\s\S]*<b><span class="sr-only">стало <\/span>10<\/b>/);
  assert.match(pair, /Слишком рано\./);
  assert.match(html, /data-variant="single"[\s\S]*Сейчас[\s\S]*Тир/, 'a card without a pair is one current picture and a tier plate');
  assert.match(html, /data-variant="line"[\s\S]*Карта вне каталога[\s\S]*Атака/, 'a card the catalog lacks is one line');
  assert.match(html, /Аберрации больше не встречаются в каждом матче\./, 'general changes are a plain list');
  assert.equal((html.match(/loading="eager"/g) ?? []).length, 3, 'the pictures of the first cards load eagerly');
  assert.equal((html.match(/<figure.*?<\/figure>/g) ?? []).filter(figure => figure.includes('loading="lazy"')).length, 0, 'the first four cards of the page are all there is here');
  for (const gone of ['type="search"', '<select', '<details', 'hp-patch-toc', 'hp-patch-hero', 'Главное в патче', 'Подробнее']) {
    assert.ok(!html.includes(gone), `${gone} is gone from the page`);
  }
});

test('an answer built while the catalog is still being read is cached only briefly', async () => {
  const patch = { version: '37.0.2', build: '37.0.2.1', title: 'Патч', publishedAt: '2026-11-03T15:55:00+00:00', sourceUrl: null, officialUrl: null,
    changeCount: 1, summary: null, entries: [], missingBefore: 0, pictureSections: [], generalChanges: [], meta: null };
  let incomplete = true;
  const app = express().use('/api', createPatchNotesRouter({
    load: async () => ({ patches: [patch], updatedAt: 'x' }), incomplete: () => incomplete,
  }));
  const server = app.listen(0);
  try {
    const { port } = server.address() as { port: number };
    const cache = async (path: string) => (await fetch(`http://127.0.0.1:${port}${path}`)).headers.get('cache-control');
    assert.equal(await cache('/api/patch-notes/recent'), 'public, max-age=10');
    assert.equal(await cache('/api/patch-notes/37.0.2'), 'public, max-age=10');
    incomplete = false;
    assert.match(await cache('/api/patch-notes/recent') ?? '', /max-age=600/);
  } finally {
    server.close();
  }
});
