import { fetchWithDeadline } from '../../../shared/http/fetchWithDeadline';
import type {
  DeckStatsAnswer,
  GameDetailAnswer,
  GameHistoryPage,
  HeroStatsAnswer,
  StatsOverview,
} from '../model/cabinet';
import { cabinetQuery, type CabinetFilters } from '../model/cabinetRoutes';
import type { PlayerStatsMode, StatsPeriod } from '../model/stats';
import { GameStatsSignedOutError, gameStatsFromPayload } from './gameStatsApi';

const MODES: PlayerStatsMode[] = ['battlegrounds', 'standard', 'wild', 'arena'];

/** A 404 of the cabinet API: the game does not exist for this account (or the statistics are switched off). */
export class CabinetNotFoundError extends Error {
  constructor(message = 'Не найдено') {
    super(message);
    this.name = 'CabinetNotFoundError';
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isList = Array.isArray;

/**
 * What the shell shows before any page: the mode counts, or why there are
 * none. `off` is the 404 of a deployment without `PLAYER_STATS_ENABLED=1`.
 */
export type CabinetModes =
  | { status: 'ready'; modes: Record<PlayerStatsMode, number> }
  | { status: 'signed-out' }
  | { status: 'off' }
  | { status: 'error' };

export async function fetchCabinetModes(signal?: AbortSignal): Promise<CabinetModes> {
  try {
    const response = await fetchWithDeadline('/api/account/game-stats/modes', { signal, headers: { Accept: 'application/json' } });
    if (response.status === 401) return { status: 'signed-out' };
    if (response.status === 404) return { status: 'off' };
    const payload: unknown = response.ok ? await response.json().catch(() => null) : null;
    const modes = isRecord(payload) && isRecord(payload.modes) ? payload.modes : null;
    if (!modes) return { status: 'error' };
    return { status: 'ready', modes: Object.fromEntries(MODES.map(mode =>
      [mode, Number.isSafeInteger(modes[mode]) ? Number(modes[mode]) : 0])) as Record<PlayerStatsMode, number> };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { status: 'error' };
  }
}

export const overviewUrl = (period: StatsPeriod) => `/api/account/game-stats/overview${cabinetQuery({ period })}`;
export const historyUrl = (filters: Partial<CabinetFilters>) => `/api/account/games${cabinetQuery({ ...filters, mmr: 'TOP_50_PERCENT' })}`;
export const gameUrl = (gameId: string) => `/api/account/games/${encodeURIComponent(gameId)}`;
export const heroStatsUrl = (heroCardId: string, filters: Pick<CabinetFilters, 'period' | 'duos' | 'mmr'>) =>
  `/api/account/game-stats/battlegrounds/heroes/${encodeURIComponent(heroCardId)}${cabinetQuery(filters)}`;
export const deckStatsUrl = (format: 'standard' | 'wild', deckId: string, period: StatsPeriod) =>
  `/api/account/game-stats/${format}/decks/${encodeURIComponent(deckId)}${cabinetQuery({ period })}`;

/** Payload guards: an answer of another shape is a failure, never a half-empty page. */
export function overviewFromPayload(payload: unknown): StatsOverview | null {
  if (!isRecord(payload) || !isList(payload.latestGames) || !isRecord(payload.cards)) return null;
  const modes = ['battlegrounds', 'duos', 'standard', 'wild', 'arena'] as const;
  return modes.every(mode => isRecord(payload[mode]) && Number.isSafeInteger(payload[mode].games)) ? payload as StatsOverview : null;
}

export function historyFromPayload(payload: unknown): GameHistoryPage | null {
  return isRecord(payload) && isList(payload.games) && isRecord(payload.pagination) && isRecord(payload.cards)
    && Number.isSafeInteger(payload.pagination.totalItems) ? payload as GameHistoryPage : null;
}

export function gameFromPayload(payload: unknown): GameDetailAnswer | null {
  if (!isRecord(payload) || !isRecord(payload.game) || !isRecord(payload.cards)) return null;
  const { game } = payload;
  const detail = game.mode === 'battlegrounds' ? game.battlegrounds : game.mode === 'arena' ? game.arena : game.constructed;
  return typeof game.id === 'string' && isRecord(detail) && isRecord(game.cardLists) ? payload as GameDetailAnswer : null;
}

export function heroStatsFromPayload(payload: unknown): HeroStatsAnswer | null {
  const stats = gameStatsFromPayload(payload, 'battlegrounds');
  return stats && isRecord(payload) && 'hero' in payload ? payload as HeroStatsAnswer : null;
}

export function deckStatsFromPayload(payload: unknown, format: 'standard' | 'wild'): DeckStatsAnswer | null {
  const stats = gameStatsFromPayload(payload, format);
  return stats && isRecord(payload) && 'deck' in payload ? payload as DeckStatsAnswer : null;
}

/** One GET of the cabinet API: 401 throws `GameStatsSignedOutError`, 404 `CabinetNotFoundError`. */
export async function fetchCabinetJson<T>(url: string, parse: (payload: unknown) => T | null, signal?: AbortSignal): Promise<T> {
  const response = await fetchWithDeadline(url, { signal, headers: { Accept: 'application/json' } });
  if (response.status === 401) throw new GameStatsSignedOutError();
  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 404) {
    throw new CabinetNotFoundError(isRecord(payload) && typeof payload.error === 'string' ? payload.error : undefined);
  }
  const parsed = response.ok ? parse(payload) : null;
  if (!parsed) throw new Error('Не удалось загрузить статистику. Повторите позже.');
  return parsed;
}
