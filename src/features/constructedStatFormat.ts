import { pluralRu } from '../shared/text/pluralRu';

/**
 * Numbers of the constructed pages (meta, archetypes, matchups, decks, cards) in one Russian form: one decimal
 * with a comma and the sign right after the number, «57,5%» (Intl's `style: 'percent'` writes «57,5 %»).
 */
const ONE_DECIMAL = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Fewer games than this: the numbers are a rough estimate and the row says «мало игр». */
export const FEW_GAMES = 1000;

/** «57,5%»; a dash without a value. */
export function ruPercent(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? '—' : `${ONE_DECIMAL.format(value)}%`;
}

/**
 * A share of games or decks: «2,4%», and «<0,1%» for a share above zero that one decimal would show as «0,0%».
 * `played`: the row has games, so a share the source rounded to 0 is a small one, not none.
 */
export function ruShare(value: number | null | undefined, played = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value < 0.05 && (value > 0 || played) ? '<0,1%' : ruPercent(value);
}

/** The «мало игр» hint: a row with games, but fewer than `FEW_GAMES`. */
export function fewGames(games: number | null | undefined): boolean {
  return typeof games === 'number' && games > 0 && games < FEW_GAMES;
}

/** Digit groups by a no-break space, not by ICU's locale (some engines write a narrow one): «1 000». */
const grouped = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

/** The hint's tooltip: «289 игр — меньше 1 000, оценка приблизительная». */
export function fewGamesTitle(games: number): string {
  return `${grouped(games)} ${pluralRu(games, 'игра', 'игры', 'игр')} — меньше ${grouped(FEW_GAMES)}, оценка приблизительная`;
}
