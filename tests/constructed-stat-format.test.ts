import assert from 'node:assert/strict';
import test from 'node:test';
import { FEW_GAMES, fewGames, fewGamesTitle, ruPercent, ruShare } from '../src/features/constructedStatFormat';

// One Russian form on every constructed page (#visual audit 2026-12-01): «51,6%», never «51,6 %», «54%» or «3,48%».
test('a percentage has one decimal, a comma and no space before the sign', () => {
  assert.equal(ruPercent(51.6), '51,6%');
  assert.equal(ruPercent(54), '54,0%');
  assert.equal(ruPercent(3.48), '3,5%');
  assert.equal(ruPercent(null), '—');
  assert.equal(ruPercent(Number.NaN), '—');
  assert.doesNotMatch(ruPercent(87.8), /\s/);
});

test('a share the source rounded to zero reads «<0,1%» for an archetype with games, not «0%»', () => {
  assert.equal(ruShare(0, true), '<0,1%');
  assert.equal(ruShare(0.02), '<0,1%');
  assert.equal(ruShare(0), '0,0%');
  assert.equal(ruShare(0.1, true), '0,1%');
  assert.equal(ruShare(1), '1,0%');
  assert.equal(ruShare(null, true), '—');
});

test('«мало игр» marks a row with games below the threshold and names the count', () => {
  assert.equal(FEW_GAMES, 1000);
  assert.equal(fewGames(289), true);
  assert.equal(fewGames(999), true);
  assert.equal(fewGames(1000), false);
  assert.equal(fewGames(0), false);
  assert.equal(fewGames(null), false);
  assert.equal(fewGamesTitle(289), '289 игр — меньше 1 000, оценка приблизительная');
  assert.match(fewGamesTitle(21), /^21 игра —/);
  assert.match(fewGamesTitle(342), /^342 игры —/);
});
