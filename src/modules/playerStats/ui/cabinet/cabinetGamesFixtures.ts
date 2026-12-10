/*
 * Fixed answers for the Арена, История игр and game pages (Storybook and the
 * markup tests): a few readable rows instead of a recorded payload.
 */
import type { GameDetailAnswer, GameHistoryPage, HistoryGame } from '../../model/cabinet';
import type { ArenaRun, ArenaStats } from '../../model/stats';
import { LATEST_GAMES_FIXTURE } from './cabinetFixtures';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9, 20);

const run = (index: number, playerClass: ArenaRun['playerClass'], wins: number, losses: number, extra: Partial<ArenaRun> = {}): ArenaRun => ({
  runId: `arena-${String(index).padStart(4, '0')}`, playerClass, wins, losses, games: wins + losses,
  startedAt: NOW - (12 - index) * DAY, lastPlayedAt: NOW - (12 - index) * DAY + 5 * 3_600_000,
  complete: wins >= 12 || losses >= 3, underground: false, ...extra,
});

const RUNS: ArenaRun[] = [
  run(1, 'MAGE', 3, 3), run(2, 'PALADIN', 9, 3), run(3, 'ROGUE', 5, 3), run(4, 'PALADIN', 12, 1),
  run(5, 'WARLOCK', 1, 3), run(6, 'MAGE', 6, 3, { underground: true }), run(7, 'HUNTER', 4, 3), run(8, 'PALADIN', 7, 3),
  run(9, 'DRUID', 2, 3), run(10, 'MAGE', 8, 3, { underground: true }), run(11, 'ROGUE', 4, 3), run(12, 'PALADIN', 3, 1),
].reverse();

export const ARENA_STATS_FIXTURE: ArenaStats = {
  mode: 'arena', period: 'all', games: 105,
  summary: { runs: 12, averageWins: 5.33, bestRun: RUNS.find(entry => entry.wins === 12) ?? null, twelveWinRuns: 1, wins: 64, losses: 34,
    gameWinrate: 65.3, timePlayedSeconds: 75_600 },
  runs: RUNS,
  classes: [
    { playerClass: 'PALADIN', runs: 4, averageWins: 7.75, games: 39, wins: 31 },
    { playerClass: 'MAGE', runs: 3, averageWins: 5.67, games: 26, wins: 17 },
    { playerClass: 'ROGUE', runs: 2, averageWins: 4.5, games: 15, wins: 9 },
    { playerClass: 'HUNTER', runs: 1, averageWins: 4, games: 7, wins: 4 },
    { playerClass: 'DRUID', runs: 1, averageWins: 2, games: 5, wins: 2 },
    { playerClass: 'WARLOCK', runs: 1, averageWins: 1, games: 4, wins: 1 },
  ],
  recentGames: [],
  global: { availability: 'none' },
};

const arenaGame = (index: number, result: HistoryGame['result']): HistoryGame => ({
  id: `0199b2d2-7cc7-7d75-bcea-7d28b628f1${String(index).padStart(2, '0')}`, mode: 'arena', startedAt: NOW - index * 2_400_000,
  durationSeconds: 600 + index * 20, result, turns: 9 + (index % 4), replayId: index === 1 ? 'Ar3naRep1a' : null, playerClass: 'PALADIN',
  opponentClass: (['MAGE', 'ROGUE', 'HUNTER', 'PRIEST'] as const)[index % 4], runId: 'arena-0012', gameNumber: 5 - index, underground: false,
});

export const ARENA_HISTORY_FIXTURE: GameHistoryPage = {
  games: [arenaGame(1, 'loss'), arenaGame(2, 'win'), arenaGame(3, 'win'), arenaGame(4, 'win')],
  pagination: { page: 1, pageSize: 20, totalItems: 4, totalPages: 1 },
  truncated: false,
  cards: {},
};

/** Page 3 of a long history: every mode, with the 5 000 bound reached. */
export const HISTORY_FIXTURE: GameHistoryPage = {
  games: [...LATEST_GAMES_FIXTURE, ...ARENA_HISTORY_FIXTURE.games],
  pagination: { page: 3, pageSize: 20, totalItems: 5000, totalPages: 250 },
  truncated: true,
  cards: { BG20_HERO_242: 'Гафф Рунический Тотем', BG20_HERO_101: 'Зирелла' },
};

export const EMPTY_HISTORY_FIXTURE: GameHistoryPage = {
  games: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 }, truncated: false, cards: {},
};

