/**
 * Path parameters of the statistics section `/me/` and its API
 * (docs/specs/player-stats-pages.md): the Next routes answer a real 404 and
 * the API a 400/404 for anything else. One copy for every runtime.
 */
export const HERO_CARD_ID_PATTERN = /^[A-Za-z0-9_]{2,64}$/;
/** `deckIdOf()` of server/modules/playerGames: a 16-character base64url digest. */
export const DECK_ID_PATTERN = /^[A-Za-z0-9_-]{16}$/;
/** A tracker event id (UUID), the id of a game. */
export const GAME_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
