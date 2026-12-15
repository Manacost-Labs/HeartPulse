import type { ReactNode } from 'react';
import { seoDataDate } from '@/apps/public-web/lib/seoDataDate';
import { hsguruSourceUrl } from '@/apps/public-web/lib/seoDataSource';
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

/** Whether a hub has a dated open slice to show; without one the page prints no «Сейчас в …» block. */
export function standardHasRows(seed: StandardMetaTeaserSeed | null): boolean {
  return Boolean(seed && seed.data.items.length > 0 && dated(seed.data.updatedAt));
}

export function wildHasRows(catalog: ArchetypeCatalog | null): boolean {
  return Boolean(catalog && catalog.items.length > 0 && dated(catalog.updatedAt));
}
