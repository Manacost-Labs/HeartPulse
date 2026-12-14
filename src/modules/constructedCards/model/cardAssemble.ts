/**
 * «Сборка» (Assemble) of a card, as `/api/card-assemble/:format/:cardId` answers it
 * (the Express projection of hs-data-api `/v1/hsreplay/assemble`). Percentages are 0–100.
 */
export type AssembleHalf = 'effect' | 'trigger';
export type AssembleCard = { cardId: string; dbfId: number; name: string; cost: number | null; cardClass: string | null; rarity: string | null };
export type AssembleText = { trigger: string; effect: string; locale: 'ru' | 'en' };
export type AssembleOption = {
  /** The half of the DONOR; the other half comes from the base. */
  half: AssembleHalf;
  /** Full text is `trigger + ' ' + effect`. */
  text: AssembleText | null;
  pickRate: number | null;
  winRate: number | null;
  picks: number | null;
  lowSample: boolean;
  undervalued: boolean;
};
export type AssembleDonor = {
  card: AssembleCard;
  offerRate: number | null;
  pickRate: number | null;
  winRate: number | null;
  picks: number | null;
  lowSample: boolean;
  /** `[effect, trigger]`. */
  options: AssembleOption[];
  /** Set on a donor of the full pool that never met the base in games: texts without any percentage. */
  noStats?: true;
};
/** A donor of the full pool; `hasStats: false` is a donor that never met this base in games. */
export type AssemblePoolDonor = {
  card: AssembleCard;
  hasStats: boolean;
  options: { half: AssembleHalf; text: AssembleText | null }[];
};
export type AssembleDonorPoolStatus = { state: string; classDependent: boolean; playerClass: string | null };
export type AssembleBase = {
  card: AssembleCard;
  offerRate: number | null;
  winRate: number | null;
  lowSample: boolean;
  donorsTotal: number;
  /** `null`: the donors of this base are not loaded. */
  donors: AssembleDonor[] | null;
  /** The full donor pool of the requested base; absent or `null` without one. */
  donorPool?: AssemblePoolDonor[] | null;
};
export type CardAssembleData = {
  cardId: string;
  format: 'standard' | 'wild';
  /** `ok`, `no_data`, `not_collected` or `failed`. */
  state: string;
  checkedAt: string | null;
  asOf: string | null;
  stale: boolean;
  sourceUrl: string | null;
  timeRange: string;
  originalClassOnly: boolean;
  basesTotal: number;
  winRate: number | null;
  bases: AssembleBase[];
  donorPoolStatus?: AssembleDonorPoolStatus | null;
};

/** `GET /api/card-assemble/:format`: the cards with Assemble, in the order of the source. */
export type CardAssembleListData = {
  format: 'standard' | 'wild';
  checkedAt: string | null;
  stale: boolean;
  cards: Array<{
    card: AssembleCard;
    /** `ok`, `no_data`, `not_collected` or `failed`. */
    state: string;
    basesTotal: number | null;
    winRate: number | null;
  }>;
};

// The keyword is a bold «Собирает» / «собираете» ("Вы собираете…") / «Assemble». No HSJ card carries the ASSEMBLE mechanic (checked 2026-11-18).
const ASSEMBLE_KEYWORD = /<b>\s*(?:собира(?:ет|ете)|assemble)(?![\p{L}])/iu;

// The server's card seed carries the rules text without markup («Боевой клич: собирает существо», «Вы собираете зверя»,
// «Собирает механизм.»). A plain word is the keyword only when it names what it assembles (a minion, a mech, a beast…), so «Собирает всё, что плохо лежит» is not a card with Assemble.
const ASSEMBLE_TARGETS = 'существ|механизм|зверя|дракона|демона|элементаля|пирата|мурлока|тотем|нежить';
const ASSEMBLE_PLAIN = new RegExp(`(?:^|[:.>\\s(])собира(?:ет|ете)\\s+(?:${ASSEMBLE_TARGETS})|\\bassemble an?\\s+(?:minion|mech|beast|dragon|demon|elemental|pirate|murloc|totem|undead)`, 'iu');

/** A card with the Assemble keyword in its Russian or English text (marked up or plain), or the ASSEMBLE mechanic. */
export function isAssembleCard(card: {
  mechanics?: readonly unknown[] | null;
  text?: { ru?: string | null; en?: string | null } | null;
} | null | undefined): boolean {
  if (!card) return false;
  if ((card.mechanics ?? []).some(item => String(item).toUpperCase() === 'ASSEMBLE')) return true;
  return [card.text?.ru, card.text?.en].some(value => typeof value === 'string'
    && (ASSEMBLE_KEYWORD.test(value) || ASSEMBLE_PLAIN.test(value)));
}

/** The base with the highest winrate among those with a real sample; `null` without one. */
export function assembleBestBase(data: CardAssembleData): AssembleBase | null {
  const solid = data.bases.filter(base => !base.lowSample && base.winRate !== null);
  return solid.length ? solid.reduce((best, base) => ((base.winRate ?? 0) > (best.winRate ?? 0) ? base : best)) : null;
}
