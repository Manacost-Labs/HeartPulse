import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import express from 'express';
import { createCardAssembleRouter, projectCardAssemble, projectCardAssembleList, type CardAssembleListPayload } from '../server/modules/constructedCards/public.js';
import {
  assembleBestBase, isAssembleCard, type AssembleBase, type CardAssembleData, type CardAssembleListData,
} from '../src/modules/constructedCards/model/cardAssemble.js';

// Contract fixture of hs-data-api #136 (`/v1/hsreplay/assemble`, F3TCH3R): shape per the contract, numbers illustrative except Cairne's.
const CONTRACT = JSON.parse(readFileSync(new URL('./fixtures/card-assemble-contract-be044.json', import.meta.url), 'utf8'));

// Projection: Russian names, one text locale, donors only where the upstream sent them.
const projected = projectCardAssemble(CONTRACT);
assert.ok(projected);
assert.equal(projected.cardId, 'BE_044');
assert.equal(projected.format, 'standard');
assert.equal(projected.state, 'ok');
assert.equal(projected.sourceUrl, 'https://hsreplay.net/cards/assemble-pools/');
assert.equal(projected.originalClassOnly, true);
assert.equal(projected.basesTotal, 38);
assert.equal(projected.winRate, 51.2);
assert.deepEqual(projected.bases.map(base => base.card.cardId), ['TIME_100', 'BT_716', 'CORE_EX1_011']);
assert.equal(projected.bases[0].card.name, 'Смотритель песочных часов');
assert.equal(projected.bases[0].donorsTotal, 41);
assert.equal(projected.bases[1].donors, null);
assert.equal(projected.bases[0].donors?.length, 4);
const cairne = projected.bases[0].donors![0];
assert.equal(cairne.card.cardId, 'CORE_EX1_110');
assert.deepEqual(cairne.options.map(option => option.half), ['effect', 'trigger']);
assert.deepEqual(cairne.options[0], {
  half: 'effect',
  text: { trigger: 'В конце вашего хода', effect: 'призывает Бейна Кровавое Копыто 5/5.', locale: 'ru' },
  pickRate: 84.3, winRate: 69.5, picks: 398, lowSample: false, undervalued: false,
});
assert.equal(cairne.options[1].lowSample, true);
// `text.ru: null` falls back to English, flagged by the locale.
const duck = projected.bases[0].donors![2];
assert.deepEqual(duck.options[1].text, { trigger: 'Deathrattle:', effect: 'Summon a 1/1 Duckling.', locale: 'en' });
assert.equal(JSON.stringify(projected).includes('"name_ru"'), false);

// No text in either locale: the text is null.
const noText = structuredClone(CONTRACT);
noText.data.bases[0].donors[0].options[0].text = { ru: null, en: null };
assert.equal(projectCardAssemble(noText)?.bases[0].donors?.[0].options[0].text, null);

// Untrusted body: bad fields are dropped or nulled, the answer survives.
const hostile = structuredClone(CONTRACT);
hostile.data.stats.source_url = 'https://evil.example/';
hostile.data.bases[0].donors[0].options[0].half = 'x';
hostile.data.bases[0].donors[1].pick_rate = 140;
hostile.data.bases[0].donors[1].win_rate = -3;
hostile.data.bases[0].donors[1].picks = 1.5;
hostile.data.bases[0].donors[2].options[0].text.ru.effect = 'я'.repeat(401);
hostile.data.bases.push({ card: { card_id: '<script>', dbf_id: 1, name: 'x' }, donors: null });
hostile.data.bases.push({ card: { card_id: 'OK_CARD', dbf_id: 2 ** 60, name: 'x' }, donors: null });
hostile.data.bases[0].donors.push({ card: { card_id: 'a b', dbf_id: 5 }, options: [] });
const cleaned = projectCardAssemble(hostile);
assert.ok(cleaned);
assert.equal(cleaned.sourceUrl, null);
assert.equal(cleaned.bases.length, 3);
assert.deepEqual(cleaned.bases[0].donors?.map(donor => donor.card.cardId), ['JAIL_007', 'EDR_492', 'BE_550'], 'the donor with a broken half is dropped');
assert.equal(cleaned.bases[0].donors![0].pickRate, null);
assert.equal(cleaned.bases[0].donors![0].winRate, null);
assert.equal(cleaned.bases[0].donors![0].picks, null);
assert.equal(cleaned.bases[0].donors![1].options[0].text?.locale, 'en', 'an over-long ru text falls back to en');

