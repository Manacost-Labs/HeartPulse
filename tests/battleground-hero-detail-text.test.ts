import assert from 'node:assert/strict';
import { bgHeroArmorValue } from '../src/features/battlegroundHeroDetailText';

// A hero without Duo armor is shown with the Solo value only: «Броня 15», never «дуо null».
assert.equal(bgHeroArmorValue({ normal: 15, duos: null }, 'normal'), '15');
assert.equal(bgHeroArmorValue({ normal: 15, duos: null }, 'duos'), '—');
assert.equal(bgHeroArmorValue({ normal: 15, duos: '' }, 'duos'), '—');
assert.equal(bgHeroArmorValue({ normal: 15, duos: 10 }, 'duos'), '10');
assert.equal(bgHeroArmorValue({ normal: '12', duos: undefined }, 'normal'), '12');
assert.equal(bgHeroArmorValue(null, 'normal'), '—');

console.log('battleground hero detail text tests passed');
