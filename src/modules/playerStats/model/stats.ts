import type { BoardCardMeta, MinionKeyword } from '../../../shared/ui/minionBoardModel';

/**
 * Client view of `GET /api/account/game-stats` (docs/specs/player-game-stats.md).
 * The server owns aggregation; these types only describe what it returns.
 */
export type PlayerStatsMode = 'battlegrounds' | 'standard' | 'wild' | 'arena';
export type StatsPeriod = 'all' | '7' | '30' | '90' | 'season';
export type GlobalMmrFilter = 'TOP_50_PERCENT' | 'TOP_20_PERCENT' | 'TOP_5_PERCENT' | 'TOP_1_PERCENT';
export type GlobalAvailability = 'available' | 'subscription' | 'unavailable' | 'none';
export type HearthstoneClass = 'DEATHKNIGHT' | 'DEMONHUNTER' | 'DRUID' | 'HUNTER' | 'MAGE' | 'PALADIN'
  | 'PRIEST' | 'ROGUE' | 'SHAMAN' | 'WARLOCK' | 'WARRIOR';

export type WinLoss = { games: number; wins: number };
export type BoardMinion = { cardId: string; attack: number; health: number; golden: boolean; keywords?: readonly MinionKeyword[] };
export type LadderRank = { starLevel: number; stars: number; legendRank: number | null };

/** One game of «Последние игры», newest first; `replayId` links the account's web replay of it. */
type RecentGameBase = { id: string; startedAt: number; durationSeconds: number; result: 'win' | 'loss' | 'tie'; turns: number | null;
  replayId: string | null };
export type RecentConstructedGame = RecentGameBase & { playerClass: HearthstoneClass; opponentClass: HearthstoneClass;
  deckName: string | null; archetype: string | null; opponentArchetype: string | null; ranked: boolean; rankAfter: LadderRank | null };
export type RecentBattlegroundsGame = RecentGameBase & { heroCardId: string; placement: number; ratingAfter: number | null; delta: number | null };
export type RecentArenaGame = RecentGameBase & { playerClass: HearthstoneClass; opponentClass: HearthstoneClass; gameNumber: number;
  underground: boolean };

export type RatingPoint = {
  id: string;
  startedAt: number;
  heroCardId: string;
  placement: number;
  rating: number;
  delta: number | null;
  anomalyCardId: string | null;
  tavernTier: number | null;
  board: BoardMinion[];
};

export type HeroStats = {
  heroCardId: string;
  games: number;
  netRating: number | null;
  averagePlacement: number;
  placements: number[];
  combat: Array<{ turn: number; winrate: number; rounds: number }>;
  offered: number;
  picked: number;
  global: {
    averagePlacement: number | null;
    pickRatePercent: number | null;
    placementPercent: number[] | null;
    combat: Array<{ turn: number; winrate: number }> | null;
  } | null;
};

export type BattlegroundsStats = {
  mode: 'battlegrounds';
  period: StatsPeriod;
  duos: boolean;
  games: number;
  summary: {
    highestRating: number | null;
    currentRating: number | null;
    ratingChange: number | null;
    averagePlacement: number | null;
    placements: number[];
    top4Rate: number | null;
    firstPlaces: number;
    timePlayedSeconds: number;
  };
  ratingSeries: RatingPoint[];
  heroes: HeroStats[];
  recentGames: RecentBattlegroundsGame[];
  global: { availability: GlobalAvailability; mmr: GlobalMmrFilter };
  cards: Record<string, string>;
  cardMeta?: Record<string, BoardCardMeta>;
};

export type ConstructedStats = {
  mode: 'standard' | 'wild';
  period: StatsPeriod;
  games: number;
  summary: {
    wins: number;
    losses: number;
    ties: number;
    winrate: number | null;
    rankedGames: number;
    averageDurationSeconds: number | null;
    averageTurns: number | null;
    timePlayedSeconds: number;
    currentRank: LadderRank | null;
    bestRank: LadderRank | null;
    first: WinLoss;
    coin: WinLoss;
  };
  rankSeries: Array<{ id: string; startedAt: number; result: string; playerClass: HearthstoneClass; rank: LadderRank; value: number }>;
  decks: Array<WinLoss & { key: string;
    /** The deck's address in `/me/<format>/decks/<id>/`; absent in answers of servers before the cabinet. */
    id?: string; deckCode: string | null; deckName: string | null; archetype: string | null;
    playerClass: HearthstoneClass; lastPlayedAt: number;
    /** The deck's latest results, oldest first (at most 30); missing in answers cached before it existed. */
    results?: Array<'win' | 'loss' | 'tie'> }>;
  archetypes: Array<WinLoss & { archetype: string; playerClass: HearthstoneClass; globalWinrate: number | null }>;
  classes: Array<WinLoss & { playerClass: HearthstoneClass; globalWinrate: number | null }>;
  opponentClasses: Array<WinLoss & { opponentClass: HearthstoneClass }>;
  /** Every game of the period with a recognised opponent archetype, most met first; absent from servers before it existed. */
  opponentArchetypes?: Array<WinLoss & { opponentArchetype: string; opponentClass: HearthstoneClass }>;
  matchups: Array<WinLoss & { playerClass: HearthstoneClass; opponentClass: HearthstoneClass }>;
  recentGames: RecentConstructedGame[];
  global: { availability: GlobalAvailability };
};

export type ArenaRun = {
  runId: string;
  playerClass: HearthstoneClass;
  wins: number;
  losses: number;
  games: number;
  startedAt: number;
  lastPlayedAt: number;
  complete: boolean;
  underground: boolean;
};

export type ArenaStats = {
  mode: 'arena';
  period: StatsPeriod;
  games: number;
  summary: {
    runs: number;
    averageWins: number | null;
    bestRun: ArenaRun | null;
    twelveWinRuns: number;
    wins: number;
    losses: number;
    gameWinrate: number | null;
    timePlayedSeconds: number;
  };
  runs: ArenaRun[];
  classes: Array<{ playerClass: HearthstoneClass; runs: number; averageWins: number; games: number; wins: number; }>;
  recentGames: RecentArenaGame[];
  global: { availability: GlobalAvailability };
};

export type PlayerStats = BattlegroundsStats | ConstructedStats | ArenaStats;

export type PlayerStatsQuery = { mode: PlayerStatsMode; period: StatsPeriod; duos: boolean; mmr: GlobalMmrFilter };
