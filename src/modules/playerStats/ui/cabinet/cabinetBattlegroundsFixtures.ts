/*
 * Fixed Battlegrounds answers of the cabinet API for Storybook and the markup
 * tests: a few readable heroes and games instead of a recorded payload.
 */
import type { GameHistoryPage, HeroStatsAnswer } from '../../model/cabinet';
import type { BattlegroundsStats, HeroStats } from '../../model/stats';

const DAY = 86_400_000;
const START = Date.UTC(2026, 10, 1, 18);
const DELTAS = [62, 41, 22, 6, -8, -24, -41, -58];
const PLACES = [2, 5, 1, 4, 7, 3, 2, 6, 8, 1, 3, 4, 5, 2, 6, 3, 1, 4, 7, 2, 3, 5, 1, 4];

const HEROES: Array<[string, string]> = [
  ['BG20_HERO_242', 'Гафф Рунический Тотем'],
  ['BG20_HERO_101', 'Зирелла'],
  ['BG20_HERO_201', 'Вол\'джин'],
  ['BG20_HERO_280', 'Куртрус Ливень Пепла'],
  ['BG20_HERO_100', 'Рокара'],
];
const MINIONS: Array<[string, string]> = [
  ['BGS_018', 'Голдринн, Великий волк'],
  ['BG27_084', 'Шустрый скарабей'],
  ['BG26_817', 'Коллекционер мечей'],
  ['BG26_135', 'Музыкант Южных Морей'],
];

const series: BattlegroundsStats['ratingSeries'] = (() => {
  let rating = 6_400;
  return PLACES.map((placement, index) => {
    rating += DELTAS[placement - 1];
    return {
      id: `0199b2d2-7cc7-7d75-bcea-7d28b62a${String(index).padStart(4, '0')}`,
      startedAt: START + index * 1.5 * DAY,
      // Рокара is a small sample: two games only.
      heroCardId: HEROES[index === 7 || index === 23 ? 4 : index % 4][0],
      placement,
      rating,
      delta: DELTAS[placement - 1],
      anomalyCardId: null,
      tavernTier: 6,
      board: MINIONS.map(([cardId], slot) => ({ cardId, attack: 10 + slot * 6, health: 12 + slot * 5, golden: slot === 0 })),
    };
  });
})();

const combat = (shift: number) => Array.from({ length: 13 }, (_, turn) => ({
  turn: turn + 1, winrate: Math.min(95, 38 + ((turn * 9 + shift * 13) % 40)), rounds: turn < 10 ? 8 : 2,
}));

/** A hero's numbers from its games in `series`, so the hero page, its chart and its game list agree. */
function hero(index: number, offered: number, picked: number): HeroStats {
  const own = series.filter(point => point.heroCardId === HEROES[index][0]);
  const placements = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const point of own) placements[point.placement - 1] += 1;
  return {
    heroCardId: HEROES[index][0],
    games: own.length,
    netRating: own.reduce((sum, point) => sum + (point.delta ?? 0), 0),
    averagePlacement: Math.round((own.reduce((sum, point) => sum + point.placement, 0) / own.length) * 100) / 100,
    placements,
    combat: combat(index),
    offered,
    picked,
    global: null,
  };
}

const HERO_STATS: HeroStats[] = [hero(0, 7, 5), hero(1, 6, 5), hero(2, 8, 5), hero(3, 0, 0), hero(4, 6, 4)];

const ratings = series.map(point => point.rating);

/** Solo, all time, without the subscription that opens the global comparison. */
export const BATTLEGROUNDS_STATS_FIXTURE: BattlegroundsStats = {
  mode: 'battlegrounds',
  period: 'all',
  duos: false,
  games: series.length,
  summary: {
    highestRating: Math.max(...ratings),
    currentRating: ratings.at(-1) ?? null,
    ratingChange: (ratings.at(-1) ?? 6_400) - 6_400,
    averagePlacement: Math.round((PLACES.reduce((sum, place) => sum + place, 0) / PLACES.length) * 100) / 100,
    placements: [1, 2, 3, 4, 5, 6, 7, 8].map(place => PLACES.filter(value => value === place).length),
    top4Rate: Math.round((PLACES.filter(place => place <= 4).length / PLACES.length) * 1000) / 10,
    firstPlaces: PLACES.filter(place => place === 1).length,
    timePlayedSeconds: series.length * 1_380,
  },
  ratingSeries: series,
  heroes: HERO_STATS,
  recentGames: [...series].reverse().slice(0, 12).map((point, index) => ({
    id: point.id, startedAt: point.startedAt, durationSeconds: 1_380, result: point.placement <= 4 ? 'win' as const : 'loss' as const,
    turns: 13, replayId: index % 4 === 0 ? `bgReplay${index}a` : null, heroCardId: point.heroCardId, placement: point.placement,
    ratingAfter: point.rating, delta: point.delta })),
  global: { availability: 'subscription', mmr: 'TOP_50_PERCENT' },
  cards: Object.fromEntries([...HEROES, ...MINIONS]),
};

