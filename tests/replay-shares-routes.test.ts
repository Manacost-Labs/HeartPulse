import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import express from 'express';
import { registerReplaySharesRateLimit, REPLAY_UPLOADS_PER_HOUR } from '../server/app/registerReplayShares.js';
import type { ApplicationAuthManager, ApplicationToken } from '../server/modules/applicationAuth/public.js';
import {
  createReplayShareRouter,
  createSqliteReplayShareRepository,
  initializeReplayShareRepository,
  REPLAY_KEEP_DAYS,
  sanitizeReplayText,
  type SanitizedReplay,
} from '../server/modules/replayShares/public.js';

// ---- the sanitizer on its own -------------------------------------------------------------------------------------

const known = new Set(['zoolock']);
const constructed = (summary: Record<string, unknown>, lines: string[]) =>
  ['HPR4', JSON.stringify({ kind: 'constructed', summary, localRank: 5, truncated: false, events: lines.length }), ...lines, ''].join('\n');
const battlegrounds = (summary: Record<string, unknown>, lines: string[], game: unknown) =>
  ['HPR4', JSON.stringify({ kind: 'battlegrounds', summary }), ...lines, `G ${JSON.stringify(game)}`, ''].join('\n');
const accepted = (text: string): SanitizedReplay => {
  const result = sanitizeReplayText(text, known);
  assert.ok(!('code' in result), `refused: ${JSON.stringify(result)}`);
  return result;
};
const refused = (text: string) => (sanitizeReplayText(text, known) as { code?: string }).code;
const summaryOf = (text: string) => accepted(text).header.summary as Record<string, unknown>;
const lines = (replay: SanitizedReplay) => replay.text.split('\n').slice(2).filter(Boolean);

const game = constructed({ mode: 'Ranked', result: 'Win', heroCardId: 'HERO_07', opponentArchetype: 'Zoolock', ratingBefore: 5000, playerName: 'Zulut' },
  ['T 1 L 0', 'E 1 O HAND 2 - - ORIGIN=start', 'E 5 L HAND 1 CS2_029 SPELL', 'B', 'P 5 -', 'N 1 42', 'K 42 CS2_032 3 played 0', 'R WON']);

const clean = accepted(game);
assert.equal(clean.events, 6);
// The post-game lines (opponent cards the log revealed) are never published.
assert.ok(!/\n[NK] /.test(clean.text));
// Ranks, ratings and names are not kept; a known archetype is.
assert.deepEqual(Object.keys(clean.header.summary as object).sort(), ['heroCardId', 'mode', 'opponentArchetype', 'result', 'seconds', 'turns']);
assert.equal((clean.header as Record<string, unknown>).localRank, undefined);
// Free text is refused; an unknown archetype is dropped.
assert.equal(refused(game.replace('R WON', 'R hello world')), 'INVALID_LINE');
assert.equal(summaryOf(game.replace('Zoolock', 'Bob from school')).opponentArchetype, undefined);
assert.equal(refused('HPR3\n{}\n'), 'UNSUPPORTED_FORMAT');

// Zones: only the app's (PLAY, GRAVEYARD, HAND, SECRET); a card in the opponent's deck is not a replay line.
assert.equal(refused(constructed({}, ['E 8 O DECK 9 CS2_032 SPELL'])), 'INVALID_LINE');
assert.equal(refused(constructed({}, ['E 8 L SETASIDE 1 CS2_032 SPELL'])), 'INVALID_LINE');
// The opponent's hand and secrets are card backs, and their tag changes go with them.
const backs = lines(accepted(constructed({}, [
  'E 7 O HAND 3 EX1_116 MINION', 'V 7 COST 5', 'E 9 O SECRET 1 EX1_130 SPELL', 'V 9 COST 2', 'E 4 O PLAY 1 CS2_120 MINION', 'V 4 ATK 3',
])));
assert.deepEqual(backs, ['E 7 O HAND 3 - -', 'E 9 O SECRET 1 - -', 'E 4 O PLAY 1 CS2_120 MINION', 'V 4 ATK 3']);
// Once the card is played it is seen, and its changes are kept again.
assert.deepEqual(lines(accepted(constructed({}, ['E 7 O HAND 3 EX1_116 MINION', 'E 7 O PLAY 1 EX1_116 MINION', 'V 7 ATK 3']))),
  ['E 7 O HAND 3 - -', 'E 7 O PLAY 1 EX1_116 MINION', 'V 7 ATK 3']);
