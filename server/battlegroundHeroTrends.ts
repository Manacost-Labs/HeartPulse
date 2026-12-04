import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Router, type RequestHandler } from 'express';
import {
  PUBLIC_HERO_RANKING_MODES,
  type PublicBattlegroundHeroRanking,
  type PublicHeroRankingMode,
} from './battlegroundHeroRankingProjection.js';

const DAY_MS = 86_400_000;
const KEEP_DAYS = 21;
const WINDOW_DAYS = 7;
/** A shorter history than this is too young to say who rose: the block says it is collecting. */
const MIN_DAYS = 3;
const LIST_SIZE = 8;
/** A change smaller than this is noise of the source's sample. */
const MIN_CHANGE = 0.02;

type Snapshot = { day: string; places: Record<string, number> };
type Saved = { version: 1; modes: Partial<Record<PublicHeroRankingMode, Snapshot[]>> };

export type BattlegroundHeroTrend = { dbfId: number; name: string; image: string | null; avgPlacement: number; change: number };
export type BattlegroundHeroTrends = {
  mode: PublicHeroRankingMode;
  /** The day the change is counted from; null while the history is younger than three days. */
  since: string | null;
  updatedAt: string | null;
  /** Average place lower than then (positive `change`, places gained), the biggest first. */
  rising: BattlegroundHeroTrend[];
  /** Average place higher than then (negative `change`), the biggest drop first. */
  falling: BattlegroundHeroTrend[];
};

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const round = (value: number) => Math.round(value * 100) / 100;

/**
 * The week's movement of the open hero ranking («Топ 50%»): one snapshot of every hero's average place a day and
 * mode, kept 21 days in a file of the server's data, so the hub can say who rose and who fell. The source keeps no
 * history between patches, and a patch is exactly what moves heroes: a week across one shows its effect.
 */
export function createBattlegroundHeroTrendStore(options: { file: string | null; now?: () => number }) {
  const now = options.now ?? Date.now;
  const latest = new Map<PublicHeroRankingMode, PublicBattlegroundHeroRanking>();
  let saved: Saved = { version: 1, modes: {} };
  let loaded: Promise<void> | null = null;
  let writing: Promise<void> = Promise.resolve();

  const load = () => {
    loaded ??= (async () => {
      if (!options.file) return;
      try {
        const parsed = JSON.parse(await readFile(options.file, 'utf8')) as Saved;
        if (parsed?.version === 1 && parsed.modes && typeof parsed.modes === 'object') saved = parsed;
      } catch { /* no history yet */ }
    })();
    return loaded;
  };

  const persist = () => {
    const file = options.file;
    if (!file) return writing;
    const body = JSON.stringify(saved);
    writing = writing.then(async () => {
      const temporary = `${file}.${process.pid}.tmp`;
      try {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(temporary, body);
        await rename(temporary, file);
      } catch (error) {
        await rm(temporary, { force: true });
        console.warn('[bg hero trends] the history was not saved', error instanceof Error ? error.message : error);
      }
    });
    return writing;
  };

  return {
    /** The current open ranking of a mode: kept for the answer, and the day's snapshot taken once. */
    async record(mode: PublicHeroRankingMode, ranking: PublicBattlegroundHeroRanking): Promise<void> {
      latest.set(mode, ranking);
      // The previous patch's figures served while the source collects are not the day's ranking.
      if (ranking.collecting || ranking.warning === 'stale' || !ranking.heroes.length) return;
      await load();
      const day = dayOf(now());
      const snapshots = saved.modes[mode] ?? [];
      if (snapshots.some(snapshot => snapshot.day === day)) return;
      const places = Object.fromEntries(ranking.heroes.map(hero => [String(hero.dbfId), hero.avgPlacement]));
      const oldest = dayOf(now() - KEEP_DAYS * DAY_MS);
      saved = { ...saved, modes: { ...saved.modes, [mode]: [...snapshots, { day, places }].filter(snapshot => snapshot.day >= oldest) } };
      await persist();
    },

    async trends(mode: PublicHeroRankingMode): Promise<BattlegroundHeroTrends | null> {
      await load();
      const ranking = latest.get(mode);
      if (!ranking) return null;
      const today = dayOf(now());
      const snapshots = (saved.modes[mode] ?? []).filter(snapshot => snapshot.day < today);
      const weekAgo = dayOf(now() - WINDOW_DAYS * DAY_MS);
      const base = [...snapshots].reverse().find(snapshot => snapshot.day <= weekAgo)
        ?? (snapshots[0] && snapshots[0].day <= dayOf(now() - MIN_DAYS * DAY_MS) ? snapshots[0] : null);
      const empty = { mode, since: null, updatedAt: ranking.updatedAt, rising: [], falling: [] };
      if (!base) return empty;
      const moves = ranking.heroes.flatMap(hero => {
        const before = base.places[String(hero.dbfId)];
        if (typeof before !== 'number') return [];
        const change = round(before - hero.avgPlacement);
        return Math.abs(change) >= MIN_CHANGE
          ? [{ dbfId: hero.dbfId, name: hero.name, image: hero.image, avgPlacement: hero.avgPlacement, change }]
          : [];
      });
      return {
        ...empty,
        since: base.day,
        rising: moves.filter(move => move.change > 0).sort((a, b) => b.change - a.change).slice(0, LIST_SIZE),
        falling: moves.filter(move => move.change < 0).sort((a, b) => a.change - b.change).slice(0, LIST_SIZE),
      };
    },

    /** Settles the pending save (tests). */
    flush: () => writing,
  };
}

export type BattlegroundHeroTrendStore = ReturnType<typeof createBattlegroundHeroTrendStore>;

/**
 * `GET /bg/heroes/trends?mode=solo|duos`: who rose and who fell in the open ranking over the week, for subscribers
 * (history between patches is a closed figure, docs/specs/battleground-heroes.md). Before the open ranking was
 * read once since the start the answer is a 503 the page retries.
 */
export function createBattlegroundHeroTrendRouter(dependencies: {
  store: BattlegroundHeroTrendStore; requireAccess: RequestHandler;
}): Router {
  const router = Router();
  router.get('/bg/heroes/trends', dependencies.requireAccess, async (request, response) => {
    response.set('Cache-Control', 'private, no-store');
    const mode = request.query.mode ?? 'solo';
    if (typeof mode !== 'string' || !(PUBLIC_HERO_RANKING_MODES as readonly string[]).includes(mode)) {
      return response.status(400).json({ error: 'Only mode=solo|duos is accepted' });
    }
    const trends = await dependencies.store.trends(mode as PublicHeroRankingMode);
    if (!trends) {
      response.set('Retry-After', '30');
      return response.status(503).json({ error: 'Hero trends are not ready yet' });
    }
    return response.json(trends);
  });
  return router;
}
