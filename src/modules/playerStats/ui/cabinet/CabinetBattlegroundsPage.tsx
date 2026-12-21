import { ArrowRight, BarChart3, History, LineChart, Swords, Trophy } from 'lucide-react';
import { gameStatsFromPayload, gameStatsUrl } from '../../api/gameStatsApi';
import { useCabinetFilters } from '../../hooks/useCabinetFilters';
import { useCabinetQuery } from '../../hooks/useCabinetQuery';
import { battlegroundsGamesAsHistory } from '../../model/cabinetBattlegrounds';
import { cabinetHref, type CabinetFilters as Filters } from '../../model/cabinetRoutes';
import { formatDuration, formatNumber, formatPercent, formatSigned } from '../../model/format';
import type { BattlegroundsStats } from '../../model/stats';
import { PlacementBars } from '../PlacementBars';
import { RatingTimeline } from '../RatingTimeline';
import { CabinetGameRow } from './CabinetGameRow';
import { useCabinet } from './CabinetContext';
import { CabinetGlobalNote, CabinetHeroTable, CabinetKpis, signTone, type CabinetKpi } from './CabinetBattlegroundsParts';
import { CabinetEmpty, CabinetError, CabinetFilters, CabinetPageHeader, CabinetSection, CabinetSkeleton } from './CabinetParts';

const parseBattlegrounds = (payload: unknown) => gameStatsFromPayload(payload, 'battlegrounds') as BattlegroundsStats | null;

function summaryKpis(stats: BattlegroundsStats): CabinetKpi[] {
  const { summary } = stats;
  const items: CabinetKpi[] = [
    { id: 'games', label: 'Игр', value: formatNumber(stats.games) },
    { id: 'average', label: 'Среднее место', value: formatNumber(summary.averagePlacement, 2) },
    { id: 'top', label: stats.duos ? 'Топ-2' : 'Топ-4', value: formatPercent(summary.top4Rate) },
    { id: 'first', label: 'Первых мест', value: formatNumber(summary.firstPlaces) },
  ];
  if (summary.currentRating !== null) items.push({ id: 'rating', label: 'Рейтинг сейчас', value: formatNumber(summary.currentRating) });
  if (summary.ratingChange !== null) {
    items.push({ id: 'change', label: 'Изменение', value: formatSigned(summary.ratingChange), tone: signTone(summary.ratingChange) });
  }
  // The best rating equal to the current one would show the same number twice.
  if (summary.highestRating !== null && summary.highestRating !== summary.currentRating) items.push({ id: 'best', label: 'Лучший рейтинг', value: formatNumber(summary.highestRating) });
  items.push({ id: 'time', label: 'В игре', value: formatDuration(summary.timePlayedSeconds) });
  return items;
}

/** The page body for one answer; exported for the markup tests and Storybook. */
export function CabinetBattlegroundsBody({ stats, filters }: { stats: BattlegroundsStats; filters: Filters }) {
  const { modes } = useCabinet();
  // The history's absent `duos` means both, so «Вся история» names Solo explicitly.
  const bracket = { period: filters.period, duos: filters.duos === true };
  if (!stats.games) {
    return modes.battlegrounds ? <CabinetEmpty title="За выбранный период игр нет" resetHref={cabinetHref({ section: 'battlegrounds' })} />
      : <CabinetEmpty title="В этом режиме пока нет игр" text="Сыграйте с запущенным приложением Hearthpulse, и игры появятся здесь." />;
  }
  const withGlobal = stats.global.availability === 'available';
  return (
    <>
      <CabinetSection id="bg-summary" icon={<Trophy size={15} aria-hidden="true" />} eyebrow="Итоги" title="Результаты за период"
        description={stats.duos ? 'Игры вдвоём: место команды из четырёх.' : 'Соло: место из восьми игроков.'}>
        <CabinetKpis items={summaryKpis(stats)} label="Итоги Полей сражений" />
      </CabinetSection>
      <div className="player-cabinet-pair">
        <CabinetSection id="bg-places" icon={<BarChart3 size={15} aria-hidden="true" />} eyebrow="Места" title="Распределение мест"
          description="Доля игр на каждом месте; черта — ваше среднее место.">
          <PlacementBars counts={stats.summary.placements} average={stats.summary.averagePlacement} label="Распределение мест" />
        </CabinetSection>
        {stats.ratingSeries.length > 1 ? (
          <CabinetSection id="bg-rating" icon={<LineChart size={15} aria-hidden="true" />} eyebrow="Рейтинг" title="Рейтинг по играм"
            description="После каждой игры; точка открывает героя, место и финальный стол.">
            <RatingTimeline points={stats.ratingSeries} names={stats.cards} cardMeta={stats.cardMeta} />
          </CabinetSection>
        ) : null}
      </div>
      <CabinetSection id="bg-heroes" icon={<Swords size={15} aria-hidden="true" />} eyebrow="Герои" title="Ваши герои"
        description="Нажмите на заголовок столбца, чтобы отсортировать, на строку — чтобы открыть героя.">
        <CabinetGlobalNote availability={stats.global.availability} />
        <CabinetHeroTable heroes={stats.heroes} names={stats.cards} duos={stats.duos} withGlobal={withGlobal} filters={filters} />
      </CabinetSection>
      <CabinetSection id="bg-latest" icon={<History size={15} aria-hidden="true" />} eyebrow="История" title="Последние игры"
        actions={<a className="player-cabinet-link" href={cabinetHref({ section: 'games' }, { ...bracket, mode: 'battlegrounds' })}>
          Вся история<ArrowRight size={15} aria-hidden="true" /></a>}>
        <ul className="player-cabinet-games">
          {battlegroundsGamesAsHistory(stats).map(game => <CabinetGameRow key={game.id} game={game} names={stats.cards} />)}
        </ul>
      </CabinetSection>
    </>
  );
}

/** `/me/battlegrounds/`: summary, places, rating, heroes and latest games (docs/specs/player-stats-pages.md «Поля сражений»). */
export function CabinetBattlegroundsPage() {
  const { filters, setFilters } = useCabinetFilters();
  const url = filters ? gameStatsUrl({ mode: 'battlegrounds', period: filters.period, duos: filters.duos === true, mmr: filters.mmr }) : null;
  const stats = useCabinetQuery(url, parseBattlegrounds);
  // The bracket only changes the comparison, so it is offered only while the comparison is shown.
  const withGlobal = stats.data?.global.availability === 'available';
  return (
    <>
      <CabinetPageHeader eyebrow="Моя статистика" title="Поля сражений"
        description="Места, рейтинг и герои по вашим играм из приложения Hearthpulse." />
      {filters ? (
        <CabinetFilters period={filters.period} onPeriod={period => setFilters({ period })}
          duos={filters.duos === true} onDuos={duos => setFilters({ duos: duos || null })}
          mmr={filters.mmr} onMmr={withGlobal ? mmr => setFilters({ mmr }) : undefined} />
      ) : null}
      <div className="player-cabinet-stack" aria-busy={stats.status === 'loading' || undefined}>
        {stats.status === 'error' ? <CabinetError message={stats.message} onRetry={stats.retry} /> : null}
        {stats.data && filters ? <CabinetBattlegroundsBody stats={stats.data} filters={filters} />
          : stats.status === 'error' ? null : <CabinetSkeleton blocks={4} />}
      </div>
    </>
  );
}
