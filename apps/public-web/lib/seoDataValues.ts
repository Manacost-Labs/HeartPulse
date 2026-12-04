import type { ArchetypeCatalog, ArchetypeDetail } from '@/src/features/ConstructedArchetypes';
import type { LegendariesData } from '@/src/modules/arenaLegendaries/public';
import type { PatchNotesDetail } from '@/src/modules/patchNotes/public';
import type { PublicStandardMatchups } from '@/src/modules/standardMatchups/public';
import { ruPercent } from '@/src/features/constructedStatFormat';
import { standardMetaPeriodLabel } from '@/src/features/standardMetaFilterModel';
import type { StandardMetaTeaserSeed } from '@/src/features/standardMetaTeaser';
import { renderSeoDataTemplate, type SeoDataValues } from '@/src/seo/dataTemplate';
import { fitMetaDescription, META_DESCRIPTION_MAX, META_TITLE_MAX } from '@/src/shared/seo/metaDescription';
import { pluralRu } from '@/src/shared/text/pluralRu';
import { isStandardMetaPeriod } from '@/shared/standardMetaPeriods';
import type { PublicBattlegroundBuilds } from './publicBattlegroundBuildsData';
import type { PublicBattlegroundHeroesRanking } from './publicBattlegroundHeroesData';
import type { PublicClassesTeaser } from './publicClassesTeaserData';
import type { PublicTierlist } from './publicTierlistData';
import { seoDataDate, seoDateValues } from './seoDataDate';
import { battlegroundBuildTitle } from './publicBattlegroundBuildTitle';

/**
 * A meta row is called the leader in a snippet only above this many games: a
 * winrate of a few hundred games is noise (docs/specs/seo-entity-indexing.md).
 */
export const SEO_LEADER_MIN_GAMES = 1000;

// The numbers of a snippet read the way the page itself prints them.
const percent = (value: number, maximumFractionDigits: number) =>
  `${value.toLocaleString('ru-RU', { maximumFractionDigits })}%`;

/**
 * Values of `/standard/meta`'s data templates from the teaser the page shows,
 * or `null` (the static text) without a teaser or a readable date.
 */
export function standardMetaSeoValues(seed: StandardMetaTeaserSeed | null, now: number): SeoDataValues | null {
  const date = seed && seoDataDate(seed.data.updatedAt, now);
  if (!seed || !date) return null;
  const leader = seed.data.items.find(item => (item.games ?? 0) >= SEO_LEADER_MIN_GAMES && item.winrate !== null);
  return {
    ...seoDateValues(date),
    // The constructed pages print winrates as «61,0%» (constructedStatFormat); the snippet quotes them as shown.
    leader: leader ? `${leader.archetypeLabel}, ${ruPercent(leader.winrate)} побед` : null,
  };
}

export const FORMAT_GENITIVE = { standard: 'Стандарта', wild: 'Вольного формата' } as const;
export const FORMAT_LOCATIVE = { standard: 'в Стандарте', wild: 'в Вольном формате' } as const;

/** Values of `/standard/archetypes`' data templates from the catalog teaser the page shows. */
export function archetypeCatalogSeoValues(catalog: ArchetypeCatalog | null, now: number): SeoDataValues | null {
  const date = catalog && seoDataDate(catalog.updatedAt, now);
  if (!catalog || !date) return null;
  const count = catalog.items.length;
  return {
    ...seoDateValues(date),
    archetypes: count > 0 ? `${count} ${pluralRu(count, 'архетип', 'архетипа', 'архетипов')}` : null,
    format: FORMAT_GENITIVE[catalog.format],
  };
}

/** The HSGuru window of an archetype page: the detail answer names it in `period` or, as `black_empire_ban`, in `patch`. */
export function detailPeriodLabel(detail: Pick<ArchetypeDetail, 'period' | 'patch'>): string | null {
  const period = detail.period ?? (isStandardMetaPeriod(detail.patch) ? detail.patch : null);
  if (period) return standardMetaPeriodLabel(period);
  return detail.patch ? `Патч ${detail.patch}` : null;
}

/** Values of an archetype page's title and description templates (publicArchetypeRoute.ts). */
export function archetypeDetailSeoValues(detail: ArchetypeDetail, now: number): SeoDataValues {
  const { item } = detail;
  const date = seoDataDate(detail.updatedAt, now);
  return {
    ...(date ? seoDateValues(date) : {}),
    label: item.archetypeLabel,
    format: FORMAT_LOCATIVE[item.format],
    winrate: item.winrate === null ? null : ruPercent(item.winrate),
    games: item.games > 0 ? `${item.games.toLocaleString('ru-RU')} ${pluralRu(item.games, 'игра', 'игры', 'игр')}` : null,
    period: detailPeriodLabel(detail),
  };
}

