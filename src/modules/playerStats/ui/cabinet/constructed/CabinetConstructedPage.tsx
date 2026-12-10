import { useMemo, type ReactNode } from 'react';
import { ArrowRight, Grid3x3, History, Layers, Swords, Trophy, TrendingUp } from 'lucide-react';
import { useGameHistory } from '../../../hooks/cabinetData';
import { useCabinetFilters } from '../../../hooks/useCabinetFilters';
import { useConstructedStats } from '../../../hooks/useConstructedStats';
import type { GameHistoryPage } from '../../../model/cabinet';
import { DEFAULT_CABINET_FILTERS, cabinetHref, type CabinetFilters as Filters } from '../../../model/cabinetRoutes';
import { cabinetDeckRows, firstCoinSplit, opponentArchetypeRows } from '../../../model/constructedCabinet';
import { winrateTone } from '../../../model/profileView';
import { MODE_LABELS, formatDuration, formatNumber, formatPercent, rankLabel } from '../../../model/format';
import type { ConstructedStats } from '../../../model/stats';
import { RankTimeline } from '../../RankTimeline';
import { CabinetGameRow } from '../CabinetGameRow';
import { CabinetEmpty, CabinetError, CabinetFilters, CabinetPageHeader, CabinetSection, CabinetSkeleton } from '../CabinetParts';
import { CabinetDeckTable, toneWord } from './CabinetDeckTable';
import { CabinetWinrateRows } from './CabinetWinrateRows';
import './CabinetConstructed.css';

type Format = 'standard' | 'wild';
type Metric = { label: string; value: string; caption?: string; tone?: 'better' | 'worse' };
/** Rows of «Последние игры» on a mode or deck page; the rest is one link away in История игр. */
const LATEST_ROWS = 10;
const FORMAT_GENITIVE: Record<Format, string> = { standard: 'Стандарта', wild: 'Вольного' };

/**
 * The constructed answer's numbers in one row of tiles; a number without data
 * is left out. A deck page leaves out the rank: it belongs to the account, not the deck.
 */
export function constructedMetrics(stats: Pick<ConstructedStats, 'games' | 'summary'>, { rank = true } = {}): Metric[] {
  const { summary } = stats;
  const metrics: Metric[] = [
    { label: 'Винрейт', value: formatPercent(summary.winrate), tone: toneWord(winrateTone(summary.winrate)),
      caption: `${formatNumber(summary.wins)}–${formatNumber(summary.losses)}${summary.ties ? `–${formatNumber(summary.ties)}` : ''}` },
    { label: 'Игр', value: formatNumber(stats.games), caption: summary.rankedGames < stats.games ? `рейтинговых ${formatNumber(summary.rankedGames)}` : undefined },
  ];
  if (rank && summary.currentRank) {
    const best = rankLabel(summary.bestRank);
    metrics.push({ label: 'Ранг сейчас', value: rankLabel(summary.currentRank), caption: best !== rankLabel(summary.currentRank) ? `лучший: ${best}` : undefined });
  }
  for (const side of firstCoinSplit(summary)) {
    metrics.push({ label: side.label, value: formatPercent(side.rate), tone: toneWord(side.tone), caption: `${side.wins}–${side.games - side.wins}` });
  }
  if (summary.averageDurationSeconds !== null) {
    metrics.push({ label: 'Средняя игра', value: formatDuration(summary.averageDurationSeconds),
      caption: summary.averageTurns === null ? undefined : `${formatNumber(summary.averageTurns, 1)} хода` });
  }
  metrics.push({ label: 'Время в игре', value: formatDuration(summary.timePlayedSeconds) });
  return metrics;
}

