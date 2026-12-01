import type { Router } from 'express';
import { disambiguateArchetypeLabels, distinctArchetypeLabels } from './modules/constructedArchetypes/public.js';
import {
  createMetaReportRouter, createMetaReportSnapshots, type MetaReportSnapshot, type MetaReportSnapshots,
} from './modules/metaReport/public.js';
import { createBattlegroundHeroCatalogLoader } from './battlegroundHeroRankingSource.js';
import { projectBattlegroundHeroRanking } from './battlegroundHeroRankingProjection.js';
import { loadPublicStandardMatchups } from './standardMatchupPublicSlice.js';
import { standardMatchupSliceDependencies } from './standardMatchupSlices.js';
import { loadPublicStandardMeta } from './standardMetaPublicSlice.js';
import { projectWinratesPublicTeaser } from './winrateRoutes.js';

/**
 * Wires the weekly meta report snapshots (docs/specs/meta-report-snapshots.md) to
 * the same open projections Express answers guests: `/api/standard-meta/public`,
 * `/api/standard/matchups/public`, `/api/winrates/public-teaser`,
 * `/api/bg/heroes/public?mode=solo` and the hs-data-api patch list. Each source is
 * called directly (no HTTP to the site itself) and only for Standard and Solo.
 */
export function startMetaReportSnapshots(dependencies: {
  stateDirectory: string;
  hourly: boolean;
  now?: () => number;
  loadMeta: Parameters<typeof loadPublicStandardMeta>[0];
  matchups: Parameters<typeof standardMatchupSliceDependencies>[0];
  getTranslations: (now: number) => Promise<unknown>;
  /** The HSReplay class winrate dataset, as `/api/winrates` reads it from its origin. */
  loadArenaWinrates: () => Promise<unknown>;
  /**
   * The local class winrate snapshot (`winrates.json`) the guest teaser falls back to: used when it is
   * fresher than the origin's answer or the origin fails, as `/api/winrates/public-teaser` does.
   */
  loadArenaSnapshot?: () => { data: unknown } | null;
  loadHeroCatalog?: ReturnType<typeof createBattlegroundHeroCatalogLoader>;
  fetchJson: (url: string) => Promise<unknown>;
  patchesUrl: string;
  onError?: (error: unknown) => void;
}): MetaReportApiSnapshots {
  const now = dependencies.now ?? Date.now;
  const matchups = { ...standardMatchupSliceDependencies(dependencies.matchups), getTranslations: dependencies.getTranslations };
  const loadHeroCatalog = dependencies.loadHeroCatalog ?? createBattlegroundHeroCatalogLoader();
  const snapshots = createMetaReportSnapshots({
    stateDirectory: dependencies.stateDirectory,
    hourly: dependencies.hourly,
    now,
    onError: dependencies.onError ?? (error => console.error('[meta-report-snapshots]', error instanceof Error ? error.message : error)),
    sources: {
      standard: () => loadPublicStandardMeta(dependencies.loadMeta, 'standard'),
      matchups: () => loadPublicStandardMatchups(matchups, 'standard', now()),
      arena: async () => projectWinratesPublicTeaser(await freshestArena(dependencies)),
      battlegrounds: async () => projectBattlegroundHeroRanking(await loadHeroCatalog('solo'), 'solo'),
      patches: () => dependencies.fetchJson(dependencies.patchesUrl),
    },
  });
  return {
    ...snapshots,
    present: async snapshot => {
      const translations = await withinDeadline(dependencies.getTranslations(now()), PRESENT_TRANSLATIONS_DEADLINE_MS) as { map?: Record<string, string> } | null;
      return relabelMetaReportArchetypes(snapshot, name => dependencies.matchups.translate(name, translations?.map ?? {}));
    },
  };
}

/**
 * Today's names are a refinement of a stored report, not a reason to hold it: a slow or failed translation
 * read falls back to the code dictionary (an empty admin map) after this long.
 */
const PRESENT_TRANSLATIONS_DEADLINE_MS = 1_500;

function withinDeadline<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), ms);
    timer.unref?.();
  });
  return Promise.race([work.catch(() => null), deadline]).finally(() => clearTimeout(timer));
}

/** The snapshots and how the read API names their archetypes today (`relabelMetaReportArchetypes`). */
export type MetaReportApiSnapshots = MetaReportSnapshots & {
  present?: (snapshot: MetaReportSnapshot) => Promise<MetaReportSnapshot>;
};

/**
 * Archetype names of a stored report as the site names them today, distinct within the Standard list
 * and within the matrix: a snapshot keeps the names of its Monday, including two archetypes that were
 * translated alike then (Mug and Zee Shaman, 2026-11). Figures and English names are untouched.
 */
export function relabelMetaReportArchetypes(snapshot: MetaReportSnapshot, label: (archetype: string) => string): MetaReportSnapshot {
  const { standard, matchups } = snapshot.sections;
  const items = standard.data && disambiguateArchetypeLabels(standard.data.items.map(item => ({ ...item, archetypeLabel: label(item.archetype) })))
    .map(({ archetypeLabel, ...item }) => ({ ...item, name: archetypeLabel }));
  const names = matchups.data && distinctArchetypeLabels([
    ...matchups.data.columns.map(column => column.name), ...matchups.data.rows.map(row => row.archetype),
  ], label);
  return {
    ...snapshot,
    sections: {
      ...snapshot.sections,
      standard: standard.data && items ? { ...standard, data: { ...standard.data, items } } : standard,
      matchups: matchups.data && names ? { ...matchups, data: {
        ...matchups.data,
        columns: matchups.data.columns.map(column => ({ ...column, label: names.get(column.name) ?? column.label })),
        rows: matchups.data.rows.map(row => ({ ...row, archetypeLabel: names.get(row.archetype) ?? row.archetypeLabel })),
      } } : matchups,
    },
  };
}

/**
 * Answers the weekly snapshots under `/api`: `GET /api/meta-reports` and `GET /api/meta-reports/:date`
 * (docs/specs/meta-report-snapshots.md, «HTTP»), the reads of the report pages. The same snapshots feed
 * the `meta-reports` sitemap segment (`server/entitySitemapMetaReportSources.ts`).
 */
export function createMetaReportApi(snapshots: MetaReportApiSnapshots): Router {
  return createMetaReportRouter({
    list: snapshots.list, get: snapshots.get, present: snapshots.present,
    onError: error => console.error('[meta-report-snapshots] read failed:', error instanceof Error ? error.message : error),
  });
}

const arenaClasses = (data: unknown) => Array.isArray((data as { classes?: unknown } | null)?.classes)
  && ((data as { classes: unknown[] }).classes.length > 0);
const arenaUpdated = (data: unknown) => {
  const parsed = Date.parse(String((data as { updatedAt?: unknown } | null)?.updatedAt ?? ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

/** The dataset the guest teaser would show: the origin's, unless the local snapshot is fresher or the origin fails. */
async function freshestArena(dependencies: {
  loadArenaWinrates: () => Promise<unknown>; loadArenaSnapshot?: () => { data: unknown } | null;
}): Promise<unknown> {
  const local = dependencies.loadArenaSnapshot?.()?.data;
  const snapshot = arenaClasses(local) ? local : null;
  try {
    const origin = await dependencies.loadArenaWinrates();
    if (!arenaClasses(origin)) throw new Error('Empty class winrate dataset');
    return snapshot && arenaUpdated(snapshot) > arenaUpdated(origin) ? snapshot : origin;
  } catch (error) {
    if (snapshot) return snapshot;
    throw error;
  }
}
