import assert from 'node:assert/strict';
import express from 'express';
import { buildTipKey, createFirestoneBuildTips, parseFirestoneBuildTips } from '../server/battlegroundBuildTips.js';
import { createBattlegroundBuildsRouter } from '../server/battlegroundBuildsPublicRoutes.js';
import { parsePublicBattlegroundBuilds } from '../apps/public-web/lib/publicBattlegroundBuildsData.js';

// Firestone's file: one entry per build with its community tips; a build is matched by its name or its compId.
const FILE = [
  { compId: 'demon_self_damage', name: 'Demon Self Damage', tips: [
    { author: 'slyders', language: 'enUS', tip: 'Cycle <b>Demons</b>  early.', whenToCommit: 'Wrath Weaver + Eredar', date: '2026-10-17' },
    { author: 'other', language: 'frFR', tip: 'Pas en anglais', date: '2026-11-01' },
    { author: 'old', language: 'enUS', tip: 'An older tip', date: '2026-01-02' },
  ] },
  { compId: 'murloc_spell', name: '', tips: [{ author: 'slyders', tip: 'Spells.', date: 'soon' }] },
  { compId: 'empty', name: 'Empty', tips: [] },
];

assert.equal(buildTipKey('Demon Self Damage'), buildTipKey('demon_self_damage'));
assert.equal(buildTipKey('Murloc_Spell'), 'murlocspell');
const parsed = parseFirestoneBuildTips(FILE);
assert.deepEqual(parsed.get('demonselfdamage'), [
  { author: 'slyders', text: 'Cycle Demons early.', whenToCommit: 'Wrath Weaver + Eredar', date: '2026-10-17' },
  { author: 'old', text: 'An older tip', whenToCommit: null, date: '2026-01-02' },
], 'English tips only, tags out, newest first');
assert.deepEqual(parsed.get('murlocspell'), [{ author: 'slyders', text: 'Spells.', whenToCommit: null, date: null }], 'matched by compId; a bad date dropped');
assert.equal(parsed.has('empty'), false);

// The reader never holds a caller: the first call starts the read and answers with what it has.
let reads = 0;
let now = 0;
const tips = createFirestoneBuildTips({ now: () => now, fetchImpl: async () => { reads += 1; return Response.json(FILE); } });
assert.deepEqual(tips.tipsFor('Demon Self Damage'), []);
await tips.settled();
assert.equal(tips.tipsFor('Demon Self Damage').length, 2);
assert.equal(reads, 1, 'read once for six hours');
now += 6 * 3_600_000;
const broken = createFirestoneBuildTips({ now: () => now, fetchImpl: async () => new Response('nope', { status: 500 }) });
broken.tipsFor('x');
await broken.settled();
assert.deepEqual(broken.tipsFor('Demon Self Damage'), [], 'an unreadable file gives no tips, not an error');

// The open strategies carry the tips of their build; the HSReplay compositions none.
const raw = (source: string) => ({ list: 'strategies', source, fetchedAt: '2026-12-04T06:00:00Z',
  tiers: { S: [{ key: 'fx-demon', title: 'Demon Self Damage', coreCards: [{ id: 'BG_1', dbfId: 1, ruName: 'Карта' }] }] } });
const app = express();
app.use('/api', createBattlegroundBuildsRouter({
  loadSource: async list => raw(list === 'strategies' ? 'firestone' : 'hsreplay'), fallbackDir: null,
  tipsFor: title => parsed.get(buildTipKey(title)) ?? [],
}));
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const address = server.address();
assert.ok(address && typeof address === 'object');
try {
  const strategies = await (await fetch(`http://127.0.0.1:${address.port}/api/bg/tier-lists/public?list=strategies`)).json();
  assert.equal(strategies.builds[0].tips[0].author, 'slyders');
  const compositions = await (await fetch(`http://127.0.0.1:${address.port}/api/bg/tier-lists/public?list=compositions`)).json();
  assert.equal(compositions.builds[0].tips, undefined);
  // The page parser keeps them, field by field.
  assert.deepEqual(parsePublicBattlegroundBuilds(strategies, 'strategies')?.builds[0].tips?.[0],
    { author: 'slyders', text: 'Cycle Demons early.', whenToCommit: 'Wrath Weaver + Eredar', date: '2026-10-17' });
} finally {
  await new Promise(resolve => server.close(resolve));
}
console.log('battleground build tips tests passed');