const GLOBAL_PLACES = [16.1, 14.8, 13.6, 12.7, 11.9, 11.1, 10.3, 9.5];

/** The same answer for a subscriber: every hero carries its «в среднем по данным Hearthpulse». */
export const BATTLEGROUNDS_GLOBAL_FIXTURE: BattlegroundsStats = {
  ...BATTLEGROUNDS_STATS_FIXTURE,
  global: { availability: 'available', mmr: 'TOP_20_PERCENT' },
  heroes: HERO_STATS.map((item, index) => ({
    ...item,
    global: {
      averagePlacement: 4.1 + index * 0.12,
      pickRatePercent: 42 - index * 4,
      placementPercent: GLOBAL_PLACES,
      combat: index < 3 ? combat(index + 2).map(({ turn, winrate }) => ({ turn, winrate: Math.max(30, winrate - 6) })) : null,
    },
  })),
};

const heroOf = (stats: BattlegroundsStats, index: number): HeroStatsAnswer => {
  const item = stats.heroes[index];
  return {
    ...stats,
    games: item.games,
    summary: { ...stats.summary, placements: item.placements, averagePlacement: item.averagePlacement, firstPlaces: item.placements[0],
      top4Rate: Math.round((item.placements.slice(0, 4).reduce((sum, count) => sum + count, 0) / item.games) * 1000) / 10,
      timePlayedSeconds: item.games * 1_380 },
    ratingSeries: stats.ratingSeries.filter(point => point.heroCardId === item.heroCardId),
    heroes: [item],
    recentGames: stats.recentGames.filter(game => game.heroCardId === item.heroCardId),
    hero: item,
  };
};

/** Гафф, the most played hero, without and with the comparison. */
export const HERO_STATS_FIXTURE = heroOf(BATTLEGROUNDS_STATS_FIXTURE, 0);
export const HERO_GLOBAL_FIXTURE = heroOf(BATTLEGROUNDS_GLOBAL_FIXTURE, 0);

/** A hero with no games in the chosen filters: the API answers `hero: null`, not 404. */
export const HERO_EMPTY_FIXTURE: HeroStatsAnswer = {
  ...BATTLEGROUNDS_STATS_FIXTURE, games: 0, ratingSeries: [], heroes: [], recentGames: [], hero: null, cards: {},
  summary: { ...BATTLEGROUNDS_STATS_FIXTURE.summary, placements: [0, 0, 0, 0, 0, 0, 0, 0], averagePlacement: null, top4Rate: null,
    firstPlaces: 0, timePlayedSeconds: 0, highestRating: null, currentRating: null, ratingChange: null },
};

/** The hero's first history page (`/api/account/games?mode=battlegrounds&hero=…`). */
export const HERO_GAMES_FIXTURE: GameHistoryPage = {
  games: series.filter(point => point.heroCardId === HEROES[0][0]).reverse().map((point, index) => ({
    id: point.id, mode: 'battlegrounds' as const, startedAt: point.startedAt, durationSeconds: 1_380,
    result: point.placement <= 4 ? 'win' as const : 'loss' as const, turns: 13, replayId: index === 0 ? 'bgReplay0a' : null,
    heroCardId: point.heroCardId, placement: point.placement, duos: false, ratingAfter: point.rating, delta: point.delta })),
  pagination: { page: 1, pageSize: 20, totalItems: 5, totalPages: 1 },
  truncated: false,
  cards: Object.fromEntries(HEROES.slice(0, 1)),
};
