import assert from 'node:assert/strict';
import test from 'node:test';
import { decode as decodeStrict } from '@manacost-labs/deckstrings';
import { decode, encode, type DeckDefinition } from '../shared/deckstring.js';

// The codes and decks below were written and read by `@firestone-hs/deckstrings` 2.2.9, which the site used before:
// a code identifies an archetype, so the ones already stored and shared must not change.
const MAGE = 'AAECAa0GCpbUBM/GBc/2BdiBBqmVBsekBq+oBtfSBvjTB4XmBwrLoAS7xAWi6QXt9wX7gAbGnAbCtgaAuAamnQavqAYAAA==';
const TWO_SIDEBOARDS = 'AAEBAQcC/cQFx6QGAegHAAEF0A/9xAXPxgX9xAXzswbHpAb2swbHpAaw2wb9xAUAAA==';
const twoSideboards: DeckDefinition = {
  cards: [[1000, 2], [90749, 1], [102983, 1]],
  heroes: [7],
  format: 1,
  sideboards: [
    { keyCardDbfId: 90749, cards: [[2000, 1], [90959, 1], [110000, 1]] },
    { keyCardDbfId: 102983, cards: [[104947, 1], [104950, 1]] },
  ],
};

test('E.T.C. and Zilliax in one deck keep the code the game writes', () => {
  assert.deepEqual(decode(TWO_SIDEBOARDS), twoSideboards);
  assert.equal(encode(twoSideboards), TWO_SIDEBOARDS);
  assert.equal(encode({ ...twoSideboards, sideboards: [...twoSideboards.sideboards ?? []].reverse() }), TWO_SIDEBOARDS);
});

test('sideboards keep the order of the code, also with one card in two of them', () => {
  const code = 'AAEBAa0GAoHxBILxBAHxogQAAQXzogSB8QTzogTyogSK8QSB8QSL8QSC8QSM8QSC8QQAAA==';
  const deck = decode(code);

  assert.deepEqual(deck.sideboards?.map(board => board.keyCardDbfId), [80001, 70002, 80002]);
  assert.equal(encode(deck), code);
});

test('a code pasted damaged opens as the same deck', () => {
  const deck = decode(MAGE);
  const trailing = Buffer.concat([Buffer.from(MAGE, 'base64'), Buffer.from([7, 1])]).toString('base64');
  const damaged = {
    'white space inside': `${MAGE.slice(0, 20)} ${MAGE.slice(20, 40)}\r\n${MAGE.slice(40)}\n`,
    'no padding': MAGE.replace(/=+$/, ''),
    'text after the padding': `${MAGE}AAAA`,
    'the URL alphabet': MAGE.replaceAll('+', '-').replaceAll('/', '_'),
    'bytes after the deck': trailing,
  };

  for (const [name, code] of Object.entries(damaged)) {
    assert.throws(() => decodeStrict(code), name);
    assert.deepEqual(decode(code), deck, name);
  }
});

test('impossible entries of a code are read for the callers to drop', () => {
  // A player's code: an empty slot and a merged id.
  const cards = decode('AAECAea5AwfB/gbDgwf1mAeKqgeSqgeTqgeO2gcL4fgF3v8G/oMHtpch55OHkr8Hlb8HxN0Hxt0Hx90HteEHAAA=').cards;
  assert.deepEqual(cards[0], [0, 2]);
  assert.deepEqual(cards.at(-1), [257467468263, 2]);

  assert.deepEqual(decode('AAECAQcCBQUBBgAA').cards, [[5, 1], [5, 1], [6, 2]]);
  assert.deepEqual(decode('AAECAAEFAAAA'), { cards: [[5, 1]], heroes: [], format: 2, sideboards: undefined });
  // The first hero names the class.
  assert.deepEqual(decode('AAECAgeqCAEFAAAA').heroes, [1066, 7]);
});

test('a card listed twice stays listed twice in the code', () => {
  assert.equal(encode({ format: 2, heroes: [7], cards: [[5, 1], [6, 2], [5, 1]] }), 'AAECAQcCBQUBBgAA');
});

test('empty entries stay out of the code', () => {
  assert.equal(encode({ format: 2, heroes: [7], cards: [[5, 1], [0, 2], [8, 0], [Number.NaN, 1]] }), 'AAECAQcBBQAAAA==');
  assert.equal(encode({ format: 2, heroes: [7], cards: [[5, 1]], sideboards: [] }), 'AAECAQcBBQAAAA==');
  assert.equal(encode({ format: 2, heroes: [7], cards: [[5, 1]], sideboards: [{ keyCardDbfId: 5, cards: [] }] }),
    'AAECAQcBBQAAAQAAAA==');
});

// The game has no such deck; 2.2.9 wrote the count before the card id and read other cards back.
test('three copies of a sideboard card read back as written', () => {
  const deck: DeckDefinition = { format: 1, heroes: [7], cards: [[10, 1], [20, 4]],
    sideboards: [{ keyCardDbfId: 10, cards: [[30, 3]] }, { keyCardDbfId: 20, cards: [[40, 5]] }] };
  assert.deepEqual(decode(encode(deck)), deck);
});

test('what is not a deck code or a deck throws', () => {
  for (const text of ['', 'not a deck', 'AAED', 'AAECAa0G', 'AAIBAQcAAAA=', 'AAEFAQcAAAA=', 'AQECAQcAAAA=', MAGE.slice(0, 40)]) {
    assert.throws(() => decode(text), `"${text}"`);
  }
  assert.throws(() => encode({ format: 2, heroes: [0], cards: [[5, 1]] }));
  assert.throws(() => encode({ format: 2, heroes: [7], cards: [[5, 1.5]] }));
  assert.throws(() => encode({ format: 9 as 1, heroes: [7], cards: [[5, 1]] }));
});
