/**
 * Addresses of the statistics section `/me/` and the filters kept in their
 * query (docs/specs/player-stats-pages.md «Routes»). Pages build every link
 * here, so the section's URLs exist in one place.
 */
import { DECK_ID_PATTERN as DECK_ID, HERO_CARD_ID_PATTERN as HERO_CARD_ID } from '../../../../shared/playerCabinetIds';
import { CLASS_LABELS } from './format';
import type { GlobalMmrFilter, HearthstoneClass, PlayerStatsMode, StatsPeriod } from './stats';

export type CabinetSection = 'overview' | 'battlegrounds' | 'standard' | 'wild' | 'arena' | 'games';

/** One address of the section; sub-pages name their parent's section. */
export type CabinetPage =
  | { section: 'overview' }
  | { section: 'battlegrounds' }
  | { section: 'battlegrounds'; heroCardId: string }
  | { section: 'standard' | 'wild' }
  | { section: 'standard' | 'wild'; deckId: string }
  | { section: 'arena' }
  | { section: 'games' }
  | { section: 'games'; gameId: string };

export const CABINET_NAV: ReadonlyArray<{ section: CabinetSection; label: string }> = [
  { section: 'overview', label: 'Обзор' },
  { section: 'battlegrounds', label: 'Поля сражений' },
  { section: 'standard', label: 'Стандарт' },
  { section: 'wild', label: 'Вольный' },
  { section: 'arena', label: 'Арена' },
  { section: 'games', label: 'История игр' },
];


export type CabinetFilters = {
  period: StatsPeriod;
  /**
   * `duos=1` true, `duos=0` false, absent null. The Battlegrounds and hero pages
   * read null as Solo (their default); the history reads it as Solo and Duos.
   */
  duos: boolean | null;
  mmr: GlobalMmrFilter;
  mode: PlayerStatsMode | null;
  playerClass: HearthstoneClass | null;
  opponentClass: HearthstoneClass | null;
  heroCardId: string | null;
  deckId: string | null;
  page: number;
};

export const DEFAULT_CABINET_FILTERS: CabinetFilters = {
  period: 'all', duos: null, mmr: 'TOP_50_PERCENT', mode: null, playerClass: null, opponentClass: null, heroCardId: null, deckId: null, page: 1,
};

const PERIODS: readonly StatsPeriod[] = ['all', '7', '30', '90', 'season'];
const MMR: readonly GlobalMmrFilter[] = ['TOP_50_PERCENT', 'TOP_20_PERCENT', 'TOP_5_PERCENT', 'TOP_1_PERCENT'];
const MODES: readonly PlayerStatsMode[] = ['battlegrounds', 'standard', 'wild', 'arena'];
const MAX_PAGE = 10_000;

function pick<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return value !== null && allowed.includes(value as T) ? value as T : null;
}

const isClass = (value: string | null): value is HearthstoneClass => value !== null && Object.hasOwn(CLASS_LABELS, value);

/** The filters of an address query; an unknown or invalid value leaves its default, never an error. */
export function parseCabinetFilters(search: string | null): CabinetFilters {
  const params = new URLSearchParams(search ?? '');
  const page = Number(params.get('page'));
  const hero = params.get('hero');
  const deck = params.get('deck');
  const playerClass = params.get('class');
  const opponentClass = params.get('opponentClass');
  return {
    period: pick(params.get('period'), PERIODS) ?? 'all',
    duos: params.get('duos') === '1' ? true : params.get('duos') === '0' ? false : null,
    mmr: pick(params.get('mmr'), MMR) ?? 'TOP_50_PERCENT',
    mode: pick(params.get('mode'), MODES),
    playerClass: isClass(playerClass) ? playerClass : null,
    opponentClass: isClass(opponentClass) ? opponentClass : null,
    heroCardId: hero && HERO_CARD_ID.test(hero) ? hero : null,
    deckId: deck && DECK_ID.test(deck) ? deck : null,
    page: Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1,
  };
}

/** `?period=30&duos=1`: only values that differ from the default, in a fixed order; '' for the default view. */
export function cabinetQuery(filters: Partial<CabinetFilters>): string {
  const merged = { ...DEFAULT_CABINET_FILTERS, ...filters };
  const params = new URLSearchParams();
  if (merged.mode) params.set('mode', merged.mode);
  if (merged.duos !== null) params.set('duos', merged.duos ? '1' : '0');
  if (merged.period !== 'all') params.set('period', merged.period);
  if (merged.mmr !== 'TOP_50_PERCENT') params.set('mmr', merged.mmr);
  if (merged.playerClass) params.set('class', merged.playerClass);
  if (merged.opponentClass) params.set('opponentClass', merged.opponentClass);
  if (merged.heroCardId) params.set('hero', merged.heroCardId);
  if (merged.deckId) params.set('deck', merged.deckId);
  if (merged.page > 1) params.set('page', String(merged.page));
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function cabinetPath(page: CabinetPage | { section: CabinetSection }): string {
  switch (page.section) {
    case 'overview': return '/me/';
    case 'battlegrounds': return 'heroCardId' in page ? `/me/battlegrounds/heroes/${encodeURIComponent(page.heroCardId)}/` : '/me/battlegrounds/';
    case 'standard':
    case 'wild': return 'deckId' in page ? `/me/${page.section}/decks/${encodeURIComponent(page.deckId)}/` : `/me/${page.section}/`;
    case 'arena': return '/me/arena/';
    default: return 'gameId' in page ? `/me/games/${encodeURIComponent(page.gameId)}/` : '/me/games/';
  }
}

/** A page with its filters, e.g. `cabinetHref({ section: 'games' }, { mode: 'battlegrounds', duos: true })`. */
export function cabinetHref(page: CabinetPage | { section: CabinetSection }, filters: Partial<CabinetFilters> = {}): string {
  return `${cabinetPath(page)}${cabinetQuery(filters)}`;
}

/** The section an address belongs to (sub-pages included), or null outside `/me/`. */
export function cabinetSectionOfPath(pathname: string): CabinetSection | null {
  const match = /^\/me(?:\/([a-z]+))?(?:\/|$)/.exec(pathname);
  if (!match) return null;
  if (!match[1]) return 'overview';
  return CABINET_NAV.find(item => item.section !== 'overview' && item.section === match[1])?.section ?? null;
}

/** The page a game row opens. */
export const gamePath = (gameId: string) => cabinetPath({ section: 'games', gameId });
