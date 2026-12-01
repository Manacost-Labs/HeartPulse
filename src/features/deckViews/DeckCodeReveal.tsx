import { ChevronDown } from 'lucide-react';
import './DeckCodeReveal.css';

/**
 * The deck code as text, folded under «Показать код» next to the copy button: the raw base64 is no part of the
 * card's look, yet it stays in the HTML (selectable by hand where the clipboard fails, readable without a script).
 * No hooks, so server components (the deck pages) render it too.
 */
export function DeckCodeReveal({ deckCode, codeClassName }: { deckCode: string; codeClassName?: string }) {
  return (
    <details className="deck-code-reveal">
      <summary>
        <span className="deck-code-reveal__show">Показать код</span><span className="deck-code-reveal__hide">Скрыть код</span>
        <ChevronDown aria-hidden="true" size={14} />
      </summary>
      <code className={codeClassName}>{deckCode}</code>
    </details>
  );
}
