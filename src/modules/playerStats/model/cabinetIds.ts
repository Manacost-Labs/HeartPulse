/**
 * Path parameters of the section `/me/` on the client: the same patterns as the server's
 * (server/modules/playerGames/model/cabinet.ts) and shared/playerCabinetIds.ts, which a module may not import;
 * tests/player-cabinet-proxy.test.ts holds the copies equal.
 */
export const HERO_CARD_ID_PATTERN = /^[A-Za-z0-9_]{2,64}$/;
export const DECK_ID_PATTERN = /^[A-Za-z0-9_-]{16}$/;
