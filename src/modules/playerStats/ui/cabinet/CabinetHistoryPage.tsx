import { useMemo, type MouseEvent } from 'react';
import { ChevronLeft, ChevronRight, History, X } from 'lucide-react';
import { useGameHistory } from '../../hooks/cabinetData';
import { useCabinetFilters } from '../../hooks/useCabinetFilters';
import type { GameHistoryPage } from '../../model/cabinet';
import { historyFilters, historyMode, historyModePatch, historyNarrowed, pageWindow } from '../../model/cabinetGames';
import { cabinetHref, type CabinetFilters as Filters } from '../../model/cabinetRoutes';
import { CLASS_LABELS, MODE_LABELS, formatNumber, pluralGames } from '../../model/format';
import type { HearthstoneClass, PlayerStatsMode } from '../../model/stats';
import { CabinetGameRow } from './CabinetGameRow';
import { CabinetEmpty, CabinetError, CabinetFilters, CabinetPageHeader, CabinetSection, CabinetSkeleton } from './CabinetParts';
import './CabinetGames.css';

const MODE_OPTIONS: ReadonlyArray<{ value: PlayerStatsMode | 'all'; label: string }> = [
  { value: 'all', label: 'Все режимы' },
  ...(['battlegrounds', 'standard', 'wild', 'arena'] as const).map(mode => ({ value: mode, label: MODE_LABELS[mode] })),
];
const CLASSES = Object.entries(CLASS_LABELS) as Array<[HearthstoneClass, string]>;

type Patch = (patch: Partial<Filters>) => void;

function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void;
}) {
  return (
    <div className="player-cabinet-segmented" role="group" aria-label={label}>
      {options.map(option => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>
      ))}
    </div>
  );
}

function ClassSelect({ label, value, onChange }: { label: string; value: HearthstoneClass | null; onChange: (value: HearthstoneClass | null) => void }) {
  return (
    <label className="player-cabinet-select">
      <span>{label}</span>
      <select value={value ?? ''} onChange={event => onChange((event.target.value || null) as HearthstoneClass | null)}>
        <option value="">Любой</option>
        {CLASSES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
    </label>
  );
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <button type="button" className="player-cabinet-chip" onClick={onRemove} aria-label={`Убрать фильтр «${label}»`}>
      {label}<X size={14} aria-hidden="true" />
    </button>
  );
}

/**
 * Every filter of `GET /api/account/games`. Mode, Duos and the classes are
 * controls; a hero or a deck arrives from their pages and the game page
 * (`?hero=`, `?deck=`) and shows as a removable chip, since the history has no
 * list of them of its own.
 */
export function CabinetHistoryFilters({ filters, names, setFilters }: {
  filters: Filters; names: { hero: string | null; deck: string | null }; setFilters: Patch;
}) {
  const mode = historyMode(filters);
  return (
    <div className="player-cabinet-filters">
      <CabinetFilters period={filters.period} onPeriod={period => setFilters({ period })} />
      <Segmented label="Режим" value={mode ?? 'all'} options={MODE_OPTIONS}
        onChange={value => setFilters(historyModePatch(filters, value === 'all' ? null : value))} />
      {mode === 'battlegrounds' ? (
        <Segmented label="Соло или дуо" value={filters.duos ? 'duos' : 'any'}
          options={[{ value: 'any', label: 'Соло и дуо' }, { value: 'duos', label: 'Дуо' }]}
          onChange={value => setFilters({ mode: 'battlegrounds', duos: value === 'duos' })} />
      ) : (
        <>
          <ClassSelect label="Мой класс" value={filters.playerClass} onChange={playerClass => setFilters({ playerClass })} />
          <ClassSelect label="Класс соперника" value={filters.opponentClass} onChange={opponentClass => setFilters({ opponentClass })} />
        </>
      )}
      {filters.heroCardId ? <Chip label={`Герой: ${names.hero ?? filters.heroCardId}`} onRemove={() => setFilters({ heroCardId: null })} /> : null}
      {filters.deckId ? <Chip label={`Колода: ${names.deck ?? 'выбранная'}`} onRemove={() => setFilters({ deckId: null })} /> : null}
    </div>
  );
}