export function CabinetMetrics({ metrics }: { metrics: readonly Metric[] }) {
  return (
    <dl className="player-cabinet-kpis">
      {metrics.map(metric => (
        <div key={metric.label}>
          <dt>{metric.label}</dt>
          <dd data-tone={metric.tone}>{metric.value}</dd>
          {metric.caption ? <dd className="player-cabinet-kpis__caption">{metric.caption}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

/** Why the «в среднем» numbers are missing: the paid section's subscription (Wild uses Standard's) or a source down. */
export function CabinetCompareNote({ availability }: { availability: ConstructedStats['global']['availability'] }) {
  if (availability === 'subscription') {
    return <p className="player-cabinet-muted">Сравнение со всеми игроками открывает <a className="player-cabinet-link" href="/?login#account-access">подписка на разделы Стандарта</a>.</p>;
  }
  return availability === 'unavailable' ? <p className="player-cabinet-muted">Общая статистика сейчас недоступна, поэтому сравнения скрыты.</p> : null;
}

/** «Последние игры» of a mode or a deck from the game history: rows open `/me/games/<id>/`; a deck's rows name the opponent. */
export function CabinetLatestGames({ id, title, history, allHref, allLabel, opponentFirst = false }: {
  id: string; title: string; history: { data: GameHistoryPage | null; status: string; retry: () => void; message?: string }; allHref: string;
  allLabel: string; opponentFirst?: boolean;
}) {
  const games = history.data?.games.slice(0, LATEST_ROWS) ?? [];
  return (
    <CabinetSection id={id} icon={<History size={15} aria-hidden="true" />} eyebrow="История" title={title}
      actions={<a className="player-cabinet-link" href={allHref}>{allLabel}<ArrowRight size={15} aria-hidden="true" /></a>}>
      {history.status === 'error' && !history.data ? <CabinetError message={history.message ?? 'Не удалось загрузить игры'} onRetry={history.retry} />
        : !history.data ? <CabinetSkeleton blocks={1} />
          : games.length ? (
            <ul className="player-cabinet-games">
              {games.map(game => <CabinetGameRow key={game.id} game={game} names={history.data?.cards ?? {}} opponentFirst={opponentFirst} />)}
            </ul>
          ) : <p className="player-cabinet-muted">Игр нет.</p>}
    </CabinetSection>
  );
}

/**
 * The body of `/me/standard/` and `/me/wild/` for one answer: numbers, rank
 * line, decks, matchups, opponent archetypes and the latest games.
 * `matchupGrid` is the heat grid of the account's statistics views
 * (`src/features/playerStats`), passed in by the page's composition.
 */
export function CabinetConstructedBody({ stats, format, filters, history, matchupGrid }: {
  stats: ConstructedStats; format: Format; filters: Filters;
  history: { data: GameHistoryPage | null; status: string; retry: () => void; message?: string };
  matchupGrid?: (stats: ConstructedStats) => ReactNode;
}) {
  const decks = useMemo(() => cabinetDeckRows(stats), [stats]);
  const opponents = useMemo(() => opponentArchetypeRows(stats), [stats]);
  const compare = stats.global.availability === 'available';
  return (
    <>
      <CabinetSection id="cabinet-constructed-summary" icon={<Trophy size={15} aria-hidden="true" />} eyebrow="Итоги" title="Результаты за период"
        description={stats.summary.first.games + stats.summary.coin.games > 0 ? 'Первый ход и монета — по играм, где трекер записал очерёдность.' : undefined}>
        <CabinetMetrics metrics={constructedMetrics(stats)} />
      </CabinetSection>
      {stats.rankSeries.length > 1 ? (
        <CabinetSection id="cabinet-constructed-rank" icon={<TrendingUp size={15} aria-hidden="true" />} eyebrow="Ранг" title="Прогресс по рангу"
          description="Ранг после каждой рейтинговой игры, до 500 последних. Наведите на линию или выберите игру стрелками.">
          <RankTimeline points={stats.rankSeries} />
        </CabinetSection>
      ) : null}
      <CabinetSection id="cabinet-constructed-decks" icon={<Layers size={15} aria-hidden="true" />} eyebrow="Колоды" title="Мои колоды"
        description="Нажмите на колоду, чтобы открыть её статистику: винрейт по играм, матчапы и игры колоды.">
        <CabinetCompareNote availability={stats.global.availability} />
        <CabinetDeckTable rows={decks} format={format} period={filters.period} compare={compare} />
      </CabinetSection>
      {matchupGrid && stats.opponentClasses.length ? (
        <CabinetSection id="cabinet-constructed-matchups" icon={<Grid3x3 size={15} aria-hidden="true" />} eyebrow="Матчапы" title="Ваш класс против классов соперников"
          description="Цвет — насколько винрейт выше или ниже 50%; меньше 5 игр — без цвета. Мелкая цифра — число игр.">
          <div className="player-cabinet-heat">{matchupGrid(stats)}</div>
        </CabinetSection>
      ) : null}
      {opponents.length ? (
        <CabinetSection id="cabinet-constructed-opponents" icon={<Swords size={15} aria-hidden="true" />} eyebrow="Соперники" title="Архетипы соперников"
          description="Все игры за период, где трекер узнал архетип соперника.">
          <CabinetWinrateRows rows={opponents} label="Архетипы соперников" showClass />
        </CabinetSection>
      ) : null}
      <CabinetLatestGames id="cabinet-constructed-latest" title="Последние игры" history={history}
        allHref={cabinetHref({ section: 'games' }, { mode: format, period: filters.period })} allLabel="Вся история" />
    </>
  );
}

/** `/me/standard/` or `/me/wild/` (docs/specs/player-stats-pages.md «Стандарт / Вольный»). */
export function CabinetConstructedPage({ format, matchupGrid }: { format: Format; matchupGrid?: (stats: ConstructedStats) => ReactNode }) {
  const { filters, setFilters } = useCabinetFilters();
  const stats = useConstructedStats(format, filters);
  const history = useGameHistory(filters ? { ...DEFAULT_CABINET_FILTERS, period: filters.period, mode: format } : null);
  return (
    <>
      <CabinetPageHeader eyebrow="Моя статистика" title={MODE_LABELS[format]}
        description={`Ваши игры ${FORMAT_GENITIVE[format]}: ранг, колоды, матчапы и последние игры.`} />
      {filters ? <CabinetFilters period={filters.period} onPeriod={period => setFilters({ period })} /> : null}
      <div className="player-cabinet-stack" aria-busy={stats.status === 'loading' || undefined}>
        {stats.status === 'error' ? <CabinetError message={stats.message} onRetry={stats.retry} /> : null}
        {stats.data && filters ? (stats.data.games > 0
          ? <CabinetConstructedBody stats={stats.data} format={format} filters={filters} history={history} matchupGrid={matchupGrid} />
          : <CabinetEmpty title={filters.period === 'all' ? 'В этом режиме пока нет игр' : 'За выбранный период игр нет'}
            resetHref={filters.period === 'all' ? undefined : cabinetHref({ section: format })} />)
          : stats.status === 'error' ? null : <CabinetSkeleton />}
      </div>
    </>
  );
}
