'use client';
import { classifyAppError } from '@/src/components/appErrorRecovery';
import { useRouteErrorReport } from './useRouteErrorReport';

/** The copy every error page shows when its tab outlived a deploy. */
const OUTDATED_PAGE = {
  heading: 'Сайт обновился',
  text: 'Вышла новая версия сайта. Обновите страницу, чтобы продолжить.',
  action: 'Обновить страницу',
} as const;

/** The copy when the browser has no connection: a chunk that cannot load is then the network, not a deploy. */
const OFFLINE_PAGE = {
  heading: 'Нет соединения',
  text: 'Страница не загрузилась: пропал интернет. Проверьте соединение и обновите страницу.',
  action: 'Обновить страницу',
} as const;

/**
 * What a route `error.tsx` shows and does with its error. It reports the error
 * and offers the way out that can work: a chunk that cannot load means the tab
 * outlived a deploy (or, offline, lost the connection), and only a full reload
 * brings the code; any other
 * failure gets the page's own `copy` and the `retry` Next.js passes to it.
 */
export function useRouteErrorRecovery(
  error: Error & { digest?: string },
  retry: () => void,
  scope: string,
  copy: { heading: string; text: string },
): { heading: string; text: string; action: string; retry: () => void } {
  useRouteErrorReport(error, scope);
  if (classifyAppError(error) !== 'chunk') return { ...copy, action: 'Повторить', retry };
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return { ...(offline ? OFFLINE_PAGE : OUTDATED_PAGE), retry: () => window.location.reload() };
}
