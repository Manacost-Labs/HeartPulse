// What the client draws beside the cards (summary `clientFields`): the corpse counters, triggers and the rope of a
// Constructed game, the tavern's prices. The rules are those of the app's import filter, line for line.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sanitizeReplayText, type SanitizedReplay } from '../server/modules/replayShares/public.js';

const sample = (path: string) => readFileSync(new URL(`./fixtures/replay-shares/${path}.hpr`, import.meta.url), 'utf8');
const accepted = (text: string): SanitizedReplay => {
  const result = sanitizeReplayText(text, new Set());
  assert.ok(!('code' in result), `refused: ${JSON.stringify(result)}`);
  return result;
};

// The sha256 of what the site stored for these files before it knew the client fields (434c45c).
const STORED_BEFORE = {
  'battlegrounds-5th': '575e6b0484c2e645a05bfdce8230feeb1894615569b9843b9837ad95cda5792f',
  'battlegrounds-steps': '324ae941658b7c80b945d03da44465d0598c25472157bee3de98645762450acd',
  'duos-partner': '912d8518b5399a8b13a0cd9b1bc62efaa798dc1d3137b042145fd522dfc64367',
  'constructed-win': 'de36c53addb6aa447c9e0d76a2a51327f3e908358136eb849421b16b4269a361',
  'synthetic-constructed': 'de0f73de5d1b2c03a272731f9bf127f5d00687a44a0bf7c3ae4b9d26d7d16712',
};

for (const [name, sha256] of Object.entries(STORED_BEFORE)) {
  test(`${name}: a file recorded before the client fields is stored byte for byte as before`, () => {
    const { text } = accepted(sample(`before-client-fields/${name}`));
    assert.equal(createHash('sha256').update(text).digest('hex'), sha256);
    assert.doesNotMatch(text, /clientFields/);
  });
}