// A word in a card's place is not a card id; the few real ids without an underscore are.
assert.equal(refused(constructed({}, ['E 5 L PLAY 1 Zulut MINION'])), 'INVALID_LINE');
assert.equal(refused(constructed({}, ['c Zulut1234'])), 'INVALID_LINE');
accepted(constructed({}, ['E 5 L PLAY 1 skele21 MINION']));

// Summary: modes, results, formats, game types and classes from fixed lists; the date without the time.
const scam = summaryOf(constructed({
  mode: 't.me/scam_channel', result: 'Zulut1234', format: 'FT_SCAM', gameType: 'GT_HELLO', playerClass: 'ZULUT',
  heroCardId: 'Zulut', startedAt: '2026-11-01T21:37:05Z', deckCode: 'aGVsbG8gd29ybGQ=',
}, ['R WON']));
assert.equal(scam.mode, 'Other');
assert.equal(scam.result, 'Unknown');
for (const key of ['format', 'gameType', 'playerClass', 'heroCardId', 'deckCode']) assert.equal(scam[key], undefined, key);
assert.equal(scam.startedAt, '2026-11-01T00:00:00Z');
const real = summaryOf(constructed({ mode: 'Casual', result: 'Loss', format: 'FT_WILD', gameType: 'GT_CASUAL', playerClass: 'MAGE',
  deckCode: 'AAEBAQcAAAA=' }, ['R LOST']));
assert.deepEqual([real.mode, real.result, real.format, real.gameType, real.playerClass, real.deckCode],
  ['Casual', 'Loss', 'FT_WILD', 'GT_CASUAL', 'MAGE', 'AAEBAQcAAAA=']);

// Battlegrounds G line: only the app's keys; a name under any other key does not survive.
const lobbyGame = { rounds: [{ turn: 1, tier: 1, health: 30, board: [], shop: ['BGS_004'], player: 'Zulut' }],
  lobby: [{ heroCardId: 'TB_BaconShop_HERO_01', place: 1, local: true, player: 'Zulut', tag: 'Zulut-2187' }], notes: 'Zulut' };
const bg = accepted(battlegrounds({ mode: 'Battlegrounds', placement: 3, tribes: ['BEAST', 'ZULUT'] }, ['T 1 0'], lobbyGame));
assert.ok(!bg.text.includes('Zulut') && bg.text.includes('TB_BaconShop_HERO_01'));
assert.deepEqual((bg.header.summary as Record<string, unknown>).tribes, ['BEAST']);
// A name where a card id goes refuses the file.
assert.equal(refused(battlegrounds({}, [], { rounds: [], lobby: [{ heroCardId: 'Zulut', place: 1, local: false }] })), 'INVALID_LINE');
assert.equal(refused(battlegrounds({}, [], { rounds: [{ turn: 1, opponentHero: 'Zulut' }], lobby: [] })), 'INVALID_LINE');
// Bob's offer leaves view when the combat starts; the combat opponent is seen only in the combat.
const view = lines(accepted(battlegrounds({}, [
  'T 1 0', 'E 20 B PLAY 1 BGS_004 MINION', 'E 30 O PLAY 1 BGS_039 MINION', 'V 30 ATK 4', 'F 1 0', 'E 21 B PLAY 1 BGS_004 MINION',
  'E 31 O PLAY 1 BGS_039 MINION', 'f WIN 0 3', 'T 2 0',
], { rounds: [], lobby: [] }))).filter(line => !line.startsWith('G '));
assert.deepEqual(view, ['T 1 0', 'E 20 B PLAY 1 BGS_004 MINION', 'F 1 0', 'X 20', 'E 31 O PLAY 1 BGS_039 MINION', 'f WIN 0 3', 'X 31', 'T 2 0']);

