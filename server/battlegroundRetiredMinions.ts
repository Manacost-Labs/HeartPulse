type JsonRecord = Record<string, unknown>;

const NO_MINIONS: ReadonlySet<number> = new Set();

function record(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;
}

/**
 * Battlegrounds minions the tavern no longer offers, by dbfId (plain and golden), from a HearthstoneJSON
 * `cards.json`: a minion of a tavern tier that is neither in the current pool (`isBattlegroundsPoolMinion`) nor a
 * Timewarped card (`battlegroundsTimewarpCard`, offered by its own shop). A patch that rotates the pool retires them.
 */
export function battlegroundRetiredMinionsOf(cards: unknown): ReadonlySet<number> {
  const retired = new Set<number>();
  for (const value of Array.isArray(cards) ? cards : []) {
    const card = record(value);
    if (!card || card.type !== 'MINION' || card.set !== 'BATTLEGROUNDS' || typeof card.techLevel !== 'number') continue;
    if (card.isBattlegroundsPoolMinion === true || card.battlegroundsTimewarpCard) continue;
    if (typeof card.dbfId === 'number' && Number.isSafeInteger(card.dbfId) && card.dbfId > 0) retired.add(card.dbfId);
  }
  return retired.size ? retired : NO_MINIONS;
}

function buildCardIds(build: JsonRecord): number[] {
  return [build.coreCards, build.additionalCards]
    .flatMap(cards => Array.isArray(cards) ? cards : [])
    .map(card => Number(record(card)?.dbfId));
}

/**
 * A build list made before the current patch: at least half of its builds use a minion the tavern no longer offers.
 * A source publishes its builds for a new patch days after it (HSReplay); until then its list is the old one.
 * `builds` is a list of builds or a tier-list answer (`{ tiers: { S: [...] } }`).
 */
export function battlegroundBuildsOutdated(builds: unknown, retired: ReadonlySet<number>): boolean {
  const rows = Array.isArray(builds)
    ? builds
    : Object.values(record(record(builds)?.tiers) ?? {}).flatMap(tier => Array.isArray(tier) ? tier : []);
  const parsed = rows.map(record).filter((row): row is JsonRecord => row !== null);
  if (retired.size === 0 || parsed.length === 0) return false;
  const stale = parsed.filter(build => buildCardIds(build).some(dbfId => retired.has(dbfId))).length;
  return stale * 2 >= parsed.length;
}
