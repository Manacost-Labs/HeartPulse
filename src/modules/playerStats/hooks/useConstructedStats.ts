import { gameStatsFromPayload, gameStatsUrl } from '../api/gameStatsApi';
import type { CabinetFilters } from '../model/cabinetRoutes';
import type { ConstructedStats } from '../model/stats';
import { useCabinetQuery } from './useCabinetQuery';

// Module-level parsers: `useCabinetQuery` loads again whenever `parse` changes.
const standardStats = (payload: unknown) => gameStatsFromPayload(payload, 'standard') as ConstructedStats | null;
const wildStats = (payload: unknown) => gameStatsFromPayload(payload, 'wild') as ConstructedStats | null;

/** `GET /api/account/game-stats?mode=<format>&period` for `/me/standard/` and `/me/wild/`; `null` filters wait. */
export const useConstructedStats = (format: 'standard' | 'wild', filters: CabinetFilters | null) =>
  useCabinetQuery(filters ? gameStatsUrl({ mode: format, period: filters.period, duos: false, mmr: 'TOP_50_PERCENT' }) : null,
    format === 'standard' ? standardStats : wildStats);