// Extended Companion recordings preserve visible game state, never the hidden hand or partner's tavern.
const duo = battlegrounds({
  mode: 'Duos', gameType: 'GT_BATTLEGROUNDS_DUO', deitySigils: true, deityDbfId: 123456, deityCardId: 'BG_123',
  boardSkinId: 4, boardSkins: [{ turn: 1, id: 4, player: 'Zulut' }, null, { turn: 2, id: 46 }, { turn: 1, id: 25 }, { turn: 0, id: 5 }],
  bartenderDbfId: 131115, bartenderCardId: 'TB_BaconShopBob_SKIN_BZ',
}, [
  'T 1 1', 'H 1 TB_BaconShop_HERO_01 1 1 0', 'V L TAVERN_SPELL_ATTACK_INCREASE 2',
  'E 9 L HAND 1 BGS_004 MINION', 'M PASS 9', 'X 9', 'M RECEIVE 10', 'E 10 L HAND 1 BGS_039 MINION',
  'V L BACON_BLOODGEMBUFFHEALTHVALUE 4', 'E 6 P PLAY 1 BGS_004 MINION', 'F 1 5',
  'E 7 P PLAY 1 BGS_039 MINION ATK=1', 'V 7 ATK 2',
  'E 8 O SECRET 1 BG_123 SPELL BACON_DEITY_SIGIL=1 QUEST_PROGRESS=1', 'V 8 QUEST_PROGRESS_TOTAL 3',
  'f WIN 0 2', 'V 7 ATK 99', 'T 2 0',
], lobbyGame).replace('HPR4', 'HPR5');
const sharedDuo = accepted(duo);
assert.ok(sharedDuo.text.startsWith('HPR5\n'));
assert.match(sharedDuo.text, /E 7 P PLAY 1 BGS_039 MINION ATK=1\nV 7 ATK 2/);
assert.match(sharedDuo.text, /f WIN 0 2\nX 7\n/);
assert.match(sharedDuo.text, /M PASS 9\nX 9\nM RECEIVE 10\nE 10 L HAND/);
const duoHeader = sharedDuo.header.summary as Record<string, unknown>;
assert.deepEqual(duoHeader.boardSkins, [{ turn: 1, id: 25 }, { turn: 2, id: 46 }]);
assert.equal(duoHeader.boardSkinId, 4);
assert.equal(duoHeader.bartenderCardId, 'TB_BaconShopBob_SKIN_BZ');
assert.equal(duoHeader.bartenderDbfId, 131115);
assert.equal(duoHeader.deitySigils, true);
assert.equal(duoHeader.deityDbfId, 123456);
assert.equal(duoHeader.deityCardId, 'BG_123');
assert.equal(refused(duo.replace('V 7 ATK 2', 'M PASS 7')), 'INVALID_LINE');
assert.equal(refused(duo.replace('Duos', 'Battlegrounds')), 'UNSUPPORTED_FORMAT');
assert.equal(refused(duo.replace('T 1 1', 'M RECEIVE 1')), 'INVALID_LINE');
assert.equal(refused(battlegrounds({ mode: 'Duos' }, ['T 1 1', 'M PASS -'], lobbyGame)), 'INVALID_LINE');
for (const malformed of [
  duo.replace('E 9 L HAND', 'E 9 L PLAY'),
  duo.replace('E 9 L HAND', 'E 9 B PLAY'),
  duo.replace('X 9', 'X 8'),
  duo.replace('X 9', 'M REFRESH -'),
  duo.replace('E 10 L HAND', 'E 10 B PLAY'),
  duo.replace('M RECEIVE 10', 'M RECEIVE 11'),
  duo.replace('M PASS 9', 'M RECEIVE 9').replace('X 9', 'E 9 L HAND 1 BGS_004 MINION'),
]) assert.equal(refused(malformed), 'INVALID_LINE');
assert.ok(accepted(duo.replace('M PASS 9', 'M PASS -').replace('M RECEIVE 10', 'M RECEIVE -')));
const cosmetics = accepted(battlegrounds({ mode: 'Battlegrounds', boardSkinId: -1, bartenderDbfId: 123.5,
  bartenderCardId: 'Zulut_Test', boardSkins: [{ turn: 1, id: 'myName' }], deitySigils: 'true' }, ['T 1 1'], lobbyGame));
