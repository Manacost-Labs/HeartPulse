/**
 * Client view of the cabinet API (docs/specs/player-game-stats.md#cabinet-api).
 * The server owns every number; these types only describe its answers.
 */
import type { BoardCardMeta } from '../../../shared/ui/minionBoardModel';
import type {
  ArenaStats,
  BattlegroundsStats,
  BoardMinion,
  ConstructedStats,
  HearthstoneClass,
  HeroStats,
  LadderRank,
  PlayerStatsMode,
  StatsPeriod,
} from './stats';

type HistoryGameBase = {
  id: string;
  startedAt: number;
  durationSeconds: number;
  result: 'win' | 'loss' | 'tie';
  turns: number | null;
  replayId: string | null;
};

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
  truncated: boolean;
  cards: Record<string, string>;
};

export type GameCardLists = {
  mulligan: { initial?: string[]; kept?: string[]; replaced?: string[]; after?: string[] } | null;
  opponentCards: string[];
  finalDeck: string[];
};

export type BattlegroundsGameDetail = {
  heroCardId: string;
  placement: number;
  duos: boolean;
  ratingBefore: number | null;
  ratingAfter: number | null;
  anomalyCardId: string | null;
  races: string[];
  tavernTier: number | null;
  finalBoard: BoardMinion[];
  combats: Array<{ turn: number; result: 'win' | 'loss' | 'tie'; damageDealt: number; damageTaken: number; opponentHeroCardId: string | null }>;
  heroOptions: string[];
  offers: Array<{ turn: number; kind: string; offered: string[]; picked: string | null }>;
};

export type ConstructedGameDetail = {
  ranked: boolean;
  playerClass: HearthstoneClass;
  opponentClass: HearthstoneClass;
  heroCardId: string | null;
  opponentHeroCardId: string | null;
  deckCode: string | null;
  deckName: string | null;
  archetype: string | null;
  opponentArchetype: string | null;
  wentFirst: boolean | null;
  rankBefore: LadderRank | null;
  rankAfter: LadderRank | null;
};

export type ArenaGameDetail = {
  runId: string;
  playerClass: HearthstoneClass;
  opponentClass: HearthstoneClass;
  gameNumber: number;
  winsBefore: number | null;
  lossesBefore: number | null;
  underground: boolean;
  wentFirst: boolean | null;
  deckCode: string | null;
};

export type GameDetail = HistoryGameBase & { cardLists: GameCardLists } & (
  | { mode: 'battlegrounds'; battlegrounds: BattlegroundsGameDetail }
  | { mode: 'standard' | 'wild'; deckId: string; constructed: ConstructedGameDetail }
  | { mode: 'arena'; arena: ArenaGameDetail });

export type GameDetailAnswer = { game: GameDetail; cards: Record<string, string>; cardMeta?: Record<string, BoardCardMeta> };

export type OverviewBattlegrounds = {
  games: number;
  averagePlacement: number | null;
  top4Rate: number | null;
  currentRating: number | null;
  highestRating: number | null;
  ratingChange: number | null;
  series: Array<{ startedAt: number; rating: number }>;
};

export type OverviewConstructed = {
  games: number;
  wins: number;
  winrate: number | null;
  currentRank: LadderRank | null;
  bestRank: LadderRank | null;
  series: Array<{ startedAt: number; value: number; rank: LadderRank }>;
};

export type StatsOverview = {
  period: StatsPeriod;
  battlegrounds: OverviewBattlegrounds;
  duos: OverviewBattlegrounds;
  standard: OverviewConstructed;
  wild: OverviewConstructed;
  arena: { runs: number; games: number; averageWins: number | null; gameWinrate: number | null; bestRun: ArenaStats['summary']['bestRun'] };
  latestGames: HistoryGame[];
  cards: Record<string, string>;
};

/** The Battlegrounds answer limited to one hero; `hero` is null when it has no games in the filters. */
export type HeroStatsAnswer = BattlegroundsStats & { hero: HeroStats | null };
/** The constructed answer limited to one deck; `deck` is null when it has no games in the filters. */
export type DeckStatsAnswer = ConstructedStats & { deck: ConstructedStats['decks'][number] | null };

export type { PlayerStatsMode };
