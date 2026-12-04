import assert from 'node:assert/strict';
import { placementBands, placementNumber, topFourShare } from '../src/features/battlegroundPlacementBands.js';

assert.equal(placementNumber('3,72'), 3.72);
assert.equal(placementNumber('3.72'), 3.72);
assert.equal(placementNumber(''), null);
assert.equal(placementNumber('—'), null);

// Solo: the best quarter strong, the worst weak, whatever the scale.
const solo = placementBands(['3,35', '3,72', '3,74', '3,83', '3,92', '4,05', '4,12', '4,40']);
assert.deepEqual(['3,35', '3,74', '3,92', '4,12', '4,40'].map(solo), ['strong', 'good', 'even', 'weak', 'weak']);
// Duos (1–4) and builds (2.8–4.5) colour on their own scale: no list is all green or all red.
const duos = placementBands([2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8]);
assert.deepEqual([2.1, 2.8].map(duos), ['strong', 'weak']);
// Too few values to tell quarters apart, or no number: no colour.
assert.equal(placementBands(['3,1', '3,2'])('3,1'), null);
assert.equal(solo('нет'), null);

assert.equal(topFourShare(['16.2%', '14%', '26%', '14%', '13%']), 70.2);
assert.equal(topFourShare(['16,2', '14']), null);
assert.equal(topFourShare(null), null);
