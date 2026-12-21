import {
  normalizeMinionKeywords,
  type BoardMinionCard,
  type MinionKeyword,
} from './minionBoardModel';

export type HprFinalBoardMinion = {
  cardId: string;
  attack: number;
  health: number;
  maxHealth: number;
  damage: number;
  golden: boolean;
  tier: number | null;
  keywords: MinionKeyword[];
};

type TrackedMinion = {
  id: string;
  pos: number;
  cardId: string;
  attack: number;
  maxHealth: number;
  damage: number;
  golden: boolean;
  tier: number | null;
  keywords: Set<MinionKeyword>;
};

const TAG_TO_KEYWORD: Record<string, MinionKeyword> = {
  TAUNT: 'TAUNT',
  DIVINE_SHIELD: 'DIVINE_SHIELD',
  REBORN: 'REBORN',
  POISONOUS: 'POISONOUS',
  VENOMOUS: 'VENOMOUS',
  WINDFURY: 'WINDFURY',
  MEGA_WINDFURY: 'MEGA_WINDFURY',
  STEALTH: 'STEALTH',
  FROZEN: 'FROZEN',
  IMMUNE: 'IMMUNE',
  SILENCED: 'SILENCED',
  DEATHRATTLE: 'DEATHRATTLE',
  TRIGGER_VISUAL: 'TRIGGER',
  ELUSIVE: 'UNTARGETABLE',
  CANT_BE_TARGETED_BY_SPELLS: 'UNTARGETABLE',
};

function applyTag(minion: TrackedMinion, tag: string, rawValue: string): void {
  const num = Number(rawValue);
  if (!Number.isFinite(num)) return;
  if (tag === 'ATK') minion.attack = Math.max(0, Math.trunc(num));
  else if (tag === 'HEALTH') minion.maxHealth = Math.max(0, Math.trunc(num));
  else if (tag === 'DAMAGE') minion.damage = Math.max(0, Math.trunc(num));
  else if (tag === 'PREMIUM') minion.golden = num > 0;
  else if (tag === 'TECH_LEVEL') minion.tier = num >= 1 && num <= 7 ? Math.trunc(num) : null;
  else if (Object.hasOwn(TAG_TO_KEYWORD, tag)) {
    const keyword = TAG_TO_KEYWORD[tag];
    if (num > 0) minion.keywords.add(keyword);
    else minion.keywords.delete(keyword);
  }
}

function snapshotBoard(board: Map<string, TrackedMinion>): HprFinalBoardMinion[] {
  return [...board.values()]
    .sort((left, right) => left.pos - right.pos || Number(left.id) - Number(right.id))
    .slice(0, 7)
    .map(minion => ({
      cardId: minion.cardId,
      attack: minion.attack,
      health: Math.max(0, minion.maxHealth - minion.damage),
      maxHealth: minion.maxHealth,
      damage: minion.damage,
      golden: minion.golden,
      tier: minion.tier,
      keywords: normalizeMinionKeywords([...minion.keywords]),
    }));
}

/**
 * Extracts the local player's final Battlegrounds board from sanitized `.hpr`
 * event lines. Reads only `L PLAY` minion entities (never opponent, Bob,
 * partner, hand or secret zones) and snapshots at the start of the final combat
 * before combat deaths strip keywords or destroy minions.
 */
export function extractBgFinalBoardFromHpr(lines: readonly string[]): HprFinalBoardMinion[] {
  const board = new Map<string, TrackedMinion>();
  let combatSnapshot: HprFinalBoardMinion[] | null = null;
  let foughtAfterLastTavern = false;

  for (const line of lines) {
    if (!line || line.startsWith('G ')) continue;
    const tokens = line.split(' ');
    const record = tokens[0];
    if (record === 'T') {
      foughtAfterLastTavern = false;
    } else if (record === 'F') {
      combatSnapshot = snapshotBoard(board);
      foughtAfterLastTavern = true;
    } else if (record === 'E') {
      const [, id, side, zone, pos, cardId, cardType, ...rest] = tokens;
      if (side !== 'L' || zone !== 'PLAY' || cardType !== 'MINION' || !cardId || cardId === '-') {
        board.delete(id);
        continue;
      }
      const existing = board.get(id);
      const minion: TrackedMinion = existing && existing.cardId === cardId
        ? { ...existing, pos: Number(pos) || existing.pos }
        : { id, pos: Number(pos) || 0, cardId, attack: 0, maxHealth: 0, damage: 0, golden: false, tier: null, keywords: new Set() };
      for (const pair of rest) {
        const eq = pair.indexOf('=');
        if (eq > 0) applyTag(minion, pair.slice(0, eq), pair.slice(eq + 1));
      }
      board.set(id, minion);
    } else if (record === 'V') {
      const minion = board.get(tokens[1]);
      if (minion && tokens[2] && tokens[3] !== undefined) applyTag(minion, tokens[2], tokens[3]);
    } else if (record === 'Z') {
      const minion = board.get(tokens[1]);
      const pos = Number(tokens[2]);
      if (minion && Number.isFinite(pos)) minion.pos = pos;
    } else if (record === 'X' || record === 'Y') {
      board.delete(tokens[1]);
    }
  }

  if (foughtAfterLastTavern && combatSnapshot && combatSnapshot.length > 0) return combatSnapshot;
  const current = snapshotBoard(board);
  return current.length > 0 ? current : (combatSnapshot ?? []);
}

export type HeaderFinalBoardItem = {
  cardId: string;
  name: string;
  attack: number;
  health: number;
  golden: boolean;
  keywords?: readonly string[];
};

/**
 * Merges the replay header's `finalBoard` with live entity tags recovered from
 * the sanitized `.hpr` stream, preserving the header's order and stats while
 * filling in golden, keywords, damage and tier when the header omitted them.
 */
export function mergeFinalBoardWithHpr(
  headerBoard: readonly HeaderFinalBoardItem[],
  hprBoard: readonly HprFinalBoardMinion[],
  resolveName: (cardId: string) => string,
): BoardMinionCard[] {
  if (!headerBoard.length) {
    return hprBoard.map(item => ({
      cardId: item.cardId,
      name: resolveName(item.cardId),
      attack: item.attack,
      health: item.health,
      golden: item.golden,
      damaged: item.damage > 0,
      tier: item.tier,
      keywords: item.keywords,
    }));
  }

  const used = new Set<number>();
  const takeMatch = (cardId: string, golden: boolean): HprFinalBoardMinion | null => {
    for (const strict of [true, false]) {
      for (let i = 0; i < hprBoard.length; i += 1) {
        if (used.has(i)) continue;
        const candidate = hprBoard[i];
        if (candidate.cardId === cardId && (!strict || candidate.golden === golden)) {
          used.add(i);
          return candidate;
        }
      }
    }
    return null;
  };

  return headerBoard.map(item => {
    const matched = takeMatch(item.cardId, item.golden);
    const keywords = normalizeMinionKeywords([...(item.keywords ?? []), ...(matched?.keywords ?? [])]);
    return {
      cardId: item.cardId,
      name: item.name,
      attack: item.attack,
      health: item.health,
      golden: item.golden || Boolean(matched?.golden),
      damaged: matched ? matched.damage > 0 : false,
      tier: matched?.tier ?? null,
      keywords,
    };
  });
}
