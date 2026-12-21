import { enrichBoardMinion, type BoardCardMeta } from '../../../shared/ui/minionBoardModel';
import { MinionBoardRow } from '../../../shared/ui/MinionBoardRow';
import type { BoardMinion } from '../model/stats';

/** The final board in Mino style: framed oval portraits with stat colours, keywords and full-card previews. */
export function MinionBoard({ board, names, cardMeta, size = 'md' }: {
  board: readonly BoardMinion[];
  names: Record<string, string>;
  cardMeta?: Record<string, BoardCardMeta>;
  size?: 'sm' | 'md';
}) {
  if (!board.length) return null;
  const minions = board.map(minion => enrichBoardMinion({
    cardId: minion.cardId,
    name: names[minion.cardId] ?? minion.cardId,
    attack: minion.attack,
    health: minion.health,
    golden: minion.golden,
    keywords: minion.keywords,
  }, cardMeta?.[minion.cardId]));
  return (
    <MinionBoardRow
      minions={minions}
      size={size}
      interactive={size !== 'sm'}
      label="Финальная доска"
      className={`player-stats-board player-stats-board--${size}`}
    />
  );
}
