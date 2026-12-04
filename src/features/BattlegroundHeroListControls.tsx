import { LayoutGrid, Rows3, Table2 } from 'lucide-react';
import type { HeroListState } from './battlegroundHeroListState';

/** The view and order controls of the hero ranking (BattlegroundHeroTierList.tsx). */
export function HeroViewControl({ state }: { state: HeroListState }) {
  return (
    <fieldset className="bg-heroes-control-group bg-heroes-control-group--view">
      <legend>Вид списка</legend>
      <div className="bg-heroes-segmented bg-heroes-view-toggle">
        <button type="button" aria-pressed={state.view === 'list'} aria-label="Показать списком" title="Список"
          onClick={() => state.setView('list')}>
          <Rows3 aria-hidden="true" />
          <span>Список</span>
        </button>
        <button type="button" aria-pressed={state.view === 'grid'} aria-label="Показать карточками" title="Карточки"
          onClick={() => state.setView('grid')}>
          <LayoutGrid aria-hidden="true" />
          <span>Карточки</span>
        </button>
        <button type="button" aria-pressed={state.view === 'table'} aria-label="Показать таблицей" title="Таблица"
          onClick={() => state.setView('table')}>
          <Table2 aria-hidden="true" />
          <span>Таблица</span>
        </button>
      </div>
    </fieldset>
  );
}

export const VIEW_EXPLANATION = {
  list: 'Справа среднее место: зелёным лучшая четверть списка, красным худшая.',
  grid: 'На карточках указаны среднее место и частота выбора героя.',
  table: 'Таблица объединяет силу героя, состав и распределение мест в одной строке.',
} as const;

const LIST_SORTS = [['tier', 'Тир'], ['averagePlace', 'Место'], ['pickRate', 'Выбор']] as const;

/** The list view's order: by tier (the sections), or one list by average place or pick rate; a second press reverses. */
export function HeroListSort({ state }: { state: HeroListState }) {
  return (
    <div className="bg-heroes-sort" role="group" aria-label="Сортировка" data-tour-id="bg-heroes-metrics">
      <span aria-hidden="true">Сортировка</span>
      {LIST_SORTS.map(([key, label]) => (
        <button key={key} type="button" aria-pressed={state.sortKey === key} onClick={() => state.onSort(key)}>
          {label}{state.sortKey === key && key !== 'tier' ? (state.sortDirection === 'asc' ? ' ↑' : ' ↓') : ''}
        </button>
      ))}
    </div>
  );
}
