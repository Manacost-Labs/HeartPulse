import type { ReactNode } from 'react';
import { LayoutGrid, List } from 'lucide-react';
import { TierListChoice, TierListChoices } from '../modules/battlegrounds/public';
import {
  TRINKET_MMR_OPTIONS,
  TRINKET_TIME_RANGE_OPTIONS,
  updateTrinketUrlState,
  type TrinketMmr,
  type TrinketTimeRange,
  type TrinketView,
} from './battlegroundTrinkets';
import { BG_RACE_ICON, BG_RACE_NAMES, bgTavernIcon } from './battlegroundTierListItems';
import type { BattlegroundStrategySource, BattlegroundTrinketSize } from './battlegroundTierListState';

export type TierListFilters = { primary?: ReactNode; secondary?: { summary: string; content: ReactNode }; notice?: ReactNode };

/** Race and tavern choices of the minion list; the choices come from the loaded minions. */
export function minionFilters({ races, taverns, race, onRace, tavern, onTavern }: {
  races: string[];
  taverns: string[];
  race: string;
  onRace: (race: string) => void;
  tavern: string;
  onTavern: (tavern: string) => void;
}): TierListFilters {
  return {
    primary: (
      <TierListChoices label="Тип существа" scroll>
        {races.map(entry => (
          <TierListChoice key={entry} active={race === entry} onClick={() => onRace(entry)} label={BG_RACE_NAMES[entry] || entry}>
            {entry !== 'ALL' && BG_RACE_ICON[entry] ? <img src={BG_RACE_ICON[entry]} alt="" width={30} height={30} loading="lazy" /> : entry === 'ALL' ? 'Все' : entry}
          </TierListChoice>
        ))}
      </TierListChoices>
    ),
    secondary: {
      summary: tavern === 'ALL' ? 'Таверна: все' : `Таверна: ${tavern}`,
      content: (
        <TierListChoices label="Таверна" legend>
          {taverns.map(entry => (
            <TierListChoice key={entry} active={tavern === entry} onClick={() => onTavern(entry)}
              label={entry === 'ALL' ? 'Все уровни таверны' : `Уровень таверны ${entry}`}>
              {entry === 'ALL' ? 'Все' : <img src={bgTavernIcon(entry)} alt="" width={30} height={30} loading="lazy" />}
            </TierListChoice>
          ))}
        </TierListChoices>
      ),
    },
  };
}

/** The source of the strategy list; the choice is kept in the address. */
const STRATEGY_SOURCE_LABELS: Record<BattlegroundStrategySource, string> = { firestone: 'Firestone', hsreplay: 'HSReplay' };

/** Picks the strategies source and keeps it in the address. */
function selectStrategySource(entry: BattlegroundStrategySource, onSource: (source: BattlegroundStrategySource) => void): void {
  onSource(entry);
  const params = new URLSearchParams(window.location.search);
  params.set('source', entry);
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params.toString()}`);
}

export function strategyFilters({ source, onSource, outdated = false }: {
  source: BattlegroundStrategySource;
  onSource: (source: BattlegroundStrategySource) => void;
  /** The loaded list is marked `outdated` by the server. */
  outdated?: boolean;
}): TierListFilters {
  return {
    notice: outdated ? <OutdatedStrategiesNote source={source} onSource={onSource} /> : undefined,
    primary: (
      <TierListChoices label="Источник стратегий">
        {(['firestone', 'hsreplay'] as const).map(entry => (
          <TierListChoice key={entry} active={source === entry} onClick={() => selectStrategySource(entry, onSource)}>
            {STRATEGY_SOURCE_LABELS[entry]}
          </TierListChoice>
        ))}
      </TierListChoices>
    ),
  };
}

/**
 * A strategies list made before the current patch (the server marks it `outdated`: most builds use minions the tavern
 * no longer offers). A source publishes its builds for a new patch days after it; the other source may have them.
 */
function OutdatedStrategiesNote({ source, onSource }: {
  source: BattlegroundStrategySource;
  onSource: (source: BattlegroundStrategySource) => void;
}) {
  const other = source === 'hsreplay' ? 'firestone' : 'hsreplay';
  return (
    <p className="bg-tierlist__outdated" role="note">
      Сборки {STRATEGY_SOURCE_LABELS[source]} — с прошлого патча: в большинстве из них есть существа, которых больше нет в таверне.{' '}
      <button type="button" className="bg-tierlist__outdated-action" onClick={() => selectStrategySource(other, onSource)}>
        Показать {STRATEGY_SOURCE_LABELS[other]}
      </button>
    </p>
  );
}

/** Size, view, rating range and period of the trinket list; every choice is kept in the address. */
export function trinketFilters({ sizes, size, onSize, view, onView, mmr, onMmr, timeRange, onTimeRange }: {
  sizes: string[];
  size: BattlegroundTrinketSize;
  onSize: (size: BattlegroundTrinketSize) => void;
  view: TrinketView;
  onView: (view: TrinketView) => void;
  mmr: TrinketMmr;
  onMmr: (mmr: TrinketMmr) => void;
  timeRange: TrinketTimeRange;
  onTimeRange: (timeRange: TrinketTimeRange) => void;
}): TierListFilters {
  const mmrLabel = TRINKET_MMR_OPTIONS.find(option => option.id === mmr)?.label || '';
  const periodLabel = TRINKET_TIME_RANGE_OPTIONS.find(option => option.id === timeRange)?.label || '';
  return {
    primary: (
      <>
        {sizes.length > 1 && <TierListChoices label="Размер аксессуара">
          {sizes.map(rawSize => {
            const entry = rawSize as BattlegroundTrinketSize;
            return (
              <TierListChoice key={entry} active={size === entry} onClick={() => { onSize(entry); updateTrinketUrlState({ size: entry }); }}>
                {entry === 'ALL' ? 'Все' : entry === 'SMALL' ? 'Малые' : 'Большие'}
              </TierListChoice>
            );
          })}
        </TierListChoices>}
        <TierListChoices label="Вид списка">
          <TierListChoice active={view === 'table'} label="Таблица" onClick={() => { onView('table'); updateTrinketUrlState({ view: 'table' }); }}>
            <List aria-hidden="true" />
          </TierListChoice>
          <TierListChoice active={view === 'gallery'} label="Галерея" onClick={() => { onView('gallery'); updateTrinketUrlState({ view: 'gallery' }); }}>
            <LayoutGrid aria-hidden="true" />
          </TierListChoice>
        </TierListChoices>
      </>
    ),
    secondary: {
      summary: `${mmrLabel} · ${periodLabel}`,
      content: (
        <>
          <TierListChoices label="Рейтинг игроков" legend>
            {TRINKET_MMR_OPTIONS.map(option => (
              <TierListChoice key={option.id} active={mmr === option.id}
                onClick={() => { onMmr(option.id); updateTrinketUrlState({ mmr: option.id }); }}>
                {option.label}
              </TierListChoice>
            ))}
          </TierListChoices>
          <TierListChoices label="Период" legend>
            {TRINKET_TIME_RANGE_OPTIONS.map(option => (
              <TierListChoice key={option.id} active={timeRange === option.id}
                onClick={() => { onTimeRange(option.id); updateTrinketUrlState({ timeRange: option.id }); }}>
                {option.label}
              </TierListChoice>
            ))}
          </TierListChoices>
        </>
      ),
    },
  };
}
