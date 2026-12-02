import type { ReactNode } from 'react';
import { seoDataDate } from '@/apps/public-web/lib/seoDataDate';
import { hsguruSourceUrl } from '@/apps/public-web/lib/seoDataSource';
import { HEROES_RANKING_COLLECTING_NOTE, type PublicBattlegroundHeroesRanking } from '@/apps/public-web/lib/publicBattlegroundHeroesData';
import type { PublicClassesTeaser } from '@/apps/public-web/lib/publicClassesTeaserData';
import type { PublicTierlist } from '@/apps/public-web/lib/publicTierlistData';
import { INDEXABLE_ARCHETYPE_MIN_GAMES } from '@/shared/constructedArchetypeIndexing';
import type { ArchetypeCatalog } from '@/src/features/ConstructedArchetypes';
import type { StandardMetaTeaserSeed } from '@/src/features/standardMetaTeaser';

// The «Сейчас в режиме» blocks of the mode hubs: a few rows of the open layer a
// guest already gets on the source page, with its date and source. Only the
// fields that page shows in its server HTML are read here; a hub without data
// renders no block (no placeholder, no invented date).

const TOP = 5;
const decimal = (value: number, digits = 1) => value.toFixed(digits).replace('.', ',');
const percent = (value: number | null) => value === null ? null : `${decimal(value)}%`;
const count = (value: number) => value.toLocaleString('ru-RU');

/** Rows are shown only with the real date of their data: an undated slice is left out, not labelled. */
const dated = (updatedAt: string | null | undefined) => seoDataDate(updatedAt, Date.now()) !== null;

/** `after`: a sentence about the data, after its date and source. */
function DataNote({ updatedAt, source, after }: { updatedAt: string | null | undefined; source: string; after?: string }) {
  const date = seoDataDate(updatedAt, Date.now());
  if (!date) return null;
  return <p className="mode-hub__note">
    Данные на <time dateTime={date.iso}>{`${date.date}, ${date.time} МСК`}</time>
    {source ? ` · источник ${source}` : ''}
    {after ? `. ${after}` : ''}
  </p>;
}

/** A figure of a row: what it is and its value («винрейт» · «53,9%»); a missing value is left out. */
type Fact = readonly [label: string, value: string | null];

/** One row of a list: the name (a link where the entity has an indexable page) and its figures. */
type NowRow = { key: string | number; name: ReactNode; facts: readonly Fact[] };

function NowList({ caption, note, rows }: { caption: string; note: ReactNode; rows: readonly NowRow[] }) {
  return <div className="mode-hub__group">
    <h3>{caption}</h3>
    {note}
    <ol className="mode-hub__rows">
      {rows.map(row => <li key={row.key}>
        <span className="mode-hub__name">{row.name}</span>
        <dl className="mode-hub__facts">
          {row.facts.flatMap(([label, value]) => value === null ? [] : [<div key={label}><dt>{label}</dt><dd>{value}</dd></div>])}
        </dl>
      </li>)}
    </ol>
  </div>;
}

type Archetype = { slug: string; label: string; winrate: number | null; popularity: number | null; games: number | null };

/** The most played archetypes first, the sample breaking ties. */
const mostPlayed = (rows: Archetype[]) => [...rows]
  .sort((a, b) => (b.popularity ?? -1) - (a.popularity ?? -1) || (b.games ?? 0) - (a.games ?? 0))
  .slice(0, TOP);

const archetypeFacts = (row: Archetype): Fact[] => [
  ['винрейт', percent(row.winrate)],
  ['популярность', percent(row.popularity)],
  ['игры', row.games === null ? null : count(row.games)],
];

/** Standard: the most played archetypes of the open meta slice; a strong one links to its own page. */
export function StandardNow({ seed }: { seed: StandardMetaTeaserSeed | null }) {
  if (!seed) return null;
  const { data } = seed;
  const rows = mostPlayed(data.items.map(item => ({
    slug: item.slug, label: item.archetypeLabel || item.archetype,
    winrate: item.winrate, popularity: item.popularity, games: item.games,
  })));
  return <NowList caption={`Самые популярные архетипы: ${data.rankLabel}`}
    note={<DataNote updatedAt={data.updatedAt} source={hsguruSourceUrl(data.sourceUrl) ? 'HSGuru' : ''} />}
    rows={rows.map(row => ({
      key: row.slug, facts: archetypeFacts(row),
      name: row.slug && (row.games ?? 0) >= INDEXABLE_ARCHETYPE_MIN_GAMES && (row.popularity ?? 0) > 0
        ? <a href={`/standard/archetypes/standard/${row.slug}/`}>{row.label}</a> : row.label,
    }))} />;
}

