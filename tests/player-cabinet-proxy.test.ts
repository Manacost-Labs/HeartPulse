import assert from 'node:assert/strict';
import test from 'node:test';
import { playerCabinetNotFound } from '../apps/public-web/lib/playerCabinetProxy';
import * as shared from '../shared/playerCabinetIds';
import * as server from '../server/modules/playerGames/model/cabinet';
import * as client from '../src/modules/playerStats/model/cabinetIds';

// The real 404 of the `/me/` detail pages (docs/specs/player-stats-pages.md «Routes»), decided by proxy.ts.
const GAME = '0199b2d2-7cc7-7d75-bcea-7d28b628ef01';
const DECK = 'AbCdEfGh12345678';
const signedIn = { cookie: (name: string) => (name === 'manacost_auth_token' ? 'token' : undefined), forwardedFor: '203.0.113.7' };
const signedOut = { cookie: () => undefined, forwardedFor: null };

type Call = { url: string; cookie: string | null; forwardedFor: string | null };
function answering(status: number, body: unknown) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: URL | string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(input), cookie: headers.get('cookie'), forwardedFor: headers.get('x-forwarded-for') });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

test('a malformed id is a 404 for everybody, without asking the API', async () => {
  const calls = answering(200, {});
  for (const path of ['/me/games/not-an-id/', '/me/standard/decks/short/', '/me/wild/decks/%3Cx%3E/', '/me/battlegrounds/heroes/%3Cx%3E/']) {
    assert.equal(await playerCabinetNotFound(path, signedOut, true), true, path);
  }
  for (const path of ['/me/', '/me/games/', '/me/standard/', `/me/battlegrounds/heroes/BG20_HERO_242/`, '/me/unknown/', '/standard/decks/x/']) {
    assert.equal(await playerCabinetNotFound(path, signedIn, true), false, path);
  }
  assert.equal(calls.length, 0);
});

test('a game the signed-in viewer does not have is a 404; their own game is a page', async () => {
  let calls = answering(404, { error: 'Игра не найдена' });
  assert.equal(await playerCabinetNotFound(`/me/games/${GAME}/`, signedIn, true), true);
  assert.deepEqual(calls, [{ url: `http://127.0.0.1:3001/api/account/games/${GAME}`, cookie: 'manacost_auth_token=token',
    forwardedFor: '203.0.113.7' }], 'the viewer\'s own session and address');
  answering(200, { game: {} });
  assert.equal(await playerCabinetNotFound(`/me/games/${GAME}/`, signedIn, true), false);
  // The statistics switched off answer another 404: the page shows its own state.
  answering(404, { error: 'Not found' });
  assert.equal(await playerCabinetNotFound(`/me/games/${GAME}/`, signedIn, true), false);
});

test('a deck the viewer never played is a 404, one with games a page', async () => {
  const calls = answering(200, { games: 0, deck: null });
  assert.equal(await playerCabinetNotFound(`/me/wild/decks/${DECK}/`, signedIn, true), true);
  assert.equal(calls[0].url, `http://127.0.0.1:3001/api/account/game-stats/wild/decks/${DECK}`, 'over all time');
  answering(200, { games: 3, deck: { id: DECK } });
  assert.equal(await playerCabinetNotFound(`/me/standard/decks/${DECK}/`, signedIn, true), false);
});

test('without a session, for a script fetch or when the API fails, the page renders', async () => {
  const calls = answering(404, { error: 'Игра не найдена' });
  assert.equal(await playerCabinetNotFound(`/me/games/${GAME}/`, signedOut, true), false);
  assert.equal(await playerCabinetNotFound(`/me/games/${GAME}/`, signedIn, false), false);
  assert.equal(calls.length, 0);
  globalThis.fetch = (async () => { throw new Error('down'); }) as typeof fetch;
  assert.equal(await playerCabinetNotFound(`/me/games/${GAME}/`, signedIn, true), false);
  answering(503, { error: 'Не удалось загрузить статистику' });
  assert.equal(await playerCabinetNotFound(`/me/standard/decks/${DECK}/`, signedIn, true), false);
});

test('every runtime checks the cabinet ids with the same patterns', () => {
  for (const name of ['HERO_CARD_ID_PATTERN', 'DECK_ID_PATTERN', 'GAME_ID_PATTERN'] as const) {
    assert.equal(String(server[name]), String(shared[name]), name);
  }
  assert.equal(String(client.HERO_CARD_ID_PATTERN), String(shared.HERO_CARD_ID_PATTERN));
  assert.equal(String(client.DECK_ID_PATTERN), String(shared.DECK_ID_PATTERN));
});