assert.doesNotMatch(cosmetics.text, /boardSkin|bartender|deitySigils|Zulut|myName/);
assert.doesNotMatch(sharedDuo.text, /E 6 P|ATK 99|Zulut/);
assert.equal(refused(duo.replace('HPR5', 'HPR4')), 'INVALID_LINE');
assert.equal(refused(duo.replace('H 1 TB_BaconShop_HERO_01', 'H 1 Player')), 'INVALID_LINE');
assert.equal(refused(duo.replace('P PLAY 1 BGS_039 MINION', 'P HAND 1 BGS_039 MINION')), 'INVALID_LINE');
assert.equal(refused(game.replace('HPR4', 'HPR5')), 'UNSUPPORTED_FORMAT');
const modern = accepted(constructed({
  mode: 'Arena', gameType: 'GT_UNDERGROUND_ARENA', minionSleep: true, liveText: true, playDetails: true,
  arena: { winsBefore: 3, lossesBefore: 1, winsAfter: 4, lossesAfter: 1, tag: 'synthetic_extra' },
}, [
  'V L CURRENT_SPELLPOWER 1', 'V L FATIGUE 1', 'V O FATIGUE 2',
  'E 4 L PLAY 1 EX1_116 MINION NUM_TURNS_IN_PLAY=0 CHARGE=1',
  'V 4 NUM_ATTACKS_THIS_TURN 1', 'E 5 L SECRET 1 EX1_003 SPELL QUEST_PROGRESS_TOTAL=7',
  'V 5 QUEST_PROGRESS 2',
  'E 6 L SECRET 2 EX1_130 SPELL SECRET_LOCKED=1 EXHAUSTED=1',
  'V 6 SECRET_LOCKED 0', 'V 6 EXHAUSTED 0',
  'E 8 L PLAY 2 SC_000 LOCATION LOCATION_ACTION_COOLDOWN=1',
  'V 8 LOCATION_ACTION_COOLDOWN 0',
  'E 7 O HAND 3 EX1_116 MINION TAG_SCRIPT_DATA_NUM_1=4', 'V 7 TAG_SCRIPT_DATA_NUM_2 3',
  'E 9 O SECRET 1 EX1_130 SPELL SECRET_LOCKED=1 EXHAUSTED=1', 'V 9 SECRET_LOCKED 0', 'V 9 EXHAUSTED 0',
]));
assert.match(modern.text, /V 5 QUEST_PROGRESS 2/);
assert.match(modern.text, /V L FATIGUE 1\nV O FATIGUE 2/);
assert.match(modern.text, /E 6 L SECRET 2 EX1_130 SPELL SECRET_LOCKED=1 EXHAUSTED=1\nV 6 SECRET_LOCKED 0\nV 6 EXHAUSTED 0/);
assert.match(modern.text, /E 8 L PLAY 2 SC_000 LOCATION LOCATION_ACTION_COOLDOWN=1\nV 8 LOCATION_ACTION_COOLDOWN 0/);
assert.match(modern.text, /E 9 O SECRET 1 - -\n/);
assert.doesNotMatch(modern.text, /TAG_SCRIPT_DATA|V 9 |synthetic_extra/);
const modernSummary = modern.header.summary as Record<string, unknown>;
assert.equal(modernSummary.minionSleep, true);
assert.equal(modernSummary.liveText, true);
assert.equal(modernSummary.playDetails, true);
assert.deepEqual(modernSummary.arena, { winsBefore: 3, lossesBefore: 1, winsAfter: 4, lossesAfter: 1 });

// Bounds and strict allowlist for playDetails tags, summary fields, and Battlegrounds finishers/partnerHeroCardId.
accepted(constructed({ mode: 'Arena', arena: { winsBefore: 12, lossesBefore: 5, winsAfter: 12, lossesAfter: 5 } }, [
  'E 1 L SECRET 1 EX1_130 SPELL SECRET_LOCKED=999999999 EXHAUSTED=-999999999',
  'E 2 L PLAY 1 SC_000 LOCATION LOCATION_ACTION_COOLDOWN=-',
  'V 1 SECRET_LOCKED 0', 'V 1 EXHAUSTED 999999999', 'V 2 LOCATION_ACTION_COOLDOWN -999999999',
  'V L FATIGUE 0', 'V O FATIGUE 999999999',
]));
for (const badLine of [
  'E 1 L SECRET 1 EX1_130 SPELL SECRET_LOCKED=1000000000',
  'E 1 L SECRET 1 EX1_130 SPELL EXHAUSTED=01',
  'E 1 L PLAY 1 SC_000 LOCATION LOCATION_ACTION_COOLDOWN=abc',
  'V 1 SECRET_LOCKED -1000000000',
  'V 1 EXHAUSTED text',
  'V 1 LOCATION_ACTION_COOLDOWN 1000000000',
  'V L FATIGUE 1000000000',
  'V O FATIGUE 01',
  'V L FATIGUE text',
  'E 1 L PLAY 1 CS2_029 MINION FATIGUE=1',
  'V 1 FATIGUE 1',
  'V L SECRET_LOCKED 1',
  'V L EXHAUSTED 1',
  'V O LOCATION_ACTION_COOLDOWN 1',
  'E 1 L PLAY 1 CS2_029 MINION UNKNOWN_TAG=1',
  'V 1 UNKNOWN_TAG 1',
  'V L UNKNOWN_TAG 1',
]) assert.equal(refused(constructed({}, [badLine])), 'INVALID_LINE', badLine);

