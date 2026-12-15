import { Router } from 'express';
import { sameOriginPublicResourceUrl } from '../shared/publicResourceUrl.js';
import { shareImageUrl } from '../shared/shareImages.js';
import { isPositiveDbfId, registerPublicBattlegroundHeroRoute } from './battlegroundHeroPublicRoutes.js';
import { createHeroStatsLoader } from './battlegroundHeroStatsLoader.js';
import { createHeroProfileLoader, heroLibraryUrl } from './battlegroundHeroPublicProfile.js';
import type { PublicBattlegroundHero } from './battlegroundHeroPublicTypes.js';
import { cardTextWithoutRepeat, renderTextPlurals, tightCardPunctuation } from '../shared/hearthstoneCardText.js';
import { withBattlegroundHeroPowerTexts, type BattlegroundHeroPowerCard } from './battlegroundHeroPowerTexts.js';
export type { PublicBattlegroundHero } from './battlegroundHeroPublicTypes.js';

type JsonRecord = Record<string, unknown>;

export type BattlegroundHeroSeoRouterDependencies = {
  fetchImpl?: typeof fetch;
  canonicalOrigin?: string;
  catalogTimeoutMs?: number;
  retryAfterSeconds?: number;
  onError?: (error: unknown) => void;
  /** HearthstoneJSON's hero powers by dbfId: their texts replace the source's, which lose the numbers. */
  heroPowers?: () => Promise<ReadonlyMap<number, BattlegroundHeroPowerCard>>;
};

const CATALOG_URL = 'http://127.0.0.1:3108/api/bg/heroes';
const DUOS_CATALOG_URL = `${CATALOG_URL}?mode=duos`;
const CANONICAL_ORIGIN = 'https://hearthpulse.net';

function record(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : {};
}

function text(value: unknown, maximum = 500): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const normalized = String(value).replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, maximum) : null;
}