// A donor has exactly two different halves, effect first; anything else drops the donor.
const halves = structuredClone(CONTRACT);
const donors = halves.data.bases[0].donors;
donors[0].options = [donors[0].options[0]];
donors[1].options = [donors[1].options[0], donors[1].options[0]];
donors[2].options = [donors[2].options[1], donors[2].options[0]];
donors[3].options[0].half = 'x';
const twoHalves = projectCardAssemble(halves)?.bases[0].donors;
assert.deepEqual(twoHalves?.map(donor => donor.card.cardId), ['EDR_492']);
assert.deepEqual(twoHalves?.[0].options.map(option => option.half), ['effect', 'trigger']);
const extra = structuredClone(CONTRACT);
const [d0, d1, d2] = extra.data.bases[0].donors;
d0.options = [d0.options[0], d0.options[1], d0.options[0]];
d1.options = [d1.options[0], d1.options[0]];
d2.options = [d2.options[0], d2.options[1], { half: 'x' }];
assert.deepEqual(projectCardAssemble(extra)?.bases[0].donors?.map(donor => donor.card.cardId), ['BE_550'], 'three or doubled options drop the donor');
for (const donor of projected.bases[0].donors!) assert.equal(donor.options.length, 2);

// The answer must be for the requested card and format (the id may be the dbf id too).
assert.ok(projectCardAssemble(CONTRACT, { cardId: 'BE_044', format: 'standard' }));
assert.ok(projectCardAssemble(CONTRACT, { cardId: 'be_044', format: 'standard' }));
assert.ok(projectCardAssemble(CONTRACT, { cardId: '128892', format: 'standard' }));
assert.equal(projectCardAssemble(CONTRACT, { cardId: 'BE_045', format: 'standard' }), null);
assert.equal(projectCardAssemble(CONTRACT, { cardId: 'BE_044', format: 'wild' }), null);
assert.equal(projectCardAssemble(CONTRACT, { cardId: '128893', format: 'standard' }), null);
const flood = structuredClone(CONTRACT);
flood.data.bases = Array.from({ length: 1000 }, (_, index) => ({ ...CONTRACT.data.bases[1], card: { ...CONTRACT.data.bases[1].card, dbf_id: index + 1 } }));
flood.data.bases[0].donors = Array.from({ length: 500 }, () => CONTRACT.data.bases[0].donors[0]);
const capped = projectCardAssemble(flood);
assert.equal(capped?.bases.length, 300);
assert.equal(capped?.bases[0].donors?.length, 200);
assert.equal(projectCardAssemble(null), null);
assert.equal(projectCardAssemble({ data: { ...CONTRACT.data, format: 'twist' } }), null);
assert.equal(projectCardAssemble({ data: { ...CONTRACT.data, card: { card_id: '../x', dbf_id: 1 } } }), null);

