import { useMemo } from 'react';
import { ArrowLeft, Shield, Swords, Trophy, TrendingUp } from 'lucide-react';
import { useDeckStats, useGameHistory } from '../../../hooks/cabinetData';
import { useCabinetFilters } from '../../../hooks/useCabinetFilters';
import type { DeckStatsAnswer, GameHistoryPage } from '../../../model/cabinet';
import { DEFAULT_CABINET_FILTERS, cabinetHref, type CabinetFilters as Filters } from '../../../model/cabinetRoutes';
import {
  deckGlobalRate,
  deckWinrateLine,
  formatPlayedDay,
  opponentArchetypeRows,
  opponentClassRows,
  type DeckLinePoint,
} from '../../../model/constructedCabinet';
import { CLASS_LABELS, MODE_LABELS, formatGameDate, formatPercent, pluralGames } from '../../../model/format';
import { GameTimeline } from '../../GameTimeline';
import { CabinetEmpty, CabinetError, CabinetFilters, CabinetPageHeader, CabinetSection, CabinetSkeleton } from '../CabinetParts';
import { CabinetCompareNote, CabinetLatestGames, CabinetMetrics, constructedMetrics } from './CabinetConstructedPage';
import { CabinetCopyDeckCode } from './CabinetCopyDeckCode';
import { CabinetWinrateRows } from './CabinetWinrateRows';
import './CabinetConstructed.css';

type Format = 'standard' | 'wild';
type Deck = NonNullable<DeckStatsAnswer['deck']>;
const RESULT = { win: 'Победа', loss: 'Поражение', tie: 'Ничья' } as const;

const deckTitle = (deck: Deck) => deck.deckName ?? deck.archetype ?? CLASS_LABELS[deck.playerClass];
const deckSubtitle = (deck: Deck) => [CLASS_LABELS[deck.playerClass], deck.deckName ? deck.archetype : null].filter(Boolean).join(' · ');

function WinrateLine({ points }: { points: DeckLinePoint[] }) {
  return (
    <GameTimeline points={points} label={`Винрейт колоды после каждой из ${points.length} последних игр`} formatValue={value => formatPercent(Math.round(value))}
      describe={point => `${formatGameDate(point.startedAt)}: ${RESULT[point.result]}, винрейт ${formatPercent(point.value)}`}
      renderCard={point => (
        <div className="player-stats-timeline__card-head">
          <div><small>{formatGameDate(point.startedAt)}</small><strong>{formatPercent(point.value)}</strong></div>
          <dl>
            <div><dt>Итог</dt><dd data-tone={point.result === 'win' ? 'better' : 'worse'}>{RESULT[point.result]}</dd></div>
          </dl>
        </div>
      )} />
  );
}

/**
 * The body of `/me/<format>/decks/<id>/` for one answer: numbers with the
 * archetype's average, the win rate line, opponents by class (each opening
 * the deck's games against that class) and archetype, and the deck's games.
 */
