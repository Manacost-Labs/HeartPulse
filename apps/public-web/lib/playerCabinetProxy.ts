import { DECK_ID_PATTERN, GAME_ID_PATTERN, HERO_CARD_ID_PATTERN } from '@/shared/playerCabinetIds';
import { fetchAsViewer, type Viewer } from './viewerSession';

/*
 * The real 404 of the `/me/` detail pages (docs/specs/player-stats-pages.md
 * «Routes»), decided in `proxy.ts` before rendering. The page cannot decide it:
 * the cabinet shell renders its page only in the browser, so a `notFound()` of
 * the page (or of its metadata) is never reached by the server render, and the
 * document goes out as a 200.
 */

const DETAIL = /^\/me\/(?:games\/([^/]+)|(standard|wild)\/decks\/([^/]+)|battlegrounds\/heroes\/([^/]+))\/?$/;

/** True only when the viewer's own API says the item does not exist for them; any doubt (no session, a failure) renders the page. */
async function missingForViewer(path: string, viewer: Viewer, missing: (status: number, body: Record<string, unknown>) => boolean): Promise<boolean> {
  try {
    const response = await fetchAsViewer(path, viewer, 3_000);
    if (!response?.headers.get('content-type')?.includes('application/json')) return false;
    const body: unknown = await response.json();
    return Boolean(body) && typeof body === 'object' && missing(response.status, body as Record<string, unknown>);
  } catch {
    return false;
  }
}

/**
 * Whether a `/me/` address is a detail page that does not exist: a malformed
 * game, deck or hero id always; with `checkViewer`, also a game or deck the
 * signed-in viewer does not have (their own API's 404 «Игра не найдена», or a
 * deck answer over all time with `deck: null`). A hero without games is a page.
 */
export async function playerCabinetNotFound(pathname: string, viewer: Viewer, checkViewer: boolean): Promise<boolean> {
  const match = DETAIL.exec(pathname);
  if (!match) return false;
  const [, gameId, format, deckId, heroCardId] = match;
  if (heroCardId !== undefined) return !HERO_CARD_ID_PATTERN.test(heroCardId);
  if (gameId !== undefined) {
    if (!GAME_ID_PATTERN.test(gameId)) return true;
    return checkViewer && missingForViewer(`/api/account/games/${gameId}`, viewer,
      (status, body) => status === 404 && body.error === 'Игра не найдена');
  }
  if (!DECK_ID_PATTERN.test(deckId)) return true;
  return checkViewer && missingForViewer(`/api/account/game-stats/${format}/decks/${deckId}`, viewer,
    (status, body) => status === 200 && body.deck === null);
}
