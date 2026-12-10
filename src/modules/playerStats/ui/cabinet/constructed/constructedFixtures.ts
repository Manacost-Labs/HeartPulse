/*
 * Fixed constructed answers for Storybook and the markup tests of the
 * Standard, Wild and deck pages of `/me/`: a few readable decks and games.
 */
import type { DeckStatsAnswer, GameHistoryPage, HistoryGame } from '../../../model/cabinet';
import type { ConstructedStats, HearthstoneClass, RecentConstructedGame } from '../../../model/stats';

const NOW = Date.UTC(2026, 11, 9, 20);
const HOUR = 3_600_000;
export const BLOOD_DK_ID = 'AbCdEfGh12345678';
const DRAGON_PRIEST_ID = 'PrIeSt_Dragon-01';

const OPPONENTS: HearthstoneClass[] = ['MAGE', 'ROGUE', 'PRIEST', 'WARRIOR', 'DRUID', 'HUNTER', 'PALADIN'];
const OPPONENT_ARCHETYPES: Partial<Record<HearthstoneClass, string>> = { MAGE: 'Spell Mage', ROGUE: 'Cycle Rogue', PRIEST: 'Dragon Priest' };

const recent: RecentConstructedGame[] = Array.from({ length: 24 }, (_, index) => {
  const opponentClass = OPPONENTS[index % OPPONENTS.length];
  return {
    id: `0199b2d2-7cc7-7d75-bcea-7d28b62${(800 + index).toString().padStart(5, '0')}`,
    startedAt: NOW - index * 5 * HOUR,
    durationSeconds: 420 + (index % 5) * 60,
    result: index % 3 === 2 ? 'loss' : 'win',
    turns: 7 + (index % 6),
    replayId: null,
    playerClass: 'DEATHKNIGHT',
    opponentClass,
    deckName: 'Кровь и лёд',
    archetype: 'Blood Death Knight',
    opponentArchetype: index % 4 === 3 ? null : OPPONENT_ARCHETYPES[opponentClass] ?? null,
    ranked: true,
    rankAfter: { starLevel: 46, stars: index % 4, legendRank: null },
  };
});

export const CONSTRUCTED_FIXTURE: ConstructedStats = {
  mode: 'standard',
  period: 'all',
  games: 64,
  summary: {
    wins: 37, losses: 26, ties: 1, winrate: 57.8, rankedGames: 58, averageDurationSeconds: 548, averageTurns: 9.4,
    timePlayedSeconds: 35_072, currentRank: { starLevel: 46, stars: 3, legendRank: null }, bestRank: { starLevel: 51, stars: 0, legendRank: 4210 },
    first: { games: 30, wins: 18 }, coin: { games: 31, wins: 17 },
  },
  rankSeries: Array.from({ length: 30 }, (_, index) => {
    const starLevel = Math.min(51, 38 + Math.floor(index / 3));
    return { id: `rank-${index}`, startedAt: NOW - (30 - index) * 8 * HOUR, result: index % 3 === 2 ? 'loss' : 'win', playerClass: 'DEATHKNIGHT' as const,
      rank: { starLevel, stars: index % 4, legendRank: null }, value: starLevel * 4 + (index % 4) };
  }),
  decks: [
    { key: 'deck:blood', id: BLOOD_DK_ID, deckCode: 'AAECAfHhBAKH9gWV8gUOh+MEq+8E', deckName: 'Кровь и лёд', archetype: 'Blood Death Knight',
      playerClass: 'DEATHKNIGHT', lastPlayedAt: NOW - HOUR, games: 41, wins: 26,
      results: ['win', 'loss', 'win', 'win', 'loss', 'win', 'win', 'loss', 'win', 'win', 'win', 'loss', 'win', 'loss', 'win', 'win'] },
    { key: 'deck:dragon', id: DRAGON_PRIEST_ID, deckCode: 'AAECAa0GBPDtBIGlBuqmBomyBg2t', deckName: 'Драконы', archetype: 'Dragon Priest',
      playerClass: 'PRIEST', lastPlayedAt: NOW - 3 * 24 * HOUR, games: 19, wins: 9,
      results: ['loss', 'win', 'loss', 'loss', 'win', 'win', 'loss', 'win', 'loss', 'loss'] },
    { key: 'deck:elemental', id: 'ShAmAn_Element01', deckCode: null, deckName: null, archetype: 'Elemental Shaman', playerClass: 'SHAMAN',
      lastPlayedAt: NOW - 9 * 24 * HOUR, games: 4, wins: 2, results: ['win', 'loss', 'loss', 'win'] },
  ],
  archetypes: [
    { archetype: 'Blood Death Knight', playerClass: 'DEATHKNIGHT', games: 41, wins: 26, globalWinrate: 52.4 },
    { archetype: 'Dragon Priest', playerClass: 'PRIEST', games: 19, wins: 9, globalWinrate: 50.9 },
    { archetype: 'Elemental Shaman', playerClass: 'SHAMAN', games: 4, wins: 2, globalWinrate: null },
  ],
  classes: [
    { playerClass: 'DEATHKNIGHT', games: 41, wins: 26, globalWinrate: 51.8 },
    { playerClass: 'PRIEST', games: 19, wins: 9, globalWinrate: 50.2 },
    { playerClass: 'SHAMAN', games: 4, wins: 2, globalWinrate: null },
  ],
  opponentClasses: [
    { opponentClass: 'MAGE', games: 14, wins: 9 }, { opponentClass: 'ROGUE', games: 12, wins: 5 }, { opponentClass: 'PRIEST', games: 10, wins: 7 },
    { opponentClass: 'WARRIOR', games: 9, wins: 4 }, { opponentClass: 'DRUID', games: 8, wins: 6 }, { opponentClass: 'HUNTER', games: 7, wins: 4 },
    { opponentClass: 'PALADIN', games: 4, wins: 2 },
  ],
  opponentArchetypes: [
    { opponentArchetype: 'Spell Mage', opponentClass: 'MAGE', games: 11, wins: 7 },
    { opponentArchetype: 'Cycle Rogue', opponentClass: 'ROGUE', games: 9, wins: 4 },
    { opponentArchetype: 'Dragon Priest', opponentClass: 'PRIEST', games: 4, wins: 3 },
  ],
  matchups: [
    { playerClass: 'DEATHKNIGHT', opponentClass: 'MAGE', games: 9, wins: 7 }, { playerClass: 'DEATHKNIGHT', opponentClass: 'ROGUE', games: 8, wins: 3 },
    { playerClass: 'DEATHKNIGHT', opponentClass: 'PRIEST', games: 7, wins: 5 }, { playerClass: 'DEATHKNIGHT', opponentClass: 'WARRIOR', games: 6, wins: 3 },
    { playerClass: 'DEATHKNIGHT', opponentClass: 'DRUID', games: 5, wins: 4 }, { playerClass: 'DEATHKNIGHT', opponentClass: 'HUNTER', games: 4, wins: 3 },
    { playerClass: 'DEATHKNIGHT', opponentClass: 'PALADIN', games: 2, wins: 1 }, { playerClass: 'PRIEST', opponentClass: 'MAGE', games: 4, wins: 2 },
    { playerClass: 'PRIEST', opponentClass: 'ROGUE', games: 3, wins: 1 }, { playerClass: 'PRIEST', opponentClass: 'PRIEST', games: 3, wins: 2 },
    { playerClass: 'PRIEST', opponentClass: 'WARRIOR', games: 3, wins: 1 }, { playerClass: 'PRIEST', opponentClass: 'DRUID', games: 3, wins: 2 },
    { playerClass: 'PRIEST', opponentClass: 'HUNTER', games: 2, wins: 1 }, { playerClass: 'PRIEST', opponentClass: 'PALADIN', games: 1, wins: 0 },
    { playerClass: 'SHAMAN', opponentClass: 'MAGE', games: 1, wins: 0 }, { playerClass: 'SHAMAN', opponentClass: 'ROGUE', games: 1, wins: 1 },
    { playerClass: 'SHAMAN', opponentClass: 'HUNTER', games: 1, wins: 0 }, { playerClass: 'SHAMAN', opponentClass: 'PALADIN', games: 1, wins: 1 },
  ],
  recentGames: recent,
  global: { availability: 'available' },
};

