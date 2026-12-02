/** HearthstoneJSON CardClass ids: the catalog sends `multi_class` as these numbers (a multiclass card has no `class`). */
export const CARD_CLASS_BY_ID: Readonly<Record<number, string>> = {
  1: 'DEATHKNIGHT', 2: 'DRUID', 3: 'HUNTER', 4: 'MAGE', 5: 'PALADIN', 6: 'PRIEST', 7: 'ROGUE', 8: 'SHAMAN', 9: 'WARLOCK',
  10: 'WARRIOR', 14: 'DEMONHUNTER',
};

/** A class of a catalog field as its key (`MAGE`): a class id becomes its name, a name is upper-cased; else ''. */
export function cardClassKey(value: unknown): string {
  return typeof value === 'number' ? CARD_CLASS_BY_ID[value] ?? '' : String(value ?? '').trim().toUpperCase();
}
