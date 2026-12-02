import { Router, type Request, type RequestHandler, type Response } from 'express';
import { decode } from '@firestone-hs/deckstrings';
import { isPublicConstructedTerm } from '../shared/constructedCardTranslations.js';
import { archetypeFallbackTranslations, archetypeLabel, distinctArchetypeLabels } from './modules/constructedArchetypes/public.js';
import {
  ConstructedCardCatalogCandidateError,
  ConstructedCardCatalogStore,
  type ConstructedCardCatalogDocument,
} from './constructedCardCatalogStore.js';
import {
  ConstructedCardCatalogUnavailableError,
  answerWithin, createSlowMemo, knownCardFallback,
  withDeadline,
  createConstructedCardCatalogQuery,
  createConstructedCardCatalogReaders,
  constructedCatalogReaderForAccess,
  ConstructedCardDetailUnavailableError,
  ConstructedCardHistoryStore,
  ConstructedCardUpstreamError,
  createCardHistoryContextReader,
  enrichConstructedCardPools,
  enrichConstructedRelatedCards,
  fetchConstructedCatalogPage,
  mergeConstructedCardRows as mergeConstructedCardRowsModel,
  MIN_RELIABLE_CONSTRUCTED_CARD_GAMES as minimumReliableConstructedCardGames,
  normalizeConstructedCardStats as normalizeConstructedCardStatsModel,
  type ConstructedCardCatalogHealth,
  type ConstructedCardCollection,
  type ConstructedCardDataService,
  type ConstructedCardDeck,
  type ConstructedCardDetailResult,
  type ConstructedCardFormat,
  type ConstructedCardHistoryPoint,
  type ConstructedCardPeriod,
  type ConstructedCardPeriodDescriptor,
  type ConstructedCardRank,
  type ConstructedCardRankDescriptor,
  validateConstructedCardStatsDataset as validateConstructedCardStatsDatasetModel, BoundedCache, guestConstructedCard,
} from './modules/constructedCards/public.js';

export {
  ConstructedCardCatalogUnavailableError,
  ConstructedCardDetailUnavailableError,
  ConstructedCardUpstreamError,
  enrichConstructedCardPools,
  enrichConstructedRelatedCards,
};
export type {
  ConstructedCardCatalogHealth,
  ConstructedCardCollection,
  ConstructedCardDataService,
  ConstructedCardDeck,
  ConstructedCardDetailResult,
  ConstructedCardFormat,
  ConstructedCardPeriod,
  ConstructedCardPeriodDescriptor,
  ConstructedCardRank,
  ConstructedCardRankDescriptor,
};

type JsonRecord = Record<string, any>;

const {
  cardMechanics: cardMechanicsModel,
  constructedCardFacetCounts: constructedCardFacetCountsModel,
  constructedCardFacets: constructedCardFacetsModel,
  queryConstructedCards: queryConstructedCardsModel,
} = createConstructedCardCatalogQuery({ isPublicTerm: isPublicConstructedTerm });

// Preserve the original loose TypeScript facade while consumers migrate to the
// unknown-based contracts from server.constructedCards/public.ts.
export const cardMechanics: (card: JsonRecord) => string[] = cardMechanicsModel;
export const constructedCardFacetCounts: (
  cards: JsonRecord[],
) => ReturnType<typeof constructedCardFacetCountsModel> = constructedCardFacetCountsModel;
export const constructedCardFacets: (
  cards: JsonRecord[],
) => ReturnType<typeof constructedCardFacetsModel> = constructedCardFacetsModel;
export const MIN_RELIABLE_CONSTRUCTED_CARD_GAMES = minimumReliableConstructedCardGames;
export const mergeConstructedCardRows: (catalogCards: JsonRecord[], statsCards: JsonRecord[]) => JsonRecord[] =
  mergeConstructedCardRowsModel;
export const normalizeConstructedCardStats: (row: JsonRecord | undefined) => JsonRecord | null =
  normalizeConstructedCardStatsModel;
export const queryConstructedCards: (
  cards: JsonRecord[],
  query: Record<string, unknown>,
) => JsonRecord[] = queryConstructedCardsModel;
export const validateConstructedCardStatsDataset: (statsCards: JsonRecord[]) => void =
  validateConstructedCardStatsDatasetModel;

type ConstructedCardDeckPreview = {
  hash: string;
  state: string;
  ready: boolean;
  imageUrl: string | null;
  error: string | null;
};

export type ConstructedCardRouterDependencies = ConstructedCardDataService & {
  adminGuard: RequestHandler;
  canAccessStats?: (request: Request) => boolean | Promise<boolean>;
  setPrivateNoStore: (response: Response) => void;
  getMechanicTranslations?: () => Record<string, string>;
  getMechanicTranslationOverrides?: () => Record<string, string>;
  createDeckPreview?: (deck: ConstructedCardDeck) => Promise<ConstructedCardDeckPreview>;
  onError?: (scope: 'list' | 'detail' | 'history' | 'deck-preview', error: unknown) => void;
};

type DataServiceDependencies = {
  fetchJson: (url: string) => Promise<any>;
  catalogBaseUrl: string;
  statsDatasetByFormat: Record<
    ConstructedCardFormat,
    string
    | Partial<Record<ConstructedCardPeriod, string>>
    | Partial<Record<
      ConstructedCardRank,
      string | Partial<Record<ConstructedCardPeriod, string>>
    >>
  >;
  statsBaseUrl: string;
  patchesUrl?: string;
  constructedDecksUrl?: string;
  getArchetypeTranslations?: () => Promise<Record<string, string>>;
  /** Archetype page slugs of a format keyed by lower-case English archetype name. */
  getArchetypeSlugs?: (format: ConstructedCardFormat) => Promise<ReadonlyMap<string, string>>;
  stateDirectory?: string;
  now?: () => number;
  maxCatalogStaleMs?: number;
  minimumCatalogCardsByFormat?: Partial<Record<ConstructedCardFormat, number>>;
  controlledCatalogExpansionByFormat?: Partial<Record<ConstructedCardFormat, boolean>>;
  catalogStore?: ConstructedCardCatalogStore;
  historyStore?: ConstructedCardHistoryStore;
  onHistoryError?: (error: unknown) => void;
  onCatalogError?: (format: ConstructedCardFormat, error: unknown) => void;
  responseDeadlineMs?: number; // a caller waits this long for a shared load, then gets the last good version (2 s)
  loadDeadlineMs?: number; // then the shared load leaves deduplication and the next caller retries (15 s)
  onDeadline?: (operation: string, deadlineMs: number) => void;
  negativeDetailCacheMaxEntries?: number;
  detailCacheMaxEntries?: number;
  catalogPageConcurrency?: number;
  cacheTtlMs?: number;
  detailCacheTtlMs?: number;
};

