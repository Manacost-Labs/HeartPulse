import { memo, useMemo } from 'react';
import { TierBadge } from '../modules/arenaTierList/public';
import {
  battlegroundDecimal, battlegroundPercent,
  type BattlegroundHeroSortDirection, type BattlegroundHeroSortKey, type BattlegroundHeroTierEntry, type BattlegroundHeroTierSection,
} from '../modules/battlegrounds/public';
import { publicResourceImageUrl } from '../publicResourceUrl';
import { placementBands, placementNumber, topFourShare, type PlacementBand } from './battlegroundPlacementBands';
import './BattlegroundHeroRows.css';

type RowHero = BattlegroundHeroTierEntry & { tier: string };

/** The guided tour's third step (pageTourDefinitions.ts) points at the first hero of the list. */
const FIRST_ROW_TOUR = 'bg-heroes-results';

/** The share of the first four places: the source's own figure, or the sum of the distribution's first four. */
function top4Rate(hero: BattlegroundHeroTierEntry): string | null {
  return battlegroundPercent(hero.top4Rate || topFourShare(hero.placementDistribution));
}

const HeroRow = memo(function HeroRow({ hero, band, onNavigate, tourId }: {
  hero: RowHero; band: PlacementBand | null; onNavigate: (path: string) => void; tourId?: string;
}) {
  const href = hero.dbfId ? `/heroes/${hero.dbfId}/` : '/heroes/';
  const facts = [
    top4Rate(hero) && `топ-4 ${top4Rate(hero)}`,
    battlegroundPercent(hero.popularity) && `выбор ${battlegroundPercent(hero.popularity)}`,
  ].filter(Boolean).join(' · ');
  return (
    <li>
      <a href={href} className="bg-hero-row" data-tour-id={tourId} onClick={event => {
        if (!hero.dbfId || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        onNavigate(href);
      }}>
        {/* The portrait card cropped to the face: 48 CSS px, twice that for a dense screen. */}
        <img className="bg-hero-row__portrait" src={publicResourceImageUrl(hero.image, { width: 112 })} alt=""
          width={48} height={48} loading="lazy" decoding="async" />
        <span className="bg-hero-row__name">{hero.name}</span>
        {facts && <span className="bg-hero-row__facts">{facts}</span>}
        <span className="bg-hero-row__place" data-band={band ?? undefined}>
          <span className="sr-only">Среднее место </span>{battlegroundDecimal(hero.averagePlace) ?? '—'}
        </span>
      </a>
    </li>
  );
});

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
