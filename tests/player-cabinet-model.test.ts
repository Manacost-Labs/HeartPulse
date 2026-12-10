import assert from 'node:assert/strict';
import test from 'node:test';
import { pageReturnTo, loginUrlReturningTo } from '../src/modules/identity/public';
import {
  deckStatsFromPayload,
  gameFromPayload,
  heroStatsFromPayload,
  historyFromPayload,
  historyUrl,
  heroStatsUrl,
  overviewFromPayload,
  overviewUrl,
} from '../src/modules/playerStats/api/cabinetApi';
import {
  cabinetHref,
  cabinetPath,
  cabinetQuery,
  cabinetSectionOfPath,
  parseCabinetFilters,
} from '../src/modules/playerStats/model/cabinetRoutes';
import { OVERVIEW_FIXTURE } from '../src/modules/playerStats/ui/cabinet/cabinetFixtures';

test('every cabinet address is built in one place', () => {
  assert.equal(cabinetPath({ section: 'overview' }), '/me/');
  assert.equal(cabinetPath({ section: 'battlegrounds', heroCardId: 'BG20_HERO_242' }), '/me/battlegrounds/heroes/BG20_HERO_242/');
  assert.equal(cabinetPath({ section: 'wild', deckId: 'AbCdEfGh12345678' }), '/me/wild/decks/AbCdEfGh12345678/');
  assert.equal(cabinetPath({ section: 'games', gameId: '0199b2d2-7cc7-7d75-bcea-7d28b628ef01' }), '/me/games/0199b2d2-7cc7-7d75-bcea-7d28b628ef01/');
  assert.equal(cabinetPath({ section: 'arena' }), '/me/arena/');
  assert.equal(cabinetHref({ section: 'games' }, { mode: 'battlegrounds', duos: true, period: '30', page: 2 }),
    '/me/games/?mode=battlegrounds&duos=1&period=30&page=2');
  assert.equal(cabinetHref({ section: 'games' }, { mode: 'battlegrounds', duos: false }), '/me/games/?mode=battlegrounds&duos=0', 'Solo only');
});

test('filters round-trip through the address and drop defaults', () => {
  assert.equal(cabinetQuery({}), '');
  assert.equal(cabinetQuery({ period: 'all', page: 1, mmr: 'TOP_50_PERCENT' }), '');
  const filters = parseCabinetFilters('?mode=standard&period=season&class=MAGE&opponentClass=ROGUE&deck=AbCdEfGh12345678&page=3');
  assert.deepEqual(filters, { period: 'season', duos: null, mmr: 'TOP_50_PERCENT', mode: 'standard', playerClass: 'MAGE',
    opponentClass: 'ROGUE', heroCardId: null, deckId: 'AbCdEfGh12345678', page: 3 });
  assert.equal(cabinetQuery(filters), '?mode=standard&period=season&class=MAGE&opponentClass=ROGUE&deck=AbCdEfGh12345678&page=3');
});

test('an invalid value in the address keeps its default instead of failing the page', () => {
  assert.deepEqual(parseCabinetFilters('?period=year&mode=mercenaries&class=constructor&hero=<x>&deck=short&page=0&mmr=ALL&duos=yes'),
    parseCabinetFilters(''));
  assert.equal(parseCabinetFilters('?page=10001').page, 1);
  assert.deepEqual(['?duos=1', '?duos=0', ''].map(search => parseCabinetFilters(search).duos), [true, false, null], 'Duos, Solo, both');
  assert.equal(parseCabinetFilters(null).period, 'all', 'the server render has no query');
});

test('the section of an address marks the navigation, sub-pages included', () => {
  assert.equal(cabinetSectionOfPath('/me/'), 'overview');
  assert.equal(cabinetSectionOfPath('/me'), 'overview');
  assert.equal(cabinetSectionOfPath('/me/battlegrounds/heroes/BG20_HERO_242/'), 'battlegrounds');
  assert.equal(cabinetSectionOfPath('/me/games/abc/'), 'games');
  assert.equal(cabinetSectionOfPath('/me/unknown/'), null);
  assert.equal(cabinetSectionOfPath('/media/'), null);
  assert.equal(cabinetSectionOfPath('/standard/'), null);
});

test('API addresses carry only what the endpoint reads', () => {
  assert.equal(overviewUrl('all'), '/api/account/game-stats/overview');
  assert.equal(overviewUrl('7'), '/api/account/game-stats/overview?period=7');
  assert.equal(historyUrl({ ...parseCabinetFilters('?mmr=TOP_1_PERCENT&mode=arena&page=2') }), '/api/account/games?mode=arena&page=2',
    'the history has no global bracket');
  assert.equal(heroStatsUrl('BG20_HERO_242', { period: 'all', duos: true, mmr: 'TOP_5_PERCENT' }),
    '/api/account/game-stats/battlegrounds/heroes/BG20_HERO_242?duos=1&mmr=TOP_5_PERCENT');
});

test('answers of another shape are failures, not half-empty pages', () => {
  assert.equal(overviewFromPayload(OVERVIEW_FIXTURE), OVERVIEW_FIXTURE);
  assert.equal(overviewFromPayload({ ...OVERVIEW_FIXTURE, arena: null }), null);
  assert.equal(overviewFromPayload([]), null);
  const page = { games: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1 }, truncated: false, cards: {} };
  assert.equal(historyFromPayload(page), page);
  assert.equal(historyFromPayload({ ...page, pagination: null }), null);
  const game = { game: { id: 'x', mode: 'arena', arena: {}, cardLists: {} }, cards: {} };
  assert.equal(gameFromPayload(game), game);
  assert.equal(gameFromPayload({ game: { id: 'x', mode: 'arena', cardLists: {} }, cards: {} }), null, 'the mode detail is required');
  assert.equal(heroStatsFromPayload({ mode: 'battlegrounds', games: 0, summary: {}, global: {}, ratingSeries: [], heroes: [], cards: {} }), null,
    'a hero answer names its hero (or null)');
  assert.ok(heroStatsFromPayload({ mode: 'battlegrounds', games: 0, summary: {}, global: {}, ratingSeries: [], heroes: [], cards: {}, hero: null }));
  assert.equal(deckStatsFromPayload({ mode: 'wild', games: 0, summary: {}, global: {}, decks: [], rankSeries: [], deck: null }, 'standard'), null,
    'a Wild answer is not a Standard deck');
});

test('signing in from a cabinet page comes back to it, card ids included', () => {
  const page = '/me/battlegrounds/heroes/BG20_HERO_242/?period=30';
  assert.equal(loginUrlReturningTo(page), `/?login&returnTo=${encodeURIComponent(page)}`);
  assert.equal(pageReturnTo(`?returnTo=${encodeURIComponent(page)}`), page);
  assert.equal(pageReturnTo(`?returnTo=${encodeURIComponent('//evil.example/')}`), '');
});