// List projection: live slices of /v1/hsreplay/assemble/cards, allowlist, no empty answer.
const LIST = JSON.parse(readFileSync(new URL('./fixtures/card-assemble-list-standard.json', import.meta.url), 'utf8'));
const LIST_WILD = JSON.parse(readFileSync(new URL('./fixtures/card-assemble-list-wild.json', import.meta.url), 'utf8'));
const listed = projectCardAssembleList(LIST, 'standard');
assert.ok(listed);
// The server and client types are assignable to each other.
const asClient: CardAssembleListData = listed;
const asServer: CardAssembleListPayload = asClient;
assert.equal(asServer.cards.length, 13);
assert.deepEqual(listed.cards.map(row => row.card.cardId), LIST.data.map((row: { card: { card_id: string } }) => row.card.card_id), 'source order');
const rever = listed.cards.find(row => row.card.cardId === 'BE_044');
assert.deepEqual(rever && [rever.card.name, rever.card.cardClass, rever.basesTotal, rever.state], ['РЕ-3-ВЕР', 'NEUTRAL', 38, 'ok']);
assert.equal(listed.checkedAt, LIST.meta.fetched_at);
assert.equal(listed.stale, false);
assert.equal(JSON.stringify(listed).includes('name_ru'), false);
assert.equal(JSON.stringify(listed).includes('"type"'), false);
assert.equal(JSON.stringify(listed).includes('formats'), false);
const hostileList = structuredClone(LIST);
hostileList.data[0].win_rate = 140;
hostileList.data[1].bases_total = 1001;
hostileList.data[2].state = 'Bad State';
hostileList.data[3].card.card_id = '<x>';
hostileList.data[4].card.dbf_id = 2 ** 60;
hostileList.data[5].formats = ['wild'];
hostileList.data[6].card.name_ru = null;
hostileList.data.push(...Array.from({ length: 60 }, (_, index) => ({ ...structuredClone(LIST.data[0]), card: { ...LIST.data[0].card, card_id: `EXTRA_${index}`, dbf_id: 90000 + index } })));
const cleanList = projectCardAssembleList(hostileList, 'standard');
assert.ok(cleanList);
assert.equal(cleanList.cards.length, 40, 'capped');
assert.deepEqual(cleanList.cards.slice(0, 3).map(row => [row.winRate, row.basesTotal, row.state]), [[null, hostileList.data[0].bases_total, 'ok'], [hostileList.data[1].win_rate, null, 'ok'], [hostileList.data[2].win_rate, hostileList.data[2].bases_total, 'failed']]);
assert.equal(cleanList.cards[3].card.cardId, hostileList.data[6].card.card_id, 'broken id, broken dbf and the other format are dropped');
assert.equal(cleanList.cards[3].card.name, hostileList.data[6].card.name, 'English name without name_ru');
assert.equal(projectCardAssembleList({ data: [], meta: {} }, 'standard'), null);
assert.equal(projectCardAssembleList({ data: 'x' }, 'standard'), null);
assert.equal(projectCardAssembleList(LIST, 'classic'), null);

// Router: one upstream read per card, format and base inside the cache window.
const requested: string[] = [];
let now = 0;
let failUpstream = false;
let emptyList = false;
const app = express();
app.use('/api', createCardAssembleRouter({
  request: async path => {
    requested.push(path);
    if (failUpstream) throw new Error('down');
    if (path.startsWith('/v1/hsreplay/assemble/cards')) {
      return new Response(JSON.stringify(emptyList ? { data: [], meta: {} } : path.includes('format=wild') ? LIST_WILD : LIST), { status: 200 });
    }
    if (path.includes('card=CORE_EX1_110')) return new Response('{"detail":"not assemble"}', { status: 404 });
    if (path.includes('card=BE_045')) return new Response('{"detail":"oops"}', { status: 500 });
    if (path.includes('card=BE_046')) return new Response('{"data":{}}', { status: 200 });
    if (path.includes('card=BE_047') || path.includes('format=wild')) return new Response(JSON.stringify(CONTRACT), { status: 200 });
    return new Response(JSON.stringify(CONTRACT), { status: 200, headers: { 'Content-Type': 'application/json' } });
  },
  cacheMs: 1_000,
  now: () => now,
  onError: () => undefined,
}));
const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
const address = server.address();
assert.ok(address && typeof address === 'object');
const root = `http://127.0.0.1:${address.port}/api`;

