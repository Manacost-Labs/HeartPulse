import type { ArenaDetail, BattlegroundsDetail, ConstructedDetail, GameResult, HearthstoneClass, LadderRank, PlayerGameMode } from './game.js';
import type { ArenaRun, StatsPeriod } from './stats.js';

/** Games of one page of `GET /account/games`. */
export const HISTORY_PAGE_SIZE = 20;
/** Games of every mode in «Последние игры» of the overview. */
export const OVERVIEW_LATEST_GAMES = 10;
/** Points per line in the overview: enough for a trend at a glance. */
export const OVERVIEW_SERIES_POINTS = 100;

// The same three patterns as shared/playerCabinetIds.ts (the Next proxy) and the client's cabinetIds.ts: a module may
// not import the top-level shared directory, so each runtime keeps a copy and tests/player-cabinet-proxy.test.ts holds
// them equal.
/** A Battlegrounds hero's card id. */
export const HERO_CARD_ID_PATTERN = /^[A-Za-z0-9_]{2,64}$/;
/** `deckIdOf()`: a 16-character base64url digest. */
export const DECK_ID_PATTERN = /^[A-Za-z0-9_-]{16}$/;
/** A tracker event id (UUID), the id of a game. */
export const GAME_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Filters of the game history; `null` means «any». `duos` applies to Battlegrounds only. */
export type GameHistoryFilters = {
  mode: PlayerGameMode | null;
  duos: boolean | null;
  period: StatsPeriod;
  playerClass: HearthstoneClass | null;
  opponentClass: HearthstoneClass | null;
  heroCardId: string | null;
  deckId: string | null;
  page: number;
};

type HistoryGameBase = {
  id: string;
  startedAt: number;
  durationSeconds: number;
  result: GameResult;
  turns: number | null;
  /** The account's live web replay of this game, looked up on every answer. */
  replayId: string | null;
};

/** One row of the history: what a list needs to show and filter a game, never its full detail. */
export type HistoryGame =
  | HistoryGameBase & { mode: 'battlegrounds'; heroCardId: string; placement: number; duos: boolean; ratingAfter: number | null;
    delta: number | null }
  | HistoryGameBase & { mode: 'standard' | 'wild'; playerClass: HearthstoneClass; opponentClass: HearthstoneClass; deckId: string;
    deckName: string | null; archetype: string | null; opponentArchetype: string | null; ranked: boolean; rankAfter: LadderRank | null }
  | HistoryGameBase & { mode: 'arena'; playerClass: HearthstoneClass; opponentClass: HearthstoneClass; runId: string; gameNumber: number;
    underground: boolean };

export type GameHistoryPage = {
  games: HistoryGame[];
  pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
  /** True when the newest 5 000 games were read: older games are not in `totalItems`. */
  truncated: boolean;
  /** Names of the Battlegrounds heroes on this page (card id → name); missing names fall back to the art. */
  cards: Record<string, string>;
};

/** The v1 card lists stored with the game: card ids only. */
export type GameCardLists = {
  mulligan: { initial?: string[]; kept?: string[]; replaced?: string[]; after?: string[] } | null;
  opponentCards: string[];
  finalDeck: string[];
};

/** One game in full, for `/me/games/<id>/`. */
export type GameDetail = HistoryGameBase & { cardLists: GameCardLists } & (
  | { mode: 'battlegrounds'; battlegrounds: BattlegroundsDetail }
  | { mode: 'standard' | 'wild'; deckId: string; constructed: ConstructedDetail }
  | { mode: 'arena'; arena: ArenaDetail });

type OverviewBattlegrounds = {
  games: number;
  averagePlacement: number | null;
  top4Rate: number | null;
  currentRating: number | null;
  highestRating: number | null;
  ratingChange: number | null;
  /** Oldest first, at most `OVERVIEW_SERIES_POINTS`. */
  series: Array<{ startedAt: number; rating: number }>;
};
type OverviewConstructed = {
  games: number;
  wins: number;
  winrate: number | null;
  currentRank: LadderRank | null;
  bestRank: LadderRank | null;
  series: Array<{ startedAt: number; value: number; rank: LadderRank }>;
};

/** `GET /account/game-stats/overview`: every mode in short, from the same cached answers as the mode pages. */
export type StatsOverview = {
  period: StatsPeriod;
  battlegrounds: OverviewBattlegrounds;
  duos: OverviewBattlegrounds;
  standard: OverviewConstructed;
  wild: OverviewConstructed;
  arena: { runs: number; games: number; averageWins: number | null; gameWinrate: number | null; bestRun: ArenaRun | null };
  /** The newest games of every mode, newest first. */
  latestGames: HistoryGame[];
  cards: Record<string, string>;
};
