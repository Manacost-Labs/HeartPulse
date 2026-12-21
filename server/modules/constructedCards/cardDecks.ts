import type { ConstructedCardDeck, ConstructedCardFormat } from './serviceContracts.js';

type JsonRecord = Record<string, unknown>;

function finiteNumber(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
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
  /** Reads a deck code and throws on what is not one; composition passes `shared/deckstring.ts`. */
  decodeDeck: (deckCode: string) => { format: number; cards: ReadonlyArray<readonly [number, number]> },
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
      const decoded = decodeDeck(deckCode);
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
