import type { BoardCardMeta } from '../../../../shared/minionBoard.js';
import type { ArenaRunRecord, PlayerGame, PlayerGameMode } from '../model/game.js';
import { GAME_EVENT_TYPES, type CountStatisticsEvents, type GameEventType, type LoadStatisticsEvents } from '../model/events.js';
import type { GlobalBattlegroundsHero, GlobalStatisticsSources } from '../model/globalSources.js';
import {
  MAX_STATS_GAMES,
  periodStart,
  type GlobalAvailability,
  type GlobalMmrFilter,
  type PlayerStats,
  type StatsPeriod,
} from '../model/stats.js';
import { statisticsFromEvent } from '../schema/gameSchema.js';
import { buildArenaStats } from './arenaStats.js';
import { buildBattlegroundsStats, type BattlegroundsGlobal } from './battlegroundsStats.js';
import { buildConstructedStats } from './constructedStats.js';
import { constructedDeckKey, deckIdOf } from './deckIdentity.js';

const GLOBAL_TTL_MS = 60 * 60_000;
const GLOBAL_COMBAT_HEROES = 8;
const MAX_CACHE_ENTRIES = 64;
const RESULT_TTL_MS = 5 * 60_000;
const MAX_RESULT_ENTRIES = 500;
export const EVENT_TYPES: Record<PlayerGameMode, GameEventType[]> = {
  battlegrounds: ['battlegrounds_match'],
  standard: ['constructed_match'],
  wild: ['constructed_match'],
  arena: ['arena_match', 'arena_run'],
};

export type PlayerStatsQuery = { mode: PlayerGameMode; period: StatsPeriod; duos: boolean; mmr: GlobalMmrFilter };
/** Limits an answer to one Battlegrounds hero or one constructed deck (`deckIdOf`), for the cabinet's detail pages. */
export type PlayerStatsScope = { heroCardId?: string; deckId?: string } | null;

export type PlayerStatsDependencies = {
  /** The account's tracker events, newest first (the tracker ingestion repository). */
  loadEvents: LoadStatisticsEvents;
  countEvents: CountStatisticsEvents;
  global: GlobalStatisticsSources;
  /** Localized names for card ids; missing names fall back to the id on the page. */
  resolveCardNames?: (cardIds: string[]) => Promise<Record<string, string>>;
  /** Printed base stats, rarity and mechanics for Battlegrounds board tokens. */
  resolveCardMeta?: (cardIds: string[]) => Promise<Record<string, BoardCardMeta>>;
  /** The account's web replays of these games (game event id → replay id); read on every answer, never cached. */
  replaysOfGames?: (userId: string, gameIds: string[]) => Record<string, string>;
  now?: () => number;
};

const isGame = (read: PlayerGame | ArenaRunRecord): read is PlayerGame => 'mode' in read;

/**
 * The account's newest games (and Arena run records) of these event types
 * since a period start, newest first, at most `MAX_STATS_GAMES` events;
 * `truncated` says the limit was reached. Not cached: callers cache what they derive.
 */
function readStatisticsGames(loadEvents: LoadStatisticsEvents, now: number, userId: string, types: readonly GameEventType[],
  period: StatsPeriod, until: number | null) {
  const since = periodStart(period, until ?? now);
  const games: PlayerGame[] = [];
  const runs: ArenaRunRecord[] = [];
  const events = loadEvents(userId, { types,
    since: since === null ? null : new Date(since).toISOString(), until: until === null ? null : new Date(until).toISOString(),
    limit: MAX_STATS_GAMES, minSchemaVersion: 2 });
  for (const event of events) {
    const read = statisticsFromEvent(event, now);
    if (!read) continue;
    if (isGame(read)) games.push(read);
    else runs.push(read);
  }
  return { games, runs, truncated: events.length >= MAX_STATS_GAMES };
}

/** Shared by all accounts: global data does not depend on the viewer, only on the query. */
function createTtlCache(now: () => number) {
  const entries = new Map<string, { expiresAt: number; value: Promise<unknown> }>();
  return <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const cached = entries.get(key);
    if (cached && cached.expiresAt > now()) return cached.value as Promise<T>;
    const value = load();
    entries.set(key, { expiresAt: now() + GLOBAL_TTL_MS, value });
    value.catch(() => entries.delete(key));
    if (entries.size > MAX_CACHE_ENTRIES) entries.delete(entries.keys().next().value as string);
    return value;
  };
}

function availability(allowed: boolean, loaded: boolean): GlobalAvailability {
  if (!allowed) return 'subscription';
  return loaded ? 'available' : 'unavailable';
}

