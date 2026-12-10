import {
  deckStatsFromPayload,
  deckStatsUrl,
  gameFromPayload,
  gameUrl,
  heroStatsFromPayload,
  heroStatsUrl,
  historyFromPayload,
  historyUrl,
  overviewFromPayload,
  overviewUrl,
} from '../api/cabinetApi';
import type { CabinetFilters } from '../model/cabinetRoutes';
import { useCabinetQuery } from './useCabinetQuery';

const standardDeck = (payload: unknown) => deckStatsFromPayload(payload, 'standard');
const wildDeck = (payload: unknown) => deckStatsFromPayload(payload, 'wild');

/** Typed reads of the cabinet API; `null` filters (the address not read yet) wait. */
export const useStatsOverview = (filters: CabinetFilters | null) =>
  useCabinetQuery(filters ? overviewUrl(filters.period) : null, overviewFromPayload);

export const useGameHistory = (filters: CabinetFilters | null) =>
  useCabinetQuery(filters ? historyUrl(filters) : null, historyFromPayload);

export const useGameDetail = (gameId: string) => useCabinetQuery(gameUrl(gameId), gameFromPayload);

export const useHeroStats = (heroCardId: string, filters: CabinetFilters | null) =>
  useCabinetQuery(filters ? heroStatsUrl(heroCardId, filters) : null, heroStatsFromPayload);

export const useDeckStats = (format: 'standard' | 'wild', deckId: string, filters: CabinetFilters | null) =>
  useCabinetQuery(filters ? deckStatsUrl(format, deckId, filters.period) : null, format === 'standard' ? standardDeck : wildDeck);
