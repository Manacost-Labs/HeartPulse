import { Router } from 'express';
import { sameOriginPublicResourceUrl } from '../shared/publicResourceUrl.js';
import { shareImageUrl } from '../shared/shareImages.js';
import { createBattlegroundLibraryCatalogCache, createBattlegroundLibraryIdentityReader, createBattlegroundLibraryAuxiliaryPublicRouter,
  createBattlegroundLibraryPublicRouter, readBattlegroundLibraryIdentity, withBattlegroundLibraryDeadline as withDeadline } from './modules/battlegroundLibrary/public.js';
import { cardTextWithoutRepeat, renderTextPlurals, tightCardPunctuation } from '../shared/hearthstoneCardText.js';
import { CONSTRUCTED_MECHANIC_TRANSLATIONS } from '../shared/constructedCardTranslations.js';
import { createBattlegroundLibraryListingRouter } from './battlegroundLibraryListing.js';
import { createLibraryStatsStore } from './battlegroundLibraryOpenStats.js';
import { createLibraryOpenLayerLoader } from './battlegroundLibraryOpenCard.js';
export { canonicalBattlegroundCardSlug } from './modules/battlegroundLibrary/public.js';

import type { BattlegroundLibraryKind, PublicBattlegroundLibraryCard } from './battlegroundLibraryCardTypes.js';

type JsonRecord = Record<string, unknown>;
export type { BattlegroundLibraryKind, PublicBattlegroundLibraryCard } from './battlegroundLibraryCardTypes.js';

export type BattlegroundLibrarySeoRouterDependencies = {
  fetchImpl?: typeof fetch;
  canonicalOrigin?: string;
  catalogTimeoutMs?: number;
  catalogCacheTtlMs?: number;
  retryAfterSeconds?: number;
  now?: () => number;
  onError?: (error: unknown) => void;
  auxiliaryCatalogBaseUrl?: string;
};

const CATALOG_ORIGIN = 'http://127.0.0.1:3108';
const CANONICAL_ORIGIN = 'https://hearthpulse.net';
const CARD_NAME_OVERRIDES: Record<string, string> = {
  'bacon blood gem': 'Кровавые самоцветы',
  'bacon pass tooltip': 'Передача карт',
  'bacon refresh': 'Обновление таверны',
};

function record(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : {};
}

function compactText(value: unknown, maximum = 500): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const normalized = String(value).replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, maximum) : null;
}

function plainCatalogText(value: unknown, maximum = 500): string | null {
  const normalized = compactText(value, maximum * 2);
  if (!normalized) return null;
  const plain = tightCardPunctuation(cardTextWithoutRepeat(normalized)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[x\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim());
  return plain ? plain.slice(0, maximum) : null;
}

function rawCatalogText(value: unknown, maximum = 500): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const normalized = String(value).replace(/\r\n?/g, '\n').trim();
  return normalized ? normalized.slice(0, maximum) : null;
}

function normalizeCanonicalOrigin(value: string | undefined): string {
  try {
    const parsed = new URL(value ?? CANONICAL_ORIGIN);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return CANONICAL_ORIGIN;
    return parsed.origin;
  } catch {
    return CANONICAL_ORIGIN;
  }
}

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isPositiveDbfId(value: unknown): boolean {
  const raw = String(value ?? '');
  const parsed = Number(raw);
  return /^[1-9][0-9]*$/.test(raw) && Number.isSafeInteger(parsed) && parsed > 0;
}

function cleanSearch(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/ё/g, 'е').trim();
}

function publicName(card: JsonRecord): { ru: string; en: string | null } | null {
  const names = record(card.name);
  const ru = plainCatalogText(names.ru, 180);
  const en = plainCatalogText(names.en, 180);
  const cardId = plainCatalogText(card.card_id, 100);
  const overrideKeys = [ru, en, cardId].map(cleanSearch);
  const override = overrideKeys.map(key => CARD_NAME_OVERRIDES[key]).find(Boolean);
  const nameRu = override ?? ru ?? en ?? cardId;
  if (!nameRu) return null;
  return { ru: nameRu, en: en && en !== nameRu ? en : null };
}

function splitLegacyText(value: unknown): { ru: string | null; en: string | null } {
  if (typeof value !== 'string') return { ru: null, en: null };
  const normalized = value.replace(/\r\n?/g, '\n');
  const englishMarker = normalized.search(/\n\s*EN:\s*/i);
  const mechanicMarker = normalized.search(/\n\s*Механики:\s*/i);
  const ruEndCandidates = [englishMarker, mechanicMarker].filter(index => index >= 0);
  const ruEnd = ruEndCandidates.length ? Math.min(...ruEndCandidates) : normalized.length;
  const english = englishMarker >= 0
    ? normalized.slice(englishMarker).replace(/^\n\s*EN:\s*/i, '')
    : '';
  return {
    ru: plainCatalogText(normalized.slice(0, ruEnd), 1_000),
    en: plainCatalogText(english, 1_000),
  };
}

