import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import {
  CABINET_LOW_SAMPLE,
  DEFAULT_HERO_SORT,
  heroTopHalfRate,
  nextHeroSort,
  sortHeroes,
  type HeroSort,
  type HeroSortKey,
} from '../../model/cabinetBattlegrounds';
import { cabinetHref, type CabinetFilters } from '../../model/cabinetRoutes';
import { cardImageUrl, formatNumber, formatPercent, formatSigned } from '../../model/format';
import { heroPickRate } from '../../model/heroTable';
import type { GlobalAvailability, HeroStats } from '../../model/stats';
import { VsGlobal } from '../VsGlobal';
import './CabinetBattlegrounds.css';

export type CabinetKpi = { id: string; label: string; value: string; tone?: 'better' | 'worse'; compare?: ReactNode };

export const signTone = (value: number | null) => (!value ? undefined : value > 0 ? 'better' as const : 'worse' as const);

/** The page's key numbers in one row of plates; a number shown here is not repeated below. */
export function CabinetKpis({ items, label }: { items: readonly CabinetKpi[]; label: string }) {
  return (
    <dl className="player-cabinet-kpis" aria-label={label}>
      {items.map(item => (
        <div key={item.id}>
          <dt>{item.label}</dt>
          <dd><span data-tone={item.tone}>{item.value}</span>{item.compare}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Why the «в среднем по данным Hearthpulse» values are missing; nothing when they are shown or never exist. */
export function CabinetGlobalNote({ availability }: { availability: GlobalAvailability }) {
  if (availability === 'available' || availability === 'none') return null;
  return (
    <p className="player-cabinet-note">
      {availability === 'subscription'
        ? <>Сравнение со всеми игроками открывает <a href="/?login#account-access">подписка на разделы Полей сражений</a>.</>
        : 'Общая статистика сейчас недоступна, поэтому сравнения скрыты.'}
    </p>
  );
}

const MAX_TURNS = 15;

/**
 * Combat win rate per tavern turn as columns on one 0–100% scale: the dashed
 * rule is 50%, a gold tick the global value of that turn. A turn with fewer
 * than three combats is muted; it is a guess, not a trend.
 */
export function CabinetCombatTurns({ own, global, label }: {
  own: ReadonlyArray<{ turn: number; winrate: number; rounds: number }>;
  global: ReadonlyArray<{ turn: number; winrate: number }> | null;
  label: string;
}) {
  const turns = own.filter(point => point.turn >= 1 && point.turn <= MAX_TURNS);
  const globalByTurn = new Map(global?.map(point => [point.turn, point.winrate]) ?? []);
  const describe = turns.map(point => `ход ${point.turn}: ${formatPercent(point.winrate)} из ${point.rounds}`
    + (globalByTurn.has(point.turn) ? `, в среднем ${formatPercent(globalByTurn.get(point.turn) ?? null)}` : '')).join('; ');
  return (
    <figure className="player-cabinet-turns" role="img" aria-label={`${label}: ${describe}`}>
      <ol className="player-cabinet-turns__columns" style={{ gridTemplateColumns: `repeat(${turns.length}, minmax(0, 1fr))` }}>
        {turns.map(point => {
          const average = globalByTurn.get(point.turn);
          return (
            <li key={point.turn} data-low={point.rounds < CABINET_LOW_SAMPLE || undefined}
              title={`Ход ${point.turn}: ${formatPercent(point.winrate)}, боёв ${point.rounds}`}>
              <span className="player-cabinet-turns__value" data-tone={point.winrate >= 50 ? 'better' : 'worse'}>
                {formatNumber(point.winrate, 0)}
              </span>
              <span className="player-cabinet-turns__track">
                <span className="player-cabinet-turns__bar" data-tone={point.winrate >= 50 ? 'better' : 'worse'}
                  style={{ blockSize: `${Math.max(2, point.winrate)}%` }} />
                {average !== undefined ? <span className="player-cabinet-turns__global" style={{ insetBlockEnd: `${average}%` }} /> : null}
              </span>
              <span className="player-cabinet-turns__turn">{point.turn}</span>
            </li>
          );
        })}
      </ol>
      <figcaption className="player-cabinet-legend">
        <span>Ход таверны, % побед в бою</span>
        {globalByTurn.size ? <span><i className="player-cabinet-legend__global" aria-hidden="true" />в среднем по данным Hearthpulse</span> : null}
      </figcaption>
    </figure>
  );
}

type Column = { key: HeroSortKey; label: string };

function SortHeader({ column, sort, onSort }: { column: Column; sort: HeroSort; onSort: (key: HeroSortKey) => void }) {
  const active = sort.key === column.key;
  const Icon = !active ? ArrowUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => onSort(column.key)}>{column.label}<Icon size={13} aria-hidden="true" /></button>
    </th>
  );
}

/**
 * Every hero of the answer in a table the player sorts by any number; the
 * whole row opens the hero's page with the same filters (combats by turn live
 * there). Heroes with fewer
 * than three games stay in the list, muted.
 */
export function CabinetHeroTable({ heroes, names, duos, withGlobal, filters }: {
  heroes: readonly HeroStats[];
  names: Record<string, string>;
  duos: boolean;
  withGlobal: boolean;
  filters: Pick<CabinetFilters, 'period' | 'duos' | 'mmr'>;
}) {
  const [sort, setSort] = useState<HeroSort>(DEFAULT_HERO_SORT);
  const rows = useMemo(() => sortHeroes(heroes, sort), [heroes, sort]);
  const columns: Column[] = [
    { key: 'games', label: 'Игр' },
    { key: 'averagePlacement', label: 'Среднее место' },
    { key: 'top4', label: duos ? 'Топ-2' : 'Топ-4' },
    { key: 'netRating', label: 'Рейтинг' },
    { key: 'pickRate', label: 'Выбор' },
  ];
  const onSort = (key: HeroSortKey) => setSort(current => nextHeroSort(current, key));
  const hrefFilters = { period: filters.period, duos: filters.duos || null, mmr: filters.mmr };
  return (
    <div className="player-cabinet-table" role="region" aria-label="Таблица героев" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Герой</th>
            {columns.map(column => <SortHeader key={column.key} column={column} sort={sort} onSort={onSort} />)}
          </tr>
        </thead>
        <tbody>
          {rows.map(hero => {
            const name = names[hero.heroCardId] ?? hero.heroCardId;
            const pick = heroPickRate(hero);
            return (
              <tr key={hero.heroCardId} data-low={hero.games < CABINET_LOW_SAMPLE || undefined}>
                <th scope="row">
                  <a href={cabinetHref({ section: 'battlegrounds', heroCardId: hero.heroCardId }, hrefFilters)}>
                    <img src={cardImageUrl(hero.heroCardId)} alt="" width={40} height={40} loading="lazy" decoding="async" />
                    <span>{name}</span>
                  </a>
                </th>
                <td>{formatNumber(hero.games)}</td>
                <td>
                  {formatNumber(hero.averagePlacement, 2)}
                  {withGlobal ? <VsGlobal own={hero.averagePlacement} global={hero.global?.averagePlacement ?? null} digits={2} lowerIsBetter /> : null}
                </td>
                <td>{formatPercent(heroTopHalfRate(hero))}</td>
                <td data-tone={signTone(hero.netRating)}>{formatSigned(hero.netRating)}</td>
                <td>
                  {pick === null ? '—' : formatPercent(pick)}
                  {withGlobal ? <VsGlobal own={pick} global={hero.global?.pickRatePercent ?? null} unit="%" /> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
