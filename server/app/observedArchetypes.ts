import type { ObservedArchetype } from '../adminArchetypeTranslationCoverage.js';
import type { StandardMetaFormat, StandardMetaRank } from '../standardMetaQuery.js';

type DeckCandidate = { deckCode: string; quality: number };
type CatalogItem = { archetype: string; builds: ReadonlyArray<{ deckCode: string }> };

export type ObservedArchetypeSources = {
  fetchDataset: (datasetId: string) => Promise<unknown>;
  /** The shared constructed-deck index; exact codes for meta and matchup names come from it in one request. */
  fetchConstructedRows: () => Promise<unknown[]>;
  parseConstructedDecks: (payload: { data: unknown[] }, archetype: string, label: string, format: StandardMetaFormat, rank: StandardMetaRank) => DeckCandidate[];
  /** The archetype catalog behind the archetype pages (HSGuru, at least 50 games), with builds. */
  loadCatalog: (format: StandardMetaFormat) => Promise<{ items: ReadonlyArray<CatalogItem> }>;
  matchupDatasets: ReadonlyArray<{ datasetId: string; format: StandardMetaFormat; label: string }>;
  metaDatasets: ReadonlyArray<{ datasetId: string; format: StandardMetaFormat; rank: StandardMetaRank; label: string }>;
};

const DECK_CODE = /^[A-Za-z0-9+/=]{40,}$/;

function cleanName(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

type Table = { headers?: unknown; rows?: unknown };

function firstTable(payload: unknown): Table | null {
  const record = (payload ?? {}) as { data?: { tables?: unknown }; tables?: unknown };
  const tables = Array.isArray(record.data?.tables) ? record.data.tables : Array.isArray(record.tables) ? record.tables : [];
  const table: unknown = tables[0];
  return table && typeof table === 'object' ? table as Table : null;
}

function cell(row: unknown, index: number): unknown {
  return Array.isArray(row) ? row[index] : '';
}

/** Every archetype name of a matchup matrix: column headers and the name column of each row. */
function matchupNames(payload: unknown): string[] {
  const table = firstTable(payload);
  const headers: unknown[] = Array.isArray(table?.headers) ? table.headers.slice(2) : [];
  const rows: unknown[] = Array.isArray(table?.rows) ? table.rows.slice(1) : [];
  return [...headers, ...rows.map(row => cell(row, 1))].map(cleanName).filter(Boolean);
}

function metaNames(payload: unknown): string[] {
  const table = firstTable(payload);
  const rows: unknown[] = Array.isArray(table?.rows) ? table.rows : [];
  return rows.map(row => cleanName(cell(row, 0))).filter(Boolean);
}

/**
 * Every English archetype name the site shows, with where it was seen and a
 * likely deck code: the Standard and Wild matchup matrices, every meta slice,
 * and the Standard and Wild archetype catalogs. A failed source is skipped, so
 * one slow upstream never empties the translation queue.
 */
export function createObservedArchetypesLoader(sources: ObservedArchetypeSources): () => Promise<ObservedArchetype[]> {
  return async () => {
    const constructedRowsPromise = sources.fetchConstructedRows().catch(() => []);
    const [matchups, metas, catalogs] = await Promise.all([
      Promise.all(sources.matchupDatasets.map(async source => ({ ...source, payload: await sources.fetchDataset(source.datasetId).catch(() => null) }))),
      Promise.all(sources.metaDatasets.map(async source => ({ ...source, payload: await sources.fetchDataset(source.datasetId).catch(() => null) }))),
      Promise.all((['standard', 'wild'] as const).map(async format => ({ format, catalog: await sources.loadCatalog(format).catch(() => null) }))),
    ]);
    const constructedRows = await constructedRowsPromise;
    const exactCodes = new Map<string, string | null>();
    const exactDeckCode = (nameEn: string, format: StandardMetaFormat, rank: StandardMetaRank): string | null => {
      const key = `${format}:${nameEn.toLocaleLowerCase('en-US')}`;
      if (!exactCodes.has(key)) {
        const best = sources.parseConstructedDecks({ data: constructedRows }, nameEn, nameEn, format, rank)
          .sort((left, right) => right.quality - left.quality)[0];
        exactCodes.set(key, best?.deckCode ?? null);
      }
      return exactCodes.get(key) ?? null;
    };
    const unique = (names: string[]) => [...new Map(names.map(name => [name.toLocaleLowerCase('en-US'), name])).values()];

    const observed: ObservedArchetype[] = [];
    for (const { payload, format, label } of matchups) {
      for (const nameEn of unique(matchupNames(payload))) {
        observed.push({ nameEn, rank: label, format, rankKey: 'legend', source: 'matchups', deckCode: exactDeckCode(nameEn, format, 'legend') });
      }
    }
    for (const { payload, format, rank, label } of metas) {
      for (const nameEn of unique(metaNames(payload))) {
        observed.push({ nameEn, rank: label, format, rankKey: rank, source: 'meta', deckCode: exactDeckCode(nameEn, format, rank) });
      }
    }
    for (const { format, catalog } of catalogs) {
      for (const item of catalog?.items ?? []) {
        const nameEn = cleanName(item.archetype);
        if (!nameEn) continue;
        const build = item.builds.find(candidate => DECK_CODE.test(candidate.deckCode));
        observed.push({
          nameEn, rank: `Каталог архетипов · ${format === 'wild' ? 'Вольный' : 'Стандарт'}`, format, source: 'catalog', deckCode: build?.deckCode ?? null,
        });
      }
    }
    return observed;
  };
}
