/*
 * Fixed answers of the cabinet API for Storybook and the markup tests: a few
 * readable rows instead of a recorded payload.
 */
import type { HistoryGame, StatsOverview } from '../../model/cabinet';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 9, 20);

export const CABINET_MODES_FIXTURE = { battlegrounds: 214, standard: 163, wild: 41, arena: 58 };

export const LATEST_GAMES_FIXTURE: HistoryGame[] = [
  { id: '0199b2d2-7cc7-7d75-bcea-7d28b628ef01', mode: 'battlegrounds', startedAt: NOW - 1 * 3_600_000, durationSeconds: 1260, result: 'win',
    turns: 13, replayId: 'Ab3dE5gH9k', heroCardId: 'BG20_HERO_242', placement: 2, duos: false, ratingAfter: 6451, delta: 39 },
  { id: '0199b2d2-7cc7-7d75-bcea-7d28b628ef02', mode: 'standard', startedAt: NOW - 3 * 3_600_000, durationSeconds: 540, result: 'win',
    turns: 9, replayId: null, playerClass: 'DEATHKNIGHT', opponentClass: 'MAGE', deckId: 'AbCdEfGh12345678', deckName: 'Blood DK',
    archetype: 'Blood Death Knight', opponentArchetype: 'Spell Mage', ranked: true, rankAfter: { starLevel: 46, stars: 3, legendRank: null } },
  { id: '0199b2d2-7cc7-7d75-bcea-7d28b628ef03', mode: 'standard', startedAt: NOW - 4 * 3_600_000, durationSeconds: 610, result: 'loss',
    turns: 11, replayId: null, playerClass: 'DEATHKNIGHT', opponentClass: 'ROGUE', deckId: 'AbCdEfGh12345678', deckName: 'Blood DK',
    archetype: 'Blood Death Knight', opponentArchetype: null, ranked: true, rankAfter: { starLevel: 46, stars: 2, legendRank: null } },
  { id: '0199b2d2-7cc7-7d75-bcea-7d28b628ef04', mode: 'arena', startedAt: NOW - DAY, durationSeconds: 720, result: 'loss', turns: 10,
    replayId: null, playerClass: 'PALADIN', opponentClass: 'ROGUE', runId: 'arena-0001', gameNumber: 5, underground: false },
  { id: '0199b2d2-7cc7-7d75-bcea-7d28b628ef05', mode: 'battlegrounds', startedAt: NOW - DAY - 3_600_000, durationSeconds: 980, result: 'loss',
    turns: 10, replayId: null, heroCardId: 'BG20_HERO_101', placement: 7, duos: true, ratingAfter: 6012, delta: -61 },
  { id: '0199b2d2-7cc7-7d75-bcea-7d28b628ef06', mode: 'wild', startedAt: NOW - 2 * DAY, durationSeconds: 430, result: 'win', turns: 7,
    replayId: null, playerClass: 'WARLOCK', opponentClass: 'PRIEST', deckId: 'ZyXwVuTs98765432', deckName: null, archetype: null,
    opponentArchetype: null, ranked: false, rankAfter: null },
];

const series = <T>(length: number, point: (index: number) => T) => Array.from({ length }, (_, index) => point(index));

export const OVERVIEW_FIXTURE: StatsOverview = {
  period: 'all',
  battlegrounds: {
    games: 186, averagePlacement: 3.86, top4Rate: 58.6, currentRating: 6451, highestRating: 6620, ratingChange: 412,
    series: series(40, index => ({ startedAt: NOW - (40 - index) * DAY / 2, rating: Math.round(6040 + index * 11 + Math.sin(index) * 70) })),
  },
  duos: {
    games: 28, averagePlacement: 2.21, top4Rate: 64.3, currentRating: 6012, highestRating: 6150, ratingChange: -40,
    series: series(8, index => ({ startedAt: NOW - (8 - index) * DAY, rating: 6050 + index * 5 })),
  },
  standard: {
    games: 163, wins: 89, winrate: 54.6, currentRank: { starLevel: 46, stars: 3, legendRank: null },
    bestRank: { starLevel: 51, stars: 0, legendRank: 4210 },
    series: series(30, index => {
      const starLevel = Math.min(51, 38 + Math.floor(index / 3));
      return { startedAt: NOW - (30 - index) * DAY / 3, value: starLevel * 4 + (index % 4), rank: { starLevel, stars: index % 4, legendRank: null } };
    }),
  },
  wild: { games: 41, wins: 19, winrate: 46.3, currentRank: null, bestRank: null, series: [] },
  arena: {
    runs: 9, games: 58, averageWins: 4.33, gameWinrate: 55.2,
    bestRun: { runId: 'arena-0001', playerClass: 'PALADIN', wins: 9, losses: 3, games: 12, startedAt: NOW - 5 * DAY, lastPlayedAt: NOW - 4 * DAY,
      complete: true, underground: false },
  },
  latestGames: LATEST_GAMES_FIXTURE,
  cards: { BG20_HERO_242: 'Гафф Рунический Тотем', BG20_HERO_101: 'Зирелла' },
};

/** An account that played only Battlegrounds Duos in the period, and nothing else. */
export const OVERVIEW_DUOS_ONLY_FIXTURE: StatsOverview = {
  ...OVERVIEW_FIXTURE,
  battlegrounds: { ...OVERVIEW_FIXTURE.battlegrounds, games: 0, series: [], averagePlacement: null, top4Rate: null, currentRating: null,
    highestRating: null, ratingChange: null },
  standard: { ...OVERVIEW_FIXTURE.standard, games: 0, wins: 0, winrate: null, series: [] },
  wild: { ...OVERVIEW_FIXTURE.wild, games: 0, wins: 0, winrate: null },
  arena: { runs: 0, games: 0, averageWins: null, gameWinrate: null, bestRun: null },
  latestGames: LATEST_GAMES_FIXTURE.filter(game => game.mode === 'battlegrounds' && game.duos),
};
