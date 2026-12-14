import assert from 'node:assert/strict';
import test from 'node:test';
import { assemblePageHref } from '../src/modules/constructedCards/model/assemblePage.js';

test('the card page links to the tool on hs-manacost.ru, in the order of its query', () => {
  assert.equal(assemblePageHref('standard', null), 'https://hs-manacost.ru/standard/assemble/');
  assert.equal(assemblePageHref('standard', 'BE_004'), 'https://hs-manacost.ru/standard/assemble/?card=BE_004');
  assert.equal(assemblePageHref('wild', 'BE_044'), 'https://hs-manacost.ru/standard/assemble/?format=wild&card=BE_044');
  assert.equal(assemblePageHref('wild', null), 'https://hs-manacost.ru/standard/assemble/?format=wild');
});
