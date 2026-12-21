/**
 * Deck codes of the whole site, read and written by `@manacost-labs/deckstrings`.
 *
 * The package takes only what the game writes and sorts the cards of several sideboards by their owner. The site also
 * opens damaged codes that players and upstream catalogs pass on, and its codes identify archetypes, so they must stay
 * the same byte for byte. Only what the package refuses or orders otherwise goes through the `…AsListed` functions.
 */
import {
  DeckstringError,
  decode as decodeStrict,
  encode as encodeStrict,
  type FormatType,
  type SideboardCard,
} from '@manacost-labs/deckstrings';

export type { FormatType };

/** `[dbfId, count]` */
export type DeckList = [number, number][];

export interface Sideboard {
  keyCardDbfId: number;
  cards: DeckList;
}

export interface DeckDefinition {
  cards: DeckList;
  sideboards?: Sideboard[];
  heroes: number[];
  format: FormatType;
}

const byDbfId = (left: readonly number[], right: readonly number[]) => left[0] - right[0];
const isPositive = (value: number) => Number.isInteger(value) && value > 0;
const hasSeveralOwners = (cards: SideboardCard[]) => cards.some(([, , owner]) => owner !== cards[0][2]);

/**
 * The deck of a code; throws when it is not one. Sideboards keep the order of the code. Also reads what the package
 * refuses: white space, missing padding and the URL alphabet in the base64, bytes after the deck, a deck without a
 * hero, and impossible entries (card id 0, zero copies, a card listed twice, an id past 31 bits), which callers drop.
 */
export function decode(deckstring: string): DeckDefinition {
  const code = plainBase64(deckstring);
  try {
    const { format, heroes, cards, sideboardCards } = decodeStrict(code);
    if (!hasSeveralOwners(sideboardCards)) return deckOf(format, heroes, cards, sideboardCards);
  } catch (error) {
    if (!(error instanceof DeckstringError)) throw error;
  }
  return decodeAsListed(code);
}

/** The code of a deck. Entries without a card id or copies are left out; a wrong hero, format or count throws. */
export function encode(deck: DeckDefinition): string {
  const cards = deck.cards.filter(([dbfId, count]) => isPositive(dbfId) && count !== 0).sort(byDbfId);
  const sideboardCards = (deck.sideboards ?? [])
    .flatMap(({ keyCardDbfId, cards: list }) => list.map(([dbfId, count]): SideboardCard => [dbfId, count, keyCardDbfId]))
    .filter(entry => entry.every(isPositive))
    .sort(byDbfId);
  try {
    const code = encodeStrict({ format: deck.format, heroes: deck.heroes, cards, sideboardCards });
    if (sideboardCards.length ? !hasSeveralOwners(sideboardCards) : !deck.sideboards?.length) return code;
  } catch (error) {
    // `invalid_deck` is a card listed twice.
    if (!(error instanceof DeckstringError) || error.code !== 'invalid_deck') throw error;
  }
  return encodeAsListed(deck, cards, sideboardCards);
}

function deckOf(format: FormatType, heroes: number[], cards: DeckList, sideboardCards: SideboardCard[]): DeckDefinition {
  const boards = new Map<number, DeckList>();
  for (const [dbfId, count, owner] of sideboardCards) {
    boards.set(owner, [...boards.get(owner) ?? [], [dbfId, count]]);
  }
  return {
    cards: cards.sort(byDbfId),
    // Text order, not numeric: the first hero names the class of a code with two.
    heroes: heroes.sort(),
    format,
    sideboards: boards.size
      ? [...boards].map(([keyCardDbfId, list]) => ({ keyCardDbfId, cards: list.sort(byDbfId) }))
      : undefined,
  };
}

function plainBase64(deckstring: string): string {
  const text = deckstring.replace(/\s+/g, '').replace(/=.*$/, '').replace(/-/g, '+').replace(/_/g, '/');
  const whole = text.length % 4 === 1 ? text.slice(0, -1) : text;
  return whole.padEnd(Math.ceil(whole.length / 4) * 4, '=');
}

/** Reads the layout of a code as it stands, without checking the entries or the end. */
function decodeAsListed(code: string): DeckDefinition {
  const bytes = atob(code);
  let index = 1;
  const next = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      if (index >= bytes.length) throw new Error('Unexpected end of deck code');
      const byte = bytes.charCodeAt(index++);
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
    }
  };
  const list = <T>(read: () => T) => {
    const entries: T[] = [];
    for (let left = next(); left > 0; left -= 1) entries.push(read());
    return entries;
  };
  // Single copies first, then pairs, then the cards with a written count.
  const groups = <T>(read: (count?: number) => T) => [...list(() => read(1)), ...list(() => read(2)), ...list(() => read())];

  const [version, format] = [next(), next()];
  if (bytes.charCodeAt(0) !== 0 || version !== 1 || format < 1 || format > 4) throw new Error('Not a deck code');
  const heroes = list(next);
  const cards = groups((count): [number, number] => [next(), count ?? next()]);
  const hasSideboards = bytes.charCodeAt(index++) === 1;
  return deckOf(format as FormatType, heroes, cards,
    hasSideboards ? groups((count): SideboardCard => [next(), count ?? next(), next()]) : []);
}

/** Writes the entries in the given order: all sideboards together by card id, a card listed twice twice. */
function encodeAsListed(deck: DeckDefinition, cards: DeckList, sideboardCards: SideboardCard[]): string {
  const bytes: number[] = [];
  const write = (value: number) => {
    let rest = value;
    for (; rest >= 0x80; rest = Math.floor(rest / 128)) bytes.push((rest % 128) | 0x80);
    bytes.push(rest);
  };
  const writeGroups = (entries: number[][]) => {
    for (const copies of [1, 2, 3]) {
      const group = entries.filter(([, count]) => Math.min(count, 3) === copies);
      write(group.length);
      for (const [dbfId, count, ...owner] of group) [dbfId, ...(copies === 3 ? [count] : []), ...owner].forEach(write);
    }
  };
  [0, 1, deck.format, deck.heroes.length, ...deck.heroes].forEach(write);
  writeGroups(cards);
  write(deck.sideboards?.length ? 1 : 0);
  if (deck.sideboards?.length) writeGroups(sideboardCards);
  return btoa(String.fromCharCode(...bytes));
}