for (const badSummary of [
  { mode: 'Arena', playDetails: false, arena: { winsBefore: -1, lossesBefore: 0, winsAfter: 0, lossesAfter: 0 } },
  { mode: 'Arena', playDetails: 'true', arena: { winsBefore: 12, lossesBefore: 0, winsAfter: 13, lossesAfter: 0 } },
  { mode: 'Arena', arena: { winsBefore: 0, lossesBefore: 5, winsAfter: 0, lossesAfter: 6 } },
  { mode: 'Arena', arena: { winsBefore: 3, lossesBefore: 1, winsAfter: 2, lossesAfter: 1 } },
  { mode: 'Arena', arena: { winsBefore: 3, lossesBefore: 1, winsAfter: 4, lossesAfter: 2 } },
  { mode: 'Arena', arena: { winsBefore: 1.5, lossesBefore: 0, winsAfter: 2, lossesAfter: 0 } },
  { mode: 'Ranked', arena: { winsBefore: 1, lossesBefore: 0, winsAfter: 2, lossesAfter: 0 } },
  { mode: 'Arena', finisherId: 100, finishers: [{ turn: 1, id: 86 }], partnerHeroCardId: 'TB_BaconShop_HERO_01' },
]) {
  const s = summaryOf(constructed(badSummary, ['T 1 L 0']));
  for (const key of ['playDetails', 'arena', 'finisherId', 'finishers', 'partnerHeroCardId']) {
    assert.equal(s[key], undefined, `${key} dropped for ${JSON.stringify(badSummary)}`);
  }
}

const bgFinishers = accepted(battlegrounds({
  mode: 'Duos', gameType: 'GT_BATTLEGROUNDS_DUO',
  finisherId: 100,
  finishers: [
    { turn: 2, id: 86, extra: 'synthetic_tag' }, null, { turn: 1, id: 1 }, { turn: 999, id: 9_999_999 },
    { turn: 2, id: 100 }, { turn: 0, id: 5 }, { turn: 1000, id: 5 }, { turn: 3, id: 0 }, { turn: 4, id: 10_000_000 },
  ],
  partnerHeroCardId: 'TB_BaconShop_HERO_02',
  playDetails: true,
  arena: { winsBefore: 1, lossesBefore: 0, winsAfter: 2, lossesAfter: 0 },
}, ['T 1 1'], lobbyGame));
const bgFinishersSummary = bgFinishers.header.summary as Record<string, unknown>;
assert.equal(bgFinishersSummary.finisherId, 100);
assert.deepEqual(bgFinishersSummary.finishers, [{ turn: 1, id: 1 }, { turn: 2, id: 100 }, { turn: 999, id: 9_999_999 }]);
assert.equal(bgFinishersSummary.partnerHeroCardId, 'TB_BaconShop_HERO_02');
assert.equal(bgFinishersSummary.playDetails, undefined);
assert.equal(bgFinishersSummary.arena, undefined);
assert.doesNotMatch(bgFinishers.text, /synthetic_tag/);

const tooManyFinishers = Array.from({ length: 201 }, (_, i) => ({ turn: i + 1, id: 10 }));
const badBgCosmetics = summaryOf(battlegrounds({
  mode: 'Battlegrounds', finisherId: 10_000_000, finishers: tooManyFinishers, partnerHeroCardId: 'TB_BaconShop_HERO_02',
}, ['T 1 1'], lobbyGame));
assert.equal(badBgCosmetics.finisherId, undefined);
assert.equal(badBgCosmetics.finishers, undefined);
assert.equal(badBgCosmetics.partnerHeroCardId, undefined);
const badPartner = summaryOf(battlegrounds({
  mode: 'Duos', finisherId: 0, finishers: [{ turn: 1, id: 'bad_id' }], partnerHeroCardId: 'notacardid',
}, ['T 1 1'], lobbyGame));
assert.equal(badPartner.finisherId, undefined);
assert.equal(badPartner.finishers, undefined);
assert.equal(badPartner.partnerHeroCardId, undefined);

// Round-trip: canonical sanitized text -> sanitize -> exact same text (new Constructed, new Duos, and legacy Constructed).
const canonicalPlayDetails = [
  'HPR4',
  JSON.stringify({
    kind: 'constructed',
    summary: {
      mode: 'Arena', result: 'Win', seconds: 320, turns: 8, gameType: 'GT_ARENA', format: 'FT_WILD',
      startedAt: '2026-12-21T00:00:00Z', heroCardId: 'HERO_08', playerClass: 'MAGE',
      opponentHeroCardId: 'HERO_01', opponentClass: 'WARRIOR', wentFirst: true,
      minionSleep: true, liveText: true, playDetails: true,
      arena: { winsBefore: 2, lossesBefore: 1, winsAfter: 3, lossesAfter: 1 },
    },
    truncated: false,
    events: 8,
  }),
  'T 1 L 0',
  'E 1 L SECRET 1 EX1_130 SPELL SECRET_LOCKED=1 EXHAUSTED=1',
  'V 1 SECRET_LOCKED 0',
  'V 1 EXHAUSTED 0',
  'E 2 L PLAY 1 SC_000 LOCATION LOCATION_ACTION_COOLDOWN=1',
  'V 2 LOCATION_ACTION_COOLDOWN 0',
  'V L FATIGUE 1',
  'R WON',
  '',
].join('\n');
assert.equal(accepted(canonicalPlayDetails).text, canonicalPlayDetails);
assert.equal(accepted(bgFinishers.text).text, bgFinishers.text);

