import assert from 'node:assert/strict';
import { battlegroundBuildKey, battlegroundBuildPath } from '../src/features/battlegroundBuildPaths.js';

// Only Firestone's builds have a page; the address is the key without its source.
assert.equal(battlegroundBuildPath('firestone-demon-self-damage'), '/battlegrounds/builds/demon-self-damage/');
assert.equal(battlegroundBuildPath('hsreplay-12'), null);
assert.equal(battlegroundBuildPath('firestone-fx#0'), null, 'a key an address cannot carry has no page');
assert.equal(battlegroundBuildKey('demon-self-damage'), 'firestone-demon-self-damage');
assert.equal(battlegroundBuildKey('Demon'), null);
assert.equal(battlegroundBuildKey('../x'), null);
console.log('battleground build paths tests passed');