const FORMATS = new Set<ConstructedCardFormat>(['standard', 'wild']);
const PERIODS = new Set<ConstructedCardPeriod>(['1d', '3d', '7d', '14d', 'patch']);
const RANKS = new Set<ConstructedCardRank>(['legend', 'diamond_4_1', 'diamond', 'platinum']);
const PERIOD_LABELS: Record<ConstructedCardPeriod, string> = {
  '1d': 'Последний день',
  '3d': 'Последние 3 дня',
  '7d': 'Последние 7 дней',
  '14d': 'Последние 14 дней',
  patch: 'Текущий патч',
};
const PERIOD_TIME_RANGES: Record<ConstructedCardPeriod, string | null> = {
  '1d': 'LAST_1_DAY',
  '3d': 'LAST_3_DAYS',
  '7d': 'LAST_7_DAYS',
  '14d': 'LAST_14_DAYS',
  patch: null,
};
const RANK_LABELS: Record<ConstructedCardRank, string> = {
  legend: 'Легенда',
  diamond_4_1: 'Алмаз 1–4',
  diamond: 'Алмаз',
  platinum: 'Платина',
};
const RANK_RANGES: Record<ConstructedCardRank, string> = {
  legend: 'LEGEND',
  diamond_4_1: 'DIAMOND_FOUR_THROUGH_DIAMOND_ONE',
  diamond: 'DIAMOND',
  platinum: 'PLATINUM',
};
const DEFAULT_PAGE_SIZE = 60;
const MAX_PAGE_SIZE = 120;
const STATISTIC_SORTS = new Set(['popularity', 'winrate', 'games']);

function readFormat(value: unknown): ConstructedCardFormat | null {
  const format = String(value ?? 'standard') as ConstructedCardFormat;
  return FORMATS.has(format) ? format : null;
}

function readPeriod(value: unknown): ConstructedCardPeriod | null {
  const period = String(value ?? '1d') as ConstructedCardPeriod;
  return PERIODS.has(period) ? period : null;
}

function readRank(value: unknown): ConstructedCardRank | null {
  const rank = String(value ?? 'legend') as ConstructedCardRank;
  return RANKS.has(rank) ? rank : null;
}

function statsDatasetFor(
  dependencies: DataServiceDependencies,
  format: ConstructedCardFormat,
  period: ConstructedCardPeriod,
  rank: ConstructedCardRank,
): string {
  const configured = dependencies.statsDatasetByFormat[format];
  if (typeof configured === 'string') {
    if (rank === 'legend') return configured;
    throw new ConstructedCardUpstreamError(`Constructed card rank ${rank} is not configured`);
  }
  const ranked = configured as Partial<Record<
    ConstructedCardRank,
    string | Partial<Record<ConstructedCardPeriod, string>>
  >>;
  const rankConfigured = ranked[rank];
  const selected = rankConfigured ?? (rank === 'legend'
    ? configured as Partial<Record<ConstructedCardPeriod, string>>
    : undefined);
  if (typeof selected === 'string') return selected;
  const dataset = selected?.[period];
  if (!dataset) {
    throw new ConstructedCardUpstreamError(
      `Constructed card rank ${rank} period ${period} is not configured`,
    );
  }
  return dataset;
}

function periodDescriptor(period: ConstructedCardPeriod, payload?: JsonRecord): ConstructedCardPeriodDescriptor {
  const rawPatch = String(
    payload?.view?.patch
      ?? payload?.publication?.patch
      ?? payload?.patch
      ?? '',
  ).trim();
  return {
    id: period,
    label: period === 'patch' && rawPatch ? `Патч ${rawPatch}` : PERIOD_LABELS[period],
    timeRange: String(payload?.view?.time_range ?? PERIOD_TIME_RANGES[period] ?? '').trim() || null,
    patch: rawPatch || null,
  };
}

export function currentConstructedPatchVersion(patches: JsonRecord[]): string | null {
  const versions = patches
    .map(patch => String(patch?.version ?? patch?.display_version ?? '').trim())
    .map(version => version.split('.'))
    .filter(parts => parts.length >= 2 && parts.length <= 4 && parts.every(part => /^\d+$/.test(part)))
    .sort((left, right) => {
      const width = Math.max(left.length, right.length);
      for (let index = 0; index < width; index += 1) {
        const difference = Number(right[index] ?? 0) - Number(left[index] ?? 0);
        if (difference) return difference;
      }
      return 0;
    });
  const latest = versions[0];
  if (!latest) return null;
  return (latest.length === 4 ? latest.slice(0, 3) : latest).join('.');
}

function rankDescriptor(rank: ConstructedCardRank, payload?: JsonRecord): ConstructedCardRankDescriptor {
  return {
    id: rank,
    label: RANK_LABELS[rank],
    rankRange: String(payload?.view?.rank_range ?? RANK_RANGES[rank]).trim() || RANK_RANGES[rank],
  };
}

function readPositiveInteger(value: unknown, fallback: number, maximum = Number.MAX_SAFE_INTEGER): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, maximum) : fallback;
}

function readHistoryDays(value: unknown): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) ? Math.max(7, Math.min(parsed, 365)) : 90;
}