function Pagination({ filters, totalPages, onPage }: { filters: Filters; totalPages: number; onPage: (page: number) => void }) {
  if (totalPages <= 1) return null;
  const page = Math.min(filters.page, totalPages);
  const link = (target: number) => ({
    href: cabinetHref({ section: 'games' }, { ...filters, page: target }),
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      onPage(target);
    },
  });
  return (
    <nav className="player-cabinet-pages" aria-label="Страницы истории">
      {page > 1 ? <a {...link(page - 1)} rel="prev"><ChevronLeft size={16} aria-hidden="true" />Назад</a> : null}
      <ol>
        {pageWindow(page, totalPages).map((value, index) => (value === null
          ? <li key={`gap-${index}`} aria-hidden="true">…</li>
          : <li key={value}><a {...link(value)} aria-current={value === page ? 'page' : undefined} aria-label={`Страница ${value}`}>{value}</a></li>))}
      </ol>
      {page < totalPages ? <a {...link(page + 1)} rel="next">Вперёд<ChevronRight size={16} aria-hidden="true" /></a> : null}
    </nav>
  );
}

/** One answer of the history: the count, the rows and the pages. */
export function CabinetHistoryBody({ history, filters, onPage }: { history: GameHistoryPage; filters: Filters; onPage: (page: number) => void }) {
  const { totalItems, totalPages } = history.pagination;
  if (!history.games.length) {
    if (totalItems > 0) {
      return <CabinetEmpty title="На этой странице игр нет" text={<a className="player-cabinet-link" href={cabinetHref({ section: 'games' }, { ...filters, page: 1 })}>
        К первой странице</a>} />;
    }
    return historyNarrowed(filters)
      ? <CabinetEmpty title="За выбранный период игр нет" text="Под эти фильтры не подошла ни одна игра." resetHref={cabinetHref({ section: 'games' })} />
      : <CabinetEmpty title="Пока игр нет" text="Игры появятся здесь после первой партии с запущенным Hearthpulse." />;
  }
  return (
    <CabinetSection id="cabinet-history" icon={<History size={15} aria-hidden="true" />} eyebrow="История" title="Игры"
      description={history.truncated
        ? `Последние ${formatNumber(totalItems)} игр: более старые в истории не показываются.`
        : `${pluralGames(totalItems)}, сначала новые.`}>
      <ul className="player-cabinet-games">
        {history.games.map(game => <CabinetGameRow key={game.id} game={game} names={history.cards} />)}
      </ul>
      <Pagination filters={filters} totalPages={totalPages} onPage={onPage} />
    </CabinetSection>
  );
}

/** The chip names: a hero from the page's `cards`, a deck from its first row. */
function filterNames(history: GameHistoryPage | null, filters: Filters) {
  const deckGame = history?.games.find(game => (game.mode === 'standard' || game.mode === 'wild') && game.deckId === filters.deckId);
  return {
    hero: filters.heroCardId ? history?.cards[filters.heroCardId] ?? null : null,
    deck: deckGame && deckGame.mode !== 'battlegrounds' && deckGame.mode !== 'arena'
      ? deckGame.deckName ?? deckGame.archetype ?? CLASS_LABELS[deckGame.playerClass] : null,
  };
}

/** `/me/games/` (docs/specs/player-stats-pages.md «История игр»): every own game, 20 per page, filters in the address. */
export function CabinetHistoryPage() {
  const { filters: address, setFilters, setPage } = useCabinetFilters();
  const filters = useMemo(() => (address ? historyFilters(address) : null), [address]);
  const history = useGameHistory(filters);
  const goToPage = (page: number) => {
    setPage(page);
    document.getElementById('cabinet-history')?.scrollIntoView({ block: 'start' });
  };
  return (
    <>
      <CabinetPageHeader eyebrow="Моя статистика" title="История игр" description="Все загруженные игры: откройте любую, чтобы увидеть подробности и повтор." />
      {filters ? <CabinetHistoryFilters filters={filters} names={filterNames(history.data, filters)} setFilters={setFilters} /> : null}
      <div className="player-cabinet-stack" aria-busy={history.status === 'loading' || undefined}>
        {history.status === 'error' ? <CabinetError message={history.message} onRetry={history.retry} /> : null}
        {history.data && filters ? <CabinetHistoryBody history={history.data} filters={filters} onPage={goToPage} />
          : history.status === 'error' ? null : <CabinetSkeleton blocks={2} />}
      </div>
    </>
  );
}