/** Links «Последние игры» to the account's replays as they are now: an upload or a delete shows at once. */
function withReplays(replays: PlayerStatsDependencies['replaysOfGames'], userId: string, stats: PlayerStats): PlayerStats {
  if (!replays || stats.recentGames.length === 0) return stats;
  const byGame = replays(userId, stats.recentGames.map(game => game.id));
  const recentGames: Array<{ id: string; replayId: string | null }> = stats.recentGames;
  // Same mode, same game shapes: only `replayId` changes.
  return { ...stats, recentGames: recentGames.map(game => ({ ...game, replayId: byGame[game.id] ?? null })) } as PlayerStats;
}

async function attempt<T>(load: (() => Promise<T>) | undefined): Promise<T | null> {
  if (!load) return null;
  try {
    return await load();
  } catch {
    return null;
  }
}

function bgStatCardIds(stats: PlayerStats): string[] {
  if (stats.mode !== 'battlegrounds') return [];
  const ids = new Set<string>();
  for (const hero of stats.heroes) ids.add(hero.heroCardId);
  for (const game of stats.recentGames) ids.add(game.heroCardId);
  for (const point of stats.ratingSeries) {
    ids.add(point.heroCardId);
    if (point.anomalyCardId) ids.add(point.anomalyCardId);
    for (const minion of point.board) ids.add(minion.cardId);
  }
  return [...ids];
}

function bgBoardMinionIds(stats: PlayerStats): string[] {
  if (stats.mode !== 'battlegrounds') return [];
  const ids = new Set<string>();
  for (const point of stats.ratingSeries) {
    for (const minion of point.board) ids.add(minion.cardId);
  }
  return [...ids];
}

/**
 * Reads the account's newest tracker events of one mode and period, as games,
 * and aggregates them. Events without the statistics fields are skipped.
 * Paid global comparisons are requested only when the route says the viewer
 * may see them; a failing global source hides comparisons and never fails the page.
 */
