import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Info } from 'lucide-react';
import { cabinetHref } from '../../../model/cabinetRoutes';
import {
  DEFAULT_SORT_DIRECTION,
  sortDeckRows,
  type CabinetDeckRow,
  type DeckSortKey,
  type SortDirection,
  formatPlayedDay,
} from '../../../model/constructedCabinet';
import { classIconUrl, formatPercent, pluralGames } from '../../../model/format';
import type { StatsPeriod } from '../../../model/stats';
import { CabinetCopyDeckCode } from './CabinetCopyDeckCode';

const COLUMNS: ReadonlyArray<{ key: DeckSortKey; label: string }> = [
  { key: 'name', label: 'Колода' },
  { key: 'games', label: 'Игр' },
  { key: 'winrate', label: 'Винрейт' },
  { key: 'lastPlayed', label: 'Дата' },
];
const SORT_WORDS: Record<SortDirection, string> = { asc: 'по возрастанию', desc: 'по убыванию' };
const LOW_SAMPLE_HINT = 'Меньше 5 игр: винрейт неточный';

/** A win rate as a number: the tone says better or worse than 50% once the sample means anything. */
export const toneWord = (tone: number, low = false) => (low || tone === 0 ? undefined : tone > 0 ? 'better' as const : 'worse' as const);

function DeckRow({ row, format, period, compare }: { row: CabinetDeckRow; format: 'standard' | 'wild'; period: StatsPeriod; compare: boolean }) {
  const content = (
    <>
      <img className="player-cabinet-deck__icon" src={classIconUrl(row.playerClass)} alt="" width={36} height={36} loading="lazy" decoding="async" />
      <span className="player-cabinet-deck__name">
        <strong>{row.title}</strong>
        <small>{row.subtitle}</small>
      </span>
      <span className="player-cabinet-deck__games">
        {pluralGames(row.games)}
        {row.low ? <span role="img" aria-label={LOW_SAMPLE_HINT} title={LOW_SAMPLE_HINT}><Info size={13} aria-hidden="true" /></span> : null}
      </span>
      <span className="player-cabinet-deck__rate">
        <strong data-tone={toneWord(row.tone, row.low)}>{formatPercent(row.rate)}</strong>
        <small>{row.wins}–{row.losses}</small>
        {compare && row.globalRate !== null ? <small>в среднем {formatPercent(row.globalRate)}</small> : null}
      </span>
      <time className="player-cabinet-deck__date" dateTime={new Date(row.lastPlayedAt).toISOString()}>{formatPlayedDay(row.lastPlayedAt)}</time>
    </>
  );
  return (
    <li className="player-cabinet-deck" data-low={row.low || undefined}>
      {row.id ? <a className="player-cabinet-deck__main" href={cabinetHref({ section: format, deckId: row.id }, { period })}>{content}</a>
        : <div className="player-cabinet-deck__main">{content}</div>}
      {row.deckCode ? <CabinetCopyDeckCode code={row.deckCode} deckTitle={row.title} /> : <span aria-hidden="true" />}
    </li>
  );
}

/**
 * The account's decks of one format, sortable by any column; each row opens
 * the deck's page, the copy button takes its code. `compare` adds the
 * archetype's average win rate when the account may see it.
 */
export function CabinetDeckTable({ rows, format, period, compare }: {
  rows: readonly CabinetDeckRow[]; format: 'standard' | 'wild'; period: StatsPeriod; compare: boolean;
}) {
  const [sort, setSort] = useState<{ key: DeckSortKey; direction: SortDirection }>({ key: 'games', direction: 'desc' });
  const sorted = useMemo(() => sortDeckRows(rows, sort.key, sort.direction), [rows, sort]);
  const choose = (key: DeckSortKey) => setSort(current => (current.key === key
    ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
    : { key, direction: DEFAULT_SORT_DIRECTION[key] }));
  return (
    <div className="player-cabinet-decks">
      <div className="player-cabinet-decks__sort" role="group" aria-label="Сортировка колод">
        {COLUMNS.map(column => {
          const active = sort.key === column.key;
          const Arrow = sort.direction === 'asc' ? ArrowUp : ArrowDown;
          return (
            <button key={column.key} type="button" data-column={column.key} aria-pressed={active} onClick={() => choose(column.key)}
              aria-label={active ? `${column.label}: сортировка ${SORT_WORDS[sort.direction]}` : `Сортировать по столбцу «${column.label}»`}>
              {column.label}{active ? <Arrow size={14} aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>
      <ul className="player-cabinet-decks__list" aria-label="Колоды">
        {sorted.map(row => <DeckRow key={row.key} row={row} format={format} period={period} compare={compare} />)}
      </ul>
    </div>
  );
}
