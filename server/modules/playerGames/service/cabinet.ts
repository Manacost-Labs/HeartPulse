import type { BoardCardMeta } from '../../../../shared/minionBoard.js';
import {
  HISTORY_PAGE_SIZE,
  OVERVIEW_LATEST_GAMES,
  OVERVIEW_SERIES_POINTS,
  type GameDetail,
  type GameHistoryFilters,
  type GameHistoryPage,
  type HistoryGame,
  type StatsOverview,
} from '../model/cabinet.js';
import type { GameEventType, StatisticsEvent } from '../model/events.js';
import type { PlayerGame } from '../model/game.js';
import type { ArenaStats, BattlegroundsStats, ConstructedStats, GlobalMmrFilter, StatsPeriod } from '../model/stats.js';
import { statisticsFromEvent } from '../schema/gameSchema.js';
import { v1Lists } from '../schema/v1Lists.js';
import { constructedDeckKey, deckIdOf } from './deckIdentity.js';
import type { PlayerStatsService } from './playerStats.js';

const ROWS_TTL_MS = 5 * 60_000;
/** History rows are ~300 bytes; 5 000 per entry keeps the worst case of this cache near 50 MB. */
const MAX_ROW_ENTRIES = 32;

/** Event types per history source; Standard and Wild share `constructed_match`, Arena runs are not games. */
const HISTORY_SOURCES = {
  all: ['battlegrounds_match', 'constructed_match', 'arena_match'],
  battlegrounds: ['battlegrounds_match'],
  constructed: ['constructed_match'],
  arena: ['arena_match'],
} as const satisfies Record<string, readonly GameEventType[]>;
type HistorySource = keyof typeof HISTORY_SOURCES;

export type LoadStatisticsEvent = (userId: string, eventId: string) => StatisticsEvent | null;

function historyRow(game: PlayerGame): HistoryGame {
  const base = { id: game.id, startedAt: game.startedAt, durationSeconds: game.durationSeconds, result: game.result, turns: game.turns,
    replayId: null };
  if (game.mode === 'battlegrounds') {
    const { heroCardId, placement, duos, ratingBefore, ratingAfter } = game.battlegrounds;
    return { ...base, mode: 'battlegrounds', heroCardId, placement, duos, ratingAfter,
      delta: ratingBefore !== null && ratingAfter !== null ? ratingAfter - ratingBefore : null };
  }
  if (game.mode === 'arena') {
    const { playerClass, opponentClass, runId, gameNumber, underground } = game.arena;
    return { ...base, mode: 'arena', playerClass, opponentClass, runId, gameNumber, underground };
  }
  const detail = game.constructed;
  return { ...base, mode: game.mode, playerClass: detail.playerClass, opponentClass: detail.opponentClass,
    deckId: deckIdOf(constructedDeckKey(detail)), deckName: detail.deckName, archetype: detail.archetype,
    opponentArchetype: detail.opponentArchetype, ranked: detail.ranked, rankAfter: detail.rankAfter };
}

function sourceOf(mode: GameHistoryFilters['mode']): HistorySource {
  if (mode === null) return 'all';
  return mode === 'standard' || mode === 'wild' ? 'constructed' : mode;
}

function matches(row: HistoryGame, filters: GameHistoryFilters): boolean {
  if (filters.mode && row.mode !== filters.mode) return false;
  if (filters.duos !== null && (row.mode !== 'battlegrounds' || row.duos !== filters.duos)) return false;
  if (filters.heroCardId && (row.mode !== 'battlegrounds' || row.heroCardId !== filters.heroCardId)) return false;
  if (filters.deckId && ((row.mode !== 'standard' && row.mode !== 'wild') || row.deckId !== filters.deckId)) return false;
  if (filters.playerClass && (row.mode === 'battlegrounds' || row.playerClass !== filters.playerClass)) return false;
  if (filters.opponentClass && (row.mode === 'battlegrounds' || row.opponentClass !== filters.opponentClass)) return false;
  return true;
}

