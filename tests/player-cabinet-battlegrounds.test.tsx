import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import {
  battlegroundsGamesAsHistory,
  heroTopHalfRate,
  nextHeroSort,
  sortHeroes,
} from '../src/modules/playerStats/model/cabinetBattlegrounds';
import { parseCabinetFilters } from '../src/modules/playerStats/model/cabinetRoutes';
import type { HeroStats } from '../src/modules/playerStats/model/stats';
import {
  BATTLEGROUNDS_GLOBAL_FIXTURE,
  BATTLEGROUNDS_STATS_FIXTURE,
  HERO_EMPTY_FIXTURE,
  HERO_GAMES_FIXTURE,
  HERO_GLOBAL_FIXTURE,
  HERO_STATS_FIXTURE,
} from '../src/modules/playerStats/ui/cabinet/cabinetBattlegroundsFixtures';

// The components import their stylesheets; Node has no loader for them (same stub as player-cabinet-ui).
register('data:text/javascript,export async function load(url, context, next) { return url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, context); }');
const { CabinetProvider } = await import('../src/modules/playerStats/ui/cabinet/CabinetContext');
const { CabinetBattlegroundsBody } = await import('../src/modules/playerStats/ui/cabinet/CabinetBattlegroundsPage');
const { CabinetHeroBody } = await import('../src/modules/playerStats/ui/cabinet/CabinetHeroPage');

const hero = (heroCardId: string, games: number, extra: Partial<HeroStats> = {}): HeroStats => ({
  heroCardId, games, netRating: 0, averagePlacement: 4, placements: [games, 0, 0, 0, 0, 0, 0, 0], combat: [], offered: 0, picked: 0,
  global: null, ...extra,
});

const withModes = (node: ReactNode, battlegrounds = 24) => renderToStaticMarkup(
  <CabinetProvider value={{ modes: { battlegrounds, standard: 0, wild: 0, arena: 0 } }}>{node}</CabinetProvider>,
);

test('heroes sort by any column, best first on the first click, and flip on the second', () => {
  const heroes = [
    hero('A', 9, { averagePlacement: 4.2, netRating: 40 }),
    hero('B', 3, { averagePlacement: 2.5, netRating: -20, offered: 4, picked: 3 }),
    hero('C', 6, { averagePlacement: 3.1, netRating: null, offered: 5, picked: 1 }),
  ];
  assert.deepEqual(sortHeroes(heroes, { key: 'games', direction: 'desc' }).map(item => item.heroCardId), ['A', 'C', 'B']);
  const byPlace = nextHeroSort({ key: 'games', direction: 'desc' }, 'averagePlacement');
  assert.deepEqual(byPlace, { key: 'averagePlacement', direction: 'asc' });
  assert.deepEqual(sortHeroes(heroes, byPlace).map(item => item.heroCardId), ['B', 'C', 'A']);
  assert.deepEqual(nextHeroSort(byPlace, 'averagePlacement'), { key: 'averagePlacement', direction: 'desc' });
  // A hero without the value (no rating, never offered) stays last in either direction.
  assert.deepEqual(sortHeroes(heroes, { key: 'netRating', direction: 'desc' }).map(item => item.heroCardId), ['A', 'B', 'C']);
  assert.deepEqual(sortHeroes(heroes, { key: 'netRating', direction: 'asc' }).map(item => item.heroCardId), ['B', 'A', 'C']);
  assert.deepEqual(sortHeroes(heroes, { key: 'pickRate', direction: 'desc' }).map(item => item.heroCardId), ['B', 'C', 'A']);
});

test('the top-half share counts top 4 of 8 in Solo and top 2 of 4 in Duos', () => {
  assert.equal(heroTopHalfRate({ games: 4, placements: [1, 0, 0, 1, 1, 0, 0, 1] }), 50);
  assert.equal(heroTopHalfRate({ games: 4, placements: [1, 1, 1, 1] }), 50);
  assert.equal(heroTopHalfRate({ games: 0, placements: [0, 0, 0, 0] }), null);
});

test('latest games of the mode answer become history rows of the chosen Solo or Duos', () => {
  const rows = battlegroundsGamesAsHistory({ ...BATTLEGROUNDS_STATS_FIXTURE, duos: true });
  assert.equal(rows.length, 10);
  assert.ok(rows.every(row => row.mode === 'battlegrounds' && row.duos));
});

