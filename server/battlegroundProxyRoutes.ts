import { Router, type Request, type RequestHandler, type Response } from 'express';
import { join } from 'node:path';
import { createBattlegroundHeroRankingRouter } from './battlegroundHeroRankingRoutes.js';
import { createBattlegroundHeroTrendRouter, createBattlegroundHeroTrendStore } from './battlegroundHeroTrends.js';
import { createBattlegroundHeroCatalogLoader } from './battlegroundHeroRankingSource.js';
import type { PublicHeroRankingMode } from './battlegroundHeroRankingProjection.js';
import { createBattlegroundBuildsLoader, createBattlegroundBuildsRouter } from './battlegroundBuildsPublicRoutes.js';
import { createFirestoneBuildTips } from './battlegroundBuildTips.js';
import type { PublicBuildList } from './battlegroundBuildsPublicProjection.js';
import { withBattlegroundHeroPowerTexts, type BattlegroundHeroPowerCard } from './battlegroundHeroPowerTexts.js';
import { battlegroundBuildsOutdated } from './battlegroundRetiredMinions.js';

type PayloadEnricher = (payload: any) => any;
type ProxyHandler = (request: Request, response: Response, upstreamPath: string, enrich?: PayloadEnricher) => unknown;

export type BattlegroundProxyRouterDependencies = {
  requireAccess: RequestHandler;
  proxyLegacy: ProxyHandler;
  proxyApp: ProxyHandler;
  proxyExtraLibrary: (request: Request, response: Response, library: string) => unknown;
  enrichHeroPayload: PayloadEnricher;
  /** Source of the open hero ranking (the base rating range); defaults to the loopback Battlegrounds service. */
  loadHeroRankingCatalog?: (mode: PublicHeroRankingMode) => Promise<unknown>;
  /** Source of the open builds (the list's own base slice); defaults to the loopback Battlegrounds service. */
  loadBuildsSource?: (list: PublicBuildList) => Promise<unknown>;
  /** Folder of the builds' last good copy; `null` keeps none (tests). */
  buildsFallbackDir?: string | null;
  /** HearthstoneJSON's hero powers by dbfId: the hero routes print their texts, not the source's. */
  heroPowers?: () => Promise<ReadonlyMap<number, BattlegroundHeroPowerCard>>;
  /** Minions the tavern no longer offers: a builds list made mostly of them is marked `outdated` (open and subscriber). */
  retiredMinions?: () => Promise<ReadonlySet<number>>;
  /** The file of the heroes' week of snapshots; `null` keeps it in memory (tests). Default: `$SERVER_DATA_DIR`. */
  heroTrendsFile?: string | null;
};

export function compactBattlegroundHeroCompositionsPayload(payload: any): any {
  const heroes = Array.isArray(payload?.heroes) ? payload.heroes : [];
  const compositions: Record<string, string> = {};
  const compositionNames: Record<string, string> = {};

  for (const hero of heroes) {
    const dbfId = Number(hero?.dbfId ?? hero?.dbf ?? hero?.dbf_id);
    const bestComposition = hero?.best_composition;
    const name = typeof bestComposition === 'string'
      ? bestComposition.trim()
      : String(bestComposition?.name || bestComposition?.composition || '').trim();
    const compositionId = Number(bestComposition?.composition_id ?? bestComposition?.id ?? hero?.best_composition_id);

    if (Number.isFinite(dbfId) && name) compositions[String(dbfId)] = name;
    if (Number.isFinite(compositionId) && name) compositionNames[String(compositionId)] = name;
  }

  return {
    ok: payload?.ok !== false,
    fetched_at: payload?.fetched_at || null,
    compositions,
    composition_names: compositionNames,
  };
}

