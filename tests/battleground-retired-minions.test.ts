import assert from 'node:assert/strict';
import { battlegroundBuildsOutdated, battlegroundRetiredMinionsOf } from '../server/battlegroundRetiredMinions.js';

// HearthstoneJSON after the 1 December 2026 patch (build 258741): Вечный рыцарь left the tavern, Тит Ривендер stayed,
// Хрономальный Тухлопуз is a Timewarped card (its own shop), a hero and a spell are not minions of the tavern.
const cards = [
  { dbfId: 95261, id: 'BG25_008', type: 'MINION', set: 'BATTLEGROUNDS', techLevel: 2, name: 'Вечный рыцарь' },
  { dbfId: 95262, id: 'BG25_008_G', type: 'MINION', set: 'BATTLEGROUNDS', techLevel: 2, name: 'Вечный рыцарь' },
  { dbfId: 97408, id: 'BG25_354', type: 'MINION', set: 'BATTLEGROUNDS', techLevel: 5, isBattlegroundsPoolMinion: true },
  { dbfId: 97409, id: 'BG25_354_G', type: 'MINION', set: 'BATTLEGROUNDS', techLevel: 5, isBattlegroundsPoolMinion: true },
  { dbfId: 127735, id: 'BG34_Giant_590', type: 'MINION', set: 'BATTLEGROUNDS', techLevel: 3, battlegroundsTimewarpCard: 1 },
  { dbfId: 136099, id: 'BG37_HERO_300', type: 'HERO', set: 'BATTLEGROUNDS' },
  { dbfId: 134600, id: 'BG37_320', type: 'BATTLEGROUND_SPELL', set: 'BATTLEGROUNDS', techLevel: 4 },
  { dbfId: 1, id: 'CS2_231', type: 'MINION', set: 'CORE', cost: 0 },
];
const retired = battlegroundRetiredMinionsOf(cards);
assert.deepEqual([...retired].sort(), [95261, 95262], 'a minion out of the pool, plain and golden, and nothing else');
assert.equal(battlegroundRetiredMinionsOf(null).size, 0);

const build = (...dbfIds: number[]) => ({ coreCards: dbfIds.slice(0, 1).map(dbfId => ({ dbfId })), additionalCards: dbfIds.slice(1).map(dbfId => ({ dbfId })) });
const knight = build(97408, 95261);
const titus = build(97408);
const timewarped = build(127735, 97408);

// Half of the builds or more with a retired minion: the list is from before the patch.
assert.equal(battlegroundBuildsOutdated([knight, titus], retired), true);
assert.equal(battlegroundBuildsOutdated([knight, titus, timewarped], retired), false, 'one stray build does not condemn a list');
assert.equal(battlegroundBuildsOutdated([titus, timewarped], retired), false);
// The subscriber's tier-list answer has its builds by tier.
assert.equal(battlegroundBuildsOutdated({ list: 'strategies', tiers: { S: [knight], A: [build(95262)], B: [titus] } }, retired), true);
assert.equal(battlegroundBuildsOutdated({ tiers: { S: [] } }, retired), false, 'no builds, nothing to judge');
// Before HearthstoneJSON is downloaded nothing is retired.
assert.equal(battlegroundBuildsOutdated([knight], new Set()), false);

console.log('battleground retired minions: ok');
