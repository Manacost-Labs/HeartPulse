import assert from 'node:assert/strict';
import { buildFitsLobby, buildTribesLabel, lobbyBuilds, lobbyFromQuery, lobbyQuery, lobbyTribesOf, minimalNeeds } from '../src/features/battlegroundLobby.js';

const build = (key: string, avgPlacement: number | null, ...races: string[][]) =>
  ({ key, avgPlacement, coreCards: races.map(cardRaces => ({ races: cardRaces })) });
const demons = build('demons', 3.4, ['DEMON'], ['DEMON'], ['NONE']);
const demonPirates = build('apm', 3.1, ['DEMON'], ['PIRATE']);
const dragonsOrBeasts = build('mixed', 3.9, ['DRAGON', 'BEAST'], ['ALL']);
const neutral = build('neutral', 4.2, ['NONE'], ['ALL']);

// A key minion of several types needs one of them; one of every type or of none needs nothing.
assert.equal(buildFitsLobby(dragonsOrBeasts, new Set(['BEAST'])), true);
assert.equal(buildFitsLobby(dragonsOrBeasts, new Set(['DEMON'])), false);
assert.equal(buildFitsLobby(neutral, new Set(['DEMON'])), true);
assert.equal(buildFitsLobby(demonPirates, new Set(['DEMON'])), false, 'every key type must be in the lobby');

// A need another one implies is not said: a dragon already covers «Демоны или Драконы».
assert.deepEqual(minimalNeeds(build('x', 3, ['DEMON', 'DRAGON'], ['DRAGON'], ['DRAGON'], ['PIRATE'])), [['DRAGON'], ['PIRATE']]);
assert.deepEqual(minimalNeeds(build('y', 3, ['DEMON', 'DRAGON'], ['BEAST'])), [['DEMON', 'DRAGON'], ['BEAST']]);

// The line under a build's name says those types (an aberration build is «Аберрации», not the source's «Общие»);
// a build that needs none has no line of types, so the list keeps the source's label.
assert.equal(buildTribesLabel(build('x', 3, ['DEMON', 'DRAGON'], ['BEAST'])), 'Демоны или Драконы + Звери');
assert.equal(buildTribesLabel(build('ooze', 3, ['ABERRATION'], [], ['ABERRATION'])), 'Аберрации');
assert.equal(buildTribesLabel(neutral), null);

// The open ones best average place first, the rest apart; no type picked: every build, by place.
const { open, closed } = lobbyBuilds([demons, demonPirates, dragonsOrBeasts, neutral], new Set(['DEMON', 'PIRATE', 'UNDEAD']));
assert.deepEqual(open.map(item => item.key), ['apm', 'demons', 'neutral']);
assert.deepEqual(closed.map(item => item.key), ['mixed']);
assert.deepEqual(lobbyBuilds([neutral, demons], new Set()).open.map(item => item.key), ['demons', 'neutral']);

// The types to pick from are the ones the builds use, in the fixed order.
assert.deepEqual(lobbyTribesOf([demons, demonPirates, dragonsOrBeasts, neutral]), ['BEAST', 'DEMON', 'DRAGON', 'PIRATE']);

// The address keeps known types, each once, five at most, and writes them in the fixed order.
assert.deepEqual(lobbyFromQuery('dragon,DEMON,bogus,DEMON,beast,pirate,undead,murloc'), ['DRAGON', 'DEMON', 'BEAST', 'PIRATE', 'UNDEAD']);
assert.deepEqual(lobbyFromQuery(null), []);
assert.equal(lobbyQuery(['UNDEAD', 'BEAST']), 'BEAST,UNDEAD');
console.log('battleground lobby tests passed');

// The open projection carries each key minion's types and tavern tier (public facts of the card) for the picker.
{
  const { projectBattlegroundBuildsPublic } = await import('../server/battlegroundBuildsPublicProjection.js');
  const { parsePublicBattlegroundBuilds } = await import('../apps/public-web/lib/publicBattlegroundBuildsData.js');
  const card = (id: number, races: unknown, tavernTier: unknown) => ({ id: `BG_${id}`, dbfId: id, ruName: `Карта ${id}`, races, tavernTier });
  const projected = projectBattlegroundBuildsPublic({
    list: 'strategies', source: 'firestone', fetchedAt: '2026-12-04T06:00:00Z',
    tiers: { S: [{ key: 'firestone-demon', title: 'Demon Shop Buff', coreCards: [
      card(1, ['DEMON', 'bogus', 'DEMON'], 4), card(2, ['NONE'], 9), card(3, 'PIRATE', '2'), card(4, ['all'], 1),
    ] }] },
  }, 'strategies');
  assert.deepEqual(projected?.builds[0].coreCards.map(item => [item.races, item.tavernTier]),
    [[['DEMON'], 4], [[], null], [[], 2], [['ALL'], 1]], 'known types only, each once (a list, not a string); tiers 1–7');
  const parsed = parsePublicBattlegroundBuilds(JSON.parse(JSON.stringify(projected)), 'strategies');
  assert.deepEqual(parsed?.builds[0].coreCards.map(item => [item.races, item.tavernTier]), [[['DEMON'], 4], [[], null], [[], 2], [['ALL'], 1]]);
}
