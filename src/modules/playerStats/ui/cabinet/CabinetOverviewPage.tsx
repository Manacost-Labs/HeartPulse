import { useMemo } from 'react';
import { Activity, ArrowRight, History, LayoutGrid } from 'lucide-react';
import { useStatsOverview } from '../../hooks/cabinetData';
import { useCabinetFilters } from '../../hooks/useCabinetFilters';
import type { OverviewBattlegrounds, OverviewConstructed, StatsOverview } from '../../model/cabinet';
import { cabinetHref, type CabinetFilters as Filters } from '../../model/cabinetRoutes';
import { CLASS_LABELS, MODE_LABELS, formatGameDate, formatNumber, formatPercent, formatSigned, rankLabel } from '../../model/format';
import type { PlayerStatsMode } from '../../model/stats';
import { GameTimeline } from '../GameTimeline';
import { CabinetGameRow } from './CabinetGameRow';
import { useCabinet } from './CabinetContext';
import { CabinetEmpty, CabinetError, CabinetFilters, CabinetPageHeader, CabinetSection, CabinetSkeleton } from './CabinetParts';

type Metric = { label: string; value: string; tone?: 'better' | 'worse' };

const toneOf = (value: number | null) => (value === null || value === 0 ? undefined : value > 0 ? 'better' as const : 'worse' as const);

function battlegroundsMetrics(mode: OverviewBattlegrounds): Metric[] {
  return [
    { label: 'Игр', value: formatNumber(mode.games) },
    { label: 'Среднее место', value: formatNumber(mode.averagePlacement, 2) },
    { label: 'Топ-4', value: formatPercent(mode.top4Rate) },
    { label: 'Рейтинг', value: formatNumber(mode.currentRating) },
    { label: 'Изменение', value: formatSigned(mode.ratingChange), tone: toneOf(mode.ratingChange) },
  ];
}

function constructedMetrics(mode: OverviewConstructed): Metric[] {
  return [
    { label: 'Игр', value: formatNumber(mode.games) },
    { label: 'Винрейт', value: formatPercent(mode.winrate), tone: mode.winrate === null ? undefined : toneOf(mode.winrate - 50) },
    { label: 'Ранг сейчас', value: rankLabel(mode.currentRank) },
    { label: 'Лучший ранг', value: rankLabel(mode.bestRank) },
  ];
}

function arenaMetrics(arena: StatsOverview['arena']): Metric[] {
  const best = arena.bestRun;
  return [
    { label: 'Забегов', value: formatNumber(arena.runs) },
    { label: 'Среднее побед', value: formatNumber(arena.averageWins, 2) },
    { label: 'Лучший забег', value: best ? `${best.wins}–${best.losses}, ${CLASS_LABELS[best.playerClass]}` : '—' },
    { label: 'Винрейт игр', value: formatPercent(arena.gameWinrate), tone: arena.gameWinrate === null ? undefined : toneOf(arena.gameWinrate - 50) },
  ];
}

function ModeCard({ mode, games, played, metrics, extra, filters }: {
  mode: PlayerStatsMode; games: number; played: number; metrics: Metric[]; extra?: string | null; filters: Filters;
}) {
  return (
    <li>
      <a className="player-cabinet-mode" data-mode={mode} href={cabinetHref({ section: mode }, { period: filters.period })}>
        <span className="player-cabinet-mode__head">
          <img src={`/menu/icons/mode-${mode}-80.webp`} alt="" width={36} height={36} loading="lazy" decoding="async" />
          <strong>{MODE_LABELS[mode]}</strong>
          <ArrowRight size={16} aria-hidden="true" />
        </span>
        {games > 0 ? (
          <dl>
            {metrics.map(metric => (
              <div key={metric.label}><dt>{metric.label}</dt><dd data-tone={metric.tone}>{metric.value}</dd></div>
            ))}
          </dl>
        ) : <span className="player-cabinet-muted">{played > 0 ? 'Нет игр за период' : 'Пока нет игр'}</span>}
        {extra ? <small className="player-cabinet-mode__extra">{extra}</small> : null}
      </a>
    </li>
  );
}

function Trend({ title, points, format }: {
  title: string; points: Array<{ startedAt: number; value: number }>; format: (value: number) => string;
}) {
  const timeline = useMemo(() => points.map(point => ({ ...point, id: String(point.startedAt) })), [points]);
  return (
    <figure className="player-cabinet-trend">
      <figcaption>{title}</figcaption>
      <GameTimeline points={timeline} label={`${title}: ${points.length} игр`} formatValue={format}
        describe={point => `${formatGameDate(point.startedAt)}: ${format(point.value)}`}
        renderCard={point => (
          <div className="player-stats-timeline__card-head">
            <div><small>{formatGameDate(point.startedAt)}</small><strong>{format(point.value)}</strong></div>
          </div>
        )} />
    </figure>
  );
}

