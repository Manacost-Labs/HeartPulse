import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MINION_KEYWORDS,
  enrichBoardMinion,
  formatMinionStat,
  minionAriaLabel,
  minionAttackTone,
  minionBottomBadge,
  minionHealthTone,
  minionStatFontSize,
  normalizeMinionKeywords,
} from '../src/shared/ui/minionBoardModel';
import { extractBgFinalBoardFromHpr, mergeFinalBoardWithHpr } from '../src/shared/ui/hprFinalBoard';
import {
  MINION_KEYWORDS as SERVER_MINION_KEYWORDS,
  extractBgFinalBoardCardIdsFromHpr,
} from '../server/shared/minionBoard';
import { createCardNameLookup } from '../server/app/cardNameLookup';
import { sanitizeReplayText } from '../server/modules/replayShares/public';

test('formatMinionStat follows Companion StatNumber.Short with Russian suffixes', () => {
  assert.equal(formatMinionStat(0), '0');
  assert.equal(formatMinionStat(42), '42');
  assert.equal(formatMinionStat(999), '999');
  assert.equal(formatMinionStat(1000), '1к');
  assert.equal(formatMinionStat(1383), '1,4к');
  assert.equal(formatMinionStat(1950), '2к');
  assert.equal(formatMinionStat(12400), '12к');
  assert.equal(formatMinionStat(999500), '1М');
  assert.equal(formatMinionStat(1_250_000), '1,3М');
  assert.equal(formatMinionStat(2_100_000_000), '2,1Б');
  assert.equal(minionStatFontSize('4'), 15);
  assert.equal(minionStatFontSize('42'), 14);
  assert.equal(minionStatFontSize('124'), 11.5);
  assert.equal(minionStatFontSize('1,4к'), 9.5);
});

test('stat tones distinguish plain, buffed and damaged health', () => {
  assert.equal(minionAttackTone(4, 4), 'plain');
  assert.equal(minionAttackTone(12, 4), 'buffed');
  assert.equal(minionAttackTone(12, null), 'plain');
  assert.equal(minionHealthTone(4, 4, false), 'plain');
  assert.equal(minionHealthTone(12, 4, false), 'buffed');
  assert.equal(minionHealthTone(12, 4, true), 'damaged');
});

test('keywords normalize exclusions, aliases and bottom badge priority', () => {
  assert.deepEqual(
    normalizeMinionKeywords(['WINDFURY', 'MEGA_WINDFURY', 'VENOMOUS', 'POISONOUS', 'ELUSIVE', 'TRIGGER_VISUAL', 'TAUNT']),
    ['TAUNT', 'MEGA_WINDFURY', 'POISONOUS', 'UNTARGETABLE', 'TRIGGER'],
  );
  assert.equal(minionBottomBadge(['DEATHRATTLE', 'TRIGGER', 'VENOMOUS']), 'poison');
  assert.equal(minionBottomBadge(['DEATHRATTLE', 'TRIGGER']), 'deathrattle');
  assert.equal(minionBottomBadge(['TRIGGER']), 'trigger');
  assert.equal(minionBottomBadge(['TAUNT', 'DIVINE_SHIELD']), null);
});

test('enrichBoardMinion uses golden base stats and omits printed icons when silenced', () => {
  const meta = {
    baseAttack: 4, baseHealth: 4, goldenBaseAttack: 8, goldenBaseHealth: 8,
    legendary: true, tier: 6, mechanics: ['DEATHRATTLE'] as const,
  };
  const golden = enrichBoardMinion({ cardId: 'BGS_018', name: 'Голдринн', attack: 8, health: 12, golden: true }, meta);
  assert.equal(golden.baseAttack, 8);
  assert.equal(golden.baseHealth, 8);
  assert.equal(golden.legendary, true);
  assert.equal(minionAttackTone(golden.attack, golden.baseAttack), 'plain');
  assert.equal(minionHealthTone(golden.health, golden.baseHealth), 'buffed');
  assert.deepEqual(golden.keywords, ['DEATHRATTLE']);

  const silenced = enrichBoardMinion(
    { cardId: 'BGS_018', name: 'Голдринн', attack: 4, health: 4, golden: false, keywords: ['SILENCED'] },
    meta,
  );
  assert.deepEqual(silenced.keywords, ['SILENCED']);
});

test('minionAriaLabel keeps exact unshortened stats and Russian keyword names', () => {
  const label = minionAriaLabel({
    cardId: 'BGS_018',
    name: 'Голдринн, Великий волк',
    attack: 1420,
    health: 1950,
    golden: true,
    legendary: true,
    damaged: true,
    keywords: ['TAUNT', 'DIVINE_SHIELD', 'REBORN', 'DEATHRATTLE'],
  });
  assert.equal(
    label,
    'Голдринн, Великий волк, золотой, легендарный, атака 1420, здоровье 1950 (ранен), провокация, божественный щит, перерождение, предсмертный хрип',
  );
});