const legacyConstructed = [
  'HPR4',
  JSON.stringify({
    kind: 'constructed',
    summary: { mode: 'Ranked', result: 'Win', seconds: 180, turns: 6, heroCardId: 'HERO_07' },
    truncated: false,
    events: 5,
  }),
  'T 1 L 0',
  'E 1 O HAND 1 - - ORIGIN=start',
  'E 2 L HAND 1 CS2_029 SPELL',
  'P 2 -',
  'R WON',
  '',
].join('\n');
assert.equal(accepted(legacyConstructed).text, legacyConstructed);

// ---- upload and read limits -------------------------------------------------------------------------------------------

const limited = express();
registerReplaySharesRateLimit(limited);
limited.all('/api/v1/tracker/replays/:id?', (_request, response) => { response.status(204).end(); });
limited.get('/api/v1/replays/:id', (_request, response) => { response.status(204).end(); });
const limitServer = limited.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => { limitServer.once('listening', resolve); limitServer.once('error', reject); });
try {
  const limitAddress = limitServer.address();
  assert.ok(limitAddress && typeof limitAddress === 'object');
  const limitBase = `http://127.0.0.1:${limitAddress.port}/api/v1`;
  for (let i = 0; i < REPLAY_UPLOADS_PER_HOUR; i++) assert.equal((await fetch(`${limitBase}/tracker/replays`, { method: 'POST' })).status, 204);
  assert.equal((await fetch(`${limitBase}/tracker/replays`, { method: 'POST' })).status, 429);
  // Deleting is not an upload: it works after the upload limit.
  assert.equal((await fetch(`${limitBase}/tracker/replays/abcDEF1234`, { method: 'DELETE' })).status, 204);
  // The site's own page reads over loopback: every viewer, so it is not limited.
  for (let i = 0; i < 125; i++) assert.equal((await fetch(`${limitBase}/replays/abcDEF1234`)).status, 204);
} finally {
  limitServer.close();
}

// ---- the routes -------------------------------------------------------------------------------------------------------

