/*
 * What the Standard and Wild pages of `/me/` draw (docs/specs/player-stats-pages.md
 * «Стандарт / Вольный», «Deck»), computed from one constructed answer. The
 * components only render.
 */
import { CLASS_LABELS, winrate } from './format';
import { deckCards, winrateTone, type DeckCard, type Tone } from './profileView';
import type { ConstructedStats, HearthstoneClass, RecentConstructedGame } from './stats';

/** Same threshold as the deck cards and the heat grid: fewer games and a rate is muted. */
const LOW_SAMPLE = 5;
/** The win rate line starts once the deck has this many games behind it, like the deck cards' line. */
const MIN_LINE_GAMES = 5;

export type CabinetDeckRow = DeckCard & { id: string | null };
export type DeckSortKey = 'games' | 'winrate' | 'lastPlayed' | 'name';
export type SortDirection = 'asc' | 'desc';

/** The account's decks with their address; a deck from a server before the cabinet has no `id` and no page. */
export function cabinetDeckRows(stats: ConstructedStats): CabinetDeckRow[] {
  // `deckCards` keeps the order of `stats.decks`, so the index pairs each card with its deck.
  return deckCards(stats).map((card, index) => ({ ...card, id: stats.decks[index]?.id ?? null }));
}

/** The direction a column sorts in on its first click: numbers from the largest, names from А. */
export const DEFAULT_SORT_DIRECTION: Record<DeckSortKey, SortDirection> = { games: 'desc', winrate: 'desc', lastPlayed: 'desc', name: 'asc' };

/**
 * Decks in the chosen order. A deck without a win rate goes last either way;
 * equal values keep the more played deck first.
 */
export function sortDeckRows(rows: readonly CabinetDeckRow[], key: DeckSortKey, direction: SortDirection): CabinetDeckRow[] {
  const sign = direction === 'asc' ? 1 : -1;
  const value = (row: CabinetDeckRow) => (key === 'games' ? row.games : key === 'winrate' ? row.rate : key === 'lastPlayed' ? row.lastPlayedAt : null);
  return [...rows].sort((left, right) => {
    if (key === 'name') return sign * left.title.localeCompare(right.title, 'ru') || right.games - left.games;
    const a = value(left);
    const b = value(right);
    if (a === null || b === null) return a === b ? right.games - left.games : a === null ? 1 : -1;
    return sign * (a - b) || right.games - left.games;
  });
}

export type WinrateRow = { key: string; label: string; playerClass: HearthstoneClass; games: number; wins: number; rate: number | null;
  tone: Tone; low: boolean };

const row = (key: string, label: string, playerClass: HearthstoneClass, entry: { games: number; wins: number }): WinrateRow => {
  const rate = winrate(entry);
  return { key, label, playerClass, games: entry.games, wins: entry.wins, rate, tone: entry.games < LOW_SAMPLE ? 0 : winrateTone(rate),
    low: entry.games < LOW_SAMPLE };
};

/** Every opponent class of the answer, most met first. */
export function opponentClassRows(stats: ConstructedStats): WinrateRow[] {
  return stats.opponentClasses.map(entry => row(entry.opponentClass, CLASS_LABELS[entry.opponentClass], entry.opponentClass, entry));
}

/**
 * Opponent archetypes among the answer's latest games (`recentGames`, at most
 * 50): the statistics answer counts opponents only by class, so this is a
 * sample of the newest games, not the whole period. Games whose archetype the
 * tracker did not recognise are left out.
 */
export function opponentArchetypeRows(games: readonly RecentConstructedGame[]): { rows: WinrateRow[]; sample: number } {
  const byArchetype = new Map<string, { label: string; playerClass: HearthstoneClass; games: number; wins: number }>();
  for (const game of games) {
    const label = game.opponentArchetype?.trim();
    if (!label) continue;
    const key = `${game.opponentClass}:${label.toLocaleLowerCase('ru')}`;
    const entry = byArchetype.get(key) ?? { label, playerClass: game.opponentClass, games: 0, wins: 0 };
    entry.games += 1;
    if (game.result === 'win') entry.wins += 1;
    byArchetype.set(key, entry);
  }
  const rows = [...byArchetype.entries()].map(([key, entry]) => row(key, entry.label, entry.playerClass, entry))
    .sort((left, right) => right.games - left.games || (right.rate ?? 0) - (left.rate ?? 0));
  return { rows, sample: games.length };
}

export type SideSplit = Array<{ side: 'first' | 'coin'; label: string; games: number; wins: number; rate: number | null; tone: Tone }>;

/** Going first against the coin; empty when the tracker sent the turn order for no game. */
export function firstCoinSplit(summary: ConstructedStats['summary']): SideSplit {
  if (summary.first.games + summary.coin.games === 0) return [];
  return [
    { side: 'first' as const, label: 'Первый ход', ...summary.first },
    { side: 'coin' as const, label: 'С монетой', ...summary.coin },
  ].map(item => {
    const rate = winrate(item);
    return { ...item, rate, tone: item.games < LOW_SAMPLE ? 0 : winrateTone(rate) };
  });
}

export type DeckLinePoint = { id: string; startedAt: number; value: number; result: RecentConstructedGame['result'] };

/**
 * The deck's win rate after each of its latest games (at most 50, oldest
 * first). The games before that window are known only as a total, so each
 * point is the deck's real win rate in the period up to that game, not a
 * rate of the window alone. Starts at the deck's fifth game; empty when
 * fewer than two points remain.
 */
export function deckWinrateLine(deck: { games: number; wins: number }, recentGames: readonly RecentConstructedGame[]): DeckLinePoint[] {
  const window = [...recentGames].sort((left, right) => left.startedAt - right.startedAt);
  let games = Math.max(0, deck.games - window.length);
  let wins = Math.max(0, deck.wins - window.filter(game => game.result === 'win').length);
  const points: DeckLinePoint[] = [];
  for (const game of window) {
    games += 1;
    if (game.result === 'win') wins += 1;
    if (games >= MIN_LINE_GAMES) points.push({ id: game.id, startedAt: game.startedAt, value: Math.round((wins / games) * 1_000) / 10, result: game.result });
  }
  return points.length > 1 ? points : [];
}

/** The archetype's win rate of all players, when the answer may compare (`global.availability` «available»). */
export function deckGlobalRate(stats: ConstructedStats, deck: Pick<ConstructedStats['decks'][number], 'archetype' | 'playerClass'>): number | null {
  if (!deck.archetype) return null;
  return stats.archetypes.find(item => item.playerClass === deck.playerClass && item.archetype === deck.archetype)?.globalWinrate ?? null;
}

/** «3 дек.» in the viewer's time zone (own games only); another year adds it. */
export function formatPlayedDay(timestamp: number, now = Date.now()): string {
  const date = new Date(timestamp);
  const year = date.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' as const } : {};
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...year });
}
