import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cabinetDeckRows,
  deckGlobalRate,
  deckWinrateLine,
  firstCoinSplit,
  opponentArchetypeRows,
  opponentClassRows,
  sortDeckRows,
} from '../src/modules/playerStats/model/constructedCabinet';
import type { RecentConstructedGame } from '../src/modules/playerStats/model/stats';
import { BLOOD_DK_ID, CONSTRUCTED_FIXTURE, DECK_FIXTURE } from '../src/modules/playerStats/ui/cabinet/constructed/constructedFixtures';

test('deck rows keep each deck with its own address, and a deck without an id has none', () => {
  const rows = cabinetDeckRows(CONSTRUCTED_FIXTURE);
  assert.deepEqual(rows.map(row => [row.title, row.id]), [
    ['Кровь и лёд', BLOOD_DK_ID], ['Драконы', 'PrIeSt_Dragon-01'], ['Elemental Shaman', 'ShAmAn_Element01'],
  ]);
  assert.equal(rows[0].globalRate, 52.4);
  const legacy = cabinetDeckRows({ ...CONSTRUCTED_FIXTURE, decks: CONSTRUCTED_FIXTURE.decks.map(({ id: _id, ...deck }) => deck) });
  assert.ok(legacy.every(row => row.id === null));
});

test('decks sort by any column; a missing win rate stays last and ties keep the more played deck first', () => {
  const rows = cabinetDeckRows(CONSTRUCTED_FIXTURE);
  const titles = (key: Parameters<typeof sortDeckRows>[1], direction: 'asc' | 'desc') => sortDeckRows(rows, key, direction).map(row => row.title);
  assert.deepEqual(titles('winrate', 'desc'), ['Кровь и лёд', 'Elemental Shaman', 'Драконы']);
  assert.deepEqual(titles('winrate', 'asc'), ['Драконы', 'Elemental Shaman', 'Кровь и лёд']);
  assert.deepEqual(titles('games', 'asc'), ['Elemental Shaman', 'Драконы', 'Кровь и лёд']);
  assert.deepEqual(titles('lastPlayed', 'desc'), ['Кровь и лёд', 'Драконы', 'Elemental Shaman']);
  assert.deepEqual(titles('name', 'asc'), ['Драконы', 'Кровь и лёд', 'Elemental Shaman'].sort((a, b) => a.localeCompare(b, 'ru')));
  const unknown = [...rows, { ...rows[2], key: 'none', title: 'Без игр', rate: null, games: 0 }];
  assert.equal(sortDeckRows(unknown, 'winrate', 'asc').at(-1)?.title, 'Без игр');
  assert.equal(sortDeckRows(unknown, 'winrate', 'desc').at(-1)?.title, 'Без игр');
  // The input is not reordered in place: React keeps the answer it rendered.
  assert.equal(rows[0].title, 'Кровь и лёд');
});

test('the deck win rate line is the period rate up to each of the latest games, from the fifth game on', () => {
  const games = (results: Array<'win' | 'loss'>) => results.map((result, index): RecentConstructedGame => ({
    ...CONSTRUCTED_FIXTURE.recentGames[0], id: `g${index}`, startedAt: 1_000 + index, result,
  })).reverse();
  // 10 earlier games with 6 wins, then the latest four (newest first in the answer).
  const line = deckWinrateLine({ games: 14, wins: 8 }, games(['win', 'loss', 'win', 'loss']));
  assert.deepEqual(line.map(point => point.value), [63.6, 58.3, 61.5, 57.1]);
  assert.deepEqual(line.map(point => point.id), ['g0', 'g1', 'g2', 'g3']);
  // A new deck: the first four games are noise and are left out.
  assert.deepEqual(deckWinrateLine({ games: 6, wins: 3 }, games(['win', 'win', 'loss', 'loss', 'win', 'loss'])).map(point => point.value), [60, 50]);
  assert.deepEqual(deckWinrateLine({ games: 4, wins: 2 }, games(['win', 'loss', 'win', 'loss'])), []);
});

test('opponent archetypes are the answer\'s aggregate of the whole period, not its latest games', () => {
  const rows = opponentArchetypeRows(CONSTRUCTED_FIXTURE);
  assert.deepEqual(rows.map(row => [row.label, row.playerClass, row.games]), [['Spell Mage', 'MAGE', 11], ['Cycle Rogue', 'ROGUE', 9],
    ['Dragon Priest', 'PRIEST', 4]]);
  assert.ok(rows.reduce((sum, row) => sum + row.games, 0) > CONSTRUCTED_FIXTURE.recentGames.filter(game => game.opponentArchetype).length);
  assert.ok(rows.every(row => row.games < 5 ? row.low && row.tone === 0 : !row.low));
  assert.deepEqual(opponentArchetypeRows({}), [], 'an answer of a server before the aggregate has none');
});

test('opponent classes, the first/coin split and the archetype average come from the answer', () => {
  const classes = opponentClassRows(CONSTRUCTED_FIXTURE);
  assert.equal(classes[0].label, 'Маг');
  assert.equal(classes[0].rate, 64.3);
  assert.equal(classes.at(-1)?.low, true);
  assert.deepEqual(firstCoinSplit(CONSTRUCTED_FIXTURE.summary).map(side => [side.label, side.rate]), [['Первый ход', 60], ['С монетой', 54.8]]);
  assert.deepEqual(firstCoinSplit({ ...CONSTRUCTED_FIXTURE.summary, first: { games: 0, wins: 0 }, coin: { games: 0, wins: 0 } }), []);
  assert.equal(deckGlobalRate(DECK_FIXTURE, DECK_FIXTURE.decks[0]), 52.4);
  assert.equal(deckGlobalRate(DECK_FIXTURE, { archetype: null, playerClass: 'DEATHKNIGHT' }), null);
});