export function CabinetDeckBody({ answer, deck, format, deckId, filters, history }: {
  answer: DeckStatsAnswer; deck: Deck; format: Format; deckId: string; filters: Filters;
  history: { data: GameHistoryPage | null; status: string; retry: () => void; message?: string };
}) {
  const line = useMemo(() => deckWinrateLine(deck, answer.recentGames), [deck, answer.recentGames]);
  const classes = useMemo(() => opponentClassRows(answer), [answer]);
  const archetypes = useMemo(() => opponentArchetypeRows(answer.recentGames), [answer.recentGames]);
  const global = answer.global.availability === 'available' ? deckGlobalRate(answer, deck) : null;
  const metrics = constructedMetrics(answer, { rank: false });
  if (global !== null) metrics.splice(1, 0, { label: 'Архетип в среднем', value: formatPercent(global), caption: 'по данным Hearthpulse' });
  const gamesHref = (opponentClass: Filters['opponentClass'] = null) =>
    cabinetHref({ section: 'games' }, { mode: format, deckId, opponentClass, period: filters.period });
  return (
    <>
      <CabinetSection id="cabinet-deck-summary" icon={<Trophy size={15} aria-hidden="true" />} eyebrow="Итоги" title="Результаты колоды"
        description={`Последняя игра: ${formatPlayedDay(deck.lastPlayedAt)}.`}>
        <CabinetMetrics metrics={metrics} />
        <CabinetCompareNote availability={answer.global.availability} />
      </CabinetSection>
      {line.length ? (
        <CabinetSection id="cabinet-deck-trend" icon={<TrendingUp size={15} aria-hidden="true" />} eyebrow="Динамика" title="Винрейт колоды"
          description="Винрейт за период после каждой из последних игр колоды (до 50).">
          <WinrateLine points={line} />
        </CabinetSection>
      ) : null}
      <CabinetSection id="cabinet-deck-classes" icon={<Shield size={15} aria-hidden="true" />} eyebrow="Матчапы" title="Против классов"
        description="Нажмите на класс, чтобы открыть игры колоды против него. Меньше 5 игр — без цвета.">
        <CabinetWinrateRows rows={classes} label="Винрейт против классов" href={row => gamesHref(row.playerClass)} />
      </CabinetSection>
      {archetypes.rows.length ? (
        <CabinetSection id="cabinet-deck-archetypes" icon={<Swords size={15} aria-hidden="true" />} eyebrow="Соперники" title="Против архетипов"
          description={`По последним ${archetypes.sample} играм колоды: архетип соперника трекер узнаёт не в каждой игре.`}>
          <CabinetWinrateRows rows={archetypes.rows} label="Винрейт против архетипов" showClass />
        </CabinetSection>
      ) : null}
      <CabinetLatestGames id="cabinet-deck-games" title="Игры колоды" history={history} allHref={gamesHref()}
        allLabel={history.data && history.data.pagination.totalItems > 0 ? `Все ${pluralGames(history.data.pagination.totalItems)}` : 'Все игры колоды'} />
    </>
  );
}

/** `/me/<format>/decks/<deckId>/` (docs/specs/player-stats-pages.md «Deck»). `deckId` is checked by the route. */
export function CabinetDeckPage({ format, deckId }: { format: Format; deckId: string }) {
  const { filters, setFilters } = useCabinetFilters();
  const answer = useDeckStats(format, deckId, filters);
  const history = useGameHistory(filters ? { ...DEFAULT_CABINET_FILTERS, period: filters.period, mode: format, deckId } : null);
  const deck = answer.data?.deck ?? null;
  const back = cabinetHref({ section: format }, { period: filters?.period });
  return (
    <>
      <CabinetPageHeader eyebrow={`${MODE_LABELS[format]} · колода`} title={deck ? deckTitle(deck) : 'Колода'}
        description={deck ? deckSubtitle(deck) : undefined}
        actions={<>
          {deck?.deckCode ? <CabinetCopyDeckCode code={deck.deckCode} deckTitle={deckTitle(deck)} labelled /> : null}
          <a className="player-cabinet-link" href={back}><ArrowLeft size={15} aria-hidden="true" />Все колоды</a>
        </>} />
      {filters ? <CabinetFilters period={filters.period} onPeriod={period => setFilters({ period })} /> : null}
      <div className="player-cabinet-stack" aria-busy={answer.status === 'loading' || undefined}>
        {answer.status === 'error' ? <CabinetError message={answer.message} onRetry={answer.retry} /> : null}
        {answer.data && filters ? (deck
          ? <CabinetDeckBody answer={answer.data} deck={deck} format={format} deckId={deckId} filters={filters} history={history} />
          : filters.period === 'all'
            ? <CabinetEmpty title="Колода не найдена" text="В ваших играх нет этой колоды: возможно, ссылка устарела." />
            : <CabinetEmpty title="За выбранный период игр нет" resetHref={cabinetHref({ section: format, deckId })} />)
          : answer.status === 'error' ? null : <CabinetSkeleton />}
      </div>
    </>
  );
}
