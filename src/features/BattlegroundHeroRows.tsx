import { memo, useMemo } from 'react';
import { TierBadge } from '../modules/arenaTierList/public';
import type {
  BattlegroundHeroSortDirection, BattlegroundHeroSortKey, BattlegroundHeroTierEntry, BattlegroundHeroTierSection,
} from '../modules/battlegrounds/public';
import { BattlegroundHeroRow } from './BattlegroundHeroRow';
import { placementBands, placementNumber } from './battlegroundPlacementBands';

type RowHero = BattlegroundHeroTierEntry & { tier: string };

/** The guided tour's third step (pageTourDefinitions.ts) points at the first hero of the list. */
const FIRST_ROW_TOUR = 'bg-heroes-results';

const HeroRow = memo(BattlegroundHeroRow);

function sortedHeroes(heroes: RowHero[], key: BattlegroundHeroSortKey, direction: BattlegroundHeroSortDirection): RowHero[] {
  const value = (hero: RowHero) => key === 'pickRate'
    ? Number.parseFloat(String(hero.popularity ?? '').replace(',', '.'))
    : placementNumber(hero.averagePlace) ?? Number.NaN;
  const sign = direction === 'asc' ? 1 : -1;
  return [...heroes].sort((left, right) => {
    const [a, b] = [value(left), value(right)];
    if (!Number.isFinite(a)) return Number.isFinite(b) ? 1 : 0;
    if (!Number.isFinite(b)) return -1;
    return (a - b) * sign;
  });
}

/**
 * The list view of the hero ranking (the default): a row per hero with the portrait, the name, top-4 and pick rate,
 * and the average place large and coloured by its quarter of the list, so the ranking reads down one column as on a
 * phone. By tier, the tier sections stay; by average place or pick rate, one list.
 */
export function BattlegroundHeroRows({ sections, sortKey, sortDirection, onNavigate }: {
  sections: BattlegroundHeroTierSection[];
  sortKey: BattlegroundHeroSortKey;
  sortDirection: BattlegroundHeroSortDirection;
  onNavigate: (path: string) => void;
}) {
  const heroes = useMemo(() => sections.flatMap(section =>
    (Array.isArray(section.heroes) ? section.heroes : []).map(hero => ({ ...hero, tier: section.tier }))), [sections]);
  const band = useMemo(() => placementBands(heroes.map(hero => hero.averagePlace)), [heroes]);
  if (sortKey !== 'tier') {
    return (
      <ol className="bg-hero-rows" aria-label="Герои">
        {sortedHeroes(heroes, sortKey, sortDirection).map((hero, index) => (
          <HeroRow key={`${hero.tier}-${hero.dbfId || hero.name}`} hero={hero} band={band(hero.averagePlace)} onNavigate={onNavigate}
            tourId={index === 0 ? FIRST_ROW_TOUR : undefined} />
        ))}
      </ol>
    );
  }
  const first = heroes.find(hero => sections.some(section => section.tier === hero.tier));
  return <>{sections.map(section => {
    const tierHeroes = heroes.filter(hero => hero.tier === section.tier);
    if (!tierHeroes.length) return null;
    return (
      <section key={section.tier} className="bg-hero-rows-section" aria-label={section.title || `Тир ${section.tier}`}>
        <h3 className="bg-hero-rows-section__title"><TierBadge tier={section.tier} small /><span>{section.title || `Тир ${section.tier}`}</span></h3>
        <ol className="bg-hero-rows">
          {tierHeroes.map(hero => (
            <HeroRow key={`${hero.tier}-${hero.dbfId || hero.name}`} hero={hero} band={band(hero.averagePlace)} onNavigate={onNavigate}
              tourId={hero === first ? FIRST_ROW_TOUR : undefined} />
          ))}
        </ol>
      </section>
    );
  })}</>;
}
