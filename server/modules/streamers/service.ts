import { createMetaSliceCache } from '../constructedArchetypes/public.js';
import { createLadderLookup, ladderMode } from './ladder.js';
import {
  metaCount, parseLiveStream, parseProfile, parseRows, parseSummary, parseDeck, record, type ArchetypeNamer,
} from './parsing.js';
import type { StreamerDeck, StreamerFilters, StreamerLive, StreamerPage, StreamerSummary, StreamersFilters, StreamersPage, StreamerWeek } from './types.js';
import { streamerWeek } from './week.js';

export const STREAMERS_PAGE_SIZE = 24;
export const STREAMER_DECKS_PAGE_SIZE = 30;
/** Стримеры, игравшие за этот срок; остальные — только на своих страницах. */
const ACTIVE_DAYS = 30;
const LIVE_LIMIT = 60;
const LIVE_PATH = '/v1/hsguru/streaming-now';
const MAX_OFFSET = 5_000;
const WEEK_DAYS = 7;
const WEEK_DECKS = 200;
/** Поиски по нику живут в своём кеше и сбрасываются, когда их набирается столько. */
const MAX_SEARCH_SLICES = 200;
/** Сколько срез ждёт мест в таблицах лидеров; остальные дойдут к следующему срезу. */
const LADDER_BUDGET_MS = 700;

export class StreamerNotFoundError extends Error {}

export type StreamersServiceDependencies = {
  /** Корень hs-data-api. */
  baseUrl: string;
  fetchJson?: (url: string) => Promise<unknown>;
  /** Русские имена архетипов; без них остаются имена HSGuru. */
  loadNamer?: () => Promise<ArchetypeNamer>;
  ttlMs?: number;
  now?: () => number;
  onError?: (key: string, error: unknown) => void;
};

/** Анонимное чтение hs-data-api: `404` — нет такого стримера, прочие ошибки — исключение. */
export async function fetchStreamersJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; ManacostArena/1.0)' },
    signal: AbortSignal.timeout(12_000),
  });
  if (response.status === 404) {
    void response.body?.cancel().catch(() => undefined);
    throw new StreamerNotFoundError('streamer not found');
  }
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error(`streamers HTTP ${response.status}`);
  }
  return response.json();
}

function filterQuery(filters: StreamerFilters, query: URLSearchParams): URLSearchParams {
  if (filters.format) query.set('format', filters.format);
  if (filters.classKey) query.set('player_class', filters.classKey.toUpperCase());
  return query;
}

function withoutLiveDeck(deck: StreamerDeck): StreamerDeck {
  return deck.onStream ? { ...deck, onStream: false } : deck;
}

function sameBroadcast(previous: StreamerLive | null, current: StreamerLive | null): boolean {
  return previous?.startedAt != null && current?.startedAt != null
    && current.startedAt === previous.startedAt && current.streamUrl === previous.streamUrl;
}

function observedStreamer<T extends StreamerSummary>(streamer: T, live: StreamerLive | null): T {
  return {
    ...streamer, live,
    recentDecks: sameBroadcast(streamer.live, live) ? streamer.recentDecks : streamer.recentDecks.map(withoutLiveDeck),
  };
}

function createLiveReader(
  base: string,
  fetchJson: NonNullable<StreamersServiceDependencies['fetchJson']>,
  namer: () => Promise<ArchetypeNamer>,
  { ttlMs = 60_000, now = Date.now, onError }: StreamersServiceDependencies,
) {
  async function readLive() {
    try {
      const [name, payload] = await Promise.all([namer(), fetchJson(`${base}${LIVE_PATH}?limit=${LIVE_LIMIT}`)]);
      const { data, meta: rawMeta } = record(payload);
      const meta = record(rawMeta);
      if ((meta.stale !== undefined && meta.stale !== false) || meta.observed_at === null) return null;
      if (!Array.isArray(data)) throw new Error('streamers: live response without data');
      if (data.length === 0 && meta.stale !== false) return null;
      const streams = data.map(row => parseLiveStream(row, name)).filter(row => row !== null);
      if (data.length && !streams.length) return null;
      return {
        streams, bySlug: new Map(streams.map(stream => [stream.slug ?? stream.login, stream.live])),
        expiresAt: now() + ttlMs,
      };
    } catch (error) {
      onError?.(LIVE_PATH, error);
      return null;
    }
  }
  // Unlike catalog slices, a live observation cannot fall back to an expired value.
  const observation = createMetaSliceCache<Awaited<ReturnType<typeof readLive>>>({
    ttlMs, staleMs: 0, timeoutMs: 15_000, now, onRefreshError: onError,
  });
  return () => observation.load(LIVE_PATH, readLive).catch(() => null);
}

/**
 * Страницы «Стримеры» и «Стример» из hs-data-api. hs-data-api обновляет
 * эфиры каждые пять минут, поэтому срез живёт минуту; истёкший срез
 * отдаётся сразу, пока в фоне идёт одно обновление.
 */
