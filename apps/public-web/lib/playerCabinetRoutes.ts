import 'server-only';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DECK_ID_PATTERN, GAME_ID_PATTERN, HERO_CARD_ID_PATTERN } from '@/shared/playerCabinetIds';
import { playerCabinetMetadata } from './playerCabinetMetadata';
import { fetchAsViewer } from './viewerSession';

/*
 * The real 404 of the `/me/` detail pages (docs/specs/player-stats-pages.md
 * «Routes»). It is decided in `generateMetadata`: metadata resolves before the
 * response starts (`htmlLimitedBots` in next.config.mjs), while the page body
 * renders inside the cabinet shell, which shows its children only in the
 * browser — a `notFound()` there would arrive after a 200.
 */

/** True only when the viewer's own API says the item does not exist for them; any doubt (no session, failure) renders the page. */
async function missingForViewer(path: string, missing: (status: number, body: Record<string, unknown>) => boolean): Promise<boolean> {
  try {
    const response = await fetchAsViewer(path, 3_000);
    if (!response?.headers.get('content-type')?.includes('application/json')) return false;
    const body: unknown = await response.json();
    return Boolean(body) && typeof body === 'object' && missing(response.status, body as Record<string, unknown>);
  } catch {
    return false;
  }
}

/** `/me/games/<gameId>/`: a malformed id, or one the signed-in viewer has no game with (the API's own «Игра не найдена»). */
export async function playerGameMetadata(gameId: string): Promise<Metadata> {
  if (!GAME_ID_PATTERN.test(gameId)
    || await missingForViewer(`/api/account/games/${gameId}`, (status, body) => status === 404 && body.error === 'Игра не найдена')) notFound();
  return playerCabinetMetadata('Игра');
}

/** `/me/<format>/decks/<deckId>/`: a malformed id, or a deck the signed-in viewer never played (`deck: null` over all time). */
export async function playerDeckMetadata(format: 'standard' | 'wild', deckId: string): Promise<Metadata> {
  if (!DECK_ID_PATTERN.test(deckId)
    || await missingForViewer(`/api/account/game-stats/${format}/decks/${deckId}`, (status, body) => status === 200 && body.deck === null)) notFound();
  return playerCabinetMetadata(`Колода — ${format === 'wild' ? 'Вольный' : 'Стандарт'}`);
}

/** `/me/battlegrounds/heroes/<heroCardId>/`: only a malformed id; a hero without games shows the page's empty state. */
export function playerHeroMetadata(heroCardId: string): Metadata {
  if (!HERO_CARD_ID_PATTERN.test(heroCardId)) notFound();
  return playerCabinetMetadata('Герой — Поля сражений');
}