try {
  const first = await fetch(`${root}/card-assemble/standard/BE_044`);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'public, max-age=300, stale-while-revalidate=600');
  const body = await first.json();
  assert.equal(body.bases.length, 3);
  assert.equal(body.bases[0].donors[0].options[0].text.effect, 'призывает Бейна Кровавое Копыто 5/5.');
  await fetch(`${root}/card-assemble/standard/BE_044`);
  await fetch(`${root}/card-assemble/standard/BE_044?base=top`);
  assert.deepEqual(requested, ['/v1/hsreplay/assemble?card=BE_044&format=standard&base=top']);
  assert.equal((await fetch(`${root}/card-assemble/standard/BE_044?base=121051`)).status, 200);
  assert.equal(requested[1], '/v1/hsreplay/assemble?card=BE_044&format=standard&base=121051');

  // Bad parameters never reach the upstream.
  const before = requested.length;
  for (const path of ['twist/BE_044', 'standard/..%2Fadmin', 'standard/BE_044?base=abc', 'standard/BE_044?base=12.5', 'standard/BE_044?base=-1',
    'standard/BE_044?base=top&base=1', 'standard/BE_044?base=99999999999999999999', 'standard/%3Cscript%3E']) {
    const rejected = await fetch(`${root}/card-assemble/${path}`);
    assert.equal(rejected.status, 404, path);
    assert.equal(rejected.headers.get('cache-control'), 'no-store', path);
  }
  assert.equal(requested.length, before);

  // Upstream 404 is 404; a cold 500 or contract mismatch is 503 with Retry-After.
  assert.equal((await fetch(`${root}/card-assemble/standard/CORE_EX1_110`)).status, 404);
  // A valid answer for another card or format is a contract mismatch and is never cached.
  for (const path of ['standard/BE_047', 'wild/BE_044']) {
    assert.equal((await fetch(`${root}/card-assemble/${path}`)).status, 503, path);
  }
  failUpstream = true;
  assert.equal((await fetch(`${root}/card-assemble/standard/BE_047`)).status, 503, 'not cached');
  failUpstream = false;
  for (const id of ['BE_045', 'BE_046']) {
    const cold = await fetch(`${root}/card-assemble/standard/${id}`);
    assert.equal(cold.status, 503, id);
    assert.equal(cold.headers.get('retry-after'), '30');
    assert.equal(cold.headers.get('cache-control'), 'no-store');
  }

  // List: 13 cards, one upstream read per format inside the cache window, nothing else reaches the upstream.
  const listBefore = requested.length;
  const standardList = await fetch(`${root}/card-assemble/standard`);
  assert.equal(standardList.status, 200);
  assert.equal(standardList.headers.get('cache-control'), 'public, max-age=300, stale-while-revalidate=600');
  const standardBody = await standardList.json() as CardAssembleListData;
  assert.equal(standardBody.cards.length, 13);
  assert.deepEqual(standardBody.cards.find(row => row.card.cardId === 'BE_044'), { card: { cardId: 'BE_044', dbfId: 128892, name: 'РЕ-3-ВЕР', cost: 3, cardClass: 'NEUTRAL', rarity: 'COMMON' }, state: 'ok', basesTotal: 38, winRate: LIST.data[1].win_rate });
  await fetch(`${root}/card-assemble/standard`);
  assert.deepEqual(requested.slice(listBefore), ['/v1/hsreplay/assemble/cards?format=standard']);
  const classic = await fetch(`${root}/card-assemble/classic`);
  assert.equal(classic.status, 404);
  assert.equal(classic.headers.get('cache-control'), 'no-store');
  assert.equal(requested.length, listBefore + 1, 'an unknown format never reaches the upstream');
  // An empty list is a contract mismatch: 503 cold (not cached), the last answer when there is one.
  emptyList = true;
  const emptyCold = await fetch(`${root}/card-assemble/wild`);
  assert.equal(emptyCold.status, 503);
  assert.equal(emptyCold.headers.get('retry-after'), '30');
  assert.equal(emptyCold.headers.get('cache-control'), 'no-store');
  now = 100_000;
  assert.equal(((await (await fetch(`${root}/card-assemble/standard`)).json()) as CardAssembleListData).cards.length, 13, 'the last answer is kept');
  emptyList = false;
  now = 100_001;
  const wildList = await fetch(`${root}/card-assemble/wild`);
  assert.equal(wildList.status, 200);
  assert.equal(((await wildList.json()) as CardAssembleListData).format, 'wild');
  now = 0;

  // A failed refresh keeps the last answer; a cold failure is 503.
  failUpstream = true;
  now = 5_000;
  assert.equal((await fetch(`${root}/card-assemble/standard/BE_044`)).status, 200);
  const cold = await fetch(`${root}/card-assemble/wild/BE_044?base=121051`);
  assert.equal(cold.status, 503);
  assert.equal(cold.headers.get('retry-after'), '30');
} finally {
  await new Promise(resolve => server.close(resolve));
}