/** Every card id a game page may show, for one name lookup. */
function cardIdsOf(game: PlayerGame, lists: GameDetail['cardLists']): string[] {
  const ids = new Set<string>([...lists.opponentCards, ...lists.finalDeck, ...Object.values(lists.mulligan ?? {}).flat()]);
  if (game.mode === 'battlegrounds') {
    const detail = game.battlegrounds;
    ids.add(detail.heroCardId);
    if (detail.anomalyCardId) ids.add(detail.anomalyCardId);
    for (const minion of detail.finalBoard) ids.add(minion.cardId);
    for (const id of detail.heroOptions) ids.add(id);
    for (const combat of detail.combats) if (combat.opponentHeroCardId) ids.add(combat.opponentHeroCardId);
    for (const offer of detail.offers) for (const id of [...offer.offered, offer.picked]) if (id) ids.add(id);
  } else if (game.mode !== 'arena') {
    for (const id of [game.constructed.heroCardId, game.constructed.opponentHeroCardId]) if (id) ids.add(id);
  }
  return [...ids];
}

function cardListsOf(payload: Record<string, unknown>): GameDetail['cardLists'] {
  const lists = v1Lists(payload) as { playerMulligan?: GameDetail['cardLists']['mulligan']; opponentDeck?: { observedCards?: string[] };
    finalDeckCardIds?: string[] };
  const mulligan = lists.playerMulligan && Object.keys(lists.playerMulligan).length ? lists.playerMulligan : null;
  return { mulligan, opponentCards: lists.opponentDeck?.observedCards ?? [], finalDeck: lists.finalDeckCardIds ?? [] };
}

function battlegroundsOverview(stats: BattlegroundsStats): StatsOverview['battlegrounds'] {
  const { averagePlacement, top4Rate, currentRating, highestRating, ratingChange } = stats.summary;
  return { games: stats.games, averagePlacement, top4Rate, currentRating, highestRating, ratingChange,
    series: stats.ratingSeries.slice(-OVERVIEW_SERIES_POINTS).map(point => ({ startedAt: point.startedAt, rating: point.rating })) };
}

function constructedOverview(stats: ConstructedStats): StatsOverview['standard'] {
  const { wins, winrate, currentRank, bestRank } = stats.summary;
  return { games: stats.games, wins, winrate, currentRank, bestRank,
    series: stats.rankSeries.slice(-OVERVIEW_SERIES_POINTS).map(point => ({ startedAt: point.startedAt, value: point.value, rank: point.rank })) };
}

/**
 * The cabinet's reads on top of the statistics service: the paginated game
 * history, one game, one hero or deck, and the overview. Every read is scoped
 * to the account passed in, which the route takes from the session only.
 */
