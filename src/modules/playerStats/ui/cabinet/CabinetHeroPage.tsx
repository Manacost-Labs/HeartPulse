import { useState } from 'react';
import { ArrowLeft, ArrowRight, BarChart3, History, Swords, Trophy } from 'lucide-react';
import { useGameHistory, useHeroStats } from '../../hooks/cabinetData';
import { useCabinetFilters } from '../../hooks/useCabinetFilters';
import type { GameHistoryPage, HeroStatsAnswer } from '../../model/cabinet';
import { cabinetHref, type CabinetFilters as Filters } from '../../model/cabinetRoutes';
import { cardImageUrl, formatNumber, formatPercent, formatSigned } from '../../model/format';
import { heroPickRate } from '../../model/heroTable';
import type { HeroStats } from '../../model/stats';
import { PlacementBars } from '../PlacementBars';
import { VsGlobal } from '../VsGlobal';
import { CabinetGameRow } from './CabinetGameRow';
import { CabinetCombatTurns, CabinetGlobalNote, CabinetKpis, signTone, type CabinetKpi } from './CabinetBattlegroundsParts';
import { CabinetEmpty, CabinetError, CabinetFilters, CabinetPageHeader, CabinetSection, CabinetSkeleton } from './CabinetParts';

function heroKpis(answer: HeroStatsAnswer, hero: HeroStats, withGlobal: boolean): CabinetKpi[] {
  const pick = heroPickRate(hero);
  const items: CabinetKpi[] = [
    { id: 'games', label: 'Игр', value: formatNumber(hero.games) },
    { id: 'average', label: 'Среднее место', value: formatNumber(hero.averagePlacement, 2),
      compare: withGlobal ? <VsGlobal own={hero.averagePlacement} global={hero.global?.averagePlacement ?? null} digits={2} lowerIsBetter /> : null },
    { id: 'top', label: answer.duos ? 'Топ-2' : 'Топ-4', value: formatPercent(answer.summary.top4Rate) },
    { id: 'first', label: 'Первых мест', value: formatNumber(answer.summary.firstPlaces) },
  ];
  if (hero.netRating !== null) items.push({ id: 'rating', label: 'Рейтинг', value: formatSigned(hero.netRating), tone: signTone(hero.netRating) });
  // Pick rate exists only when the app reported the heroes offered at the start.
  if (pick !== null) {
    items.push({ id: 'pick', label: `Выбор: ${hero.picked} из ${hero.offered}`, value: formatPercent(pick),
      compare: withGlobal ? <VsGlobal own={pick} global={hero.global?.pickRatePercent ?? null} unit="%" /> : null });
  }
  return items;
}