// Detection by the keyword in the Russian or English text; literals of the 13 cards are from HSJ ruRU/enUS (2026-11-19).
const HSJ_TEXTS = JSON.parse(readFileSync(new URL('./fixtures/card-assemble-hsj-texts.json', import.meta.url), 'utf8')) as Record<string, { ru: string; en: string }>;
assert.equal(Object.keys(HSJ_TEXTS).length, 13);
for (const [id, texts] of Object.entries(HSJ_TEXTS)) {
  assert.equal(isAssembleCard({ text: { ru: texts.ru, en: null } }), true, `${id} ru`);
  assert.equal(isAssembleCard({ text: { ru: null, en: texts.en } }), true, `${id} en`);
}
assert.equal(isAssembleCard({ text: { ru: HSJ_TEXTS.BE_740.ru, en: null } }), true, 'Вы <b>собираете</b>');
assert.equal(isAssembleCard({ mechanics: ['BATTLECRY', 'ASSEMBLE'], text: null }), true);
assert.equal(isAssembleCard({ text: { ru: '<b>Раскопка</b> сокровища.', en: '<b>Excavate</b> a treasure.' }, mechanics: ['EXCAVATE'] }), false);
assert.equal(isAssembleCard({ text: { ru: 'Собирает всё, что плохо лежит.', en: 'Assemble your team.' } }), false, 'plain words are not the keyword');
// The server's card seed has the text without markup: the keyword is found by what it assembles.
for (const plain of ['Боевой клич: собирает существо за (4).', 'Собирает существо. Оно стоит на (2) меньше.', 'Собирает механизм. Вы получаете «Форсаж».',
  'Вы собираете существо с «Провокацией». Оно получает +2/+3.', 'Боевой клич: вы собираете зверя.', 'Серия приемов: собирает существо другого класса.']) {
  assert.equal(isAssembleCard({ text: { ru: plain, en: null } }), true, plain);
}
assert.equal(isAssembleCard({ text: { ru: null, en: 'Battlecry: Assemble a minion.' } }), true);
// The guard of the plain-text keyword: a word inside another word, a missing object or a disassembly is not the keyword.
for (const plain of ['Собирает всё, что плохо лежит.', 'Пересобирает существо из запчастей.', 'Не собирает ничего. Существо уходит.',
  'Собирает команду для боя.', 'Берёт существо, а не собирает.']) {
  assert.equal(isAssembleCard({ text: { ru: plain, en: null } }), false, plain);
}
for (const plain of ['Disassemble a minion.', 'Reassemble a minion.', 'Assemble your team.', 'Gather a minion.']) {
  assert.equal(isAssembleCard({ text: { ru: null, en: plain } }), false, plain);
}
assert.equal(isAssembleCard({ text: { ru: '<b>Боевой клич:</b> собирает существо.', en: null } }), true, 'markup before the word does not hide it');
assert.equal(isAssembleCard({ text: { ru: '<b>Собирательство</b> 2', en: null } }), false);
assert.equal(isAssembleCard({ text: { ru: '<b>Боевой клич:</b> наносит 2 ед. урона.', en: null }, mechanics: ['BATTLECRY'] }), false);
assert.equal(isAssembleCard(null), false);

// The card page's block names the best base: the highest winrate among real samples, none without one.
const base = projected.bases[0] as AssembleBase;
const baseWith = (cardId: string, winRate: number | null, lowSample: boolean): AssembleBase => ({ ...base, card: { ...base.card, cardId }, winRate, lowSample });
const assembled = (bases: AssembleBase[]) => ({ ...projected, bases }) as unknown as CardAssembleData;
assert.equal(assembleBestBase(assembled([baseWith('A', 51, false), baseWith('B', 70, true), baseWith('C', 55, false)]))?.card.cardId, 'C');
assert.equal(assembleBestBase(assembled([baseWith('A', 70, true), baseWith('B', null, false)])), null);
assert.equal(assembleBestBase(assembled([])), null);

