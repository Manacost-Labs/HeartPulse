import { autoArchetypeLabel } from './autoArchetypeLabel.js';
import { ARCHETYPE_FALLBACK_LABELS } from './fallbackTranslations.js';

/** Lookup key of an English archetype name: trimmed, single-spaced, lower-cased. */
export function archetypeTranslationKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

/** The built-in labels keyed by `archetypeTranslationKey`; callers layer the admin table over it. */
export function archetypeFallbackTranslations(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(ARCHETYPE_FALLBACK_LABELS).map(([name, label]) => [archetypeTranslationKey(name), label]),
  );
}

export type ArchetypeTranslationMatch = {
  /** Translation key that matched: the whole name, or the longest contained one. */
  key: string;
  label: string;
  /** Words of the name the key does not cover; empty for an exact match. */
  qualifier: string;
};

/**
 * The only archetype-name matcher. `translations` may use any key casing or
 * spacing. An exact key wins; otherwise the longest key contained in the name
 * lends its label, and the uncovered words become the qualifier: HSGuru splits
 * archetypes by a tech card or package ("Harold Piglock" next to "Piglock",
 * "Dragon Pirate Warrior" next to "Pirate Warrior"), and a bare borrowed label
 * would give two different archetypes one name.
 */
export function matchArchetypeTranslation(
  name: string,
  translations: Readonly<Record<string, string>>,
): ArchetypeTranslationMatch | null {
  const normalizedName = archetypeTranslationKey(name);
  if (!normalizedName) return null;
  let bestKey = '';
  let bestLabel = '';
  for (const [rawKey, rawLabel] of Object.entries(translations)) {
    const key = archetypeTranslationKey(rawKey);
    const label = String(rawLabel ?? '').trim();
    if (!key || !label) continue;
    if (key === normalizedName) return { key, label, qualifier: '' };
    if (normalizedName.includes(key) && key.length > bestKey.length) {
      bestKey = key;
      bestLabel = label;
    }
  }
  if (!bestKey) return null;
  const trimmed = name.trim().replace(/\s+/g, ' ');
  const start = normalizedName.indexOf(bestKey);
  const qualifier = `${trimmed.slice(0, start)} ${trimmed.slice(start + bestKey.length)}`
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:·,]+|[\s\-–—:·,]+$/g, '');
  return { key: bestKey, label: bestLabel, qualifier };
}

/**
 * The Russian label of an HSGuru archetype name: the exact translation; else
 * the automatic label when it covers every word («Тиранда Жрец»); else the
 * longest contained translation with the uncovered words in brackets
 * ("Harold Piglock" → "Чернокнижник с Расхождением (Harold)"); else the
 * automatic label with its unknown words; else the English name unchanged.
 */
export function archetypeLabel(name: string, translations: Readonly<Record<string, string>>): string {
  const match = matchArchetypeTranslation(name, translations);
  if (match && !match.qualifier) return match.label;
  const auto = autoArchetypeLabel(name);
  if (auto && !auto.unknown.length) return auto.label;
  if (match) return `${match.label} (${match.qualifier})`;
  return auto?.label ?? name;
}

export type ArchetypeTranslationRow = { nameEn: string; nameRu: string; source: string };

/**
 * The translation map of the site, lowest layer first: rows imported from
 * BlizzCore, then the built-in labels (`fallbackTranslations.ts`, which fix
 * BlizzCore's transliterations and survive its next sync), then the admin's
 * manual rows, which always win. Names none of them covers get
 * `autoArchetypeLabel` in `archetypeLabel`.
 */
export function layerArchetypeTranslations(rows: readonly ArchetypeTranslationRow[]): Record<string, string> {
  const imported: Record<string, string> = {};
  const manual: Record<string, string> = {};
  for (const row of rows) {
    const key = archetypeTranslationKey(String(row.nameEn ?? ''));
    const label = String(row.nameRu ?? '').trim();
    if (key && label) (row.source === 'manual' ? manual : imported)[key] = label;
  }
  return { ...imported, ...archetypeFallbackTranslations(), ...manual };
}

/**
 * Other words for an HSGuru archetype word: «Troublemaker» is the card HSGuru calls «Two-Bit» (and
 * sometimes cuts to «Two»), «Stealth» is its «Sneaky».
 */
const ARCHETYPE_WORD_ALIASES: Readonly<Record<string, string>> = {
  troublemaker: 'two-bit', two: 'two-bit', aya: 'ayaya', stealth: 'sneaky', demonhunter: 'dh', deathknight: 'dk',
};
/** HSGuru writes «C'Thun DH», other sources «C'Thun Demon Hunter»: one class, one word. */
const CLASS_PHRASES: ReadonlyArray<[RegExp, string]> = [[/\bdemon hunter\b/g, 'dh'], [/\bdeath knight\b/g, 'dk']];