export function createBattlegroundProxyRouter(dependencies: BattlegroundProxyRouterDependencies): Router {
  const router = Router();
  // Open, allowlisted ranking for guests; every route below stays behind `requireAccess`.
  const loadHeroCatalog = dependencies.loadHeroRankingCatalog ?? createBattlegroundHeroCatalogLoader();
  const { heroPowers, enrichHeroPayload } = dependencies;
  const withPowerTexts = heroPowers
    ? async (payload: unknown) => withBattlegroundHeroPowerTexts(payload, await heroPowers())
    : undefined;
  const heroTrends = createBattlegroundHeroTrendStore({
    file: dependencies.heroTrendsFile !== undefined ? dependencies.heroTrendsFile
      : process.env.SERVER_DATA_DIR ? join(process.env.SERVER_DATA_DIR, 'battleground-hero-trends.json') : null,
  });
  router.use(createBattlegroundHeroTrendRouter({ store: heroTrends, requireAccess: dependencies.requireAccess }));
  router.use(createBattlegroundHeroRankingRouter({
    onRanking: (mode, ranking) => heroTrends.record(mode, ranking),
    loadCatalog: withPowerTexts ? async mode => withPowerTexts(await loadHeroCatalog(mode)) : loadHeroCatalog,
    onError: error => console.error('[bg heroes public] upstream failed:', (error as Error)?.message ?? error),
  }));
  router.use(createBattlegroundBuildsRouter({
    loadSource: dependencies.loadBuildsSource ?? createBattlegroundBuildsLoader(),
    // Firestone's community tips, read from its open static data only with the real loader (not in tests).
    tipsFor: dependencies.loadBuildsSource ? undefined : createFirestoneBuildTips({
      onError: error => console.warn('[bg builds public] Firestone tips unavailable:', (error as Error)?.message ?? error),
    }).tipsFor,
    fallbackDir: dependencies.buildsFallbackDir,
    retiredMinions: dependencies.retiredMinions,
    onError: error => console.error('[bg builds public] upstream failed:', (error as Error)?.message ?? error),
  }));
  const legacyRoutes: Array<[string, string]> = [
    ['/battlegrounds-library', '/api/battlegrounds-library'],
    ['/battlegrounds-spells', '/api/battlegrounds-spells'],
    ['/battlegrounds-card-names', '/api/battlegrounds-card-names'],
    ['/bg-comps', '/api/bg-comps'],
    ['/card-art', '/api/card-art'],
    ['/remote-image', '/api/remote-image'],
  ];
  const applicationRoutes: Array<[string, string]> = [
    ['/bg/heroes', '/api/bg/heroes'],
    ['/bg/library/meta', '/api/bg/library/meta'],
    ['/bg/library/cards', '/api/bg/library/cards'],
    ['/bg/library/minion-stats', '/api/bg/library/minion-stats'],
    ['/bg/library/spell-stats', '/api/bg/library/spell-stats'],
    ['/bg/tier-lists', '/api/bg/tier-lists'],
  ];

  for (const [route, upstream] of legacyRoutes) {
    router.get(route, dependencies.requireAccess, (request, response) => dependencies.proxyLegacy(request, response, upstream));
  }
  const { retiredMinions } = dependencies;
  // The subscriber's builds lists carry the same mark as the open ones.
  const markOutdatedBuilds = retiredMinions ? async (payload: unknown) => {
    const answer = payload && typeof payload === 'object' ? payload as Record<string, unknown> : null;
    if (answer?.list !== 'strategies' || !battlegroundBuildsOutdated(answer, await retiredMinions())) return payload;
    return { ...answer, outdated: true };
  } : undefined;
  for (const [route, upstream] of applicationRoutes) {
    const enrich = route === '/bg/heroes' ? withPowerTexts : route === '/bg/tier-lists' ? markOutdatedBuilds : undefined;
    router.get(route, dependencies.requireAccess, (request, response) => dependencies.proxyApp(request, response, upstream, enrich));
  }
  router.get('/bg/heroes/compositions', dependencies.requireAccess, (request, response) => dependencies.proxyApp(
    request,
    response,
    'https://api.kolodahearthstone.com/api/bg/heroes',
    compactBattlegroundHeroCompositionsPayload,
  ));
  router.get('/bg/heroes/:dbfId/details', dependencies.requireAccess, (request, response) => dependencies.proxyApp(
    request,
    response,
    `/api/bg/heroes/${encodeURIComponent(request.params.dbfId)}/details`,
    withPowerTexts ? async payload => enrichHeroPayload(await withPowerTexts(payload)) : enrichHeroPayload,
  ));
  router.get('/bg/library/cards/by-dbf/:dbfId', dependencies.requireAccess, (request, response) => dependencies.proxyApp(request, response, `/api/bg/library/cards/by-dbf/${encodeURIComponent(request.params.dbfId)}`));
  router.get('/bg/library/minions/:dbfId', dependencies.requireAccess, (request, response) => dependencies.proxyApp(request, response, `/api/bg/library/minions/${encodeURIComponent(request.params.dbfId)}`));
  router.get('/bg/library/minions/:dbfId/history', dependencies.requireAccess, (request, response) => dependencies.proxyApp(request, response, `/api/bg/library/minions/${encodeURIComponent(request.params.dbfId)}/history`));
  router.get('/bg/library/extra/:library', dependencies.requireAccess, (request, response) => dependencies.proxyExtraLibrary(request, response, request.params.library));
  return router;
}
