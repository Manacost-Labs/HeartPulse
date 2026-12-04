import { publicResourceImageUrl } from '../publicResourceUrl';
import { topFourShare, type PlacementBand } from './battlegroundPlacementBands';
import './BattlegroundHeroRows.css';

/** What a row shows of a hero: the fields of a tier entry it reads (heroCatalog.ts `BattlegroundHeroTierEntry`). */
export type BattlegroundHeroRowData = {
  name: string;
  dbfId?: number;
  image: string;
  averagePlace?: string;
  popularity?: string;
  top4Rate?: string;
  placementDistribution?: string[];
};

/** A figure as the ranking sends it («49,5», «49.5%» or a number); parseFloat stops at the percent sign. */
const figure = (value: unknown) => {
  const parsed = Number.parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};
const percentText = (value: unknown) => {
  const parsed = figure(value);
  return parsed === null ? null : `${parsed.toFixed(1).replace('.', ',')}%`;
};
const placeText = (value: unknown) => {
  const parsed = figure(value);
  return parsed === null ? null : parsed.toFixed(2).replace('.', ',');
};

/**
 * One hero's row: the portrait cropped to the face, the name, top-4 and pick rate, and the average place large and
 * coloured by its band. A module of its own with no client code: the server-rendered hub prints it as a plain link,
 * the ranking (BattlegroundHeroRows.tsx) with `onNavigate`.
 */
export function BattlegroundHeroRow({ hero, band, onNavigate, tourId }: {
  hero: BattlegroundHeroRowData; band: PlacementBand | null; onNavigate?: (path: string) => void; tourId?: string;
}) {
  const href = hero.dbfId ? `/heroes/${hero.dbfId}/` : '/heroes/';
  const top4 = percentText(hero.top4Rate || topFourShare(hero.placementDistribution));
  const pick = percentText(hero.popularity);
  const facts = [top4 && `топ-4 ${top4}`, pick && `выбор ${pick}`].filter(Boolean).join(' · ');
  return (
    <li>
      <a href={href} className="bg-hero-row" data-tour-id={tourId} onClick={onNavigate && (event => {
        if (!hero.dbfId || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        onNavigate(href);
      })}>
        {/* The portrait card cropped to the face: 48 CSS px, twice that for a dense screen. */}
        <img className="bg-hero-row__portrait" src={publicResourceImageUrl(hero.image, { width: 112 })} alt=""
          width={48} height={48} loading="lazy" decoding="async" />
        <span className="bg-hero-row__name">{hero.name}</span>
        {facts && <span className="bg-hero-row__facts">{facts}</span>}
        <span className="bg-hero-row__place" data-band={band ?? undefined}>
          <span className="sr-only">Среднее место </span>{placeText(hero.averagePlace) ?? '—'}
        </span>
      </a>
    </li>
  );
}