/** The hero's page body for one answer and its first history page; exported for the markup tests and Storybook. */
export function CabinetHeroBody({ answer, games, heroCardId, filters }: {
  answer: HeroStatsAnswer; games: GameHistoryPage | null; heroCardId: string; filters: Filters;
}) {
  const { hero } = answer;
  if (!hero) {
    return <CabinetEmpty title="За выбранный период игр на этом герое нет"
      resetHref={cabinetHref({ section: 'battlegrounds', heroCardId })} />;
  }
  const name = answer.cards[heroCardId] ?? 'Герой';
  const withGlobal = answer.global.availability === 'available';
  const globalPlaces = withGlobal ? hero.global?.placementPercent ?? null : null;
  const globalCombat = withGlobal ? hero.global?.combat ?? null : null;
  const allGames = cabinetHref({ section: 'games' }, { mode: 'battlegrounds', heroCardId, period: filters.period, duos: filters.duos });
  return (
    <>
      <CabinetSection id="hero-summary" icon={<Trophy size={15} aria-hidden="true" />} eyebrow="Итоги" title="Результаты на герое"
        description={answer.duos ? 'Игры вдвоём: место команды из четырёх.' : 'Соло: место из восьми игроков.'}>
        <CabinetGlobalNote availability={answer.global.availability} />
        <div className="player-cabinet-hero-summary">
          <img src={cardImageUrl(heroCardId)} alt="" width={96} height={96} decoding="async" />
          <CabinetKpis items={heroKpis(answer, hero, withGlobal)} label={`Итоги на герое ${name}`} />
        </div>
      </CabinetSection>
      <div className="player-cabinet-pair">
        <CabinetSection id="hero-places" icon={<BarChart3 size={15} aria-hidden="true" />} eyebrow="Места" title="Распределение мест"
          description={globalPlaces ? 'Красное — ваши игры, золотое — в среднем по данным Hearthpulse.' : 'Доля игр на каждом месте; черта — ваше среднее место.'}>
          <PlacementBars counts={hero.placements} global={globalPlaces} average={hero.averagePlacement} label={`Места на ${name}`} />
        </CabinetSection>
        {hero.combat.length ? (
          <CabinetSection id="hero-combat" icon={<Swords size={15} aria-hidden="true" />} eyebrow="Бои" title="Победы в боях по ходам"
            description="Доля выигранных боёв на каждом ходу таверны; бледные столбцы — меньше трёх боёв.">
            <CabinetCombatTurns own={hero.combat} global={globalCombat} label={`Победы в боях на ${name}`} />
          </CabinetSection>
        ) : null}
      </div>
      <CabinetSection id="hero-games" icon={<History size={15} aria-hidden="true" />} eyebrow="История" title="Игры на герое"
        actions={games && games.pagination.totalPages > 1
          ? <a className="player-cabinet-link" href={allGames}>Все {formatNumber(games.pagination.totalItems)} игр<ArrowRight size={15} aria-hidden="true" /></a>
          : null}>
        {games ? (
          <ul className="player-cabinet-games">
            {games.games.map(game => <CabinetGameRow key={game.id} game={game} names={{ ...answer.cards, ...games.cards }} />)}
          </ul>
        ) : <CabinetSkeleton blocks={1} />}
      </CabinetSection>
    </>
  );
}

/** `/me/battlegrounds/heroes/<heroCardId>/`: one hero's results, places, combats and games (docs/specs/player-stats-pages.md «Hero»). */
export function CabinetHeroPage({ heroCardId }: { heroCardId: string }) {
  const { filters, setFilters } = useCabinetFilters();
  const answer = useHeroStats(heroCardId, filters);
  const history = useGameHistory(filters && { ...filters, mode: 'battlegrounds', heroCardId, page: 1, playerClass: null,
    opponentClass: null, deckId: null });
  const withGlobal = answer.data?.global.availability === 'available';
  // An answer without the hero's games carries no name; keep the one already shown for this hero.
  const [known, setKnown] = useState<{ heroCardId: string; name: string } | null>(null);
  const answered = answer.data?.cards[heroCardId] ?? history.data?.cards[heroCardId];
  if (answered && (known?.heroCardId !== heroCardId || known.name !== answered)) setKnown({ heroCardId, name: answered });
  const name = answered ?? (known?.heroCardId === heroCardId ? known.name : undefined);
  const back = cabinetHref({ section: 'battlegrounds' }, filters ? { period: filters.period, duos: filters.duos, mmr: filters.mmr } : {});
  return (
    <>
      <CabinetPageHeader eyebrow="Поля сражений · герой" title={name ?? 'Герой'}
        actions={<a className="player-cabinet-link" href={back}><ArrowLeft size={15} aria-hidden="true" />Все герои</a>} />
      {filters ? (
        <CabinetFilters period={filters.period} onPeriod={period => setFilters({ period })}
          duos={filters.duos} onDuos={duos => setFilters({ duos })}
          mmr={filters.mmr} onMmr={withGlobal ? mmr => setFilters({ mmr }) : undefined} />
      ) : null}
      <div className="player-cabinet-stack" aria-busy={answer.status === 'loading' || history.status === 'loading' || undefined}>
        {answer.status === 'error' ? <CabinetError message={answer.message} onRetry={answer.retry} /> : null}
        {history.status === 'error' && answer.status !== 'error' ? <CabinetError message={history.message} onRetry={history.retry} /> : null}
        {answer.data && filters ? <CabinetHeroBody answer={answer.data} games={history.data} heroCardId={heroCardId} filters={filters} />
          : answer.status === 'error' ? null : <CabinetSkeleton blocks={4} />}
      </div>
    </>
  );
}
