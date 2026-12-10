import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/**
 * Copies a deck code for the game's «Импорт колоды». `labelled` shows the
 * words (page head); otherwise only the icon with an accessible name (rows).
 */
export function CabinetCopyDeckCode({ code, deckTitle, labelled = false }: { code: string; deckTitle: string; labelled?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return undefined;
    const timer = window.setTimeout(() => setState('idle'), 2_000);
    return () => window.clearTimeout(timer);
  }, [state]);
  const copy = () => {
    if (!navigator.clipboard) {
      setState('failed');
      return;
    }
    navigator.clipboard.writeText(code).then(() => setState('copied'), () => setState('failed'));
  };
  const text = state === 'copied' ? 'Код скопирован' : state === 'failed' ? 'Не удалось скопировать' : 'Скопировать код';
  const Icon = state === 'copied' ? Check : Copy;
  return (
    <button type="button" className={labelled ? 'player-cabinet-button player-cabinet-button--quiet' : 'player-cabinet-deck-copy'}
      aria-label={labelled ? undefined : `${text}: ${deckTitle}`} title={labelled ? undefined : text} onClick={copy}
      data-state={state === 'idle' ? undefined : state}>
      <Icon size={16} aria-hidden="true" />
      {labelled ? <span aria-live="polite">{text}</span> : <span className="player-stats-visually-hidden" aria-live="polite">{state === 'idle' ? '' : text}</span>}
    </button>
  );
}