// Full donor pool of hs-data-api #160/#161: `bases[].donor_pool[]` and `data.donor_pool_status`.
const poolCard = (id: string, dbf: number, cardClass: string, name = id) => ({ card_id: id, dbf_id: dbf, name, name_ru: name, card_class: cardClass, cost: 4, type: 'MINION', rarity: 'COMMON' });
const half = (kind: string, trigger: string, effect: string) => ({ half: kind, text: { ru: { trigger, effect }, en: { trigger: 't', effect: 'e' } } });
const pool = (id: string, dbf: number, cardClass: string, hasStats: boolean) => ({
  card: poolCard(id, dbf, cardClass), has_stats: hasStats,
  options: [half('effect', 'В конце вашего хода', `эффект ${id}`), half('trigger', `условие ${id}`, 'существа в руке получают +1/+1.')],
});
const poolBody = (state: string, poolRows: unknown, classDependent = true) => {
  const copy = structuredClone(CONTRACT);
  copy.data.donor_pool_status = { state, class_dependent: classDependent, player_class: null, observed_pairs: 10, uncovered_pairs: 0, uncovered_offer_share: 0 };
  copy.data.bases[0].donor_pool = poolRows;
  return copy;
};
const poolRows = [
  pool('CORE_EX1_110', 69667, 'NEUTRAL', true),
  pool('MAGE_ONE', 9001, 'MAGE', false),
  pool('ROGUE_ONE', 9002, 'ROGUE', false),
  pool('NEUTRAL_TWO', 9003, 'NEUTRAL', false),
];

// Projection: the pool and its status pass the allowlist, with Russian texts and no statistics fields.
const withPool = projectCardAssemble(poolBody('ok', poolRows));
assert.equal(withPool?.donorPoolStatus?.state, 'ok');
assert.equal(withPool?.donorPoolStatus?.classDependent, true);
assert.deepEqual(withPool?.bases[0].donorPool?.map(donor => [donor.card.cardId, donor.hasStats]), [['CORE_EX1_110', true], ['MAGE_ONE', false], ['ROGUE_ONE', false], ['NEUTRAL_TWO', false]]);
assert.equal(withPool?.bases[0].donorPool?.[1]?.options[0]?.text?.effect, 'эффект MAGE_ONE');
assert.deepEqual(Object.keys(withPool?.bases[0].donorPool?.[1] ?? {}).sort(), ['card', 'hasStats', 'options']);
assert.equal(withPool?.bases[1].donorPool, null, 'only the requested base carries a pool');

// Not ok, absent or hostile: no pool, the rest of the answer as before.
assert.equal(projectCardAssemble(poolBody('mismatch', poolRows))?.bases[0].donorPool, null);
assert.equal(projectCardAssemble(poolBody('unavailable', poolRows))?.bases[0].donorPool, null);
assert.equal(projectCardAssemble(poolBody('ok', 'garbage'))?.bases[0].donorPool, null);
assert.equal(projectCardAssemble(poolBody('ok', []))?.bases[0].donorPool, null);
assert.equal(projectCardAssemble(CONTRACT)?.donorPoolStatus, null);
assert.equal(projectCardAssemble(CONTRACT)?.bases[0].donors?.length, projectCardAssemble(poolBody('ok', poolRows))?.bases[0].donors?.length);
// One unreadable entry among valid ones makes the whole pool untrustworthy: no pool at all, never a shorter one.
const withBroken = (broken: unknown) => projectCardAssemble(poolBody('ok', [poolRows[0], broken, poolRows[1]]));
assert.equal(withBroken({ ...poolRows[0], options: [poolRows[0]?.options[0]] })?.bases[0].donorPool, null, 'one half');
assert.equal(withBroken({ ...poolRows[2], has_stats: 'yes' })?.bases[0].donorPool, null, 'has_stats is not a boolean');
assert.equal(withBroken({ ...poolRows[2], options: [poolRows[2]?.options[0], poolRows[2]?.options[0]] })?.bases[0].donorPool, null, 'two equal halves');
assert.equal(withBroken({ has_stats: true, options: poolRows[2]?.options })?.bases[0].donorPool, null, 'no card');
assert.equal(withBroken(null)?.bases[0].donorPool, null, 'not an object');
assert.equal(withBroken(poolRows[3])?.bases[0].donorPool?.length, 3, 'valid entries are kept whole');
assert.equal(projectCardAssemble(poolBody('ok', Array.from({ length: 801 }, (_, index) => pool(`FLOOD_${index}`, 20000 + index, 'MAGE', false))))?.bases[0].donorPool, null, 'a flood is not trimmed to look complete');
const state = projectCardAssemble(poolBody('weird', poolRows));
assert.equal(state?.donorPoolStatus, null);
assert.equal(state?.bases[0].donorPool, null);