function finiteNumber(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function constructedCardCoverage(cards: JsonRecord[]) {
  const cardsWithStats = cards.filter(card => card?.stats !== null && card?.stats !== undefined).length;
  return {
    totalCards: cards.length,
    cardsWithStats,
    cardsWithoutStats: cards.length - cardsWithStats,
    totalSets: new Set(cards.map(card => String(card?.card_set ?? '').trim()).filter(Boolean)).size,
  };
}

export function redactConstructedCardStatistics(card: JsonRecord): JsonRecord {
  return {
    ...card,
    stats: null,
    statsUpdatedAt: null,
    statsSourceUrl: null,
    decks: Array.isArray(card?.decks)
      ? card.decks.map((deck: JsonRecord) => ({ ...deck, winrate: null, score: null }))
      : card?.decks,
  };
}

type CompleteCatalogCandidate = {
  cards: JsonRecord[];
  expectedTotal: number;
  sourceUpdatedAt: string | null;
};

export function completeConstructedCatalogCandidate(
  payloads: JsonRecord[],
  expectedFormat?: ConstructedCardFormat,
): CompleteCatalogCandidate {
  if (!Array.isArray(payloads) || payloads.length === 0) {
    throw new ConstructedCardCatalogCandidateError('Constructed catalog has no pages');
  }
  const firstPage = payloads[0] ?? {};
  if (!firstPage?.pagination || typeof firstPage.pagination !== 'object' || Array.isArray(firstPage.pagination)) {
    throw new ConstructedCardCatalogCandidateError('Constructed catalog first page has no pagination envelope');
  }
  const declaredPages = Number(firstPage.pagination.total_pages);
  if (!Number.isSafeInteger(declaredPages) || declaredPages < 1 || declaredPages !== payloads.length) {
    throw new ConstructedCardCatalogCandidateError(
      `Constructed catalog page sequence is incomplete: ${payloads.length}/${String(declaredPages)}`,
    );
  }
  const expectedTotal = Number(firstPage.pagination.total);
  if (!Number.isSafeInteger(expectedTotal) || expectedTotal < 1) {
    throw new ConstructedCardCatalogCandidateError('Constructed catalog total is missing or invalid');
  }
  const cards: JsonRecord[] = [];
  const ids = new Set<string>();
  for (const [index, payload] of payloads.entries()) {
    const pagination = payload?.pagination;
    if (!pagination || typeof pagination !== 'object' || Array.isArray(pagination)) {
      throw new ConstructedCardCatalogCandidateError(`Constructed catalog page ${index + 1} has no pagination envelope`);
    }
    const declaredPage = Number(pagination.page);
    const pageTotal = Number(pagination.total);
    const pageCount = Number(pagination.total_pages);
    const rawFormat = String(payload?.format ?? payload?.meta?.format ?? pagination?.format ?? '').trim().toLowerCase();
    if (expectedFormat && (rawFormat === 'standard' || rawFormat === 'wild') && rawFormat !== expectedFormat) {
      throw new ConstructedCardCatalogCandidateError(
        `Constructed catalog format envelope ${rawFormat} contradicts requested ${expectedFormat}`,
      );
    }
    if (!Number.isSafeInteger(declaredPage) || declaredPage !== index + 1
      || !Number.isSafeInteger(pageTotal) || pageTotal !== expectedTotal
      || !Number.isSafeInteger(pageCount) || pageCount !== declaredPages
      || !Array.isArray(payload?.data)) {
      throw new ConstructedCardCatalogCandidateError(`Constructed catalog page ${index + 1} is missing or discontinuous`);
    }
    for (const card of payload.data) {
      const key = String(card?.card_id ?? '').trim().toUpperCase();
      if (!key) throw new ConstructedCardCatalogCandidateError('Constructed catalog contains a card without identity');
      if (ids.has(key)) throw new ConstructedCardCatalogCandidateError(`Constructed catalog contains duplicate card ID ${key}`);
      ids.add(key);
      cards.push(card);
    }
  }
  if (cards.length !== expectedTotal) {
    throw new ConstructedCardCatalogCandidateError(
      `Constructed catalog is incomplete: received ${cards.length} of ${expectedTotal} cards`,
    );
  }
  const sourceUpdatedAt = String(
    firstPage?.updated_at
      ?? firstPage?.updatedAt
      ?? firstPage?.meta?.updated_at
      ?? firstPage?.meta?.updatedAt
      ?? '',
  ).trim() || null;
  return { cards, expectedTotal, sourceUpdatedAt };
}

export function completeConstructedCatalog(payloads: JsonRecord[]): JsonRecord[] {
  return completeConstructedCatalogCandidate(payloads).cards;
}

/** Cards that change the size of a constructed deck, by DBF id. */
const DECK_SIZE_BY_CARD_DBF = new Map<number, number>([
  [79767, 40], // Prince Renathal
  [111689, 40], // Prince Renathal (Core)
  [119432, 40], // Timethief Rafaam
  [126055, 20], // Azalina Soulsever
]);

/** True when a deckstring lists exactly as many cards as the game requires. */
export function constructedDeckIsComplete(cards: ReadonlyArray<readonly [number, number]>): boolean {
  const total = cards.reduce((sum, [, count]) => sum + count, 0);
  const required = cards.reduce((size, [dbf]) => DECK_SIZE_BY_CARD_DBF.get(dbf) ?? size, 30);
  return total === required;
}

function deckFormatMatches(row: JsonRecord, decodedFormat: number, format: ConstructedCardFormat): boolean {
  const explicit = String(row?.format ?? '').trim().toLowerCase();
  if (explicit === 'standard' || explicit === 'wild') return explicit === format;
  return format === 'standard' ? decodedFormat === 2 : decodedFormat === 1;
}

export function constructedDecksContainingCard(
  rows: JsonRecord[],
  card: JsonRecord,
  format: ConstructedCardFormat,
  limit = Number.MAX_SAFE_INTEGER,
): ConstructedCardDeck[] {
  const dbf = finiteNumber(card?.dbf);
  if (dbf === null) return [];
  const seenCodes = new Set<string>();
  let fallbackId = 0;
  const matches = rows.flatMap((row: JsonRecord) => {
    const deckCode = String(row?.deck_code ?? '').trim();
    if (!/^[A-Za-z0-9+/=]{40,}$/.test(deckCode) || seenCodes.has(deckCode)) return [];
    try {
      const decoded = decode(deckCode);
      if (!deckFormatMatches(row, decoded.format, format) || !decoded.cards.some(([cardDbf]) => cardDbf === dbf)) return [];
      // «Копировать код» imports the deck into the game; a partial list cannot be built there.
      if (!constructedDeckIsComplete(decoded.cards)) return [];
    } catch {
      return [];
    }
    seenCodes.add(deckCode);
    fallbackId += 1;
    const rawId = String(row?.id ?? '').trim();
    const id = /^[A-Za-z0-9_-]{1,80}$/.test(rawId) ? rawId : `deck-${fallbackId}`;
    const archetype = String(row?.archetype ?? '').trim() || null;
    const title = String(row?.title ?? '').trim() || archetype || `Колода ${fallbackId}`;
    return [{
      id,
      title,
      archetype,
      archetypeLabel: archetype || title,
      className: String(row?.class ?? '').trim() || null,
      deckCode,
      source: String(row?.source_id ?? '').trim() || null,
      sourceUrl: String(row?.url ?? '').trim() || null,
      winrate: finiteNumber(row?.win_rate ?? row?.winrate),
      score: String(row?.score ?? '').trim() || null,
      updatedAt: String(row?.updated_at ?? row?.added_at ?? '').trim() || null,
    }];
  });
  return matches
    .sort((left, right) => Date.parse(right.updatedAt ?? '') - Date.parse(left.updatedAt ?? ''))
    .slice(0, Math.max(1, limit));
}

function normalizedPatchVersion(value: unknown): string {
  return String(value ?? '').trim().replace(/^patch\s+/i, '').trim().toLocaleLowerCase('en-US');
}

export function enrichConstructedCardPatches(detail: JsonRecord, patches: JsonRecord[]): JsonRecord {
  const groups = detail?.wiki?.patch_changes;
  if (!Array.isArray(groups) || patches.length === 0) return detail;

  const patchesByVersion = new Map<string, JsonRecord>();
  for (const patch of patches) {
    for (const version of [patch?.version, patch?.display_version]) {
      const key = normalizedPatchVersion(version);
      if (key && !patchesByVersion.has(key)) patchesByVersion.set(key, patch);
    }
  }

  const patchChanges = groups.map((group: JsonRecord) => ({
    ...group,
    entries: Array.isArray(group?.entries) ? group.entries.map((entry: JsonRecord) => {
      const match = patchesByVersion.get(normalizedPatchVersion(entry?.patch));
      if (!match) return entry;
      return {
        ...entry,
        manacost_title: String(match?.title ?? '').trim() || null,
        manacost_url: String(match?.source_url ?? '').trim() || null,
        manacost_published_at: String(match?.published_at ?? match?.official_published_at ?? '').trim() || null,
        manacost_summary: String(match?.summary ?? match?.excerpt ?? '').trim() || null,
      };
    }) : [],
  }));

  return { ...detail, wiki: { ...detail.wiki, patch_changes: patchChanges } };
}

function logCatalogError(format: ConstructedCardFormat, error: unknown): void {
  console.warn(`[constructed-cards] ${format} catalog refresh failed; serving the last verified copy:`,
    error instanceof Error ? error.message : error);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

export function createConstructedCardDataService(dependencies: DataServiceDependencies): ConstructedCardDataService {
  const now = dependencies.now ?? Date.now;
  const cacheTtlMs = Math.max(1_000, Math.min(15 * 60_000, dependencies.cacheTtlMs ?? 5 * 60_000));
  const fallbackTtlMs = Math.min(cacheTtlMs, 30_000); // #396: a recovered source is read again within 30 s, not after 5 min
  // Card descriptions, Wiki relationships and deck membership change much
  // less often than live statistics. Keeping them independently avoids a
  // multi-upstream rebuild whenever the short statistics cache refreshes.
  const detailCacheTtlMs = Math.max(
    1_000,
    Math.min(24 * 60 * 60_000, dependencies.detailCacheTtlMs ?? 6 * 60 * 60_000),
  );
  // The wild catalog currently spans more than thirty ~500 KiB pages. A
  // bounded fan-out avoids turning every cache refresh into a burst large
  // enough to overload the local DB proxy and incorrectly fall back to LKG.
  const catalogPageConcurrency = Math.max(1, Math.min(8, Math.floor(
    dependencies.catalogPageConcurrency ?? 4,
  )));
  const catalogStore = dependencies.catalogStore ?? new ConstructedCardCatalogStore({
    stateDirectory: dependencies.stateDirectory ?? process.env.SERVER_DATA_DIR ?? 'server/data',
    now,
    maxStaleMs: dependencies.maxCatalogStaleMs,
    minimumCardCountByFormat: dependencies.minimumCatalogCardsByFormat,
    freshWindowMs: cacheTtlMs,
  });
  const historyStore = dependencies.historyStore ?? new ConstructedCardHistoryStore({
    stateDirectory: dependencies.stateDirectory ?? process.env.SERVER_DATA_DIR ?? 'server/data',
    now,
  });
  type CatalogLoad = {
    document: ConstructedCardCatalogDocument;
    cacheSource: 'fresh' | 'LKG';
    dataStatus: 'fresh' | 'stale';
    warning: string | null; fallback?: true; // the last good copy after a failed or late refresh (#396)
  };
  const catalogCache = new Map<ConstructedCardFormat, { value: CatalogLoad; expiresAt: number }>();
  const catalogJobs = new Map<ConstructedCardFormat, Promise<CatalogLoad>>();
  const cache = new Map<string, { value: ConstructedCardCollection; expiresAt: number }>();
  const jobs = new Map<string, Promise<ConstructedCardCollection>>();
  const detailCache = new BoundedCache<{ value: JsonRecord; expiresAt: number }>(Math.min(20_000, dependencies.detailCacheMaxEntries ?? 2_000));
  const negativeDetailCache = new Map<string, number>();
  const negativeDetailCacheMaxEntries = Math.max(1, Math.min(
    10_000,
    Math.floor(dependencies.negativeDetailCacheMaxEntries ?? 512),
  ));
  const detailJobs = new Map<string, Promise<ConstructedCardDetailResult | null>>();
  type SecondarySourceLoad = { value: JsonRecord[]; degraded: boolean; warning: string | null };
  let patchesCache: { value: JsonRecord[]; expiresAt: number } | null = null;
  let patchesJob: Promise<SecondarySourceLoad> | null = null;
  let decksCache: { value: JsonRecord[]; expiresAt: number } | null = null;
  let decksJob: Promise<SecondarySourceLoad> | null = null;
  let generation = 0;
  const [responseDeadlineMs, loadDeadlineMs] = [dependencies.responseDeadlineMs ?? 2_000, dependencies.loadDeadlineMs ?? 15_000];

  const loadPatches = async (): Promise<SecondarySourceLoad> => {
    const patchesUrl = dependencies.patchesUrl;
    if (!patchesUrl) return { value: [], degraded: false, warning: null };
    const current = now();
    if (patchesCache && patchesCache.expiresAt > current) {
      return { value: patchesCache.value, degraded: false, warning: null };
    }
    if (patchesJob) return patchesJob;
    const jobGeneration = generation;
    const job = withDeadline(Promise.resolve().then(() => dependencies.fetchJson(patchesUrl)),
      loadDeadlineMs, 'constructed-cards:patches', dependencies.onDeadline)
      .then(payload => {
        if (!Array.isArray(payload?.patches)) {
          throw new ConstructedCardUpstreamError('Constructed card patches payload is invalid');
        }
        return payload.patches;
      })
      .then(value => {
        if (generation === jobGeneration) patchesCache = { value, expiresAt: now() + cacheTtlMs };
        return { value, degraded: false, warning: null } satisfies SecondarySourceLoad;
      })
      .catch(() => ({
        value: patchesCache?.value ?? [],
        degraded: true,
        warning: 'История изменений из таблицы патчей временно недоступна.',
      }))
      .finally(() => { if (patchesJob === job) patchesJob = null; });
    patchesJob = job;
    return job;
  };

  const loadDeckRows = async (): Promise<SecondarySourceLoad> => {
    if (!dependencies.constructedDecksUrl) return { value: [], degraded: false, warning: null };
    const current = now();
    if (decksCache && decksCache.expiresAt > current) {
      return { value: decksCache.value, degraded: false, warning: null };
    }
    if (decksJob) return decksJob;
    const jobGeneration = generation;
    const job = withDeadline((async () => {
      const rowsFromPayload = (payload: JsonRecord): JsonRecord[] => {
        if (Array.isArray(payload?.data)) return payload.data;
        if (Array.isArray(payload?.decks)) return payload.decks;
        throw new ConstructedCardUpstreamError('Constructed deck payload is invalid');
      };
      const totalFromPayload = (payload: JsonRecord): number => {
        const rawTotal = payload?.meta?.count ?? payload?.total;
        const total = Number(rawTotal);
        if (!Number.isSafeInteger(total) || total < 0 || total > 20_000) {
          throw new ConstructedCardUpstreamError('Constructed deck total is invalid');
        }
        return total;
      };
      const firstUrl = new URL(dependencies.constructedDecksUrl!);
      firstUrl.searchParams.set('limit', '200');
      firstUrl.searchParams.set('offset', '0');
      const firstPayload = await dependencies.fetchJson(firstUrl.toString());
      const total = totalFromPayload(firstPayload);
      const offsets = Array.from({ length: Math.max(0, Math.ceil(total / 200) - 1) }, (_, index) => (index + 1) * 200);
      const payloads = await mapWithConcurrency(offsets, catalogPageConcurrency, async offset => {
        const url = new URL(dependencies.constructedDecksUrl!);
        url.searchParams.set('limit', '200');
        url.searchParams.set('offset', String(offset));
        return dependencies.fetchJson(url.toString());
      });
      const identities = new Set<string>();
      const value = [firstPayload, ...payloads].flatMap((payload, pageIndex) => {
        const offset = pageIndex * 200;
        const pageTotal = totalFromPayload(payload);
        if (pageTotal !== total) throw new ConstructedCardUpstreamError('Constructed deck page totals are inconsistent');
        if (payload?.meta?.offset !== undefined && Number(payload.meta.offset) !== offset) {
          throw new ConstructedCardUpstreamError('Constructed deck page offset is inconsistent');
        }
        if (payload?.meta?.limit !== undefined && Number(payload.meta.limit) !== 200) {
          throw new ConstructedCardUpstreamError('Constructed deck page limit is inconsistent');
        }
        const rows = rowsFromPayload(payload);
        const expectedRows = Math.min(200, Math.max(0, total - offset));
        if (rows.length !== expectedRows) {
          throw new ConstructedCardUpstreamError(
            `Constructed deck page ${pageIndex + 1} has ${rows.length}/${expectedRows} rows`,
          );
        }
        for (const row of rows) {
          const rawId = String(row?.id ?? '').trim();
          const deckCode = String(row?.deck_code ?? '').trim();
          const identity = rawId ? `id:${rawId}` : deckCode ? `code:${deckCode}` : '';
          if (!identity || identities.has(identity)) {
            throw new ConstructedCardUpstreamError('Constructed deck pages contain an invalid or duplicate stable identity');
          }
          identities.add(identity);
        }
        return rows;
      });
      if (value.length !== total) throw new ConstructedCardUpstreamError('Constructed deck pages are incomplete');
      if (generation === jobGeneration) decksCache = { value, expiresAt: now() + cacheTtlMs };
      return { value, degraded: false, warning: null } satisfies SecondarySourceLoad;
    })(), loadDeadlineMs, 'constructed-cards:decks', dependencies.onDeadline).catch(() => ({
      value: decksCache?.value ?? [],
      degraded: true,
      warning: 'Колоды с этой картой временно недоступны.',
    })).finally(() => { if (decksJob === job) decksJob = null; });
    decksJob = job;
    return job;
  };

  const loadCatalog = async (format: ConstructedCardFormat): Promise<CatalogLoad> => {
    const current = now();
    const cached = catalogCache.get(format);
    if (cached && cached.expiresAt > current) return cached.value;
    const active = catalogJobs.get(format);
    if (active) return active;
    const jobGeneration = generation;
    const job = (async () => {
      let value: CatalogLoad;
      let ttlMs = cacheTtlMs;
      try {
        const candidate = await withDeadline((async () => {
        const firstPage = await fetchConstructedCatalogPage(dependencies, format, 1);
        const totalPages = Number(firstPage?.pagination?.total_pages);
        if (!Number.isSafeInteger(totalPages) || totalPages < 1 || totalPages > 100) {
          throw new ConstructedCardCatalogCandidateError('Constructed catalog page count is invalid');
        }
        const remainingPages = await mapWithConcurrency(
          Array.from({ length: totalPages - 1 }, (_, index) => index + 2),
          catalogPageConcurrency,
          page => fetchConstructedCatalogPage(dependencies, format, page),
        );
        return completeConstructedCatalogCandidate([firstPage, ...remainingPages], format);
        })(), loadDeadlineMs, `constructed-cards:catalog:${format}`, dependencies.onDeadline);
        const document = catalogStore.publish(format, candidate.cards, {
          expectedTotal: candidate.expectedTotal,
          sourceUpdatedAt: candidate.sourceUpdatedAt,
          controlledExpansion: dependencies.controlledCatalogExpansionByFormat?.[format] === true,
        });
        const inspection = catalogStore.inspectSummary(format);
        const persistenceDegraded = Boolean(inspection.repairWarning);
        value = {
          document, cacheSource: persistenceDegraded ? 'LKG' : 'fresh', dataStatus: persistenceDegraded ? 'stale' : 'fresh',
          warning: persistenceDegraded
            ? 'Каталог карт сохранён без резервной копии. Показывается проверенная основная версия.'
            : null,
        };
      } catch (error) {
        (dependencies.onCatalogError ?? logCatalogError)(format, error);
        // A copy the readers already hold (from `readServingCopy`) spares a ~3 s verified re-read.
        const lastKnownGood = heldStoredCatalog(format) as ReturnType<typeof catalogStore.readServingCopy> ?? catalogStore.readUsable(format);
        if (!lastKnownGood) {
          throw new ConstructedCardCatalogUnavailableError(undefined, { cause: error });
        }
        ttlMs = fallbackTtlMs;
        value = {
          document: lastKnownGood.document, cacheSource: 'LKG', dataStatus: 'stale', fallback: true,
          warning: lastKnownGood.repairWarning
            ? 'Резервная копия каталога повреждена или недоступна. Показывается последняя проверенная версия.'
            : null,
        };
      }
      if (generation === jobGeneration) {
        catalogCache.set(format, { value, expiresAt: now() + ttlMs });
      }
      return value;
    })().finally(() => {
      if (catalogJobs.get(format) === job) catalogJobs.delete(format);
    });
    catalogJobs.set(format, job);
    return job;
  };

  const { loadCards, loadPublicCards, peekCards, peekPublicCards, heldStoredCatalog } = createConstructedCardCatalogReaders({
    catalog: loadCatalog, lastKnown: format => catalogStore.readServingCopy(format),
    responseDeadlineMs, loadDeadlineMs: Math.ceil(loadDeadlineMs * 1.5), onDeadline: dependencies.onDeadline,
    patch: () => loadPatches().then(result => currentConstructedPatchVersion(result.value)),
    statistics: (format, period, rank) => dependencies.fetchJson(
      `${dependencies.statsBaseUrl.replace(/\/$/, '')}/${statsDatasetFor(dependencies, format, period, rank)}`,
    ),
    period: periodDescriptor, rank: rankDescriptor,
    record: (...args) => historyStore.recordSnapshot(...args), onHistoryError: dependencies.onHistoryError,
    cache, jobs, generation: () => generation, now, ttlMs: cacheTtlMs, origin: dependencies.catalogBaseUrl,
  });

  const composeDetailResult = (
    detail: JsonRecord,
    catalogCollection: ConstructedCardCollection,
    statsCollection: ConstructedCardCollection,
    options: { partial: boolean; fallback: boolean; warning: string | null },
  ): ConstructedCardDetailResult => {
    const detailId = String(detail?.card_id ?? '').trim().toUpperCase();
    const current = statsCollection.cards.find(card => String(card?.card_id ?? '').trim().toUpperCase() === detailId);
    const decks = Array.isArray(detail?.decks) ? detail.decks.map((deck: JsonRecord) => options.fallback
      ? { ...deck, winrate: null, score: null }
      : deck) : [];
    const warning = [options.warning, catalogCollection.warning, statsCollection.warning]
      .flatMap(value => String(value ?? '').trim() ? [String(value).trim()] : [])
      .filter((value, index, values) => values.indexOf(value) === index)
      .join(' ') || null;
    return {
      card: {
        ...detail,
        stats: current?.stats ?? null,
        statsUpdatedAt: current?.stats ? statsCollection.updatedAt : null,
        statsSourceUrl: current?.stats ? statsCollection.sourceUrl : null,
        decks,
      },
      cacheSource: options.fallback
        || catalogCollection.cacheSource === 'LKG'
        || statsCollection.cacheSource === 'LKG'
        ? 'LKG'
        : 'fresh',
      dataStatus: options.fallback
        || catalogCollection.dataStatus === 'stale'
        || statsCollection.dataStatus === 'stale'
        ? 'stale'
        : 'fresh',
      partial: options.partial,
      warning,
      datasetVersion: catalogCollection.datasetVersion,
      period: statsCollection.period,
      rank: statsCollection.rank,
    };
  };

  const enrichDetail = async (
    format: ConstructedCardFormat,
    detail: JsonRecord,
    collection: ConstructedCardCollection,
  ): Promise<{ value: JsonRecord; partial: boolean; warning: string | null }> => {
    const [patches, deckRows, archetypeTranslations, archetypeSlugs] = await Promise.all([
      loadPatches(),
      loadDeckRows(),
      dependencies.getArchetypeTranslations?.().catch(() => archetypeFallbackTranslations())
        ?? Promise.resolve(archetypeFallbackTranslations()),
      // A slow archetype catalog only costs the links, never the card page.
      dependencies.getArchetypeSlugs
        ? withDeadline(dependencies.getArchetypeSlugs(format), 1_500, `constructed-cards:archetype-slugs:${format}`, dependencies.onDeadline)
          .catch(() => new Map<string, string>())
        : Promise.resolve(new Map<string, string>()),
    ]);
    const catalogIds = new Set(collection.cards.map(card => String(card?.card_id ?? '').trim().toUpperCase()).filter(Boolean));
    const rawRelatedCards = (Array.isArray(detail?.wiki?.related_cards) ? detail.wiki.related_cards : [])
      .flatMap((item: JsonRecord) => Array.isArray(item?.cards) ? item.cards : [item]);
    const missingRelatedIds: string[] = [...new Set<string>(rawRelatedCards
      .map((item: JsonRecord) => String(item?.card_id ?? item?.id ?? '').trim())
      .filter((relatedId: string) => relatedId && !catalogIds.has(relatedId.toUpperCase())))]
      .slice(0, 64);
    const relatedDetails = (await mapWithConcurrency(missingRelatedIds, catalogPageConcurrency, async relatedId => {
      try {
        const relatedPayload = await dependencies.fetchJson(
          `${dependencies.catalogBaseUrl.replace(/\/$/, '')}/constructed-cards/${encodeURIComponent(relatedId)}`,
        );
        return relatedPayload?.data && typeof relatedPayload.data === 'object' ? relatedPayload.data : null;
      } catch {
        return null;
      }
    })).filter((card): card is JsonRecord => Boolean(card));
    const relatedCatalog = [...collection.cards, ...relatedDetails];
    const enriched = enrichConstructedCardPatches(
      enrichConstructedRelatedCards(enrichConstructedCardPools(detail, collection.cards), relatedCatalog),
      patches.value,
    );
    const warnings = [patches.warning, deckRows.warning]
      .filter((value): value is string => Boolean(value))
      .filter((value, index, values) => values.indexOf(value) === index);
    const decks = constructedDecksContainingCard(deckRows.value, detail, format);
    const deckLabels = distinctArchetypeLabels(decks.map(deck => deck.archetype || deck.title),
      name => archetypeLabel(name, archetypeTranslations));
    return {
      value: {
        ...enriched,
        decks: decks.map(deck => ({
          ...deck,
          archetypeLabel: deckLabels.get(deck.archetype || deck.title),
          archetypeSlug: archetypeSlugs.get((deck.archetype ?? '').toLowerCase()) ?? null,
        })),
      },
      partial: patches.degraded || deckRows.degraded,
      warning: warnings.join(' ') || null,
    };
  };

  const pruneNegativeDetailCache = (current: number) => {
    for (const [cachedKey, expiresAt] of negativeDetailCache) {
      if (expiresAt <= current) negativeDetailCache.delete(cachedKey);
    }
  };

  const rememberMissingDetail = (key: string) => {
    const current = now();
    pruneNegativeDetailCache(current);
    negativeDetailCache.delete(key);
    while (negativeDetailCache.size >= negativeDetailCacheMaxEntries) {
      const oldest = negativeDetailCache.keys().next().value as string | undefined;
      if (!oldest) break;
      negativeDetailCache.delete(oldest);
    }
    negativeDetailCache.set(key, current + 60_000);
  };

  const composeKnownCardFallback = (...args: Parameters<typeof knownCardFallback> extends [unknown, ...infer R] ? R : never) =>
    knownCardFallback(composeDetailResult, ...args);

  const loadCardDetailShared = async (
    format: ConstructedCardFormat,
    cardId: string,
    period: ConstructedCardPeriod = '1d',
    statsFormat: ConstructedCardFormat = format,
    rank: ConstructedCardRank = 'legend',
  ): Promise<ConstructedCardDetailResult | null> => {
    const key = `${format}:${statsFormat}:${rank}:${period}:${cardId.toUpperCase()}`;
    const current = now();
    pruneNegativeDetailCache(current);
    if ((negativeDetailCache.get(key) ?? 0) > current) return null;
    const active = detailJobs.get(key);
    if (active) return active;
    const jobGeneration = generation;
    const job = withDeadline((async () => {
      const catalogCollection = await loadCards(format, period, rank);
      const statsCollection = statsFormat === format
        ? catalogCollection
        : await loadCards(statsFormat, period, rank);
      const normalizedCardId = cardId.toUpperCase();
      const knownCard = catalogCollection.cards.find(
        card => String(card?.card_id ?? '').trim().toUpperCase() === normalizedCardId,
      );
      const cached = detailCache.get(key);
      if (cached && cached.expiresAt > now()) {
        return composeDetailResult(
          cached.value,
          catalogCollection,
          statsCollection,
          { partial: false, fallback: false, warning: null },
        );
      }
      const url = `${dependencies.catalogBaseUrl.replace(/\/$/, '')}/constructed-cards/${encodeURIComponent(cardId)}?include=wiki`;
      try {
        const payload = await withDeadline(dependencies.fetchJson(url), loadDeadlineMs, `constructed-cards:detail-source:${key}`, dependencies.onDeadline);
        const detail = payload?.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
          ? payload.data as JsonRecord
          : null;
        const returnedId = String(detail?.card_id ?? '').trim().toUpperCase();
        if (!detail || returnedId !== normalizedCardId) {
          throw new ConstructedCardUpstreamError('Constructed card detail payload is invalid');
        }
        const enriched = await enrichDetail(format, detail, catalogCollection);
        if (enriched.partial) {
          return composeDetailResult(cached?.value ?? enriched.value, catalogCollection, statsCollection, {
            partial: true,
            fallback: true,
            warning: enriched.warning,
          });
        }
        if (generation === jobGeneration) {
          detailCache.set(key, { value: enriched.value, expiresAt: now() + detailCacheTtlMs });
        }
        return composeDetailResult(
          enriched.value,
          catalogCollection,
          statsCollection,
          { partial: false, fallback: false, warning: null },
        );
      } catch (error) {
        if (!knownCard) {
          if (error instanceof ConstructedCardUpstreamError && error.status === 404 && generation === jobGeneration) {
            rememberMissingDetail(key);
            return null;
          }
          throw new ConstructedCardDetailUnavailableError(undefined, { cause: error });
        }
        return composeKnownCardFallback(cached?.value, knownCard, catalogCollection, statsCollection);
      }
    })(), loadDeadlineMs, `constructed-cards:detail:${key}`, dependencies.onDeadline)
      .finally(() => { if (detailJobs.get(key) === job) detailJobs.delete(key); });
    detailJobs.set(key, job);
    return job;
  };

  /** Waits for the shared detail load no longer than the response deadline, then answers from the last good catalog. */
  const detailSlow = createSlowMemo(now); // details whose shared load missed the response deadline
  const loadCardDetail: ConstructedCardDataService['loadCardDetail'] = (
    format, cardId, period = '1d', statsFormat = format, rank = 'legend',
  ) => {
    const key = `${format}:${statsFormat}:${rank}:${period}:${cardId.toUpperCase()}`;
    const lastGood = (): ConstructedCardDetailResult | null => {
      const catalogCollection = peekCards(format, period, rank);
      const statsCollection = statsFormat === format ? catalogCollection : peekCards(statsFormat, period, rank);
      const knownCard = catalogCollection?.cards.find(
        card => String(card?.card_id ?? '').trim().toUpperCase() === cardId.toUpperCase(),
      );
      if (!catalogCollection || !statsCollection || !knownCard) return null;
      return composeKnownCardFallback(detailCache.get(key)?.value, knownCard, catalogCollection, statsCollection);
    };
    if (!detailJobs.has(key)) detailSlow.clear(key);
    else if (detailSlow.isSlow(key)) {
      const last = lastGood();
      if (last) return Promise.resolve(last);
    }
    return answerWithin(
      loadCardDetailShared(format, cardId, period, statsFormat, rank), responseDeadlineMs,
      `constructed-cards:detail-response:${key}`, dependencies.onDeadline,
      () => { detailSlow.mark(key); return lastGood(); },
      cause => new ConstructedCardDetailUnavailableError(undefined, { cause }),
    );
  };

  const loadCardHistory = async (
    format: ConstructedCardFormat,
    cardId: string,
    period: ConstructedCardPeriod = '1d',
    rank: ConstructedCardRank = 'legend',
    days = 90,
  ): Promise<ConstructedCardHistoryPoint[]> => historyStore.read(format, period, rank, cardId, days);
  const loadCardHistoryContext = createCardHistoryContextReader({ store: historyStore, loadCards, now });

  const getCatalogHealth = (format: ConstructedCardFormat): ConstructedCardCatalogHealth => {
    const cached = catalogCache.get(format)?.value;
    const inspection = catalogStore.inspectSummary(format);
    const document = cached?.document ?? inspection.document;
    const unavailable = !document || inspection.state === 'expired';
    const degraded = !unavailable && (
      !cached
      || cached.dataStatus === 'stale'
      || inspection.state !== 'fresh'
      || Boolean(inspection.repairWarning)
    );
    return {
      format,
      state: unavailable ? inspection.state : degraded ? 'stale' : 'fresh',
      dataStatus: unavailable ? 'unavailable' : degraded ? 'stale' : 'fresh',
      cacheSource: unavailable ? null : degraded ? 'LKG' : 'fresh',
      verifiedAt: document?.verifiedAt ?? null,
      publishedAt: document?.publishedAt ?? null,
      records: document?.count ?? 0,
      datasetVersion: document?.datasetVersion ?? null,
      warning: cached?.warning ?? inspection.repairWarning,
    };
  };

  const invalidate = () => {
    generation += 1;
    catalogCache.clear();
    catalogJobs.clear();
    cache.clear();
    jobs.clear();
    detailCache.clear();
    negativeDetailCache.clear();
    detailJobs.clear();
    patchesCache = null;
    patchesJob = null;
    decksCache = null;
    decksJob = null;
  };

  return { loadCards, loadPublicCards, peekPublicCards, loadCardDetail, loadCardHistory, loadCardHistoryContext, getCatalogHealth, invalidate };
}

export function createConstructedCardRouter(dependencies: ConstructedCardRouterDependencies): Router {
  const router = Router();
  const protectAdminCards: RequestHandler = (_request, response, next) => {
    dependencies.setPrivateNoStore(response);
    next();
  };
  router.use('/constructed-cards', protectAdminCards);
  router.use('/admin/constructed-cards', dependencies.adminGuard, protectAdminCards);

  const setDataHeaders = (response: Response, value: {
    cacheSource: 'fresh' | 'LKG';
    datasetVersion: string;
    dataStatus: 'fresh' | 'stale';
  }) => {
    response.set('X-Data-Cache', value.cacheSource);
    response.set('X-Dataset-Version', value.datasetVersion);
    if (value.dataStatus === 'stale') response.set('Warning', '110 - "Response is Stale"');
  };

  const unavailable = (response: Response, error: unknown, scope: 'list' | 'detail' | 'history') => {
    dependencies.onError?.(scope, error);
    response.set('Retry-After', '60');
    return response.status(503).json({
      error: scope === 'list'
        ? 'Библиотека карт временно недоступна. Повторите попытку через минуту.'
        : scope === 'history'
          ? 'История статистики временно недоступна. Повторите попытку через минуту.'
          : 'Данные карты временно недоступны. Повторите попытку через минуту.',
      retryAfter: 60,
      dataStatus: 'unavailable',
    });
  };

  const listHandler: RequestHandler = async (request, response) => {
    const format = readFormat(request.query.format);
    const period = readPeriod(request.query.period);
    const rank = readRank(request.query.rank);
    if (!format) return response.status(400).json({ error: 'Неизвестный формат карт' });
    if (!period) return response.status(400).json({ error: 'Неизвестный период статистики' });
    if (!rank) return response.status(400).json({ error: 'Неизвестный ранг статистики' });
    const page = readPositiveInteger(request.query.page, 1);
    const perPage = readPositiveInteger(request.query.perPage, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
    try {
      const statsAccess = Boolean(await dependencies.canAccessStats?.(request));
      const collection = await constructedCatalogReaderForAccess(dependencies, statsAccess)(format, period, rank);
      const requestedSort = String(request.query.sort ?? '');
      const safeQuery = !statsAccess && STATISTIC_SORTS.has(requestedSort)
        ? { ...request.query, sort: 'set', direction: 'asc' }
        : request.query;
      const cards = queryConstructedCards(collection.cards, safeQuery as Record<string, unknown>);
      const totalPages = Math.max(1, Math.ceil(cards.length / perPage));
      const safePage = Math.min(page, totalPages);
      const offset = (safePage - 1) * perPage;
      const responsePeriod = collection.period ?? periodDescriptor(period);
      const responseRank = collection.rank ?? rankDescriptor(rank);
      setDataHeaders(response, collection);
      return response.json({
        format,
        rank: responseRank.id,
        rankLabel: responseRank.label,
        rankRange: responseRank.rankRange,
        timeRange: responsePeriod.id,
        period: responsePeriod,
        updatedAt: collection.updatedAt,
        sourceUrl: collection.sourceUrl,
        statsAccess,
        dataStatus: collection.dataStatus,
        partial: false,
        datasetVersion: collection.datasetVersion,
        cards: cards.slice(offset, offset + perPage).map(card => statsAccess ? card : redactConstructedCardStatistics(card)),
        facets: constructedCardFacets(collection.cards),
        facetCounts: constructedCardFacetCounts(collection.cards),
        mechanicTranslations: dependencies.getMechanicTranslations?.() ?? {},
        mechanicOverrides: dependencies.getMechanicTranslationOverrides?.(),
        coverage: constructedCardCoverage(collection.cards),
        warning: collection.warning ?? null,
        pagination: { page: safePage, perPage, total: cards.length, totalPages },
      });
    } catch (error) {
      return unavailable(response, error, 'list');
    }
  };
  router.get('/constructed-cards', listHandler);
  router.get('/admin/constructed-cards', listHandler);

  const detailHandler: RequestHandler = async (request, response) => {
    const format = readFormat(request.query.format);
    const statsFormat = readFormat(request.query.statsFormat ?? request.query.format);
    const period = readPeriod(request.query.period);
    const rank = readRank(request.query.rank);
    const cardId = String(request.params.cardId ?? '').trim();
    if (!format) return response.status(400).json({ error: 'Неизвестный формат карт' });
    if (!statsFormat) return response.status(400).json({ error: 'Неизвестный формат статистики' });
    if (!period) return response.status(400).json({ error: 'Неизвестный период статистики' });
    if (!rank) return response.status(400).json({ error: 'Неизвестный ранг статистики' });
    if (!/^(?:[A-Za-z0-9_]{2,80}|blizzard:[1-9][0-9]{0,18})$/.test(cardId)) return response.status(400).json({ error: 'Некорректный ID карты' });
    try {
      const statsAccess = Boolean(await dependencies.canAccessStats?.(request));
      const result = await dependencies.loadCardDetail(format, cardId, period, statsFormat, rank);
      if (!result) return response.status(404).json({ error: 'Карта не найдена', dataStatus: 'not-found' });
      const responsePeriod = result.period ?? periodDescriptor(period);
      const responseRank = result.rank ?? rankDescriptor(rank);
      setDataHeaders(response, result);
      return response.json({
        format,
        statsFormat,
        rank: responseRank.id,
        rankLabel: responseRank.label,
        rankRange: responseRank.rankRange,
        period: responsePeriod,
        statsAccess,
        dataStatus: result.dataStatus,
        partial: result.partial,
        warning: result.warning,
        datasetVersion: result.datasetVersion,
        mechanicTranslations: dependencies.getMechanicTranslations?.() ?? {},
        mechanicOverrides: dependencies.getMechanicTranslationOverrides?.(),
        card: statsAccess ? result.card : guestConstructedCard(result.card, period, rank),
      });
    } catch (error) {
      return unavailable(response, error, 'detail');
    }
  };
  router.get('/constructed-cards/:cardId', detailHandler);
  router.get('/admin/constructed-cards/:cardId', detailHandler);

  const historyHandler: RequestHandler = async (request, response) => {
    const format = readFormat(request.query.format);
    const period = readPeriod(request.query.period);
    const rank = readRank(request.query.rank);
    const cardId = String(request.params.cardId ?? '').trim();
    const days = readHistoryDays(request.query.days);
    if (!format) return response.status(400).json({ error: 'Неизвестный формат карт' });
    if (!period) return response.status(400).json({ error: 'Неизвестный период статистики' });
    if (!rank) return response.status(400).json({ error: 'Неизвестный ранг статистики' });
    if (!/^(?:[A-Za-z0-9_]{2,80}|blizzard:[1-9][0-9]{0,18})$/.test(cardId)) return response.status(400).json({ error: 'Некорректный ID карты' });
    try {
      const statsAccess = Boolean(await dependencies.canAccessStats?.(request));
      const responsePeriod = periodDescriptor(period);
      const responseRank = rankDescriptor(rank);
      if (!statsAccess) {
        return response.json({
          format, rank: responseRank.id, rankLabel: responseRank.label, rankRange: responseRank.rankRange,
          period: responsePeriod, statsAccess: false, days, trackedSince: null, references: [], points: [],
        });
      }
      const collection = await dependencies.loadCards(format, period, rank);
      const points = await dependencies.loadCardHistory(format, cardId, period, rank, days);
      const context = await dependencies.loadCardHistoryContext?.(format, cardId, period, rank, days, points);
      const collectionRank = collection.rank ?? responseRank;
      setDataHeaders(response, collection);
      return response.json({
        format, rank: collectionRank.id, rankLabel: collectionRank.label, rankRange: collectionRank.rankRange,
        period: collection.period ?? responsePeriod, statsAccess: true, days, updatedAt: collection.updatedAt,
        trackedSince: context?.trackedSince ?? points[0]?.recordedAt ?? null, references: context?.references ?? [], points,
      });
    } catch (error) {
      return unavailable(response, error, 'history');
    }
  };
  router.get('/constructed-cards/:cardId/history', historyHandler);
  router.get('/admin/constructed-cards/:cardId/history', historyHandler);

  const previewHandler: RequestHandler = async (request, response) => {
    const format = readFormat(request.query.format ?? request.body?.format);
    const statsFormat = readFormat(
      request.query.statsFormat ?? request.body?.statsFormat ?? request.query.format ?? request.body?.format,
    );
    const period = readPeriod(request.query.period ?? request.body?.period);
    const rank = readRank(request.query.rank ?? request.body?.rank);
    const cardId = String(request.params.cardId ?? '').trim();
    const deckId = String(request.params.deckId ?? '').trim();
    if (!format) return response.status(400).json({ error: 'Неизвестный формат карт' });
    if (!statsFormat) return response.status(400).json({ error: 'Неизвестный формат статистики' });
    if (!period) return response.status(400).json({ error: 'Неизвестный период статистики' });
    if (!rank) return response.status(400).json({ error: 'Неизвестный ранг статистики' });
    if (!/^(?:[A-Za-z0-9_]{2,80}|blizzard:[1-9][0-9]{0,18})$/.test(cardId) || !/^[a-zA-Z0-9_-]{1,80}$/.test(deckId)) {
      return response.status(400).json({ error: 'Некорректный ID карты или колоды' });
    }
    if (!dependencies.createDeckPreview) return response.status(503).json({ error: 'DeckView временно недоступен' });
    try {
      // Resolve the deck again on the server so this endpoint cannot be
      // used to render an arbitrary deck code supplied by the browser.
      const result = await dependencies.loadCardDetail(format, cardId, period, statsFormat, rank);
      const deck = (Array.isArray(result?.card?.decks) ? result.card.decks : []).find((item: ConstructedCardDeck) => item.id === deckId);
      if (!deck) return response.status(404).json({ error: 'Колода с этой картой не найдена' });
      return response.json({ preview: await dependencies.createDeckPreview(deck) });
    } catch (error) {
      dependencies.onError?.('deck-preview', error);
      return response.status(502).json({ error: 'Не удалось создать изображение колоды' });
    }
  };
  router.post('/constructed-cards/:cardId/decks/:deckId/preview', previewHandler);
  router.post('/admin/constructed-cards/:cardId/decks/:deckId/preview', previewHandler);

  return router;
}
