import { cardCollectionText, cardTextWithoutRepeat, tightCardPunctuation } from '../shared/hearthstoneCardText.js';

type JsonRecord = Record<string, unknown>;

/** A Battlegrounds hero power as HearthstoneJSON names and words it, with the hero it belongs to. */
export type BattlegroundHeroPowerCard = {
  cardId: string; name: string; text: string; image: string;
  hero?: { dbfId: number; name: string };
};

const NO_POWERS: ReadonlyMap<number, BattlegroundHeroPowerCard> = new Map();

function record(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;
}

/**
 * A hero power's text as the collection shows it, from HearthstoneJSON's markup. The statistics
 * source drops the numbers the game fills in (`(Еще 150!)` → `(Еще !)`, `+2/+2` → `+ /+`) and
 * leaves bare `(ход,хода,ходов)` groups; HearthstoneJSON keeps them. Plain text, like the
 * source's: the pages that print it strip no markup.
 */
export function battlegroundHeroPowerText(markup: string): string {
  const flat = markup.replace(/\[[xd]\]/gi, '').replace(/\s+/g, ' ').trim();
  const collection = cardCollectionText(cardTextWithoutRepeat(flat));
  return tightCardPunctuation(withoutTags(collection).replace(/\s+/g, ' ').trim());
}

/** Tags removed until none is left: one pass over `<<b>b>` would leave one. */
function withoutTags(value: string): string {
  let current = value;
  let previous;
  do {
    previous = current;
    current = current.replace(/<[^>]*>/g, '');
  } while (current !== previous);
  return current;
}

const positiveId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** The Battlegrounds heroes (not their skins) by the dbfId of their hero power. */
function heroesByPower(cards: readonly unknown[]): Map<number, { dbfId: number; name: string }> {
  const heroes = new Map<number, { dbfId: number; name: string }>();
  for (const value of cards) {
    const card = record(value);
    if (!card || card.type !== 'HERO' || card.battlegroundsHero !== true || String(card.id).includes('_SKIN_')) continue;
    if (positiveId(card.heroPowerDbfId) && positiveId(card.dbfId) && typeof card.name === 'string' && card.name.trim()) {
      heroes.set(card.heroPowerDbfId, { dbfId: card.dbfId, name: card.name.trim() });
    }
  }
  return heroes;
}

/** The Battlegrounds hero powers of a HearthstoneJSON `cards.json`, by dbfId. */
export function battlegroundHeroPowersOf(cards: unknown): ReadonlyMap<number, BattlegroundHeroPowerCard> {
  const powers = new Map<number, BattlegroundHeroPowerCard>();
  const heroes = heroesByPower(Array.isArray(cards) ? cards : []);
  for (const value of Array.isArray(cards) ? cards : []) {
    const card = record(value);
    if (!card || card.type !== 'HERO_POWER' || card.set !== 'BATTLEGROUNDS') continue;
    const dbfId = card.dbfId;
    const { id, name, text } = card;
    if (typeof dbfId !== 'number' || !Number.isSafeInteger(dbfId) || dbfId <= 0) continue;
    if (typeof id !== 'string' || typeof name !== 'string' || typeof text !== 'string') continue;
    const words = battlegroundHeroPowerText(text);
    if (!id || !name.trim() || !words) continue;
    const image = `https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/${encodeURIComponent(id)}.png`;
    const hero = heroes.get(dbfId);
    powers.set(dbfId, { cardId: id, name: name.trim(), text: words, image, ...(hero ? { hero } : {}) });
  }
  return powers.size ? powers : NO_POWERS;
}

/**
 * Puts HearthstoneJSON's text into every `hero_power` card of a hero payload (catalog rows, a
 * detail's `libraryHero`), in place: `{ dbf, card: { text, text_gold } }`, with `text` a string
 * or `{ ru }`. Powers HearthstoneJSON does not know keep the source's text. A hero the source has
 * only in English (a new one, `"hero": "Eternus"`) takes its Russian name, and a power the source
 * sends without its card (`card: null`) gets HearthstoneJSON's.
 */
export function withBattlegroundHeroPowerTexts<T>(payload: T, powers: ReadonlyMap<number, BattlegroundHeroPowerCard>): T {
  if (powers.size === 0) return payload;
  const seen = new Set<object>();
  const visit = (value: unknown, depth: number) => {
    if (!value || typeof value !== 'object' || seen.has(value) || depth > 6) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    const node = value as JsonRecord;
    const heroPower = record(node.hero_power);
    const power = powers.get(Number(heroPower?.dbf ?? record(heroPower?.card)?.dbf));
    if (heroPower && power && heroPower.card == null) {
      heroPower.card = { dbf: heroPower.dbf, card_id: power.cardId, name: power.name, text: power.text, image: power.image };
    }
    if (power?.hero && power.hero.dbfId === Number(node.dbfId) && typeof node.hero === 'string' && !/[а-яё]/i.test(node.hero)) {
      node.hero = power.hero.name;
    }
    const card = record(heroPower?.card);
    if (card && power) {
      // A golden text the source words like the plain one is the same text.
      if (typeof card.text_gold === 'string' && card.text_gold === card.text) card.text_gold = power.text;
      const localized = record(card.text);
      if (typeof card.text === 'string') card.text = power.text;
      else if (localized && typeof localized.ru === 'string') card.text = { ...localized, ru: power.text };
    }
    for (const child of Object.values(node)) visit(child, depth + 1);
  };
  visit(payload, 0);
  return payload;
}