test('the Battlegrounds page shows summary, places, rating, linked heroes and latest games', () => {
  const html = withModes(<CabinetBattlegroundsBody stats={BATTLEGROUNDS_STATS_FIXTURE} filters={parseCabinetFilters('?period=30')} />);
  for (const title of ['Результаты за период', 'Распределение мест', 'Рейтинг по играм', 'Ваши герои', 'Последние игры']) {
    assert.match(html, new RegExp(`<h2 id="[^"]+">${title}</h2>`));
  }
  assert.match(html, /href="\/me\/battlegrounds\/heroes\/BG20_HERO_242\/\?period=30"/, 'a hero row opens its page with the filters');
  assert.match(html, /aria-sort="descending"><button type="button">Игр/);
  assert.match(html, /<tr data-low="true">/, 'a hero with two games is muted');
  assert.match(html, /href="\/me\/games\/\?mode=battlegrounds&amp;duos=0&amp;period=30"/, 'the full history of Solo is Solo only');
  assert.match(html, /href="\/me\/games\/0199b2d2-/);
  const duos = withModes(<CabinetBattlegroundsBody stats={{ ...BATTLEGROUNDS_STATS_FIXTURE, duos: true }} filters={parseCabinetFilters('?duos=1')} />);
  assert.match(duos, /href="\/me\/games\/\?mode=battlegrounds&amp;duos=1"/);
  assert.match(duos, /href="\/me\/battlegrounds\/heroes\/BG20_HERO_242\/\?duos=1"/);
  assert.match(html, /подписка на разделы Полей сражений/);
  assert.doesNotMatch(html, /player-stats-vs/, 'no comparison without the subscription');
});

test('with the subscription every hero is compared and the note is gone', () => {
  const html = withModes(<CabinetBattlegroundsBody stats={BATTLEGROUNDS_GLOBAL_FIXTURE} filters={parseCabinetFilters('?mmr=TOP_20_PERCENT')} />);
  assert.match(html, /в среднем по данным Hearthpulse/);
  assert.doesNotMatch(html, /подписка на разделы/);
  assert.match(html, /heroes\/BG20_HERO_242\/\?mmr=TOP_20_PERCENT"/);
});

test('no games: a mode never played says so, filters that leave nothing offer a reset', () => {
  const empty = { ...BATTLEGROUNDS_STATS_FIXTURE, games: 0, heroes: [], recentGames: [], ratingSeries: [] };
  const never = withModes(<CabinetBattlegroundsBody stats={empty} filters={parseCabinetFilters('')} />, 0);
  assert.match(never, /В этом режиме пока нет игр/);
  assert.doesNotMatch(never, /Сбросить фильтры/);
  const filtered = withModes(<CabinetBattlegroundsBody stats={empty} filters={parseCabinetFilters('?period=7&duos=1')} />);
  assert.match(filtered, /За выбранный период игр нет/);
  assert.match(filtered, /href="\/me\/battlegrounds\/"[^>]*>Сбросить фильтры/);
});

test('the hero page shows its numbers, places, combats by turn and its games', () => {
  const html = renderToStaticMarkup(<CabinetHeroBody answer={HERO_STATS_FIXTURE} games={HERO_GAMES_FIXTURE} heroCardId="BG20_HERO_242"
    filters={parseCabinetFilters('?duos=0')} />);
  for (const title of ['Результаты на герое', 'Распределение мест', 'Победы в боях по ходам', 'Игры на герое']) {
    assert.match(html, new RegExp(`<h2 id="[^"]+">${title}</h2>`));
  }
  assert.match(html, /Выбор: 5 из 7/);
  assert.match(html, /aria-label="Победы в боях на Гафф Рунический Тотем: ход 1: /);
  assert.match(html, /data-low="true"/, 'a turn with two combats is muted');
  assert.equal((html.match(/class="player-cabinet-game"/g) ?? []).length, HERO_GAMES_FIXTURE.games.length);
  assert.doesNotMatch(html, /Все \d+ игр/, 'one page of games needs no link to the history');
});

test('the hero page compares with the global values only when allowed', () => {
  const html = renderToStaticMarkup(<CabinetHeroBody answer={HERO_GLOBAL_FIXTURE} games={HERO_GAMES_FIXTURE} heroCardId="BG20_HERO_242"
    filters={parseCabinetFilters('')} />);
  assert.match(html, /player-cabinet-turns__global/);
  assert.match(html, /player-stats-placements__global/);
  const many = { ...HERO_GAMES_FIXTURE, pagination: { page: 1, pageSize: 20, totalItems: 31, totalPages: 2 } };
  const paged = renderToStaticMarkup(<CabinetHeroBody answer={HERO_STATS_FIXTURE} games={many} heroCardId="BG20_HERO_242"
    filters={parseCabinetFilters('?period=90')} />);
  assert.doesNotMatch(paged, /player-cabinet-turns__global/);
  assert.match(paged, /href="\/me\/games\/\?mode=battlegrounds&amp;duos=0&amp;period=90&amp;hero=BG20_HERO_242"[^>]*>Все 31 игр/);
});

test('a hero without games in the filters shows the empty state, not a 404', () => {
  const html = renderToStaticMarkup(<CabinetHeroBody answer={HERO_EMPTY_FIXTURE} games={null} heroCardId="BG20_HERO_242"
    filters={parseCabinetFilters('?period=7')} />);
  assert.match(html, /За выбранный период игр на этом герое нет/);
  assert.match(html, /href="\/me\/battlegrounds\/heroes\/BG20_HERO_242\/"/);
});
