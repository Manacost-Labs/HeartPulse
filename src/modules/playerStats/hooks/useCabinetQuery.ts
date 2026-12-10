import { useCallback, useEffect, useState } from 'react';
import { fetchCabinetJson } from '../api/cabinetApi';

export type CabinetQueryState<T> =
  | { status: 'loading'; data: T | null }
  | { status: 'ready'; data: T }
  | { status: 'error'; data: T | null; message: string; notFound: boolean };

type Loaded<T> = { url: string; data: T } | null;

/**
 * One GET of the cabinet API that reloads when `url` changes. Like
 * `useGameStats`: the previous answer stays on screen while the next loads,
 * so a filter switch does not collapse the page; after a failure only an
 * answer for the current address is shown. `retry()` repeats the request.
 * `url` null waits (nothing to load yet). `parse` must be a stable
 * (module-level) function: a new one loads again.
 */
export function useCabinetQuery<T>(url: string | null, parse: (payload: unknown) => T | null): CabinetQueryState<T> & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded<T>>(null);
  const [failure, setFailure] = useState<{ url: string; message: string; notFound: boolean } | null>(null);
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  useEffect(() => {
    if (!url) return undefined;
    const controller = new AbortController();
    setFailure(null);
    fetchCabinetJson(url, parse, controller.signal)
      .then(data => setLoaded({ url, data }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setFailure({ url, message: error instanceof Error ? error.message : 'Не удалось загрузить статистику',
          notFound: error instanceof Error && error.name === 'CabinetNotFoundError' });
      });
    return () => controller.abort();
  }, [url, parse, attempt]);

  if (url && failure?.url === url) {
    return { status: 'error', data: loaded?.url === url ? loaded.data : null, message: failure.message, notFound: failure.notFound, retry };
  }
  if (url && loaded?.url === url) return { status: 'ready', data: loaded.data, retry };
  return { status: 'loading', data: loaded?.data ?? null, retry };
}
