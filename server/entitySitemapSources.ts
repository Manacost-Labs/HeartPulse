import { createSitemapIndexNowHook } from './indexNow.js';
import { StaleSitemapSourceError } from './entitySitemapDynamicLoader.js';
import {
  loadIndexableArchetypeRows,
  type ArchetypeSitemapSource,
} from './entitySitemapArchetypeSources.js';
import { loadIndexableDeckClassRows } from './entitySitemapDeckSources.js';
import { createMetaReportRowsLoader, type MetaReportSitemapSource } from './entitySitemapMetaReportSources.js';

export { selectIndexableArchetypeRows, type ArchetypeSitemapCatalog } from './entitySitemapArchetypeSources.js';
import {
  loadCosmeticsSitemapRows,
  loadGuideArchiveSitemapRows,
  type CosmeticsCatalogLoader,
  type GuideSitemapDatabase,
} from './entitySitemapEditorial.js';

type JsonRecord = Record<string, unknown>;

type ConstructedCardLoader = (
  format: 'standard' | 'wild',
) => Promise<{ cards: unknown[]; dataStatus?: string }>;

function minimumFromEnvironment(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 50_000 ? parsed : fallback;
}

function record(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : {};
}

export function excludeStandardCardsFromWildCatalog(
  standardCards: unknown[],
  wildCards: unknown[],
): unknown[] {
  const standardIds = new Set(standardCards.map(card => record(card).card_id)
    .filter((value): value is string => typeof value === 'string' && value.length > 0));
  return wildCards.filter(card => {
    const cardId = record(card).card_id;
    return typeof cardId !== 'string' || !standardIds.has(cardId);
  });
}

type CardCollection = { cards: unknown[]; dataStatus?: string };

/** A stale collection is still usable, but must not be published as a fresh build. */
function freshCards(collection: CardCollection): unknown[] {
  if (collection.dataStatus === 'stale') throw new StaleSitemapSourceError(collection.cards);
  return collection.cards;
}

export function createEntitySitemapLoaders(loadConstructedCards: ConstructedCardLoader) {
  return {
    loadStandardCards: () => loadConstructedCards('standard').then(freshCards),
    loadWildCards: async () => {
      const [standard, wild] = await Promise.all([
        loadConstructedCards('standard'),
        loadConstructedCards('wild'),
      ]);
      const cards = excludeStandardCardsFromWildCatalog(standard.cards, wild.cards);
      if (standard.dataStatus === 'stale' || wild.dataStatus === 'stale') throw new StaleSitemapSourceError(cards);
      return cards;
    },
  };
}

type EditorialSitemapSources = {
  loadCosmeticsCatalog: CosmeticsCatalogLoader;
  getGuidesDatabase: () => GuideSitemapDatabase;
};

export function createEntitySitemapRuntimeOptions(
  loadConstructedCards: ConstructedCardLoader,
  environment: Record<string, string | undefined>,
  editorial?: EditorialSitemapSources,
  archetypes?: ArchetypeSitemapSource,
  metaReports?: MetaReportSitemapSource,
) {
  return {
    ...createEntitySitemapLoaders(loadConstructedCards),
    ...(archetypes ? {
      loadArchetypes: () => loadIndexableArchetypeRows(archetypes),
      minimumArchetypeCount: minimumFromEnvironment(environment.SITEMAP_ARCHETYPES_MIN, 30),
      // The deck class pages read the first Standard window of the same catalog; 11 classes, so the floor is one.
      loadDecks: () => loadIndexableDeckClassRows(archetypes),
      minimumDeckClassCount: minimumFromEnvironment(environment.SITEMAP_DECKS_MIN, 1),
    } : {}),
    // One report is enough for the segment: it lists the indexable reports and the archive from two reports on.
    ...(metaReports ? { loadMetaReports: createMetaReportRowsLoader(metaReports) } : {}),
    ...(editorial ? {
      loadCosmetics: () => loadCosmeticsSitemapRows(editorial.loadCosmeticsCatalog),
      loadGuidesArchive: async () => loadGuideArchiveSitemapRows(editorial.getGuidesDatabase()),
      minimumCosmeticsCount: minimumFromEnvironment(environment.SITEMAP_COSMETICS_MIN, 500),
      minimumGuideCount: minimumFromEnvironment(environment.SITEMAP_GUIDES_MIN, 500),
    } : {}),
    minimumStandardCardCount: minimumFromEnvironment(environment.SITEMAP_STANDARD_MIN_CARDS, 500),
    minimumWildCardCount: minimumFromEnvironment(environment.SITEMAP_WILD_MIN_CARDS, 500),
    // IndexNow announces each rebuilt segment's changed addresses; production only (server/indexNow.ts).
    onSegmentPublished: createSitemapIndexNowHook(environment.NODE_ENV),
  };
}
