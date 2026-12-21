/**
 * Server-side Battlegrounds minion board metadata contracts and visible-board
 * card-ID extraction from sanitized `.hpr` streams (`L PLAY` minions only).
 *
 * Kept equal to the client keyword list in `src/shared/ui/minionBoardModel.ts`
 * (`tests/minion-board-model.test.ts` verifies equality).
 */

export const MINION_KEYWORDS = [
  'TAUNT',
  'DIVINE_SHIELD',
  'REBORN',
  'WINDFURY',
  'MEGA_WINDFURY',
  'POISONOUS',
  'VENOMOUS',
  'STEALTH',
  'FROZEN',
  'IMMUNE',
  'SILENCED',
  'UNTARGETABLE',
  'DEATHRATTLE',
  'TRIGGER',
] as const;

export type MinionKeyword = typeof MINION_KEYWORDS[number];

export type BoardCardMeta = {
  baseAttack?: number;
  baseHealth?: number;
  goldenBaseAttack?: number;
  goldenBaseHealth?: number;
  legendary?: boolean;
  tier?: number;
  mechanics?: readonly MinionKeyword[];
};

/**
 * Extracts card IDs of local `L PLAY` minions on the player's final Battlegrounds
 * board from sanitized `.hpr` lines, snapshotting at the start of the final combat.
 * Never reads opponent, Bob, partner, hand or secret zones.
 */
export function extractBgFinalBoardCardIdsFromHpr(lines: readonly string[]): string[] {
  const board = new Map<string, string>();
  let combatSnapshot: string[] | null = null;
  let foughtAfterLastTavern = false;

  for (const line of lines) {
    if (!line || line.startsWith('G ')) continue;
    const tokens = line.split(' ');
    const record = tokens[0];
    if (record === 'T') {
      foughtAfterLastTavern = false;
    } else if (record === 'F') {
      combatSnapshot = [...board.values()].slice(0, 7);
      foughtAfterLastTavern = true;
    } else if (record === 'E') {
      const [, id, side, zone, , cardId, cardType] = tokens;
      if (side !== 'L' || zone !== 'PLAY' || cardType !== 'MINION' || !cardId || cardId === '-') {
        board.delete(id);
      } else {
        board.set(id, cardId);
      }
    } else if (record === 'X' || record === 'Y') {
      board.delete(tokens[1]);
    }
  }

  if (foughtAfterLastTavern && combatSnapshot && combatSnapshot.length > 0) return combatSnapshot;
  const current = [...board.values()].slice(0, 7);
  return current.length > 0 ? current : (combatSnapshot ?? []);
}
