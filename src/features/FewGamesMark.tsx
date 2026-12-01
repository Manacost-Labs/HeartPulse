import { fewGames, fewGamesTitle } from './constructedStatFormat';
import './FewGamesMark.css';

/**
 * «мало игр» beside a game count below `FEW_GAMES`: the row keeps its place in the ranking, the reader learns
 * its numbers are a rough estimate; the tooltip names the count. Nothing for a larger or unknown count.
 */
export function FewGamesMark({ games }: { games: number | null | undefined }) {
  if (!fewGames(games)) return null;
  return <span className="few-games-mark" title={fewGamesTitle(games as number)}>мало игр</span>;
}