const rankFromValue = (value: number) => rankLabel({ starLevel: Math.round(value / 4), stars: 0, legendRank: null });

export function CabinetOverviewBody({ overview, filters }: { overview: StatsOverview; filters: Filters }) {
  const { modes } = useCabinet();
  const trends = [
    overview.battlegrounds.series.length > 1 && <Trend key="bg" title="Рейтинг Полей сражений"
      points={overview.battlegrounds.series.map(point => ({ startedAt: point.startedAt, value: point.rating }))}
      format={value => formatNumber(Math.round(value))} />,
    overview.standard.series.length > 1 && <Trend key="standard" title="Ранг в Стандарте" points={overview.standard.series} format={rankFromValue} />,
    overview.wild.series.length > 1 && <Trend key="wild" title="Ранг в Вольном" points={overview.wild.series} format={rankFromValue} />,
  ].filter(Boolean);
  // Solo leads; an account that played only Duos in the period sees its Duos numbers instead.
  const soloShown = overview.battlegrounds.games > 0 || overview.duos.games === 0;
  const battlegrounds = soloShown ? overview.battlegrounds : overview.duos;
  const duos = !soloShown ? 'Только дуо' : overview.duos.games > 0
    ? `Дуо: ${formatNumber(overview.duos.games)} игр, среднее место ${formatNumber(overview.duos.averagePlacement, 2)}` : null;
  return (
    <>
      <CabinetSection id="cabinet-modes" icon={<LayoutGrid size={15} aria-hidden="true" />} eyebrow="Режимы" title="Коротко по режимам"
        description="Нажмите на режим, чтобы открыть его подробную статистику.">
        <ul className="player-cabinet-modes">
          <ModeCard mode="battlegrounds" games={overview.battlegrounds.games + overview.duos.games} played={modes.battlegrounds}
            metrics={battlegroundsMetrics(battlegrounds)} extra={duos} filters={filters} />
          <ModeCard mode="standard" games={overview.standard.games} played={modes.standard} metrics={constructedMetrics(overview.standard)} filters={filters} />
          <ModeCard mode="wild" games={overview.wild.games} played={modes.wild} metrics={constructedMetrics(overview.wild)} filters={filters} />
          <ModeCard mode="arena" games={overview.arena.games} played={modes.arena} metrics={arenaMetrics(overview.arena)} filters={filters} />
        </ul>
      </CabinetSection>
      {trends.length ? (
        <CabinetSection id="cabinet-trends" icon={<Activity size={15} aria-hidden="true" />} eyebrow="Динамика" title="Рейтинг и ранг"
          description="После каждой игры, до 100 последних.">
          <div className="player-cabinet-trends">{trends}</div>
        </CabinetSection>
      ) : null}
      <CabinetSection id="cabinet-latest" icon={<History size={15} aria-hidden="true" />} eyebrow="История" title="Последние игры"
        actions={<a className="player-cabinet-link" href={cabinetHref({ section: 'games' }, { period: filters.period })}>Вся история<ArrowRight size={15} aria-hidden="true" /></a>}>
        {overview.latestGames.length ? (
          <ul className="player-cabinet-games">
            {overview.latestGames.map(game => <CabinetGameRow key={game.id} game={game} names={overview.cards} />)}
          </ul>
        ) : <CabinetEmpty title="За выбранный период игр нет" resetHref={cabinetHref({ section: 'overview' })} />}
      </CabinetSection>
    </>
  );
}

/** `/me/`: every mode in short, the rating and rank trend and the latest games (docs/specs/player-stats-pages.md «Обзор»). */
export function CabinetOverviewPage() {
  const { filters, setFilters } = useCabinetFilters();
  const overview = useStatsOverview(filters);
  return (
    <>
      <CabinetPageHeader eyebrow="Моя статистика" title="Обзор" description="Все режимы за выбранный период: игры, результаты и динамика." />
      {filters ? <CabinetFilters period={filters.period} onPeriod={period => setFilters({ period })} /> : null}
      <div className="player-cabinet-stack" aria-busy={overview.status === 'loading' || undefined}>
        {overview.status === 'error' ? <CabinetError message={overview.message} onRetry={overview.retry} /> : null}
        {overview.data && filters ? <CabinetOverviewBody overview={overview.data} filters={filters} />
          : overview.status === 'error' ? null : <CabinetSkeleton />}
      </div>
    </>
  );
}
