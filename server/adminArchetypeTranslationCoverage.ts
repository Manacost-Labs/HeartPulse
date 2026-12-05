import type { DatabaseSync } from 'node:sqlite';
import {
  archetypeLabel, archetypeTranslationKey, autoLabelFields, layerArchetypeTranslations, matchArchetypeTranslation,
} from './modules/constructedArchetypes/public.js';
import { loadTranslationRows } from './adminArchetypeTranslationStore.js';

const MAX_NAME_LENGTH = 180;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const DECK_CODE = /^[A-Za-z0-9+/=]{40,}$/;

export type ObservedArchetype = {
  nameEn: string;
  rank: string;
  deckCode?: string | null;
  format?: 'standard' | 'wild';
  rankKey?: 'all' | 'diamond_all' | 'diamond' | 'diamond_legend' | 'legend'
    | 'top_5k' | 'top_500' | 'top_100' | 'top_legend';
  /** The site list the name was seen in. */
  source?: 'matchups' | 'meta' | 'catalog';
};

/** `siteLabel`: what hearthpulse.net shows for the name now (built-in dictionary, automatic label or English). */
export type UntranslatedArchetype = {
  nameEn: string; ranks: string[]; deckCode?: string; autoLabel?: string; autoComplete?: boolean; siteLabel?: string;
};

/**
 * A name covered only by a translation of a shorter name it contains: the site
 * shows that label with the remaining words in brackets ("Harold Piglock" →
 * «Чернокнижник с Расхождением (Harold)») unless the automatic label is complete.
 */
export type PartiallyTranslatedArchetype = {
  nameEn: string; ranks: string[]; deckCode?: string; siteLabel: string; borrowedFrom: string;
};

export type ArchetypeTranslationCoverage = {
  items: UntranslatedArchetype[];
  partial: PartiallyTranslatedArchetype[];
  totalObserved: number;
  /** Names with an exact or a contained translation (the site labels them from the table). */
  translated: number;
  exact: number;
  missing: number;
  coveragePercent: number;
};

type Group = { nameEn: string; ranks: Set<string>; deckCode: string | null };

function groupObserved(observed: readonly ObservedArchetype[]): Map<string, Group> {
  const grouped = new Map<string, Group>();
  for (const item of observed) {
    const nameEn = String(item?.nameEn || '').trim().replace(/\s+/g, ' ');
    const rank = String(item?.rank || '').trim();
    if (!nameEn || nameEn.length > MAX_NAME_LENGTH || CONTROL_CHARACTERS.test(nameEn)) continue;
    const key = archetypeTranslationKey(nameEn);
    const current = grouped.get(key) ?? { nameEn, ranks: new Set<string>(), deckCode: null };
    if (rank) current.ranks.add(rank);
    const deckCode = String(item?.deckCode || '').trim();
    if (!current.deckCode && DECK_CODE.test(deckCode)) current.deckCode = deckCode;
    grouped.set(key, current);
  }
  return grouped;
}

const byName = <T extends { nameEn: string }>(left: T, right: T) => left.nameEn.localeCompare(right.nameEn, 'en');

/**
 * Compares the translation table with every observed name. `lookupDeckCode`
 * (a local table read, never an upstream request) fills a likely deck code
 * where the sources gave none.
 */
export function analyzeArchetypeTranslationCoverage(
  database: DatabaseSync,
  observed: ObservedArchetype[],
  lookupDeckCode?: (nameEn: string) => string | null,
): ArchetypeTranslationCoverage {
  const rows = loadTranslationRows(database);
  const translations = Object.fromEntries(rows.map(row => [row.nameEnKey, row.nameRu]));
  const englishByKey = new Map(rows.map(row => [row.nameEnKey, row.nameEn]));
  const siteTranslations = layerArchetypeTranslations(rows);
  const items: UntranslatedArchetype[] = [];
  const partial: PartiallyTranslatedArchetype[] = [];
  const grouped = groupObserved(observed);
  for (const group of grouped.values()) {
    const match = matchArchetypeTranslation(group.nameEn, translations);
    if (match && !match.qualifier) continue;
    const ranks = [...group.ranks].sort((left, right) => left.localeCompare(right, 'ru'));
    const deckCode = group.deckCode ?? lookupDeckCode?.(group.nameEn) ?? null;
    const base = { nameEn: group.nameEn, ranks, ...(deckCode ? { deckCode } : {}) };
    const siteLabel = archetypeLabel(group.nameEn, siteTranslations);
    if (match) partial.push({ ...base, siteLabel, borrowedFrom: englishByKey.get(match.key) ?? match.key });
    else items.push({ ...base, ...autoLabelFields(group.nameEn), siteLabel });
  }
  const totalObserved = grouped.size;
  const translated = totalObserved - items.length;
  return {
    items: items.sort(byName),
    partial: partial.sort(byName),
    totalObserved,
    translated,
    exact: translated - partial.length,
    missing: items.length,
    coveragePercent: totalObserved ? Math.round((translated / totalObserved) * 1_000) / 10 : 100,
  };
}
