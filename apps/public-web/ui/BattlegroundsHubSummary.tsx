import './BattlegroundsHub.css';
import { BattlegroundHeroRow } from '@/src/features/BattlegroundHeroRow';
import { battlegroundBuildPath } from '@/src/features/battlegroundBuildPaths';
import { placementBands } from '@/src/features/battlegroundPlacementBands';
import { BattlegroundArtCrop } from '@/src/features/BattlegroundArtCrop';
import { buildTribesLabel } from '@/src/features/battlegroundLobby';
import { battlegroundBuildTitle } from '@/apps/public-web/lib/publicBattlegroundBuildTitle';
import type { PublicBattlegroundBuilds } from '@/apps/public-web/lib/publicBattlegroundBuildsData';
import { HEROES_RANKING_COLLECTING_NOTE, type PublicBattlegroundHeroesRanking } from '@/apps/public-web/lib/publicBattlegroundHeroesData';
import { seoDataDate } from '@/apps/public-web/lib/seoDataDate';
import { buildAnchor } from './BattlegroundBuildsPublicList';
import { BattlegroundsHubTrends } from './BattlegroundsHubTrends';

const TOP = 8;

/** What the figures are, when and from where; `after`: a sentence about the data (the source still collecting). */
function Freshness({ updatedAt, source, scope, after }: { updatedAt: string | null; source: string; scope: string; after?: string }) {
  const date = seoDataDate(updatedAt, Date.now());
  return <p className="mode-hub__note">
    {`${scope} · обновлено `}
    {date ? <time dateTime={date.iso}>{`${date.date}, ${date.time} МСК`}</time> : 'недавно'}
    {source ? ` · ${source}` : ''}
    {after ? `. ${after}` : ''}
  </p>;
}

/** The best heroes of the open ranking. */
export function BattlegroundsHubHeroes({ ranking }: { ranking: PublicBattlegroundHeroesRanking }) {
  // The ranking's own figures, written as the rows read them; no client module on this server page.
  const heroes = ranking.heroes.map(hero => ({
    name: hero.name, dbfId: hero.dbfId, image: hero.image ?? '', averagePlace: String(hero.avgPlacement),
    popularity: hero.pickRate === null ? undefined : `${hero.pickRate}%`,
    top4Rate: hero.top4Rate === null ? undefined : `${hero.top4Rate}%`,
  }));
  const band = placementBands(heroes.map(hero => hero.averagePlace));
  const top = [...heroes].sort((left, right) => Number(left.averagePlace) - Number(right.averagePlace)).slice(0, TOP);
  return <section className="mode-hub__group bg-hub-panel" aria-labelledby="bg-hub-heroes">
    <header className="bg-hub-panel__head">
      <h3 id="bg-hub-heroes">Лучшие герои</h3>
      <a href={ranking.mode === 'duos' ? '/heroes/?mode=duos' : '/heroes/'}>Все герои</a>
    </header>
    <Freshness updatedAt={ranking.updatedAt} source={ranking.source} scope={`${ranking.mode === 'duos' ? 'Дуо' : 'Соло'}, «Топ 50%»`}
      after={ranking.collecting ? HEROES_RANKING_COLLECTING_NOTE : undefined} />
    <ol className="bg-hero-rows bg-hub-rows">
      {top.map(hero => <BattlegroundHeroRow key={hero.dbfId} hero={hero} band={band(hero.averagePlace)} />)}
    </ol>
  </section>;
}

function BuildsPanel({ data }: { data: PublicBattlegroundBuilds }) {
  const builds = data.builds.filter(build => build.avgPlacement !== null);
  const band = placementBands(builds.map(build => build.avgPlacement));
  const top = [...builds].sort((left, right) => (left.avgPlacement ?? 9) - (right.avgPlacement ?? 9)).slice(0, TOP);
  if (!top.length) return null;
  return <section className="mode-hub__group bg-hub-panel" aria-labelledby="bg-hub-builds">
    <header className="bg-hub-panel__head">
      <h3 id="bg-hub-builds">Лучшие сборки</h3>
      <a href="/battlegrounds/tier-list/">Все сборки</a>
    </header>
    <Freshness updatedAt={data.updatedAt} source={data.source} scope="Соло, среднее место" />
    <ol className="bg-hero-rows bg-hub-rows">
      {top.map(build => <li key={build.key}>
        <a className="bg-hero-row bg-build-row" href={battlegroundBuildPath(build.key) ?? `/battlegrounds/strategies/#${buildAnchor(build)}`}>
          <span className="bg-build-row__cards" aria-hidden="true">
            {build.coreCards.slice(0, 3).map(card => card.image
              && <BattlegroundArtCrop key={card.dbfId} image={card.image} kind="minion" size={32} className="bg-build-row__card" />)}
          </span>
          <span className="bg-hero-row__name">{battlegroundBuildTitle(build.title)}</span>
          <span className="bg-hero-row__facts">{[buildTribesLabel(build) ?? build.archetype, build.difficulty].filter(Boolean).join(' · ')}</span>
          <span className="bg-hero-row__place" data-band={band(build.avgPlacement) ?? undefined}>
            <span className="sr-only">Среднее место </span>{build.avgPlacement?.toFixed(2).replace('.', ',')}
          </span>
        </a>
      </li>)}
    </ol>
  </section>;
}

/**
 * The «Сейчас на Полях сражений» block of the hub: the best heroes and builds of the open data, a row each with
 * the average place large and coloured, and the week's movement of the heroes (subscribers; a lock for the others).
 * The heroes and builds are server HTML, the same for every visitor; the movement loads in the browser.
 */
export function BattlegroundsHubSummary({ solo, duos, builds }: {
  solo: PublicBattlegroundHeroesRanking | null; duos: PublicBattlegroundHeroesRanking | null; builds: PublicBattlegroundBuilds | null;
}) {
  const ranking = solo ?? duos;
  return <>
    {ranking && ranking.heroes.length > 0 && <BattlegroundsHubHeroes ranking={ranking} />}
    {builds && <BuildsPanel data={builds} />}
    <BattlegroundsHubTrends />
  </>;
}
