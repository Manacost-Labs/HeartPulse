import { archetypeTranslationKey } from './modules/constructedArchetypes/public.js';

export type KolodaArchetypeItem = {
  id: number;
  blizzcoreId: number | null;
  nameEn: string;
  nameRu: string;
  source: 'blizzcore' | 'manual';
  createdAt: string;
  updatedAt: string;
  syncedAt: string | null;
  updatedBy: string | null;
};

export type KolodaArchetypeDictionary = {
  revision: number;
  updatedAt: string | null;
  etag: string | null;
  items: KolodaArchetypeItem[];
  layeredMap: Record<string, string>;
  duplicates: Array<{ nameRu: string; namesEn: string[] }>;
  stats: {
    total: number;
    manual: number;
    blizzcore: number;
    lastSyncedAt: string | null;
  };
};

export type KolodaArchetypeApiConfig = {
  origin: string;
  adminKey: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

export class KolodaArchetypeApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = 'UPSTREAM_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function mapKolodaItem(raw: Record<string, unknown>): KolodaArchetypeItem {
  const rawBlizzcore = raw.blizzcore_id ?? raw.blizzcoreId;
  const parsedBlizzcore = rawBlizzcore === null || rawBlizzcore === undefined || rawBlizzcore === ''
    ? null
    : Number(rawBlizzcore);
  return {
    id: Number(raw.id),
    blizzcoreId: parsedBlizzcore !== null && Number.isSafeInteger(parsedBlizzcore) && parsedBlizzcore > 0 ? parsedBlizzcore : null,
    nameEn: String(raw.name_en ?? raw.nameEn ?? ''),
    nameRu: String(raw.name_ru ?? raw.nameRu ?? ''),
    source: raw.source === 'manual' ? 'manual' : 'blizzcore',
    createdAt: String(raw.created_at ?? raw.createdAt ?? ''),
    updatedAt: String(raw.updated_at ?? raw.updatedAt ?? ''),
    syncedAt: raw.synced_at ? String(raw.synced_at) : (raw.syncedAt ? String(raw.syncedAt) : null),
    updatedBy: raw.updated_by ? String(raw.updated_by) : (raw.updatedBy ? String(raw.updatedBy) : null),
  };
}

function extractApiError(payload: unknown, fallback: string): { message: string; code: string } {
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (typeof obj.detail === 'string') return { message: obj.detail, code: 'UPSTREAM_ERROR' };
    if (obj.detail && typeof obj.detail === 'object' && !Array.isArray(obj.detail)) {
      const detail = obj.detail as Record<string, unknown>;
      if (typeof detail.message === 'string') {
        return { message: detail.message, code: String(detail.code || 'UPSTREAM_ERROR') };
      }
    }
    if (obj.error && typeof obj.error === 'object' && !Array.isArray(obj.error)) {
      const err = obj.error as Record<string, unknown>;
      if (typeof err.message === 'string') {
        return { message: err.message, code: String(err.code || 'UPSTREAM_ERROR') };
      }
    }
    if (typeof obj.error === 'string') return { message: obj.error, code: 'UPSTREAM_ERROR' };
  }
  return { message: fallback, code: 'UPSTREAM_ERROR' };
}

function adminHeaders(config: KolodaArchetypeApiConfig, actor?: { id: string; name?: string }): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'Mozilla/5.0 (compatible; ManacostArena/1.0)',
  };
  if (config.adminKey) {
    headers.Authorization = `Bearer ${config.adminKey}`;
  }
  if (actor?.id) headers['X-Actor-Id'] = encodeURIComponent(actor.id);
  if (actor?.name) headers['X-Actor-Name'] = encodeURIComponent(actor.name);
  return headers;
}