function publicRulesText(card: JsonRecord): { ru: string | null; en: string | null } {
  const rules = record(card.text);
  const structuredRu = plainCatalogText(renderTextPlurals(rules.ru), 1_000);
  const structuredEn = plainCatalogText(renderTextPlurals(rules.en), 1_000);
  const legacy = splitLegacyText(renderTextPlurals(card.text_ru));
  return {
    ru: structuredRu ?? legacy.ru,
    en: structuredEn ?? legacy.en,
  };
}

/**
 * Game tokens the source leaves untranslated (the whole catalog checked 2026-11-20), named and hidden as the
 * library does for subscribers (design.md, «Library mechanic labels»; `BgLibrary.tsx`): the Battlegrounds
 * tooltips here, the card keywords (IMMUNE…) from the shared ruRU dictionary. A hidden or unknown token is not shown.
 */
const BATTLEGROUND_TOKEN_LABELS: Record<string, string> = {
  BACON_BLOOD_GEM_TOOLTIP: 'Кровавые самоцветы', BACON_REFRESH_TOOLTIP: 'В следующих обновлениях',
  BACON_FRESH_TOOLTIP: 'В следующих обновлениях', BACON_ACTIVATE_TOOLTIP: 'Активация',
};
const HIDDEN_TOKENS = new Set(['BACON_PASS_TOOLTIP', 'SECRET']);
const tokenLabel = (token: string): string | null => HIDDEN_TOKENS.has(token) ? null
  : BATTLEGROUND_TOKEN_LABELS[token] ?? CONSTRUCTED_MECHANIC_TRANSLATIONS[token] ?? null;

function publicMechanics(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const mechanics: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    const mechanic = record(raw);
    const source = plainCatalogText(mechanic.name_ru ?? mechanic.name_en ?? mechanic.slug ?? raw, 120);
    // «BACON_BLOOD_GEM_TOOLTIP» is a game code, not words: a reader and a snippet must never see it.
    const label = source && /^[A-Z0-9_]+$/.test(source) ? tokenLabel(source) : source;
    if (!label) continue;
    const key = cleanSearch(mechanic.slug ?? label).replace(/[^a-zа-я0-9]+/g, '_');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    mechanics.push(label);
  }
  return mechanics.slice(0, 40);
}

function publicGolden(value: unknown): PublicBattlegroundLibraryCard['golden'] {
  const golden = record(value);
  const attack = finiteNumber(golden.attack);
  const health = finiteNumber(golden.health);
  return attack === null && health === null ? null : { attack, health };
}

export function projectPublicBattlegroundLibraryCard(
  value: unknown,
  expectedKind: BattlegroundLibraryKind,
  expectedPool: boolean,
): PublicBattlegroundLibraryCard | null {
  const card = record(value);
  if (!isPositiveDbfId(card.dbf)) return null;
  const cardType = record(card.card_type);
  if (compactText(cardType.slug, 40)?.toLowerCase() !== expectedKind) return null;
  if (typeof card.in_pool !== 'boolean' || card.in_pool !== expectedPool) return null;
  const name = publicName(card);
  if (!name) return null;
  const rules = publicRulesText(card);
  const creatureType = record(card.creature_type);
  const images = record(card.images);
  return {
    dbfId: Number(card.dbf),
    cardId: typeof card.card_id === 'string' && /^[A-Za-z0-9_]{1,60}$/.test(card.card_id) ? card.card_id : null,
    kind: expectedKind,
    typeName: plainCatalogText(cardType.name_ru, 100)
      ?? (expectedKind === 'minion' ? 'Существо' : 'Заклинание'),
    nameRu: name.ru,
    nameEn: name.en,
    textRu: rules.ru,
    textEn: rules.en,
    tavernTier: finiteNumber(card.tavern_tier),
    tribe: plainCatalogText(creatureType.name_ru ?? card.minion_type ?? card.race, 120),
    attack: finiteNumber(card.attack),
    health: finiteNumber(card.health),
    mechanics: publicMechanics(card.mechanics),
    golden: publicGolden(card.golden_variant),
    images: {
      card: compactText(images.card, 1_000),
      golden: compactText(images.golden, 1_000),
      art: compactText(images.art, 1_000),
      framed: compactText(images.framed, 1_000),
      crop: compactText(images.crop, 1_000),
    },
    artist: rawCatalogText(card.artist, 300),
    inPool: card.in_pool,
    duosOnly: card.duos_only === true,
  };
}

