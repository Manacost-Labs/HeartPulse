import { Info } from 'lucide-react';
import type { WinrateRow } from '../../../model/constructedCabinet';
import { CLASS_LABELS, classIconUrl, formatPercent, pluralGames } from '../../../model/format';
import { toneWord } from './CabinetDeckTable';

const LOW_SAMPLE_HINT = 'Меньше 5 игр: винрейт неточный';

/** The bar grows from the 50% rule to the win rate: right and green above, left and red below. */
function Bar({ rate, tone }: { rate: number | null; tone: number }) {
  if (rate === null) return <span className="player-cabinet-wr__bar" aria-hidden="true" />;
  const from = Math.min(rate, 50);
  const size = Math.abs(rate - 50);
  return (
    <span className="player-cabinet-wr__bar" aria-hidden="true">
      <span style={{ left: `${from}%`, width: `${size}%` }} data-tone={rate >= 50 ? 'better' : 'worse'} data-muted={tone === 0 || undefined} />
    </span>
  );
}

/**
 * Win rate against each opponent (class or archetype): icon, name, a bar from
 * 50%, the rate and the record. With `href`, each row opens the games behind it.
 */
export function CabinetWinrateRows({ rows, label, href, showClass = false }: {
  rows: readonly WinrateRow[]; label: string; href?: (row: WinrateRow) => string; showClass?: boolean;
}) {
  return (
    <ul className="player-cabinet-wr" aria-label={label}>
      {rows.map(row => {
        const content = (
          <>
            <img src={classIconUrl(row.playerClass)} alt="" width={28} height={28} loading="lazy" decoding="async" />
            <span className="player-cabinet-wr__name">
              <strong>{row.label}</strong>
              {showClass ? <small>{CLASS_LABELS[row.playerClass]}</small> : null}
            </span>
            <Bar rate={row.rate} tone={row.tone} />
            <strong className="player-cabinet-wr__rate" data-tone={toneWord(row.tone, row.low)}>{formatPercent(row.rate)}</strong>
            <small className="player-cabinet-wr__games">
              {row.wins}–{row.games - row.wins} · {pluralGames(row.games)}
              {row.low ? <span role="img" aria-label={LOW_SAMPLE_HINT} title={LOW_SAMPLE_HINT}><Info size={12} aria-hidden="true" /></span> : null}
            </small>
          </>
        );
        return (
          <li key={row.key} data-low={row.low || undefined}>
            {href ? <a className="player-cabinet-wr__row" href={href(row)}>{content}</a> : <div className="player-cabinet-wr__row">{content}</div>}
          </li>
        );
      })}
    </ul>
  );
}
