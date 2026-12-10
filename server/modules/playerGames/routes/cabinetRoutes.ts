import { Router, type Request, type Response } from 'express';
import { DECK_ID_PATTERN, GAME_ID_PATTERN, HERO_CARD_ID_PATTERN, type GameHistoryFilters } from '../model/cabinet.js';
import { HEARTHSTONE_CLASSES, PLAYER_GAME_MODES, type HearthstoneClass, type PlayerGameMode } from '../model/game.js';
import { GLOBAL_MMR_FILTERS, STATS_PERIODS, type GlobalMmrFilter, type StatsPeriod } from '../model/stats.js';
import type { CabinetService } from '../service/cabinet.js';
import type { GlobalStatsEntitlement } from './statsRoutes.js';

export type CabinetRouterDependencies = {
  userAuth: (request: Request) => { id: string } | null;
  hasEntitlement: (request: Request, entitlement: GlobalStatsEntitlement) => Promise<boolean>;
  cabinet: CabinetService;
  setPrivateNoStore: (response: Response) => void;
};

const MAX_PAGE = 10_000;
const BAD_QUERY = { error: 'Неверные параметры статистики' };
const NOT_FOUND = { error: 'Игра не найдена' };
const FAILED = { error: 'Не удалось загрузить статистику' };

/** An absent value is the fallback; a present but unknown one is `undefined`, which the caller answers with 400. */
function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T | null): T | null | undefined {
  if (value === undefined) return fallback;
  return typeof value === 'string' && allowed.includes(value as T) ? value as T : undefined;
}

function matching(value: unknown, pattern: RegExp): string | null | undefined {
  if (value === undefined) return null;
  return typeof value === 'string' && pattern.test(value) ? value : undefined;
}

function pageNumber(value: unknown): number | undefined {
  if (value === undefined) return 1;
  const page = typeof value === 'string' && /^[1-9][0-9]{0,4}$/.test(value) ? Number(value) : 0;
  return page >= 1 && page <= MAX_PAGE ? page : undefined;
}

/**
 * Reads the history filters, or null for a value the API does not know or a
 * combination that can match nothing by construction (a hero outside
 * Battlegrounds, a deck outside Standard and Wild, a class in Battlegrounds).
 */
export function historyFilters(query: Request['query']): GameHistoryFilters | null {
  const mode = oneOf<PlayerGameMode>(query.mode, PLAYER_GAME_MODES, null);
  const period = oneOf<StatsPeriod>(query.period, STATS_PERIODS, 'all');
  const duos = oneOf(query.duos, ['0', '1'], null);
  const playerClass = oneOf<HearthstoneClass>(query.class, HEARTHSTONE_CLASSES, null);
  const opponentClass = oneOf<HearthstoneClass>(query.opponentClass, HEARTHSTONE_CLASSES, null);
  const heroCardId = matching(query.hero, HERO_CARD_ID_PATTERN);
  const deckId = matching(query.deck, DECK_ID_PATTERN);
  const page = pageNumber(query.page);
  if ([mode, period, duos, playerClass, opponentClass, heroCardId, deckId, page].includes(undefined)) return null;
  const battlegroundsOnly = duos !== null || Boolean(heroCardId);
  const classed = Boolean(playerClass || opponentClass);
  if (battlegroundsOnly && (deckId || classed || (mode && mode !== 'battlegrounds'))) return null;
  if (deckId && mode && mode !== 'standard' && mode !== 'wild') return null;
  if (classed && mode === 'battlegrounds') return null;
  return {
    mode: mode ?? (battlegroundsOnly ? 'battlegrounds' : null),
    duos: duos === null ? null : duos === '1',
    period: period as StatsPeriod,
    playerClass: playerClass ?? null,
    opponentClass: opponentClass ?? null,
    heroCardId: heroCardId ?? null,
    deckId: deckId ?? null,
    page: page as number,
  };
}

/**
 * The cabinet's reads (`/me/`, docs/specs/player-stats-pages.md): every one
 * needs the site session and reads only that account's games, so another
 * account's game id answers exactly like a missing one (404).
 */
export function createCabinetRouter(dependencies: CabinetRouterDependencies): Router {
  const router = Router();
  const { cabinet } = dependencies;

  function account(request: Request, response: Response): string | null {
    dependencies.setPrivateNoStore(response);
    const user = dependencies.userAuth(request);
    if (!user) response.status(401).json({ error: 'Требуется вход' });
    return user?.id ?? null;
  }

  router.get('/account/game-stats/overview', async (request, response) => {
    const userId = account(request, response);
    if (!userId) return;
    const period = oneOf<StatsPeriod>(request.query.period, STATS_PERIODS, 'all');
    if (!period) return response.status(400).json(BAD_QUERY);
    try {
      return response.json(await cabinet.overview(userId, period));
    } catch {
      return response.status(503).json(FAILED);
    }
  });

  router.get('/account/game-stats/battlegrounds/heroes/:heroCardId', async (request, response) => {
    const userId = account(request, response);
    if (!userId) return;
    const period = oneOf<StatsPeriod>(request.query.period, STATS_PERIODS, 'all');
    const mmr = oneOf<GlobalMmrFilter>(request.query.mmr, GLOBAL_MMR_FILTERS, 'TOP_50_PERCENT');
    const duos = oneOf(request.query.duos, ['0', '1'], '0');
    if (!period || !mmr || !duos || !HERO_CARD_ID_PATTERN.test(request.params.heroCardId)) return response.status(400).json(BAD_QUERY);
    try {
      const globalAllowed = await dependencies.hasEntitlement(request, 'battlegrounds').catch(() => false);
      return response.json(await cabinet.hero(userId, { period, mmr, duos: duos === '1' }, request.params.heroCardId, globalAllowed));
    } catch {
      return response.status(503).json(FAILED);
    }
  });

  router.get('/account/game-stats/:format/decks/:deckId', async (request, response) => {
    const userId = account(request, response);
    if (!userId) return;
    const format = oneOf(request.params.format, ['standard', 'wild'] as const, null);
    const period = oneOf<StatsPeriod>(request.query.period, STATS_PERIODS, 'all');
    if (!format || !period || !DECK_ID_PATTERN.test(request.params.deckId)) return response.status(400).json(BAD_QUERY);
    try {
      const globalAllowed = await dependencies.hasEntitlement(request, 'standard').catch(() => false);
      return response.json(await cabinet.deck(userId, { mode: format, period }, request.params.deckId, globalAllowed));
    } catch {
      return response.status(503).json(FAILED);
    }
  });

  router.get('/account/games', async (request, response) => {
    const userId = account(request, response);
    if (!userId) return;
    const filters = historyFilters(request.query);
    if (!filters) return response.status(400).json(BAD_QUERY);
    try {
      return response.json(await cabinet.history(userId, filters));
    } catch {
      return response.status(503).json(FAILED);
    }
  });

  router.get('/account/games/:gameId', async (request, response) => {
    const userId = account(request, response);
    if (!userId) return;
    if (!GAME_ID_PATTERN.test(request.params.gameId)) return response.status(404).json(NOT_FOUND);
    try {
      const found = await cabinet.game(userId, request.params.gameId);
      return found ? response.json(found) : response.status(404).json(NOT_FOUND);
    } catch {
      return response.status(503).json(FAILED);
    }
  });

  return router;
}