export function createStreamersService(dependencies: StreamersServiceDependencies) {
  const base = dependencies.baseUrl.replace(/\/+$/, '');
  const fetchJson = dependencies.fetchJson ?? fetchStreamersJson;
  const namer = async (): Promise<ArchetypeNamer> => {
    try {
      return (await dependencies.loadNamer?.()) ?? (name => name);
    } catch {
      return name => name;
    }
  };
  const cache = <T>() => createMetaSliceCache<T>({
    ttlMs: dependencies.ttlMs ?? 60_000, staleMs: 10 * 60_000, retryMs: 30_000, timeoutMs: 15_000,
    now: dependencies.now, onRefreshError: dependencies.onError,
  });
  type CatalogSlice = Omit<StreamersPage, 'live' | 'liveStatus' | 'liveExpiresAt'>;
  const lists = cache<CatalogSlice>();
  const searches = cache<CatalogSlice>();
  const pages = cache<StreamerPage>();
  const ladders = createLadderLookup({ base, fetchJson, now: dependencies.now, onError: dependencies.onError });
  const loadLive = createLiveReader(base, fetchJson, namer, dependencies);
  const now = dependencies.now ?? Date.now;
  async function joinCurrentObservation<T>(catalog: Promise<T>) {
    const [page, observation] = await Promise.all([catalog, loadLive()]);
    // The catalog or ladder can be slower than the independent live cache.
    return [page, observation && observation.expiresAt > now() ? observation : null] as const;
  }

  async function readList(filters: StreamersFilters, offset: number): Promise<CatalogSlice> {
    const query = filterQuery(filters, new URLSearchParams({
      days: String(ACTIVE_DAYS), limit: String(STREAMERS_PAGE_SIZE), offset: String(offset), decks: '8', sort: filters.sort,
    }));
    if (filters.language) query.set('language', filters.language);
    if (filters.live) query.set('live', 'true');
    if (filters.query) query.set('q', filters.query);
    const [name, list] = await Promise.all([namer(), fetchJson(`${base}/v1/hsguru/streamers?${query}`)]);
    const streamers = parseRows(list, row => parseSummary(row, name));
    const places = await ladders.current(streamers.map(streamer => streamer.name), ladderMode(filters.format), LADDER_BUDGET_MS);
    return {
      streamers: streamers.map(streamer => ({ ...streamer, ladder: places.get(streamer.name.toLowerCase()) ?? null })),
      total: metaCount(list), offset, filters,
    };
  }

  /** Неделя не обязательна странице: без неё стример всё равно открывается. */
  async function readWeek(path: string): Promise<unknown> {
    try {
      return await fetchJson(`${path}/decks?days=${WEEK_DAYS}&limit=${WEEK_DECKS}`);
    } catch (error) {
      dependencies.onError?.(`${path}|week`, error);
      return null;
    }
  }

  async function readStreamer(slug: string, filters: StreamerFilters, offset: number): Promise<StreamerPage> {
    const query = filterQuery(filters, new URLSearchParams({ limit: String(STREAMER_DECKS_PAGE_SIZE), offset: String(offset) }));
    const path = `${base}/v1/hsguru/streamers/${encodeURIComponent(slug)}`;
    const [name, profile, decks, week] = await Promise.all([
      namer(), fetchJson(path), fetchJson(`${path}/decks?${query}`), offset === 0 ? readWeek(path) : null,
    ]);
    const streamer = parseProfile((profile as { data?: unknown } | null)?.data, name);
    if (!streamer) throw new Error('streamers: invalid streamer response');
    const ladder = await ladders.profile(streamer.name, ladderMode(filters.format), LADDER_BUDGET_MS);
    return {
      streamer: { ...streamer, ladder },
      week: week ? weekOf(week, name) : null,
      decks: parseRows(decks, row => parseDeck(row, name)), total: metaCount(decks), offset, filters,
    };
  }

  function weekOf(payload: unknown, name: ArchetypeNamer): StreamerWeek | null {
    try {
      return streamerWeek(parseRows(payload, row => parseDeck(row, name)));
    } catch {
      return null;
    }
  }

  return {
    async loadList(filters: StreamersFilters, offset = 0): Promise<StreamersPage> {
      const at = Math.min(Math.max(0, offset), MAX_OFFSET);
      const key = [filters.format ?? '*', filters.classKey ?? '*', filters.language ?? '*', filters.live ? 'live' : '*', filters.sort, at].join('|');
      // Поиск — свободный текст: его срезы не копятся без предела.
      if (filters.query && searches.stats().entries >= MAX_SEARCH_SLICES) searches.clear();
      const catalog = filters.query ? searches.load(`${key}|${filters.query.toLowerCase()}`, () => readList(filters, at))
        : lists.load(key, () => readList(filters, at));
      const [page, observation] = await joinCurrentObservation(catalog);
      const streamers = page.streamers.map(row => observedStreamer(row, observation?.bySlug.get(row.slug) ?? null));
      const verifiedEmpty = observation?.streams.length === 0;
      const liveFilterUnverified = filters.live && !verifiedEmpty && streamers.some(row => row.live === null);
      return {
        ...page,
        live: at === 0 ? observation?.streams ?? [] : [],
        liveStatus: observation && !liveFilterUnverified ? 'fresh' : 'unavailable',
        liveExpiresAt: observation?.expiresAt ?? null,
        streamers: filters.live && verifiedEmpty ? [] : streamers,
        total: filters.live && verifiedEmpty ? 0 : page.total,
      };
    },
    async loadStreamer(slug: string, filters: StreamerFilters, offset = 0): Promise<StreamerPage> {
      const at = Math.min(Math.max(0, offset), MAX_OFFSET);
      const [page, observation] = await joinCurrentObservation(
        pages.load(`${slug}|${filters.format ?? '*'}|${filters.classKey ?? '*'}|${at}`, () => readStreamer(slug, filters, at)),
      );
      const live = observation?.bySlug.get(page.streamer.slug) ?? null;
      return {
        ...page, liveExpiresAt: observation?.expiresAt ?? null,
        streamer: observedStreamer(page.streamer, live),
        decks: sameBroadcast(page.streamer.live, live) ? page.decks : page.decks.map(withoutLiveDeck),
      };
    },
  };
}
