import { useCallback, useMemo } from 'react';
import { useLocationSearch } from '../../../shared/navigation/locationSearch';
import { cabinetQuery, parseCabinetFilters, type CabinetFilters } from '../model/cabinetRoutes';

/**
 * The filters of the current `/me/` address. A filter change replaces the
 * address (it is not a Back step) and resets the page; a page number pushes
 * one. Both go through `history`, which Next and `useLocationSearch` follow.
 * `filters` is null until the browser has read the address (server render).
 */
export function useCabinetFilters(): {
  filters: CabinetFilters | null;
  setFilters: (patch: Partial<CabinetFilters>) => void;
  setPage: (page: number) => void;
} {
  const search = useLocationSearch();
  const filters = useMemo(() => (search === null ? null : parseCabinetFilters(search)), [search]);
  const write = useCallback((next: Partial<CabinetFilters>, push: boolean) => {
    const current = parseCabinetFilters(window.location.search);
    const url = `${window.location.pathname}${cabinetQuery({ ...current, ...next })}`;
    if (push) window.history.pushState(window.history.state, '', url);
    else window.history.replaceState(window.history.state, '', url);
  }, []);
  const setFilters = useCallback((patch: Partial<CabinetFilters>) => write({ ...patch, page: 1 }, false), [write]);
  const setPage = useCallback((page: number) => write({ page }, true), [write]);
  return { filters, setFilters, setPage };
}