const CARD_NAMES: Record<string, string> = {
  CORE_EX1_012: 'Кровавый маг Талнос', CORE_CS2_024: 'Ледяная стрела', CORE_EX1_279: 'Огненный шар', TOY_377: 'Ледяная статуэтка',
  CORE_CS2_029: 'Огненный шар', RLK_224: 'Нерубский яйцеклад', RLK_025: 'Кровавый удар', CORE_EX1_008: 'Серебряный оруженосец',
  HERO_11: 'Артас', HERO_08: 'Джайна',
};

export const CONSTRUCTED_GAME_FIXTURE: GameDetailAnswer = {
  game: {
    id: '0199b2d2-7cc7-7d75-bcea-7d28b628ef02', mode: 'standard', startedAt: NOW - 3 * 3_600_000, durationSeconds: 540, result: 'win', turns: 9,
    replayId: 'Ab3dE5gH9k', deckId: 'AbCdEfGh12345678',
    constructed: {
      ranked: true, playerClass: 'DEATHKNIGHT', opponentClass: 'MAGE', heroCardId: 'HERO_11', opponentHeroCardId: 'HERO_08',
      deckCode: 'AAECAfHhBAS9+wXH+wXt/wXL/gYN', deckName: 'Blood DK', archetype: 'Blood Death Knight', opponentArchetype: 'Spell Mage',
      wentFirst: false, rankBefore: { starLevel: 46, stars: 2, legendRank: null }, rankAfter: { starLevel: 46, stars: 3, legendRank: null },
    },
    cardLists: {
      mulligan: { initial: ['RLK_224', 'RLK_025', 'CORE_EX1_008', 'CORE_EX1_012'], kept: ['RLK_224', 'RLK_025'],
        replaced: ['CORE_EX1_008', 'CORE_EX1_012'], after: ['RLK_224', 'RLK_025', 'RLK_224', 'CORE_EX1_008'] },
      opponentCards: ['CORE_CS2_024', 'CORE_EX1_279', 'TOY_377', 'CORE_CS2_024'],
      finalDeck: ['RLK_224', 'RLK_224', 'RLK_025', 'CORE_EX1_008', 'CORE_EX1_012'],
    },
  },
  cards: CARD_NAMES,
};

export const BATTLEGROUNDS_GAME_FIXTURE: GameDetailAnswer = {
  game: {
    id: '0199b2d2-7cc7-7d75-bcea-7d28b628ef01', mode: 'battlegrounds', startedAt: NOW - 3_600_000, durationSeconds: 1260, result: 'win', turns: 13,
    replayId: null,
    battlegrounds: {
      heroCardId: 'BG20_HERO_242', placement: 2, duos: false, ratingBefore: 6412, ratingAfter: 6451, anomalyCardId: null, races: [],
      tavernTier: 6,
      finalBoard: [
        { cardId: 'BG25_008', attack: 24, health: 31, golden: true }, { cardId: 'BG26_172', attack: 18, health: 18, golden: false },
        { cardId: 'BG21_013', attack: 12, health: 9, golden: false },
      ],
      combats: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((turn, index) => ({ turn, result: index % 3 === 2 ? 'loss' as const : 'win' as const,
        damageDealt: index % 3 === 2 ? 0 : 4 + index, damageTaken: index % 3 === 2 ? 6 + index : 0, opponentHeroCardId: null })),
      heroOptions: ['BG20_HERO_242', 'BG20_HERO_101'],
      offers: [],
    },
    cardLists: { mulligan: null, opponentCards: [], finalDeck: [] },
  },
  cards: { BG20_HERO_242: 'Гафф Рунический Тотем', BG20_HERO_101: 'Зирелла', BG25_008: 'Элементаль-драконоид', BG26_172: 'Сварливый рокочун',
    BG21_013: 'Бронированный змей' },
};

export const ARENA_GAME_FIXTURE: GameDetailAnswer = {
  game: {
    id: '0199b2d2-7cc7-7d75-bcea-7d28b628f103', mode: 'arena', startedAt: NOW - 7_200_000, durationSeconds: 660, result: 'win', turns: 12,
    replayId: null,
    arena: { runId: 'arena-0012', playerClass: 'PALADIN', opponentClass: 'ROGUE', gameNumber: 3, winsBefore: 2, lossesBefore: 0, underground: true,
      wentFirst: true, deckCode: null },
    cardLists: { mulligan: null, opponentCards: ['CORE_CS2_024'], finalDeck: [] },
  },
  cards: CARD_NAMES,
};