export function createPlayerStatsService(dependencies: PlayerStatsDependencies) {
  const now = dependencies.now ?? Date.now;
  const cached = createTtlCache(now);
  const { battlegroundsHeroes, battlegroundsHeroCombat, constructedArchetypes } = dependencies.global;
  const resolveCardNames = dependencies.resolveCardNames;
  const resolveCardMeta = dependencies.resolveCardMeta;

  async function battlegroundsGlobal(query: PlayerStatsQuery, heroCardIds: string[]): Promise<BattlegroundsGlobal | null> {
    const heroes = await attempt(battlegroundsHeroes && (() => cached(`bg:${query.duos}:${query.mmr}`,
      () => battlegroundsHeroes({ duos: query.duos, mmr: query.mmr }))));
    if (!heroes?.length) return null;
    const byCard = new Map<string, GlobalBattlegroundsHero>(heroes.map(hero => [hero.cardId, hero]));
    const combat = new Map<string, Array<{ turn: number; winrate: number }>>();
    await Promise.all(heroCardIds.slice(0, GLOBAL_COMBAT_HEROES).map(async cardId => {
      const hero = byCard.get(cardId);
      if (!hero || !battlegroundsHeroCombat) return;
      const rounds = await attempt(() => cached(`bg-combat:${hero.heroId}:${query.duos}:${query.mmr}`,
        () => battlegroundsHeroCombat(hero.heroId, { duos: query.duos, mmr: query.mmr })));
      if (rounds?.length) combat.set(cardId, rounds);
    }));
    return { heroes: byCard, combat };
  }

  async function names(stats: PlayerStats): Promise<Record<string, string>> {
    if (!resolveCardNames) return {};
    const ids = bgStatCardIds(stats);
    return ids.length ? (await attempt(() => resolveCardNames(ids)) ?? {}) : {};
  }

  async function boardMeta(stats: PlayerStats): Promise<Record<string, BoardCardMeta> | undefined> {
    if (!resolveCardMeta) return undefined;
    const ids = bgBoardMinionIds(stats);
    if (!ids.length) return undefined;
    const resolved = await attempt(() => resolveCardMeta(ids));
    return resolved && Object.keys(resolved).length ? resolved : undefined;
  }

  const results = new Map<string, { expiresAt: number; value: PlayerStats }>();
  return {
    /** Which tabs have data: version 2 game and run events per mode, counted without reading payloads. */
    availableModes(userId: string, until: number | null = null): Record<PlayerGameMode, number> {
      const counts = dependencies.countEvents(userId, GAME_EVENT_TYPES, 2, until === null ? undefined : new Date(until).toISOString());
      const constructed = counts.constructed_match ?? 0;
      return { battlegrounds: counts.battlegrounds_match ?? 0, standard: constructed, wild: constructed,
        arena: (counts.arena_match ?? 0) + (counts.arena_run ?? 0) };
    },

    /** Drops the account's cached answers; the tracker ingestion calls it after storing new events. */
    invalidate(userId: string): void {
      for (const key of results.keys()) if (key.startsWith(`${userId}|`)) results.delete(key);
    },

    /**
     * Aggregates are cached per account and query for a few minutes, so a page
     * that reloads or switches tabs does not parse thousands of events again.
     * `until` (exclusive) ends the games and the period windows there instead of now.
     */
    async load(userId: string, query: PlayerStatsQuery, globalAllowed: boolean, until: number | null = null,
      scope: PlayerStatsScope = null): Promise<PlayerStats> {
      const scopeKey = scope ? `:hero=${scope.heroCardId ?? ''}:deck=${scope.deckId ?? ''}` : '';
      const key = `${userId}|${query.mode}:${query.period}:${query.duos}:${query.mmr}:${globalAllowed}:${until}${scopeKey}`;
      const hit = results.get(key);
      if (hit && hit.expiresAt > now()) return withReplays(dependencies.replaysOfGames, userId, hit.value);
      const value = await compute(userId, query, globalAllowed, until, scope);
      results.set(key, { expiresAt: now() + RESULT_TTL_MS, value });
      if (results.size > MAX_RESULT_ENTRIES) results.delete(results.keys().next().value as string);
      return withReplays(dependencies.replaysOfGames, userId, value);
    },

    readGames: (userId: string, types: readonly GameEventType[], period: StatsPeriod, until: number | null = null) =>
      readStatisticsGames(dependencies.loadEvents, now(), userId, types, period, until),

    /** Localized card names, or none when the lookup is missing or fails. */
    cardNames: (cardIds: string[]) => attempt(resolveCardNames && (() => resolveCardNames(cardIds))).then(found => found ?? {}),

    /** Board card metadata, or undefined when the lookup is missing or fails. */
    cardMeta: (cardIds: string[]) => attempt(resolveCardMeta && (() => resolveCardMeta(cardIds)))
      .then(found => (found && Object.keys(found).length ? found : undefined)),

    /** The account's web replays of these games (game id → replay id); read live, never cached. */
    replaysOf: (userId: string, gameIds: string[]): Record<string, string> =>
      (dependencies.replaysOfGames && gameIds.length ? dependencies.replaysOfGames(userId, gameIds) : {}),

    /** The service's clock, so readers built on it agree with its cache. */
    now,
  };

  async function compute(userId: string, query: PlayerStatsQuery, globalAllowed: boolean, until: number | null = null,
    scope: PlayerStatsScope = null): Promise<PlayerStats> {
      const { games, runs } = readStatisticsGames(dependencies.loadEvents, now(), userId, EVENT_TYPES[query.mode], query.period, until);
      if (query.mode === 'battlegrounds') {
        const bgGames = games.filter((game): game is Extract<PlayerGame, { mode: 'battlegrounds' }> =>
          game.mode === 'battlegrounds' && game.battlegrounds.duos === query.duos
          && (!scope?.heroCardId || game.battlegrounds.heroCardId === scope.heroCardId));
        const counts = new Map<string, number>();
        for (const game of bgGames) counts.set(game.battlegrounds.heroCardId, (counts.get(game.battlegrounds.heroCardId) ?? 0) + 1);
        const heroOrder = [...counts.keys()].sort((left, right) => (counts.get(right) ?? 0) - (counts.get(left) ?? 0));
        const globalData = globalAllowed && bgGames.length ? await battlegroundsGlobal(query, heroOrder) : null;
        const stats = buildBattlegroundsStats(bgGames, { period: query.period, duos: query.duos,
          global: { availability: availability(globalAllowed, Boolean(globalData)), mmr: query.mmr } }, globalData);
        const [cards, cardMeta] = await Promise.all([
          names({ ...stats, cards: {} }),
          boardMeta({ ...stats, cards: {} }),
        ]);
        return { ...stats, cards, ...(cardMeta ? { cardMeta } : {}) };
      }
      if (query.mode === 'arena') {
        const arenaGames = games.filter((game): game is Extract<PlayerGame, { mode: 'arena' }> => game.mode === 'arena');
        return buildArenaStats(arenaGames, runs, { period: query.period, global: { availability: 'none' } });
      }
      const format = query.mode;
      const constructedGames = games.filter((game): game is Extract<PlayerGame, { mode: 'standard' | 'wild' }> =>
        game.mode === format && (!scope?.deckId || deckIdOf(constructedDeckKey(game.constructed)) === scope.deckId));
      const globalData = globalAllowed && constructedGames.length
        ? await attempt(constructedArchetypes && (() => cached(`meta:${format}`, () => constructedArchetypes(format))))
        : null;
      return buildConstructedStats(constructedGames, { mode: format, period: query.period,
        global: { availability: availability(globalAllowed, Boolean(globalData?.length)) } }, globalData);
  }
}

export type PlayerStatsService = ReturnType<typeof createPlayerStatsService>;