// An archetype page is not in the registry (config/public-seo-pages.json), so its
// formulas live here (used by publicArchetypeRoute.ts): the name and the numbers
// come from its own teaser. The last optional group goes
// first when the text is too long: the brand, then the month; the period, then
// the games, then the winrate, then the date.
const TITLE_TEMPLATE = '{label} — колода Hearthstone[, {month}][ | HearthPulse]';
const DESCRIPTION_TEMPLATE = '{label} {format} (хс)[{asOf}][: винрейт {winrate}][, {games}][, период «{period}»]. Данные HSGuru.';
// The longest label that still leaves room for the rest of a title or a description.
const TITLE_LABEL_MAX = 40;
const DESCRIPTION_LABEL_MAX = 80;

/** Renders `template`; a name too long for it is cut at a word boundary, so the rest of the text survives. */
function fitWithLabel(template: string, values: SeoDataValues, maxLength: number, labelMax: number): string {
  const label = String(values.label);
  return renderSeoDataTemplate(template, values, maxLength)
    ?? renderSeoDataTemplate(template, { ...values, label: fitMetaDescription(label, labelMax) }, maxLength)
    ?? fitMetaDescription(label, maxLength);
}

// The longest name that leaves room for « — колода Hearthstone» inside a title.
const TITLE_NAME_MAX = META_TITLE_MAX - ' — колода Hearthstone'.length;
const TITLE_ALIAS_MAX = 24;

type ArchetypeNames = Pick<ArchetypeDetail['item'], 'slug' | 'archetype' | 'archetypeLabel'>;

const nameKey = (name: string) => name.trim().toLowerCase();

/**
 * What tells an archetype from the catalog rows that carry the same Russian
 * name («Чистый Паладин» twice in Standard): its English name, or its slug when
 * that is the name too or a twin has it. `null` for a name nobody else has.
 */
export function archetypeTitleAlias(item: ArchetypeNames, catalogItems: readonly ArchetypeNames[]): string | null {
  const twins = catalogItems.filter(other => other.slug !== item.slug && nameKey(other.archetypeLabel) === nameKey(item.archetypeLabel));
  if (twins.length === 0) return null;
  const english = item.archetype.trim();
  const unique = english !== '' && nameKey(english) !== nameKey(item.archetypeLabel)
    && !twins.some(twin => nameKey(twin.archetype) === nameKey(english));
  return unique ? english : item.slug;
}

/** The name in a title: with its alias in brackets, which the Russian name gives way to when both do not fit. */
function titleName(label: string, alias: string | null): string {
  if (!alias) return label;
  const tag = ` (${fitMetaDescription(alias, TITLE_ALIAS_MAX)})`;
  return `${fitMetaDescription(label, TITLE_NAME_MAX - tag.length)}${tag}`;
}

/**
 * Title and description of an archetype page: the data date, winrate and games
 * of its teaser. `catalog` is the one of the page's format: a name shared with
 * another row gets that row's alias in the title, so no two pages of the
 * catalog have the same one. Without a catalog the title is the plain name.
 */
export function archetypeDetailSeoText(
  detail: ArchetypeDetail,
  now: number,
  catalog: Pick<ArchetypeCatalog, 'items'> | null = null,
): { title: string; description: string } {
  const values = archetypeDetailSeoValues(detail, now);
  const alias = catalog ? archetypeTitleAlias(detail.item, catalog.items) : null;
  return {
    title: fitWithLabel(TITLE_TEMPLATE, { ...values, label: titleName(detail.item.archetypeLabel, alias) }, META_TITLE_MAX, TITLE_LABEL_MAX),
    description: fitWithLabel(DESCRIPTION_TEMPLATE, values, META_DESCRIPTION_MAX, DESCRIPTION_LABEL_MAX),
  };
}

// ── Arena and Battlegrounds tier lists (#539) ──
// The registry templates of these pages name HSReplay as the source, so their values
// exist only for an HSReplay answer: another source falls back to the static text.
const isHsreplay = (source: string | null | undefined) => /hsreplay/i.test(source ?? '');
const count = (value: number, one: string, few: string, many: string) =>
  `${value.toLocaleString('ru-RU')} ${pluralRu(value, one, few, many)}`;
/** A rounded lower bound of games the page prints as «более 53 000 игр». */
const gamesAtLeast = (value: number | null) => value && value > 0 ? `более ${count(value, 'игры', 'игр', 'игр')}` : null;
const placement = (value: number) => value.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * `/tierlist`: the date and the sample the page prints («по данным более 53 000 игр»). The number of
 * cards is not printed on the page, so the snippet does not carry it.
 */