const database = new DatabaseSync(':memory:');
database.exec('PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY); INSERT INTO users(id) VALUES (\'user-1\'), (\'user-2\');');
initializeReplayShareRepository(() => database);
const repository = createSqliteReplayShareRepository(() => database);
const token = (userId: string): ApplicationToken => ({
  id: `token-${userId}`, familyId: 'family', clientId: 'manacost-tracker', userId, scopes: ['tracker.write'], accessTokenHash: 'unused',
  refreshTokenHash: 'unused', accessExpiresAt: Date.now() + 60_000, refreshExpiresAt: Date.now() + 60_000, createdAt: Date.now(),
  revokedAt: null, replacedById: null,
});
const accessTokens = {
  authenticate: (value: unknown) => value === 'token-1' ? token('user-1') : value === 'token-2' ? token('user-2') : null,
} as Pick<ApplicationAuthManager, 'authenticate'>;
let clock = Date.now();
const app = express();
app.use(express.json({ limit: '1mb' }));
const router = createReplayShareRouter({
  accessTokens, repository, knownArchetypes: known, setPrivateNoStore: response => response.set('Cache-Control', 'private, no-store'),
  userAuth: request => request.headers.cookie === 'session=user-1' ? { id: 'user-1' } : null, publicOrigin: 'https://hearthpulse.net',
  resolveCardNames: async ids => Object.fromEntries(ids.filter(id => id === 'CS2_029').map(id => [id, 'Огненный шар'])),
  now: () => clock,
});
app.use('/api', router);
const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = `http://127.0.0.1:${address.port}/api`;
const upload = (body: unknown, bearer = 'token-1') => fetch(`${base}/v1/tracker/replays`, {
  method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` }, body: JSON.stringify(body),
});
const hpr = (text: string) => ({ v: 1, hpr: gzipSync(text).toString('base64') });

try {
  assert.equal((await upload(hpr(game), 'nope')).status, 401);
  assert.equal((await upload({ v: 1, hpr: 'not base64!' })).status, 400);
  assert.equal((await upload(hpr(game.replace('R WON', 'R hello world')))).status, 400);

  // One key per transmission, retained only across a retry of the same body by the same account.
  const retryId = 'c0ac5a11-5321-44b0-b6c1-3e242c47a944';
  const batchBody = { ...hpr(duo), retryId };
  assert.equal((await upload({ ...batchBody, retryId: 'Player#1234' })).status, 400);
  const once = await (await upload(batchBody)).json() as { id: string };
  const again = await (await upload(batchBody)).json() as { id: string; deleteToken: string };
  assert.equal(again.id, once.id);
  assert.equal(repository.list('user-1', clock).length, 1);
  const other = await (await upload(batchBody, 'token-2')).json() as { id: string };
  assert.notEqual(other.id, once.id);
  assert.equal(repository.deleteOwned('user-2', other.id), true);
  assert.equal(repository.deleteWithToken(again.id, again.deleteToken), true);

  const old = repository.store('user-1', 'battlegrounds', {}, 'test', clock - (REPLAY_KEEP_DAYS + 1) * 86_400_000, null, retryId);
  assert.ok(old);
  const fresh = repository.store('user-1', 'battlegrounds', {}, 'test', clock, null, retryId);
  assert.ok(fresh);
  assert.notEqual(fresh.id, old.id);
  assert.ok(repository.read(fresh.id, clock));
  assert.equal(repository.deleteWithToken(fresh.id, fresh.deleteToken), true);

  const created = await upload(hpr(game));
  assert.equal(created.status, 201);
  const { id, url, deleteToken } = await created.json() as { id: string; url: string; deleteToken: string };
  assert.equal(url, `https://hearthpulse.net/replay/${id}`);

  // Public and not cached by proxies; read twice (the second from the server's own cache).
  for (let i = 0; i < 2; i++) {
    const read = await fetch(`${base}/v1/replays/${id}`);
    assert.equal(read.status, 200);
    assert.equal(read.headers.get('cache-control'), 'private, no-store');
    assert.equal(read.headers.get('x-robots-tag'), 'noindex');
    const body = await read.json() as { kind: string; text: string; cardNames: Record<string, string> };
    assert.equal(body.kind, 'constructed');
    assert.ok(!body.text.includes('\nK ') && !body.text.includes('Zulut'));
    assert.deepEqual(body.cardNames, { CS2_029: 'Огненный шар' });
  }

  // The account page lists it; the data export carries it; another account cannot delete it; the link's token can,
  // and the replay is gone at once (not served from the read cache).
  const listed = await fetch(`${base}/account/replays`, { headers: { cookie: 'session=user-1' } });
  assert.equal(((await listed.json()) as { replays: unknown[] }).replays.length, 1);
  const exported = [...repository.exportRows('user-1', clock)].map(row => JSON.parse(row) as { id: string; text: string });
  assert.deepEqual(exported.map(row => row.id), [id]);
  assert.ok(exported[0].text.startsWith('HPR4\n'));
  assert.equal([...repository.exportRows('user-2', clock)].length, 0);
  assert.equal((await fetch(`${base}/v1/tracker/replays/${id}`, { method: 'DELETE', headers: { authorization: 'Bearer token-2' } })).status, 404);
  assert.equal((await fetch(`${base}/v1/tracker/replays/${id}`, { method: 'DELETE', headers: { 'x-delete-token': deleteToken } })).status, 204);
  assert.equal((await fetch(`${base}/v1/replays/${id}`)).status, 404);

  // The game's event id links the replay in the profile's game list (plan 2.3): only a UUID, never published.
  const gameId = '6f1d2c1e-4b5a-5f0e-9a51-3c7b8d2e9f10';
  assert.equal((await upload({ ...hpr(game), gameId: 'Zulut-2187' })).status, 400);
  const withGame = await (await upload({ ...hpr(game), gameId })).json() as { id: string; deleteToken: string };
  const publicRead = await (await fetch(`${base}/v1/replays/${withGame.id}`)).json() as Record<string, unknown>;
  assert.ok(!JSON.stringify(publicRead).includes(gameId));
  assert.deepEqual(repository.replaysOfGames('user-1', [gameId, 'other'], clock), { [gameId]: withGame.id });
  // The account's own data export carries it.
  const exportedGame = [...repository.exportRows('user-1', clock)].map(row => JSON.parse(row) as { id: string; gameId: string | null })
    .find(row => row.id === withGame.id);
  assert.equal(exportedGame?.gameId, gameId);
  assert.deepEqual(repository.replaysOfGames('user-2', [gameId], clock), {});
  assert.equal((await fetch(`${base}/v1/tracker/replays/${withGame.id}`, { method: 'DELETE', headers: { 'x-delete-token': withGame.deleteToken } })).status, 204);
  assert.deepEqual(repository.replaysOfGames('user-1', [gameId], clock), {});

  // A bulk upload can have many equal timestamps. Deleting the boundary row cannot shift the next page.
  const page = (query: string) => fetch(`${base}/account/replays?${query}`, { headers: { cookie: 'session=user-1' } });
  const grouped = await Promise.all([game, duo, game, duo, game].map(async file =>
    (await (await upload(hpr(file))).json() as { id: string }).id));
  const otherPageId = (await (await upload(hpr(game), 'token-2')).json() as { id: string }).id;
  for (const bad of ['limit=0', 'limit=101', 'limit=2.2', 'before=bad', 'limit=1&before=11.bad']) {
    assert.equal((await page(bad)).status, 400);
  }
  type Page = { replays: Array<{ id: string; summary: Record<string, unknown> }>; next: string | null };
  const first = await (await page('limit=2')).json() as Page;
  assert.equal(first.replays.length, 2);
  assert.ok(first.next);
  assert.equal(Object.hasOwn(first.replays[0].summary, 'finalBoard'), false);
  assert.ok(repository.deleteOwned('user-1', first.replays[1].id));
  const middle = await (await page(`limit=2&before=${first.next}`)).json() as Page;
  assert.ok(middle.next);
  const last = await (await page(`limit=2&before=${middle.next}`)).json() as Page;
  assert.equal(last.next, null);
  const ordered = [...first.replays, ...middle.replays, ...last.replays].map(row => row.id);
  assert.deepEqual(ordered, grouped.sort().reverse());
  for (const id of grouped) repository.deleteOwned('user-1', id);
  repository.deleteOwned('user-2', otherPageId);

  // Upload -> storage -> public read preserves playDetails, new tags, arena score, finishers and partnerHeroCardId.
  const uploadedModern = await upload(hpr(canonicalPlayDetails));
  assert.equal(uploadedModern.status, 201);
  const modernCreated = await uploadedModern.json() as { id: string; deleteToken: string };
  const modernPublic = await (await fetch(`${base}/v1/replays/${modernCreated.id}`)).json() as {
    header: { summary: Record<string, unknown> }; text: string;
  };
  assert.equal(modernPublic.text, canonicalPlayDetails);
  assert.equal(modernPublic.header.summary.playDetails, true);
  assert.deepEqual(modernPublic.header.summary.arena, { winsBefore: 2, lossesBefore: 1, winsAfter: 3, lossesAfter: 1 });
  assert.equal((await fetch(`${base}/v1/tracker/replays/${modernCreated.id}`, {
    method: 'DELETE', headers: { 'x-delete-token': modernCreated.deleteToken },
  })).status, 204);

  const uploadedBg = await upload(hpr(bgFinishers.text));
  assert.equal(uploadedBg.status, 201);
  const bgCreated = await uploadedBg.json() as { id: string; deleteToken: string };
  const bgPublic = await (await fetch(`${base}/v1/replays/${bgCreated.id}`)).json() as {
    header: { summary: Record<string, unknown> }; text: string;
  };
  assert.equal(bgPublic.text, bgFinishers.text);
  assert.equal(bgPublic.header.summary.finisherId, 100);
  assert.deepEqual(bgPublic.header.summary.finishers, [{ turn: 1, id: 1 }, { turn: 2, id: 100 }, { turn: 999, id: 9_999_999 }]);
  assert.equal(bgPublic.header.summary.partnerHeroCardId, 'TB_BaconShop_HERO_02');
  assert.equal((await fetch(`${base}/v1/tracker/replays/${bgCreated.id}`, {
    method: 'DELETE', headers: { 'x-delete-token': bgCreated.deleteToken },
  })).status, 204);

  // Deleting from the account page, and the retention: the prune runs on its own (the daily timer), without an upload.
  const second = await (await upload(hpr(game))).json() as { id: string };
  assert.equal((await fetch(`${base}/v1/replays/${second.id}`)).status, 200);
  assert.equal((await fetch(`${base}/account/replays/${second.id}`, { method: 'DELETE', headers: { cookie: 'session=user-1' } })).status, 204);
  assert.equal((await fetch(`${base}/v1/replays/${second.id}`)).status, 404);
  await upload(hpr(game));
  clock += (REPLAY_KEEP_DAYS + 1) * 86_400_000;
  router.prune();
  assert.equal(Number((database.prepare('SELECT COUNT(*) AS n FROM replay_shares').get() as { n: number }).n), 0);
} finally {
  server.close();
}
console.log('replay shares: ok');
