import { LoadingBlock } from '../../shared/ui/LoadingSurface';
import { LoadingText } from '../../shared/ui/LoadingShapes';
import '../funDecks/FunDeckLayouts.css';
import './DeckCodeReveal.css';

/** The folded deck code of a build («Показать код», DeckCodeReveal), as a text-shaped placeholder of the same line. */
export function DeckCodeSkeleton() {
  return <div className="deck-code-reveal__placeholder"><LoadingText className="archetype-skeleton__words">Показать код</LoadingText></div>;
}

/**
 * Placeholder of a tile column: the same shell the loaded deck has while its list loads. `funDeck`: a fun deck's
 * tile, its four numbers in two pairs and the date of its data over the code.
 */
export function TileSkeleton({ code = false, funDeck = false }: { code?: boolean; funDeck?: boolean }) {
  return <div className="fun-deck-tiles fun-deck-tiles--loading" aria-hidden="true">
    <div className="fun-deck-tiles__head"><LoadingBlock className="fun-deck-skeleton-icon" /><div><LoadingBlock /><LoadingBlock /></div></div>
    <LoadingBlock className={funDeck ? 'fun-deck-tiles-skeleton-stats fun-deck-tiles-skeleton-stats--pairs' : 'fun-deck-tiles-skeleton-stats'} />
    <LoadingBlock className="fun-deck-tiles-skeleton-why" />
    <div className="fun-deck-tiles__deck"><div className="fun-deck-layout-state fun-deck-layout-state--tiles" /></div>
    <div className="fun-deck-tiles__foot">
      {funDeck ? <p className="fun-deck-tiles__date"><LoadingText>Данные на 20 октября 2026 г.</LoadingText></p> : null}
      {code || funDeck ? <DeckCodeSkeleton /> : null}<LoadingBlock className="fun-deck-tiles-skeleton-copy" />
    </div>
  </div>;
}

export function RowSkeleton({ code = false }: { code?: boolean }) {
  return <div className="fun-deck-rowcard fun-deck-rowcard--loading" aria-hidden="true">
    <LoadingBlock className="fun-deck-rows-skeleton-top" />
    <div className="fun-deck-rowcard__deck"><div className="fun-deck-layout-state fun-deck-layout-state--rows" /></div>
    {code ? <div className="fun-deck-rowcard__code"><DeckCodeSkeleton /></div> : null}
  </div>;
}