export function arenaTierlistSeoValues(pool: PublicTierlist | null, now: number): SeoDataValues | null {
  const date = pool && isHsreplay(pool.source) && seoDataDate(pool.updatedAt, now);
  if (!pool || !date || !pool.classes.some(group => group.cards.length > 0)) return null;
  return { ...seoDateValues(date), games: gamesAtLeast(pool.sampleGamesAtLeast) };
}

/** `/classes`: the date and the first class of the open order with its winrate. */
export function arenaClassesSeoValues(teaser: PublicClassesTeaser | null, now: number): SeoDataValues | null {
  const date = teaser && isHsreplay(teaser.source) && seoDataDate(teaser.updatedAt, now);
  const first = teaser?.classes[0];
  if (!teaser || !date || !first) return null;
  return { ...seoDateValues(date), leader: `${first.name}, ${percent(first.winrate, 1)} побед` };
}

/** `/legendaries`: the date, the number of groups and the group the page lists first (by winrate). */
export function arenaLegendariesSeoValues(data: LegendariesData | null, now: number): SeoDataValues | null {
  const date = data && isHsreplay(data.sourceId ?? data.source) && seoDataDate(data.updatedAt, now);
  if (!data || !date || data.groups.length === 0) return null;
  const best = data.groups.reduce<LegendariesData['groups'][number] | null>((top, group) =>
    group.winRate !== null && (top === null || (top.winRate ?? -1) < group.winRate) ? group : top, null);
  return {
    ...seoDateValues(date),
    items: count(data.groups.length, 'группа', 'группы', 'групп'),
    leader: best ? `${best.keyCard.name}, ${percent(best.winRate!, 1)} побед` : null,
  };
}

/**
 * `/heroes`: the date, the number of heroes of the solo ranking (its rows are numbered on the page) and
 * the first of it with its average place. The template says «в Соло»: the duos ranking may differ.
 */
export function battlegroundHeroesSeoValues(ranking: PublicBattlegroundHeroesRanking | null, now: number): SeoDataValues | null {
  const date = ranking && isHsreplay(ranking.source) && seoDataDate(ranking.updatedAt, now);
  const first = ranking?.heroes[0];
  if (!ranking || !date || !first) return null;
  return {
    ...seoDateValues(date),
    items: count(ranking.heroes.length, 'героя', 'героев', 'героев'),
    leader: `${first.name}, среднее место ${placement(first.avgPlacement)}`,
  };
}

const TIER_S_TRIBES_SHOWN = 3;

/**
 * `/battlegrounds/tier-list`: the date and the tribes of tier S of the list the page prints first (Firestone's,
 * or HSReplay's without it; the page does not print a count of builds).
 */
export function battlegroundBuildsSeoValues(data: PublicBattlegroundBuilds | null, now: number): SeoDataValues | null {
  const date = data && /hsreplay|firestone/i.test(data.source) && seoDataDate(data.updatedAt, now);
  if (!data || !date || data.builds.length === 0) return null;
  // «Нежить: APM-нежить» → «Нежить»: the tribe before the colon, each once, in the page's order; Firestone's
  // English names read as the page writes them («Undead Overflow» → «Нежить: Переполнение»).
  const tribes = [...new Set(data.builds.filter(build => build.tier === 'S')
    .map(build => battlegroundBuildTitle(build.title).split(':')[0].trim()).filter(Boolean))];
  // Three tribes fit a description with the longest date; more are «и другие» (the page prints no count of them).
  const shown = tribes.slice(0, TIER_S_TRIBES_SHOWN).join(', ');
  return { ...seoDateValues(date), leader: tribes.length === 0 ? null : tribes.length > TIER_S_TRIBES_SHOWN ? `${shown} и другие` : shown };
}

// ── Standard matchups and patch notes (#540) ──

/**
 * `/standard/matchups`: the date of the open Standard slice. The page prints no count of archetypes
 * (only a screen-reader caption) nor the slice's total of games, so the snippet carries neither.
 */
export function standardMatchupsSeoValues(data: PublicStandardMatchups | null, now: number): SeoDataValues | null {
  const date = data && seoDataDate(data.updatedAt, now);
  if (!data || !date || data.format !== 'standard' || data.archetypes.length === 0) return null;
  return seoDateValues(date);
}

/**
 * `/standard/patches`: the version the page shows first (the newest, or the one of `?version=`) and its
 * release date, the patch's own `publishedAt`, never the request time. The page prints no count of
 * changes, so the snippet carries none.
 */
export function patchNotesSeoValues(patches: readonly PatchNotesDetail[] | null, now: number): SeoDataValues | null {
  const patch = patches?.[0];
  if (!patch?.version) return null;
  return {
    patch: patch.version,
    released: seoDataDate(patch.publishedAt, now)?.date ?? null,
  };
}