// Stale-while-revalidate: an expired answer is served at once, renewed in the background by one read per key, and a failed renewal keeps it.
{
  let clock = 0;
  let calls = 0;
  let version = 1;
  let release: (() => void) | null = null;
  let upstreamFails = false;
  const errors: unknown[] = [];
  const swrApp = express();
  swrApp.use('/api', createCardAssembleRouter({
    request: async () => {
      calls += 1;
      const gate = new Promise<void>(resolve => { release = resolve; });
      if (calls > 1) await gate;
      if (upstreamFails) throw new Error('down');
      return new Response(JSON.stringify(version === 1 ? LIST : { ...LIST, data: LIST.data.slice(0, 2) }), { status: 200 });
    },
    cacheMs: 1_000,
    now: () => clock,
    onError: error => errors.push(error),
  }));
  const swrServer = swrApp.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => { swrServer.once('listening', resolve); swrServer.once('error', reject); });
  const swrAddress = swrServer.address();
  assert.ok(swrAddress && typeof swrAddress === 'object');
  const swrUrl = `http://127.0.0.1:${swrAddress.port}/api/card-assemble/standard`;
  const cardsOf = async () => ((await (await fetch(swrUrl)).json()) as CardAssembleListData).cards.length;
  const settle = () => new Promise(resolve => setTimeout(resolve, 20));
  try {
    assert.equal(await cardsOf(), 13, 'cold read waits for the upstream');
    // Expired: the old answer comes at once while the renewal is still waiting; many readers start one renewal.
    version = 2;
    clock = 5_000;
    assert.deepEqual(await Promise.all([cardsOf(), cardsOf(), cardsOf()]), [13, 13, 13]);
    assert.equal(calls, 2, 'one background read per key');
    assert.equal(await cardsOf(), 13, 'the old answer until the renewal lands');
    assert.equal(calls, 2);
    (release as (() => void) | null)?.();
    await settle();
    assert.equal(await cardsOf(), 2, 'the renewed answer');
    assert.equal(calls, 2, 'fresh again: no further read');
    // A failed renewal keeps the cache; the next expired request tries again.
    upstreamFails = true;
    clock = 10_000;
    assert.deepEqual(await Promise.all([cardsOf(), cardsOf(), cardsOf()]), [2, 2, 2]);
    (release as (() => void) | null)?.();
    await settle();
    assert.equal(errors.length, 1, 'one failed read is reported once, not once per waiting reader');
    assert.equal(calls, 3);
    assert.equal(await cardsOf(), 2, 'a failed renewal does not spoil the cache');
    (release as (() => void) | null)?.();
    await settle();
    assert.equal(calls, 4, 'retried after the failure');
    upstreamFails = false;
    version = 1;
    assert.equal(await cardsOf(), 2, 'still the old answer while the recovered upstream is read');
    (release as (() => void) | null)?.();
    await settle();
    assert.equal(await cardsOf(), 13, 'renewed once the upstream is back');
  } finally {
    (release as (() => void) | null)?.();
    await new Promise(resolve => swrServer.close(resolve));
  }
}
