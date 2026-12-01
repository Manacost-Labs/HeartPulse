import CardPreviewTooltip from '../CardPreviewTooltip';
import './FunDeckCardPreview.css';

/**
 * The deck views' card preview with its plate-less styles: one lazy chunk, fetched on the first hover or focus, so
 * neither the tooltip nor its styles weigh on the first load of the fun decks, an archetype or a card page.
 */
export default CardPreviewTooltip;
