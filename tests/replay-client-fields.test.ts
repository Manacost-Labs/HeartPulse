// What the client draws beside the cards (summary `clientFields`): the corpse counters, triggers and the rope of a
// Constructed game, the tavern's prices. The rules are those of the app's import filter, line for line.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sanitizeReplayText, type SanitizedReplay } from '../server/modules/replayShares/public.js';

const sample = (path: string) => readFileSync(new URL(`./fixtures/replay-shares/${path}.hpr`, import.meta.url), 'utf8');
const accepted = (text: string): SanitizedReplay => {
  const result = sanitizeReplayText(text, new Set());
  assert.ok(!('code' in result), `refused: ${JSON.stringify(result)}`);
  return result;
};

// The sha256 of what the site stored for these files before it knew the client fields (434c45c).
const STORED_BEFORE = {
  'battlegrounds-5th': '575e6b0484c2e645a05bfdce8230feeb1894615569b9843b9837ad95cda5792f',
  'battlegrounds-steps': '324ae941658b7c80b945d03da44465d0598c25472157bee3de98645762450acd',
  'duos-partner': '912d8518b5399a8b13a0cd9b1bc62efaa798dc1d3137b042145fd522dfc64367',
  'constructed-win': 'de36c53addb6aa447c9e0d76a2a51327f3e908358136eb849421b16b4269a361',
  'synthetic-constructed': 'de0f73de5d1b2c03a272731f9bf127f5d00687a44a0bf7c3ae4b9d26d7d16712',
};

for (const [name, sha256] of Object.entries(STORED_BEFORE)) {
  test(`${name}: a file recorded before the client fields is stored byte for byte as before`, () => {
    const { text } = accepted(sample(`before-client-fields/${name}`));
    assert.equal(createHash('sha256').update(text).digest('hex'), sha256);
    assert.doesNotMatch(text, /clientFields/);
  });
}

// ---- Constructed -----------------------------------------------------------------------------------------------------

const constructed = (lines: string[], summary: Record<string, unknown> = { mode: 'Ranked', clientFields: true }) =>
  ['HPR4', JSON.stringify({ kind: 'constructed', summary }), ...lines, ''].join('\n');
const battlegrounds = (lines: string[], summary: Record<string, unknown> = { mode: 'Battlegrounds', clientFields: true }) =>
  [summary.mode === 'Duos' ? 'HPR5' : 'HPR4', JSON.stringify({ kind: 'battlegrounds', summary }), ...lines, 'G {"rounds":[],"lobby":[]}', ''].join('\n');
const events = (text: string) => accepted(text).text.split('\n').slice(2).filter(line => line && !line.startsWith('G '));
const refusedLine = (text: string, line: number, message: string) =>
  assert.deepEqual(sanitizeReplayText(text, new Set()), { code: 'INVALID_LINE', line }, message);

test('Constructed: corpse counters, triggers and the rope are kept as recorded', () => {
  const lines = [
    'T 1 L 0', 'E 1 L PLAY 0 HERO_11 HERO HEALTH=30', 'E 3 L PLAY 1 RLK_511 MINION ATK=2 HEALTH=2', 'S MAIN_READY',
    'V L CORPSES 0', 'V O CORPSES 3', 'B', 'U 1 -', 't 3 TRIGGER_VISUAL', 'V 3 ATK 3', 't 3 DEATHRATTLE', 'V L CORPSES 1',
    'r 55 75', 'r 75 75', 'V O CORPSES -1', 'R WON',
  ];
  assert.deepEqual(events(constructed(lines)), lines);
});

test('Constructed: the limits of the numbers are those of the app', () => {
  const lines = [
    'V L CORPSES 999999999', 'V O CORPSES -999999999', 'V L CORPSES -', 'r 0 0', 'r 99999 99999', 't 9999999 A', `t 1 ${'A'.repeat(32)}`,
  ];
  assert.deepEqual(events(constructed(lines)), lines);
});

for (const line of [
  'V L CORPSES', 'V L CORPSES 1000000000', 'V L CORPSES 01', 'V L CORPSES +1', 'V L CORPSES 1.5', 'V L CORPSES 1 2', 'V L CORPSES x',
  'V P CORPSES 1', 'V 3 CORPSES 1', 'V L CORPSE 1', 'V L CORPSES_SPENT_THIS_GAME 1', 'E 3 L PLAY 1 RLK_511 MINION CORPSES=1',
  't 3', 't - TRIGGER_VISUAL', 't 0 TRIGGER_VISUAL', 't 10000000 TRIGGER_VISUAL', 't 3 velox', 't 3 TRIGGER_VISUAL 1', 't 3  TRIGGER_VISUAL',
  't L TRIGGER_VISUAL', `t 3 ${'A'.repeat(33)}`, 't 3 _TRIGGER', 't 3 TRIGGER-VISUAL', 'T 3 TRIGGER_VISUAL',
  'r', 'r 5', 'r -1 75', 'r 5 -75', 'r 5 x', 'r 05 75', 'r 5 100000', 'r 100000 75', 'r 5.5 75', 'r 5 75 1', 'r 5 -', ' r 5 75', 'r 5 75 ',
  'V L REFRESH_COST 1', 'V L UPGRADE_COST 1', 'V L FREEZE_COST 0',
]) {
  test(`Constructed: "${line}" refuses the file`, () => refusedLine(constructed(['T 1 L 0', line]), 4, line));
}

test('Constructed: a trigger of a card back is dropped, and kept once the card is face up', () => {
  assert.deepEqual(events(constructed([
    'E 1 O HAND 1 CS2_182 MINION', 't 1 TRIGGER_VISUAL', 'E 2 O SECRET 0 EX1_287 SPELL', 't 2 SECRET',
    'E 1 O PLAY 1 CS2_182 MINION ATK=4', 't 1 TRIGGER_VISUAL', 'X 2', 'E 3 O GRAVEYARD 0 EX1_287 SPELL COST=3', 't 3 SECRET',
    'E 1 O HAND 1 - - ORIGIN=returned', 't 1 DEATHRATTLE',
  ])), [
    'E 1 O HAND 1 - -', 'E 2 O SECRET 0 - -', 'E 1 O PLAY 1 CS2_182 MINION ATK=4', 't 1 TRIGGER_VISUAL', 'X 2',
    'E 3 O GRAVEYARD 0 EX1_287 SPELL COST=3', 't 3 SECRET', 'E 1 O HAND 1 - - ORIGIN=returned',
  ]);
  // The grammar comes first: a broken trigger refuses the file even on a card back.
  refusedLine(constructed(['E 1 O HAND 1 - -', 't 1 velox']), 4, 'a broken line on a card back');
});