export function createCabinetService(stats: PlayerStatsService, loadEvent: LoadStatisticsEvent | undefined) {
  const rows = new Map<string, { expiresAt: number; rows: HistoryGame[]; truncated: boolean }>();

  /** The account's history rows of one source and period, newest first, cached like the statistics answers. */
  function rowsOf(userId: string, source: HistorySource, period: StatsPeriod) {
    const key = `${userId}|${source}:${period}`;
    const hit = rows.get(key);
    if (hit && hit.expiresAt > stats.now()) return hit;
    const { games, truncated } = stats.readGames(userId, HISTORY_SOURCES[source], period);
    const value = { expiresAt: stats.now() + ROWS_TTL_MS, truncated,
      rows: games.map(historyRow).sort((left, right) => right.startedAt - left.startedAt) };
    rows.set(key, value);
    if (rows.size > MAX_ROW_ENTRIES) rows.delete(rows.keys().next().value as string);
    return value;
  }

  /** Fills the live replay links and the hero names of the rows shown. */
  async function present(userId: string, shown: HistoryGame[]): Promise<{ games: HistoryGame[]; cards: Record<string, string> }> {
    const replays = stats.replaysOf(userId, shown.map(row => row.id));
    const heroes = [...new Set(shown.flatMap(row => (row.mode === 'battlegrounds' ? [row.heroCardId] : [])))];
    return {
      games: shown.map(row => ({ ...row, replayId: replays[row.id] ?? null })),
      cards: heroes.length ? await stats.cardNames(heroes) : {},
    };
  }

  return {
    invalidate(userId: string): void {
      for (const key of rows.keys()) if (key.startsWith(`${userId}|`)) rows.delete(key);
    },

    async history(userId: string, filters: GameHistoryFilters): Promise<GameHistoryPage> {
      const source = rowsOf(userId, sourceOf(filters.mode), filters.period);
      const matching = source.rows.filter(row => matches(row, filters));
      const start = (filters.page - 1) * HISTORY_PAGE_SIZE;
      const page = await present(userId, matching.slice(start, start + HISTORY_PAGE_SIZE));
      return {
        ...page,
        pagination: { page: filters.page, pageSize: HISTORY_PAGE_SIZE, totalItems: matching.length,
          totalPages: Math.max(1, Math.ceil(matching.length / HISTORY_PAGE_SIZE)) },
        truncated: source.truncated,
      };
    },

    /** One game of this account; null for a missing id, another account's event, a run record or an event without statistics. */
    async game(userId: string, gameId: string): Promise<{ game: GameDetail; cards: Record<string, string>; cardMeta?: Record<string, BoardCardMeta> } | null> {
      const event = loadEvent?.(userId, gameId);
      const read = event ? statisticsFromEvent(event, stats.now()) : null;
      if (!event || !read || !('mode' in read)) return null;
      const cardLists = cardListsOf(event.payload);
      const replayId = stats.replaysOf(userId, [read.id])[read.id] ?? null;
      const base = { id: read.id, startedAt: read.startedAt, durationSeconds: read.durationSeconds, result: read.result, turns: read.turns,
        replayId, cardLists };
      const game: GameDetail = read.mode === 'battlegrounds' ? { ...base, mode: 'battlegrounds', battlegrounds: read.battlegrounds }
        : read.mode === 'arena' ? { ...base, mode: 'arena', arena: read.arena }
          : { ...base, mode: read.mode, deckId: deckIdOf(constructedDeckKey(read.constructed)), constructed: read.constructed };
      const boardIds = read.mode === 'battlegrounds' ? [...new Set(read.battlegrounds.finalBoard.map(minion => minion.cardId))] : [];
      const [cards, cardMeta] = await Promise.all([
        stats.cardNames(cardIdsOf(read, cardLists)),
        boardIds.length ? stats.cardMeta(boardIds) : Promise.resolve(undefined),
      ]);
      return { game, cards, ...(cardMeta ? { cardMeta } : {}) };
    },

    async hero(userId: string, query: { period: StatsPeriod; duos: boolean; mmr: GlobalMmrFilter }, heroCardId: string, globalAllowed: boolean) {
      const answer = await stats.load(userId, { mode: 'battlegrounds', ...query }, globalAllowed, null, { heroCardId }) as BattlegroundsStats;
      // The page names the hero from `cards` even when the filters leave none of its games, so the answer cannot name it.
      const cards = answer.cards[heroCardId] ? answer.cards : { ...answer.cards, ...await stats.cardNames([heroCardId]) };
      return { ...answer, cards, hero: answer.heroes.find(hero => hero.heroCardId === heroCardId) ?? null };
    },

    async deck(userId: string, query: { mode: 'standard' | 'wild'; period: StatsPeriod }, deckId: string, globalAllowed: boolean) {
      const answer = await stats.load(userId, { ...query, duos: false, mmr: 'TOP_50_PERCENT' }, globalAllowed, null,
        { deckId }) as ConstructedStats;
      return { ...answer, deck: answer.decks.find(deck => deck.id === deckId) ?? null };
    },

    /** Every mode in short; no paid comparison, so one answer serves every viewer of the account. */
    async overview(userId: string, period: StatsPeriod): Promise<StatsOverview> {
      const load = (mode: 'battlegrounds' | 'standard' | 'wild' | 'arena', duos = false) =>
        stats.load(userId, { mode, period, duos, mmr: 'TOP_50_PERCENT' }, false);
      const [solo, duos, standard, wild, arena] = await Promise.all([
        load('battlegrounds'), load('battlegrounds', true), load('standard'), load('wild'), load('arena'),
      ]) as [BattlegroundsStats, BattlegroundsStats, ConstructedStats, ConstructedStats, ArenaStats];
      const latest = await present(userId, rowsOf(userId, 'all', period).rows.slice(0, OVERVIEW_LATEST_GAMES));
      const { runs, averageWins, gameWinrate, bestRun } = arena.summary;
      return {
        period,
        battlegrounds: battlegroundsOverview(solo),
        duos: battlegroundsOverview(duos),
        standard: constructedOverview(standard),
        wild: constructedOverview(wild),
        arena: { runs, games: arena.games, averageWins, gameWinrate, bestRun },
        latestGames: latest.games,
        cards: latest.cards,
      };
    },
  };
}

export type CabinetService = ReturnType<typeof createCabinetService>;
