/**
 * Firestone's community tips on the Battlegrounds builds (`bgs-comps-strategies`): who wrote a tip, when to go into
 * the build and how to play it, in English as their authors wrote them. Firestone publishes them in its open static
 * data; a build page shows them with the author's name and the source. Matched to the open builds by name
 * («Demon Self Damage» ~ compId `demon_self_damage`), read at most every six hours, the last good copy kept.
 */
export const FIRESTONE_BUILD_TIPS_URL = 'https://static.zerotoheroes.com/hearthstone/data/battlegrounds-strategies/bgs-comps-strategies.gz.json';

export type PublicBuildTip = { author: string; text: string; whenToCommit: string | null; date: string | null };

const MAX_TIPS = 3;
const REFRESH_MS = 6 * 3_600_000;
const RETRY_MS = 10 * 60_000;

/** «Demon Self Damage», «demon_self_damage», «Murloc_Spell» → one key. */
export const buildTipKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '');

function plain(value: unknown, maximum: number): string {
  return typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maximum) : '';
}

/** The tips of each build in Firestone's file, by name key; English tips only, newest first, three at most. */
export function parseFirestoneBuildTips(raw: unknown): Map<string, PublicBuildTip[]> {
  const tips = new Map<string, PublicBuildTip[]>();
  for (const comp of Array.isArray(raw) ? raw : []) {
    const record = comp && typeof comp === 'object' ? comp as Record<string, unknown> : {};
    const names = [plain(record.name, 120), plain(record.compId, 120)].filter(Boolean).map(buildTipKey);
    const list = (Array.isArray(record.tips) ? record.tips : []).flatMap((tip): PublicBuildTip[] => {
      const value = tip && typeof tip === 'object' ? tip as Record<string, unknown> : {};
      const text = plain(value.tip, 800);
      const author = plain(value.author, 60);
      const language = plain(value.language, 10);
      if (!text || !author || (language && language !== 'enUS')) return [];
      const date = plain(value.date, 10);
      return [{ author, text, whenToCommit: plain(value.whenToCommit, 240) || null, date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null }];
    }).sort((left, right) => (right.date ?? '').localeCompare(left.date ?? '')).slice(0, MAX_TIPS);
    if (!list.length) continue;
    for (const name of names) if (!tips.has(name)) tips.set(name, list);
  }
  return tips;
}

export function createFirestoneBuildTips(options: {
  fetchImpl?: typeof fetch; now?: () => number; url?: string; onError?: (error: unknown) => void;
} = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  let tips = new Map<string, PublicBuildTip[]>();
  let nextRead = 0;
  let reading: Promise<void> | null = null;

  const refresh = () => {
    reading ??= (async () => {
      try {
        const response = await fetchImpl(options.url ?? FIRESTONE_BUILD_TIPS_URL, {
          headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; HearthPulse/1.0)' },
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) throw new Error(`Firestone build tips: HTTP ${response.status}`);
        const parsed = parseFirestoneBuildTips(await response.json());
        if (parsed.size) tips = parsed;
        nextRead = now() + REFRESH_MS;
      } catch (error) {
        nextRead = now() + RETRY_MS;
        options.onError?.(error);
      } finally {
        reading = null;
      }
    })();
    return reading;
  };

  return {
    /**
     * The tips of a build by its name; an empty list when Firestone has none or was not read yet. A due read runs in
     * the background: a slow Firestone never holds the builds' own answer.
     */
    tipsFor(title: string): PublicBuildTip[] {
      if (now() >= nextRead) void refresh();
      return tips.get(buildTipKey(title)) ?? [];
    },
    /** Settles a read in flight (tests). */
    settled: () => reading ?? Promise.resolve(),
  };
}