test('extractBgFinalBoardFromHpr snapshots local play board at final combat and ignores hidden zones', () => {
  const lines = [
    'T 10 500',
    'E 10 L PLAY 2 BG25_008 MINION ATK=10 HEALTH=12 DIVINE_SHIELD=1',
    'E 11 L PLAY 1 BGS_018 MINION ATK=24 HEALTH=30 PREMIUM=1 TAUNT=1',
    'V 11 REBORN 1',
    'V 10 DAMAGE 4',
    'V 10 FROZEN 1',
    'E 20 B PLAY 1 BG26_172 MINION ATK=99 HEALTH=99 VENOMOUS=1',
    'E 30 L HAND 1 BG27_084 MINION ATK=5 HEALTH=5',
    'F 10 560',
    'E 40 O PLAY 1 BG26_817 MINION ATK=88 HEALTH=88 MEGA_WINDFURY=1',
    'E 50 P PLAY 1 BG26_135 MINION ATK=77 HEALTH=77',
    // Combat kills local minions after combat starts; snapshot must preserve pre-combat board.
    'V 10 DIVINE_SHIELD 0',
    'X 11',
    'f LOSS 12 0',
    'R 2',
  ];
  const extracted = extractBgFinalBoardFromHpr(lines);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].cardId, 'BGS_018');
  assert.equal(extracted[0].golden, true);
  assert.deepEqual(extracted[0].keywords, ['TAUNT', 'REBORN']);
  assert.equal(extracted[1].cardId, 'BG25_008');
  assert.equal(extracted[1].health, 8);
  assert.equal(extracted[1].damage, 4);
  assert.deepEqual(extracted[1].keywords, ['DIVINE_SHIELD', 'FROZEN']);

  const merged = mergeFinalBoardWithHpr(
    [
      { cardId: 'BGS_018', name: 'Голдринн', attack: 24, health: 30, golden: false },
      { cardId: 'BG25_008', name: 'Элементаль', attack: 10, health: 8, golden: false },
    ],
    extracted,
    id => id,
  );
  assert.equal(merged[0].golden, true);
  assert.deepEqual(merged[0].keywords, ['TAUNT', 'REBORN']);
  assert.equal(merged[1].damaged, true);
  assert.deepEqual(merged[1].keywords, ['DIVINE_SHIELD', 'FROZEN']);
});

test('cardNameLookup.cardMeta resolves base stats, golden premium stats, rarity and mechanics', async () => {
  const lookup = createCardNameLookup({
    url: 'https://example.invalid/cards.json',
    fetchJson: async () => [
      { id: 'BGS_018', name: 'Голдринн', dbfId: 100, attack: 4, health: 4, rarity: 'LEGENDARY', techLevel: 6,
        mechanics: ['DEATHRATTLE'], battlegroundsPremiumDbfId: 101 },
      { id: 'TB_BaconUps_085', name: 'Голдринн', dbfId: 101, attack: 8, health: 8, rarity: 'LEGENDARY' },
      { id: 'BG26_817', name: 'Коллекционер', dbfId: 200, attack: 3, health: 2, techLevel: 3, mechanics: ['TRIGGER_VISUAL'] },
    ],
  });
  const meta = await lookup.cardMeta(['BGS_018', 'BG26_817', 'MISSING']);
  assert.deepEqual(meta, {
    BGS_018: { baseAttack: 4, baseHealth: 4, goldenBaseAttack: 8, goldenBaseHealth: 8, legendary: true, tier: 6, mechanics: ['DEATHRATTLE'] },
    BG26_817: { baseAttack: 3, baseHealth: 2, tier: 3, mechanics: ['TRIGGER'] },
  });
});

test('Battlegrounds replay sanitizer keeps extended board keyword tags without leaking hidden zones', () => {
  const hpr = [
    'HPR4',
    JSON.stringify({
      kind: 'battlegrounds',
      summary: {
        mode: 'Battlegrounds',
        finalBoard: [{ cardId: 'BGS_018', attack: 20, health: 30, golden: true, keywords: ['TAUNT', 'FROZEN', 'IMMUNE', 'SILENCED'] }],
      },
    }),
    'T 8 200',
    'E 10 L PLAY 1 BGS_018 MINION ATK=20 HEALTH=30 PREMIUM=1 TAUNT=1 FROZEN=1 IMMUNE=1 SILENCED=1',
    'F 8 250',
    'f WIN 0 10',
    'G {"rounds":[],"lobby":[]}',
  ].join('\n');
  const clean = sanitizeReplayText(hpr, new Set());
  assert.ok(!('code' in clean), `unexpected rejection: ${JSON.stringify(clean)}`);
  const finalBoard = (clean.header.summary as { finalBoard: Array<{ keywords: string[] }> }).finalBoard;
  assert.deepEqual(finalBoard[0].keywords, ['TAUNT', 'FROZEN', 'IMMUNE', 'SILENCED']);
});

test('server and client shared minion keyword lists stay identical and server HPR extractor reads only L PLAY', () => {
  assert.deepEqual([...SERVER_MINION_KEYWORDS], [...MINION_KEYWORDS]);
  const ids = extractBgFinalBoardCardIdsFromHpr([
    'T 10 300',
    'E 10 L PLAY 1 BGS_018 MINION ATK=10 HEALTH=10',
    'E 11 O PLAY 1 BGS_999 MINION ATK=10 HEALTH=10',
    'E 12 L HAND 1 BGS_888 MINION ATK=5 HEALTH=5',
    'F 10 350',
    'X 10',
  ]);
  assert.deepEqual(ids, ['BGS_018']);
});