function parseCatalog(
  payload: unknown,
  kind: BattlegroundLibraryKind,
  inPool: boolean,
): PublicBattlegroundLibraryCard[] {
  const root = record(payload);
  if (root.ok === false || !Array.isArray(root.data) || root.data.length === 0) {
    throw new Error(`Invalid or empty battleground ${kind} catalog for pool=${Number(inPool)}`);
  }
  const projected = root.data.map(value => projectPublicBattlegroundLibraryCard(value, kind, inPool));
  if (projected.some(card => card === null)) {
    throw new Error(`Battleground ${kind} catalog contains invalid entities for pool=${Number(inPool)}`);
  }
  const cards = projected as PublicBattlegroundLibraryCard[];
  const uniqueIds = new Set(cards.map(card => String(card.dbfId)));
  if (uniqueIds.size !== cards.length) {
    throw new Error(`Battleground ${kind} catalog contains duplicate identifiers for pool=${Number(inPool)}`);
  }
  return cards;
}

function catalogUrl(kind: BattlegroundLibraryKind, inPool: boolean): string {
  return `${CATALOG_ORIGIN}/api/bg/library/cards?card_type=${kind}&in_pool=${Number(inPool)}`;
}

export function createBattlegroundLibrarySeoRouter(
  dependencies: BattlegroundLibrarySeoRouterDependencies = {},
): Router {
  const router = Router({ caseSensitive: true, strict: true });
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const origin = normalizeCanonicalOrigin(dependencies.canonicalOrigin);
  const catalogTimeoutMs = Math.max(1, Math.min(25_000, Math.floor(dependencies.catalogTimeoutMs ?? 20_000)));
  const catalogCacheTtlMs = Math.max(1, Math.min(3_600_000, Math.floor(dependencies.catalogCacheTtlMs ?? 300_000)));
  const retryAfterSeconds = Math.max(1, Math.floor(dependencies.retryAfterSeconds ?? 300));
  const now = dependencies.now ?? Date.now;
  const catalogCache = createBattlegroundLibraryCatalogCache({
    read: readCatalog, ttlMs: catalogCacheTtlMs, now, onRefreshError: dependencies.onError,
  });
  const loadIdentity = createBattlegroundLibraryIdentityReader({
    ttlMs: catalogCacheTtlMs, now,
    read: (kind, dbfId) => readBattlegroundLibraryIdentity({ fetchImpl, catalogOrigin: CATALOG_ORIGIN, dbfId, timeoutMs: catalogTimeoutMs,
      project: raw => projectPublicBattlegroundLibraryCard(raw, kind, record(raw).in_pool === true),
      fallback: () => catalogCache.load(kind, { dbfId }) }),
  });
  const loadCatalog: typeof catalogCache.load = (kind, identity) => identity
    ? loadIdentity(kind, identity) : catalogCache.load(kind);

  function readCatalog(kind: BattlegroundLibraryKind): Promise<PublicBattlegroundLibraryCard[]> {
    const controller = new AbortController();
    return withDeadline(Promise.all([true, false].map(async inPool => {
      const upstream = await fetchImpl(catalogUrl(kind, inPool), {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'HearthPulse/BattlegroundLibrarySEO',
        },
      });
      if (!upstream.ok) throw new Error(`Battleground ${kind} catalog HTTP ${upstream.status}`);
      return parseCatalog(await upstream.json(), kind, inPool);
    })), catalogTimeoutMs, controller).then(catalogs => {
      const cards = catalogs.flat();
      const uniqueIds = new Set(cards.map(card => String(card.dbfId)));
      if (uniqueIds.size !== cards.length) {
        throw new Error(`Battleground ${kind} active/archive catalogs contain conflicting identifiers`);
      }
      return cards;
    });
  }

  const statsStore = createLibraryStatsStore({ fetchImpl, now, timeoutMs: catalogTimeoutMs, onError: dependencies.onError });
  const auxiliaryBaseUrl = dependencies.auxiliaryCatalogBaseUrl ?? 'https://api.kolodahearthstone.com/api/v1';
  const loadOpenLayer = createLibraryOpenLayerLoader({ stats: statsStore, catalog: catalogCache });
  router.use(createBattlegroundLibraryListingRouter({
    loadBaseCards: kind => catalogCache.load(kind), stats: statsStore, fetchImpl, now,
    apiBaseUrl: auxiliaryBaseUrl, onError: dependencies.onError, retryAfterSeconds,
  }));
  router.use(createBattlegroundLibraryPublicRouter({ loadCatalog, retryAfterSeconds, onError: dependencies.onError, loadOpenLayer }));
  router.use(createBattlegroundLibraryAuxiliaryPublicRouter({
    fetchImpl, retryAfterSeconds, onError: dependencies.onError, cardText: renderTextPlurals,
    apiBaseUrl: auxiliaryBaseUrl,
    publicImageUrl: value => sameOriginPublicResourceUrl(value, origin) ?? shareImageUrl('battlegrounds', origin),
  }));
  return router;
}
