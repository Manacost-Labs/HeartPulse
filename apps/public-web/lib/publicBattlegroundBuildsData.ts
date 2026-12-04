/**
 * The open slice of the Battlegrounds builds as the page keeps it. Express
 * answers `GET /api/bg/tier-lists/public?list=` with the whitelisted
 * projection; this parser copies field by field and caps the lists, so a
 * figure the projection should not carry (sample sizes, first-place and top-four
 * shares, other rating ranges, trinkets, fork analysis) cannot reach the HTML,
 * the RSC payload (`self.__next_f`) or the page's JSON-LD even if it arrived.
 */
import { bgBuildAnchor, bgTierInitialVisible } from '@/src/features/battlegroundTierListItems';

export const BUILDS_LISTS = ['compositions', 'strategies'] as const;
export type BuildsList = typeof BUILDS_LISTS[number];
export const BUILDS_LIMIT = 60;
const TIERS = ['S', 'A', 'B', 'C', 'D'] as const;
export type BuildTier = typeof TIERS[number];

/** A minion type code of a card (`ALL`: any type); a card with none has an empty list. */
export const BUILD_RACES = [
  'ABERRATION', 'BEAST', 'DEMON', 'DRAGON', 'ELEMENTAL', 'MECHANICAL', 'MURLOC', 'NAGA', 'PIRATE', 'QUILBOAR', 'UNDEAD', 'ALL',
] as const;
export type BuildRace = typeof BUILD_RACES[number];
const RACE_SET = new Set<string>(BUILD_RACES);

export type PublicBuildCard = {
  dbfId: number; cardId: string; name: string; image: string | null; frame: string | null; text: string | null;
  races: BuildRace[]; tavernTier: number | null;
};

export type PublicBuildRow = {
  key: string;
  tier: BuildTier;
  title: string;
  description: string | null;
  difficulty: string | null;
  archetype: string | null;
  avgPlacement: number | null;
  popularity: number | null;
  coreCards: PublicBuildCard[];
  additionalCards: PublicBuildCard[];
  /** Firestone's community tips (English, with the author); absent when it has none. */
  tips?: PublicBuildTip[];
};

export type PublicBuildTip = { author: string; text: string; whenToCommit: string | null; date: string | null };

export type PublicBattlegroundBuilds = {
  list: BuildsList;
  updatedAt: string | null;
  source: string;
  /** Made before the current patch: most builds use minions the tavern no longer offers. */
  outdated?: true;
  builds: PublicBuildRow[];
};

export const buildsPath = (list: BuildsList) => `/api/bg/tier-lists/public?list=${list}`;

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown, maximum = 400): string => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, maximum) : '';
const number = (value: unknown, minimum: number, maximum: number, digits: number): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum
    ? Number(value.toFixed(digits)) : null;

function cards(value: unknown, maximum: number): PublicBuildCard[] {
  const seen = new Set<number>();
  const out: PublicBuildCard[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const card = record(item);
    const dbfId = Number(card?.dbfId);
    const name = text(card?.name, 120);
    if (!card || !Number.isSafeInteger(dbfId) || dbfId <= 0 || !name || seen.has(dbfId)) continue;
    seen.add(dbfId);
    const image = text(card.image, 500);
    const frame = text(card.frame, 500);
    const cardId = text(card.cardId, 100);
    out.push({
      dbfId, name, cardId: /^[A-Za-z0-9_#-]+$/.test(cardId) ? cardId : '',
      image: image.startsWith('/api/public-resource/') ? image : null,
      frame: frame.startsWith('/api/public-resource/') ? frame : null,
      text: text(card.text, 400) || null,
      races: [...new Set((Array.isArray(card.races) ? card.races : []).map(String).filter(race => RACE_SET.has(race)))] as BuildRace[],
      tavernTier: Number.isInteger(card.tavernTier) && Number(card.tavernTier) >= 1 && Number(card.tavernTier) <= 7 ? Number(card.tavernTier) : null,
    });
    if (out.length === maximum) break;
  }
  return out;
}

function tips(value: unknown): PublicBuildTip[] {
  return (Array.isArray(value) ? value : []).slice(0, 3).flatMap(item => {
    const tip = record(item);
    const author = text(tip?.author, 60);
    const body = text(tip?.text, 800);
    const date = text(tip?.date, 10);
    return author && body ? [{ author, text: body, whenToCommit: text(tip?.whenToCommit, 240) || null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null }] : [];
  });
}

function row(value: unknown): PublicBuildRow | null {
  const build = record(value);
  const key = text(build?.key, 100);
  const title = text(build?.title, 160);
  const tier = TIERS.find(item => item === build?.tier);
  const coreCards = cards(build?.coreCards, 6);
  if (!build || !/^[A-Za-z0-9_.#-]+$/.test(key) || !title || !tier || !coreCards.length) return null;
  return {
    key, tier, title, coreCards,
    description: text(build.description) || null,
    difficulty: text(build.difficulty, 40) || null,
    archetype: text(build.archetype, 80) || null,
    avgPlacement: number(build.avgPlacement, 1, 8, 2),
    popularity: number(build.popularity, 0, 100, 1),
    additionalCards: cards(build.additionalCards, 8).filter(card => !coreCards.some(core => core.dbfId === card.dbfId)),
    ...(tips(build.tips).length ? { tips: tips(build.tips) } : {}),
  };
}

/** `null` when the answer is not the list asked for or has no build: the page then renders without it. */
export function parsePublicBattlegroundBuilds(raw: unknown, list: BuildsList): PublicBattlegroundBuilds | null {
  const data = record(raw);
  if (!data || data.list !== list || !Array.isArray(data.builds)) return null;
  const seen = new Set<string>();
  const builds = data.builds.slice(0, BUILDS_LIMIT).flatMap(item => {
    const parsed = row(item);
    if (!parsed || seen.has(parsed.key)) return [];
    seen.add(parsed.key);
    return [parsed];
  });
  if (!builds.length) return null;
  const updatedAt = text(data.updatedAt, 40);
  return {
    list, builds, source: text(data.source, 40),
    updatedAt: updatedAt && Number.isFinite(Date.parse(updatedAt)) ? updatedAt : null,
    ...(data.outdated === true ? { outdated: true as const } : {}),
  };
}

/**
 * The builds the tier list prints in its server HTML, in order: all of tier S and the first page of each other tier
 * (the rest come with «Показать ещё»), each with its anchor. The page's JSON-LD list names exactly these.
 */
export function printedOpenBuilds(data: PublicBattlegroundBuilds): PublicBuildRow[] {
  return TIERS.flatMap(tier => data.builds.filter(build => build.tier === tier)
    .slice(0, bgTierInitialVisible('strategies', tier))
    .filter(build => bgBuildAnchor(build) !== undefined));
}