/** The same account without the paid comparison. */
export const CONSTRUCTED_SUBSCRIPTION_FIXTURE: ConstructedStats = {
  ...CONSTRUCTED_FIXTURE,
  archetypes: CONSTRUCTED_FIXTURE.archetypes.map(item => ({ ...item, globalWinrate: null })),
  classes: CONSTRUCTED_FIXTURE.classes.map(item => ({ ...item, globalWinrate: null })),
  global: { availability: 'subscription' },
};

/** The game history rows of these games, as `/api/account/games` answers them. */
export const constructedHistory = (games: readonly RecentConstructedGame[], format: 'standard' | 'wild' = 'standard'): GameHistoryPage => {
  const rows: HistoryGame[] = games.slice(0, 20).map(game => ({ ...game, mode: format, deckId: BLOOD_DK_ID }));
  return { games: rows, pagination: { page: 1, pageSize: 20, totalItems: games.length, totalPages: Math.ceil(games.length / 20) }, truncated: false,
    cards: {} };
};

/** One deck's answer: the mode answer computed from the deck's games only, plus `deck`. */
export const DECK_FIXTURE: DeckStatsAnswer = {
  ...CONSTRUCTED_FIXTURE,
  games: 41,
  summary: { ...CONSTRUCTED_FIXTURE.summary, wins: 26, losses: 15, ties: 0, winrate: 63.4, rankedGames: 38, first: { games: 20, wins: 14 },
    coin: { games: 19, wins: 11 } },
  decks: [CONSTRUCTED_FIXTURE.decks[0]],
  archetypes: [CONSTRUCTED_FIXTURE.archetypes[0]],
  classes: [CONSTRUCTED_FIXTURE.classes[0]],
  matchups: CONSTRUCTED_FIXTURE.matchups.filter(item => item.playerClass === 'DEATHKNIGHT'),
  opponentClasses: CONSTRUCTED_FIXTURE.matchups.filter(item => item.playerClass === 'DEATHKNIGHT')
    .map(({ opponentClass, games, wins }) => ({ opponentClass, games, wins })),
  opponentArchetypes: [
    { opponentArchetype: 'Spell Mage', opponentClass: 'MAGE', games: 7, wins: 5 },
    { opponentArchetype: 'Cycle Rogue', opponentClass: 'ROGUE', games: 6, wins: 2 },
    { opponentArchetype: 'Dragon Priest', opponentClass: 'PRIEST', games: 3, wins: 2 },
  ],
  deck: CONSTRUCTED_FIXTURE.decks[0],
};
