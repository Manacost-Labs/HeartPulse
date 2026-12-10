import type { Metadata } from 'next';

/**
 * `/me/` pages are the signed-in player's own statistics: never indexed (Nginx
 * adds `X-Robots-Tag` too) and outside the public SEO registry, like `/?login`.
 */
export function playerCabinetMetadata(page: string): Metadata {
  return { title: `${page} — Моя статистика — HearthPulse`, robots: { index: false, follow: false } };
}