function plainCatalogText(value: unknown, maximum = 500): string | null {
  const normalized = text(value, maximum * 2);
  if (!normalized) return null;
  const plain = tightCardPunctuation(cardTextWithoutRepeat(normalized)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[[^\]]+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim());
  return plain ? plain.slice(0, maximum) : null;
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

function safeImageUrl(value: string | null, origin: string): string {
  const fallback = shareImageUrl('battlegrounds', origin);
  return sameOriginPublicResourceUrl(value, origin, fallback) ?? fallback;
}

export function projectPublicBattlegroundHero(value: unknown): PublicBattlegroundHero | null {
  const hero = record(value);
  if (!isPositiveDbfId(hero.dbfId)) return null;
  const name = plainCatalogText(hero.hero ?? hero.name, 180);
  if (!name) return null;

  const heroPower = record(hero.hero_power);
  const powerCard = record(heroPower.card);
  const powerName = plainCatalogText(powerCard.name, 180);
  return {
    dbfId: Number(hero.dbfId),
    cardId: text(hero.id, 100),
    name,
    image: text(hero.image, 1_000),
    heroPower: powerName
      ? {
          name: powerName,
          text: plainCatalogText(renderTextPlurals(powerCard.text), 500),
          image: text(powerCard.image, 1_000),
        }
      : null,
  };
}

function parseCatalog(payload: unknown): PublicBattlegroundHero[] {
  const root = record(payload);
  if (root.ok === false) throw new Error('Battleground hero catalog reported an error');
  const heroes = Array.isArray(root.heroes) ? root.heroes : record(root.view).heroes;
  if (!Array.isArray(heroes) || heroes.length === 0) {
    throw new Error('Invalid or empty battleground hero catalog');
  }

  const projected = heroes.map(projectPublicBattlegroundHero);
  if (projected.some(hero => hero === null)) {
    throw new Error('Battleground hero catalog contains invalid entities');
  }
  const result = projected as PublicBattlegroundHero[];
  const uniqueIds = new Set(result.map(hero => String(hero.dbfId)));
  if (uniqueIds.size !== result.length) {
    throw new Error('Battleground hero catalog contains duplicate identifiers');
  }
  return result;
}

function projectLibraryHero(value: unknown, powers: ReadonlyMap<number, BattlegroundHeroPowerCard>): PublicBattlegroundHero | null {
  const hero = record(value);
  if (!isPositiveDbfId(hero.dbf)) return null;
  const names = record(hero.name);
  const images = record(hero.images);
  const power = record(hero.hero_power);
  const powerCard = record(power.card);
  const name = plainCatalogText(names.ru ?? names.en, 180);
  if (!name) return null;
  const original = powers.get(Number(power.dbf)); // A new hero's power the library has no card for yet.
  const powerName = plainCatalogText(powerCard.name, 180) ?? original?.name ?? null;
  return {
    dbfId: Number(hero.dbf),
    cardId: text(hero.card_id, 100),
    name,
    image: text(images.hero, 1_000),
    heroPower: powerName
      ? {
          name: powerName,
          text: original?.text ?? plainCatalogText(renderTextPlurals(powerCard.text), 500),
          image: text(powerCard.image, 1_000) ?? original?.image ?? null,
        }
      : null,
  };
}

/** The rated hero with the library's names and art; a hero no rating has yet (a new one) is the library's own. */
function mergeLibraryHero(
  hero: PublicBattlegroundHero | undefined, dbfId: string, payload: unknown, powers: ReadonlyMap<number, BattlegroundHeroPowerCard>,
): PublicBattlegroundHero | undefined {
  const root = record(payload);
  const rows = Array.isArray(root.data) ? root.data : [];
  const localized = rows.map(row => projectLibraryHero(row, powers)).find(candidate => String(candidate?.dbfId) === dbfId);
  if (!localized || !hero) return localized ?? hero;
  return {
    dbfId: hero.dbfId,
    cardId: localized.cardId || hero.cardId,
    name: localized.name || hero.name,
    image: localized.image || hero.image,
    heroPower: localized.heroPower || hero.heroPower,
  };
}

async function withDeadline<T>(promise: Promise<T>, timeoutMs: number, controller: AbortController): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('Battleground hero catalog deadline exceeded'));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function createBattlegroundHeroSeoRouter(
  dependencies: BattlegroundHeroSeoRouterDependencies = {},
): Router {
  const router = Router({ caseSensitive: true, strict: true });
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const origin = normalizeCanonicalOrigin(dependencies.canonicalOrigin);
  const catalogTimeoutMs = Math.max(1, Math.min(25_000, Math.floor(dependencies.catalogTimeoutMs ?? 20_000)));
  const retryAfterSeconds = Math.max(1, Math.floor(dependencies.retryAfterSeconds ?? 300));

  const loadHero = async (dbfId: string): Promise<PublicBattlegroundHero | null> => {
    const controller = new AbortController();
    const powers = await (dependencies.heroPowers?.() ?? new Map<number, BattlegroundHeroPowerCard>());
    const fetchCatalog = async (url: string): Promise<PublicBattlegroundHero[]> => {
      const upstream = await fetchImpl(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'HearthPulse/BattlegroundHeroSEO' },
      });
      if (!upstream.ok) throw new Error(`Battleground hero catalog HTTP ${upstream.status}`);
      return parseCatalog(withBattlegroundHeroPowerTexts(await upstream.json(), powers));
    };
    const soloHeroes = await withDeadline(fetchCatalog(CATALOG_URL), catalogTimeoutMs, controller);
    let hero = soloHeroes.find(candidate => String(candidate.dbfId) === dbfId);
    if (!hero) {
      const duoHeroes = await withDeadline(fetchCatalog(DUOS_CATALOG_URL), catalogTimeoutMs, controller);
      hero = duoHeroes.find(candidate => String(candidate.dbfId) === dbfId);
      try {
        const libraryResponse = await withDeadline(fetchImpl(heroLibraryUrl(dbfId), {
          signal: controller.signal,
          headers: { Accept: 'application/json', 'User-Agent': 'HearthPulse/BattlegroundHeroSEO' },
        }), catalogTimeoutMs, controller);
        if (libraryResponse.ok) hero = mergeLibraryHero(hero, dbfId, await libraryResponse.json(), powers);
      } catch (libraryError) {
        try { dependencies.onError?.(libraryError); } catch {
          // Optional localization diagnostics must not replace a valid hero page.
        }
      }
    }
    return hero ?? null;
  };

  registerPublicBattlegroundHeroRoute(router, {
    loadHero,
    loadStats: createHeroStatsLoader({ fetchImpl, timeoutMs: catalogTimeoutMs, onError: dependencies.onError }),
    loadProfile: createHeroProfileLoader({
      libraryUrl: heroLibraryUrl,
      imageUrl: value => sameOriginPublicResourceUrl(value, origin),
      fetchImpl, onError: dependencies.onError,
    }),
    imageUrl: value => safeImageUrl(value, origin),
    retryAfterSeconds,
    onError: dependencies.onError,
  });

  return router;
}