/** Wild: the most played archetypes of the open Wild catalog. Their pages are noindex, so they are not linked. */
export function WildNow({ catalog }: { catalog: ArchetypeCatalog | null }) {
  if (!catalog || catalog.items.length === 0) return null;
  const rows = mostPlayed(catalog.items.map(item => ({
    slug: item.slug, label: item.archetypeLabel || item.archetype,
    winrate: item.winrate, popularity: item.popularity, games: item.games,
  })));
  return <NowList caption="Самые популярные архетипы Вольного"
    note={<DataNote updatedAt={catalog.updatedAt} source={hsguruSourceUrl(catalog.items[0]?.sourceUrl) ? 'HSGuru' : ''} />}
    rows={rows.map(row => ({ key: row.slug, name: row.label, facts: archetypeFacts(row) }))} />;
}

/** The pool's best cards by winrate, one row per card (a neutral card keeps the class where it did best). */
function bestCards(tierlist: PublicTierlist) {
  const best = new Map<string, { cardId: string; name: string; className: string; tier: string; winrate: number }>();
  for (const entry of tierlist.classes) {
    for (const card of entry.cards) {
      if (card.winrate === null || (best.get(card.cardId)?.winrate ?? -1) >= card.winrate) continue;
      best.set(card.cardId, { cardId: card.cardId, name: card.name, className: entry.name, tier: card.tier, winrate: card.winrate });
    }
  }
  return [...best.values()].sort((a, b) => b.winrate - a.winrate).slice(0, TOP);
}

/** Arena: the order of the classes and the best cards of the open tier list. */
export function ArenaNow({ classes: openClasses, tierlist }: { classes: PublicClassesTeaser | null; tierlist: PublicTierlist | null }) {
  let classes = openClasses;
  if (!arenaHasRows(classes, tierlist)) return null;
  const cards = tierlist && dated(tierlist.updatedAt) ? bestCards(tierlist) : [];
  if (classes && !dated(classes.updatedAt)) classes = null;
  const unit = classes?.sampleUnit === 'drafts' ? 'забеги' : classes?.sampleUnit === 'games' ? 'игры' : null;
  return <>
    {classes ? <NowList caption="Классы по проценту побед" note={<DataNote updatedAt={classes.updatedAt} source={classes.source} />}
      rows={classes.classes.map(item => ({
        key: item.id, name: item.name,
        facts: [['винрейт', percent(item.winrate)], [unit ?? '', item.sample !== null && unit ? count(item.sample) : null]],
      }))} /> : null}
    {tierlist && cards.length ? <NowList caption="Карты с самым высоким винрейтом"
      note={<DataNote updatedAt={tierlist.updatedAt} source={tierlist.source} />}
      rows={cards.map(card => ({
        key: card.cardId, name: `${card.name} (${card.className})`,
        facts: [['тир', card.tier], ['винрейт', percent(card.winrate)]],
      }))} /> : null}
  </>;
}

/** Battlegrounds: the head of the open hero ranking (solo, or duos when solo has no data), linked to the hero pages. */
export function BattlegroundsNow({ solo, duos }: {
  solo: PublicBattlegroundHeroesRanking | null; duos: PublicBattlegroundHeroesRanking | null;
}) {
  const ranking = solo ?? duos;
  if (!ranking) return null;
  return <NowList caption={`Лучшие герои: ${ranking.mode === 'solo' ? 'одиночная игра' : 'Дуо'}, рейтинг «Топ 50%»`}
    note={<DataNote updatedAt={ranking.updatedAt} source={ranking.source} after={ranking.collecting ? HEROES_RANKING_COLLECTING_NOTE : undefined} />}
    rows={ranking.heroes.slice(0, TOP).map(hero => ({
      key: hero.dbfId, name: <a href={`/heroes/${hero.dbfId}/`}>{hero.name}</a>,
      facts: [['тир', hero.tier], ['среднее место', decimal(hero.avgPlacement, 2)], ['топ-4', percent(hero.top4Rate)]],
    }))} />;
}

/** Whether a hub has a dated open slice to show; without one the page prints no «Сейчас в …» block. */
export function standardHasRows(seed: StandardMetaTeaserSeed | null): boolean {
  return Boolean(seed && seed.data.items.length > 0 && dated(seed.data.updatedAt));
}

export function arenaHasRows(classes: PublicClassesTeaser | null, tierlist: PublicTierlist | null): boolean {
  return Boolean((classes && classes.classes.length > 0 && dated(classes.updatedAt))
    || (tierlist && dated(tierlist.updatedAt) && bestCards(tierlist).length > 0));
}

export function battlegroundsHasRows(solo: PublicBattlegroundHeroesRanking | null, duos: PublicBattlegroundHeroesRanking | null): boolean {
  const ranking = solo ?? duos;
  return Boolean(ranking && ranking.heroes.length > 0 && dated(ranking.updatedAt));
}

export function wildHasRows(catalog: ArchetypeCatalog | null): boolean {
  return Boolean(catalog && catalog.items.length > 0 && dated(catalog.updatedAt));
}
