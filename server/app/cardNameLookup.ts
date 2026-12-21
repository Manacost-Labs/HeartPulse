import type { BoardCardMeta, MinionKeyword } from '../../shared/minionBoard.js';

const CACHE_TTL_MS = 24 * 60 * 60_000;
const FAILURE_RETRY_MS = 10 * 60_000;
const CARD_ID = /^[A-Za-z0-9_]{2,64}$/;

type RawCard = {
  id?: unknown;
  name?: unknown;
  dbfId?: unknown;
  attack?: unknown;
  health?: unknown;
  rarity?: unknown;
  techLevel?: unknown;
  mechanics?: unknown;
  battlegroundsPremiumDbfId?: unknown;
};

function nonNegInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function printedMechanics(raw: unknown): MinionKeyword[] {
  if (!Array.isArray(raw)) return [];
  const out: MinionKeyword[] = [];
  if (raw.includes('DEATHRATTLE')) out.push('DEATHRATTLE');
  if (raw.includes('TRIGGER_VISUAL')) out.push('TRIGGER');
  return out;
}

/**
 * Russian card names and lightweight board metadata by card id from
 * HearthstoneJSON, loaded once a day on first use. A failed download is retried
 * after ten minutes and meanwhile answers empty.
 */
export function createCardNameLookup(options: { url: string; fetchJson?: (url: string) => Promise<unknown>; now?: () => number }) {
  const now = options.now ?? Date.now;
  const fetchJson = options.fetchJson ?? (async (url: string) => {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ManacostArena/1.0)' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`HearthstoneJSON returned HTTP ${response.status}`);
    return response.json();
  });
  let names: Map<string, string> | null = null;
  // Deck codes name cards by dbf id; the year in review and chat commands read them through this map.
  let idsByDbf = new Map<number, string>();
  let dbfById = new Map<string, number>();
  let metaById = new Map<string, BoardCardMeta>();
  let expiresAt = 0;
  let pending: Promise<Map<string, string>> | null = null;

  function buildMeta(list: RawCard[]): Map<string, BoardCardMeta> {
    const statsByDbf = new Map<number, { attack?: number; health?: number }>();
    for (const card of list) {
      if (Number.isSafeInteger(card?.dbfId) && (card.dbfId as number) > 0) {
        statsByDbf.set(card.dbfId as number, { attack: nonNegInt(card.attack), health: nonNegInt(card.health) });
      }
    }
    const next = new Map<string, BoardCardMeta>();
    for (const card of list) {
      if (typeof card?.id !== 'string' || !CARD_ID.test(card.id)) continue;
      const baseAttack = nonNegInt(card.attack);
      const baseHealth = nonNegInt(card.health);
      const mechanics = printedMechanics(card.mechanics);
      const legendary = card.rarity === 'LEGENDARY';
      const tier = typeof card.techLevel === 'number' && Number.isInteger(card.techLevel) && card.techLevel >= 1 && card.techLevel <= 7
        ? card.techLevel : undefined;
      if (baseAttack === undefined && baseHealth === undefined && !legendary && tier === undefined && mechanics.length === 0) continue;
      const premiumDbf = Number.isSafeInteger(card.battlegroundsPremiumDbfId) ? (card.battlegroundsPremiumDbfId as number) : 0;
      const premium = premiumDbf > 0 ? statsByDbf.get(premiumDbf) : undefined;
      next.set(card.id, {
        ...(baseAttack !== undefined ? { baseAttack } : {}),
        ...(baseHealth !== undefined ? { baseHealth } : {}),
        ...(premium?.attack !== undefined ? { goldenBaseAttack: premium.attack } : {}),
        ...(premium?.health !== undefined ? { goldenBaseHealth: premium.health } : {}),
        ...(legendary ? { legendary: true } : {}),
        ...(tier !== undefined ? { tier } : {}),
        ...(mechanics.length ? { mechanics } : {}),
      });
    }
    return next;
  }

  async function load(): Promise<Map<string, string>> {
    if (names && expiresAt > now()) return names;
    pending ??= fetchJson(options.url).then(payload => {
      const list = Array.isArray(payload) ? (payload as RawCard[]) : [];
      const next = new Map<string, string>();
      const nextByDbf = new Map<number, string>();
      const nextDbfById = new Map<string, number>();
      for (const card of list) {
        const id = card?.id;
        const name = card?.name;
        const dbfId = card?.dbfId;
        if (typeof id === 'string' && CARD_ID.test(id) && typeof name === 'string' && name) {
          next.set(id, name);
          if (Number.isSafeInteger(dbfId) && (dbfId as number) > 0) {
            nextByDbf.set(dbfId as number, id);
            nextDbfById.set(id, dbfId as number);
          }
        }
      }
      names = next;
      idsByDbf = nextByDbf;
      dbfById = nextDbfById;
      metaById = buildMeta(list);
      expiresAt = now() + CACHE_TTL_MS;
      return next;
    }).catch(() => {
      names = names ?? new Map();
      expiresAt = now() + FAILURE_RETRY_MS;
      return names;
    }).finally(() => {
      pending = null;
    });
    return pending;
  }

  const lookup = async (cardIds: string[]): Promise<Record<string, string>> => {
    const map = await load();
    return Object.fromEntries(cardIds.flatMap(id => (map.has(id) ? [[id, map.get(id) as string]] : [])));
  };
  /** Card ids of deck dbf ids (unknown ids are left out). */
  const cardIdsByDbf = async (dbfIds: number[]): Promise<Record<number, string>> => {
    await load();
    return Object.fromEntries(dbfIds.flatMap(dbfId => (idsByDbf.has(dbfId) ? [[dbfId, idsByDbf.get(dbfId) as string]] : [])));
  };
  /** The dbf id of a card id (a hero for a deck code), or null. */
  const dbfIdOf = async (cardId: string): Promise<number | null> => {
    await load();
    return dbfById.get(cardId) ?? null;
  };
  /** Printed base stats, rarity, tavern tier and Deathrattle/Trigger icons for board minions. */
  const cardMeta = async (cardIds: string[]): Promise<Record<string, BoardCardMeta>> => {
    await load();
    return Object.fromEntries(cardIds.flatMap(id => (metaById.has(id) ? [[id, metaById.get(id) as BoardCardMeta]] : [])));
  };
  return Object.assign(lookup, { cardIdsByDbf, dbfIdOf, cardMeta });
}