/**
 * One key for the spellings of one archetype across sources: case, typographic apostrophes
 * (`C’Thun`), word order (`Herald Blood` / `Blood Herald`) and the deck sites' words for a card.
 */
export function archetypeIdentity(name: string): string {
  const text = CLASS_PHRASES.reduce(
    (value, [phrase, short]) => value.replace(phrase, short),
    name.replace(/[’`]/g, "'").toLocaleLowerCase('en-US').replace(/\s+/g, ' '),
  );
  return text.split(' ').filter(Boolean).map(word => ARCHETYPE_WORD_ALIASES[word] ?? word).sort().join(' ');
}

/** Whether `longer` keeps every word of `label` (case aside): it says what the label says, and more. */
function extendsLabel(longer: string, label: string): boolean {
  const words = new Set(longer.toLocaleLowerCase('ru-RU').split(/\s+/));
  return label.toLocaleLowerCase('ru-RU').split(/\s+/).every(word => words.has(word));
}

/**
 * Labels of one list made distinct: when translations still give different
 * archetypes one label (two names translated alike), every archetype but the
 * shortest-named one takes its automatic label if that one is complete, free
 * and keeps the shared label's words, else adds its English name in brackets.
 * Order is preserved.
 */
export function disambiguateArchetypeLabels<T extends { archetype: string; archetypeLabel: string }>(items: readonly T[]): T[] {
  const byLabel = new Map<string, T[]>();
  for (const item of items) byLabel.set(item.archetypeLabel, [...(byLabel.get(item.archetypeLabel) ?? []), item]);
  const taken = new Set(byLabel.keys());
  const renamed = new Map<T, string>();
  for (const [label, group] of byLabel) {
    const names = new Set(group.map(item => archetypeIdentity(item.archetype)));
    if (names.size < 2) continue;
    const [kept] = [...group].sort((left, right) => left.archetype.length - right.archetype.length || left.archetype.localeCompare(right.archetype));
    for (const item of group) {
      if (archetypeIdentity(item.archetype) === archetypeIdentity(kept.archetype)) continue;
      // A translation that dropped a word («XL HL Igneous Warrior» → «Ренатал Хайландер Воин») gives way to the
      // automatic label when that one says the same and more: it names every English word, keeps every word of the
      // translation («Ренатал Хайландер Магмоед Воин») and no other archetype of the list has it.
      const auto = autoArchetypeLabel(item.archetype);
      const own = auto && !auto.unknown.length && !taken.has(auto.label) && extendsLabel(auto.label, label) ? auto.label : null;
      if (own) taken.add(own);
      renamed.set(item, own ?? `${label} (${item.archetype})`);
    }
  }
  return items.map(item => {
    const archetypeLabel = renamed.get(item);
    return archetypeLabel ? { ...item, archetypeLabel } : item;
  });
}

/**
 * `disambiguateArchetypeLabels` for a list given by names: one label per name,
 * distinct within the list, for callers that label rows, columns and pairs of
 * one table separately (the matchup matrix, a card's decks).
 */
export function distinctArchetypeLabels(names: readonly string[], translate: (archetype: string) => string): Map<string, string> {
  const items = [...new Set(names)].map(archetype => ({ archetype, archetypeLabel: translate(archetype) }));
  return new Map(disambiguateArchetypeLabels(items).map(item => [item.archetype, item.archetypeLabel]));
}

/**
 * Russian labels shared by different archetypes, case-insensitively. Spellings
 * of one archetype (`archetypeIdentity`: C'Thun DH / C'Thun Demon Hunter) may
 * share a label and are not reported; an alias pair the identity does not know
 * (Harold DH / Herald DH) still appears, for the admin to judge.
 */
export function findDuplicateArchetypeLabels(
  translations: ReadonlyArray<{ nameEn: string; nameRu: string }>,
): Array<{ nameRu: string; namesEn: string[] }> {
  const groups = new Map<string, { nameRu: string; namesEn: Map<string, string> }>();
  for (const { nameEn, nameRu } of translations) {
    const label = String(nameRu ?? '').trim();
    const english = String(nameEn ?? '').trim();
    if (!label || !english) continue;
    const labelKey = label.toLocaleLowerCase('ru-RU');
    const group = groups.get(labelKey) ?? { nameRu: label, namesEn: new Map<string, string>() };
    group.namesEn.set(archetypeTranslationKey(english), english);
    groups.set(labelKey, group);
  }
  return [...groups.values()]
    .filter(group => new Set([...group.namesEn.values()].map(archetypeIdentity)).size > 1)
    .map(group => ({
      nameRu: group.nameRu,
      namesEn: [...group.namesEn.values()].sort((left, right) => left.localeCompare(right, 'en')),
    }))
    .sort((left, right) => left.nameRu.localeCompare(right.nameRu, 'ru'));
}
