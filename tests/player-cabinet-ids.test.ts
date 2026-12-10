import assert from 'node:assert/strict';
import test from 'node:test';
import * as shared from '../shared/playerCabinetIds';
import * as server from '../server/modules/playerGames/model/cabinet';
import * as client from '../src/modules/playerStats/model/cabinetIds';

// The `/me/` path parameters (docs/specs/player-stats-pages.md «Routes»): a module may not import the top-level
// shared directory, so the server and the client module keep copies of the patterns the Next routes read.
test('every runtime checks the cabinet ids with the same patterns', () => {
  for (const name of ['HERO_CARD_ID_PATTERN', 'DECK_ID_PATTERN', 'GAME_ID_PATTERN'] as const) {
    assert.equal(String(server[name]), String(shared[name]), name);
  }
  assert.equal(String(client.HERO_CARD_ID_PATTERN), String(shared.HERO_CARD_ID_PATTERN));
  assert.equal(String(client.DECK_ID_PATTERN), String(shared.DECK_ID_PATTERN));
});
