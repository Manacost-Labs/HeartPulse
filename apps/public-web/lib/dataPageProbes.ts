import 'server-only';
import { fetchPublicExpress } from './expressApi';
import { standardMatchupsPublicPath } from './publicStandardMatchupsData';
import { standardMetaPublicPath } from './publicStandardMetaTeaserData';
import { archetypeTeaserPath } from './publicDataPaths';
import { GUIDES_LIST_PATH } from './publicGuidesListData';
import { VICIOUS_GOLD_PUBLIC_PATH } from '@/shared/viciousGoldPublicContract';

/**
 * The Express read each prerendered data page makes for its first paint, keyed by the page path of
 * `health/next/revalidate`. The route asks it before marking the page stale: a page marked stale
 * while its source is down regenerates without data (or fails), and the visitor loses the good copy.
 */
export const DATA_PAGE_PROBES = {
  '/standard/meta': standardMetaPublicPath(),
  '/standard/meta/wild': standardMetaPublicPath('wild'),
  '/articles': '/api/articles',
  '/standard/matchups': standardMatchupsPublicPath,
  '/standard/vicious-gold': VICIOUS_GOLD_PUBLIC_PATH,
  // A mode hub reads several sources; its probe is the read behind its first rows.
  '/standard': standardMetaPublicPath(),
  '/wild': archetypeTeaserPath('wild', null),
  '/guides-archive': GUIDES_LIST_PATH,
} as Record<string, string>;

export type DataPageProbePath = string;

/** Whether the source answers 200 with a body that has data (not `null`, not `{}`). */
export async function dataSourceAvailable(path: string): Promise<boolean> {
  try {
    const response = await fetchPublicExpress(path, undefined, { timeoutMs: 5_000, freshOnly: true });
    if (response.status !== 200) return false;
    const body: unknown = await response.json();
    return body !== null && typeof body === 'object' && (Array.isArray(body) || Object.keys(body).length > 0);
  } catch {
    return false;
  }
}