export async function fetchKolodaArchetypeDictionary(options: {
  origin: string;
  etag?: string | null;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ notModified: true; etag: string | null } | { notModified: false; dictionary: KolodaArchetypeDictionary }> {
  const fetchFn = options.fetchImpl ?? fetch;
  const base = options.origin.replace(/\/+$/, '');
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'Mozilla/5.0 (compatible; ManacostArena/1.0)',
  };
  if (options.etag) headers['If-None-Match'] = options.etag;

  const response = await fetchFn(`${base}/translate/archetype/dictionary`, {
    headers,
    signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
  });
  const etag = response.headers.get('etag') || options.etag || null;
  if (response.status === 304) {
    return { notModified: true, etag };
  }
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !payload || !Array.isArray(payload.items)) {
    const err = extractApiError(payload, `Koloda translate dictionary HTTP ${response.status}`);
    throw new KolodaArchetypeApiError(err.message, response.status, err.code);
  }
  const items = (payload.items as Array<Record<string, unknown>>).map(mapKolodaItem);
  const rawMap = payload.layered_map && typeof payload.layered_map === 'object' && !Array.isArray(payload.layered_map)
    ? payload.layered_map as Record<string, unknown>
    : {};
  const layeredMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawMap)) {
    const key = archetypeTranslationKey(k);
    const val = String(v ?? '').trim();
    if (key && val) layeredMap[key] = val;
  }
  const rawStats = (payload.stats && typeof payload.stats === 'object'
    ? payload.stats
    : {}) as Record<string, unknown>;
  const rawDuplicates = Array.isArray(payload.duplicates)
    ? payload.duplicates as Array<Record<string, unknown>>
    : [];

  return {
    notModified: false,
    dictionary: {
      revision: Number(payload.revision ?? 0),
      updatedAt: payload.updated_at ? String(payload.updated_at) : null,
      etag,
      items,
      layeredMap,
      duplicates: rawDuplicates.map(d => ({
        nameRu: String(d.name_ru ?? d.nameRu ?? ''),
        namesEn: Array.isArray(d.names_en)
          ? d.names_en.map(String)
          : Array.isArray(d.namesEn)
            ? d.namesEn.map(String)
            : [],
      })),
      stats: {
        total: Number(rawStats.total ?? items.length),
        manual: Number(rawStats.manual ?? items.filter(i => i.source === 'manual').length),
        blizzcore: Number(rawStats.blizzcore ?? items.filter(i => i.source === 'blizzcore').length),
        lastSyncedAt: rawStats.last_synced_at
          ? String(rawStats.last_synced_at)
          : (rawStats.lastSyncedAt ? String(rawStats.lastSyncedAt) : null),
      },
    },
  };
}

export async function fetchKolodaCoverage(config: KolodaArchetypeApiConfig): Promise<unknown> {
  const fetchFn = config.fetchImpl ?? fetch;
  const base = config.origin.replace(/\/+$/, '');
  const response = await fetchFn(`${base}/translate/archetype/coverage`, {
    headers: adminHeaders(config),
    signal: AbortSignal.timeout(config.timeoutMs ?? 15_000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    const err = extractApiError(payload, `Koloda translate coverage HTTP ${response.status}`);
    throw new KolodaArchetypeApiError(err.message, response.status, err.code);
  }
  return payload;
}

export async function createKolodaTranslation(
  config: KolodaArchetypeApiConfig,
  input: { nameEn: string; nameRu: string },
  actor?: { id: string; name?: string },
): Promise<KolodaArchetypeItem> {
  const fetchFn = config.fetchImpl ?? fetch;
  const base = config.origin.replace(/\/+$/, '');
  const response = await fetchFn(`${base}/translate/archetype/items`, {
    method: 'POST',
    headers: { ...adminHeaders(config, actor), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name_en: input.nameEn, name_ru: input.nameRu }),
    signal: AbortSignal.timeout(config.timeoutMs ?? 15_000),
  });
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !payload || !payload.item || typeof payload.item !== 'object') {
    const err = extractApiError(payload, `Koloda translate create HTTP ${response.status}`);
    throw new KolodaArchetypeApiError(err.message, response.status, err.code);
  }
  return mapKolodaItem(payload.item as Record<string, unknown>);
}

export async function updateKolodaTranslation(
  config: KolodaArchetypeApiConfig,
  id: number,
  input: { nameEn: string; nameRu: string },
  actor?: { id: string; name?: string },
): Promise<KolodaArchetypeItem> {
  const fetchFn = config.fetchImpl ?? fetch;
  const base = config.origin.replace(/\/+$/, '');
  const response = await fetchFn(`${base}/translate/archetype/items/${encodeURIComponent(String(id))}`, {
    method: 'PATCH',
    headers: { ...adminHeaders(config, actor), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name_en: input.nameEn, name_ru: input.nameRu }),
    signal: AbortSignal.timeout(config.timeoutMs ?? 15_000),
  });
  const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !payload || !payload.item || typeof payload.item !== 'object') {
    const err = extractApiError(payload, `Koloda translate update HTTP ${response.status}`);
    throw new KolodaArchetypeApiError(err.message, response.status, err.code);
  }
  return mapKolodaItem(payload.item as Record<string, unknown>);
}
