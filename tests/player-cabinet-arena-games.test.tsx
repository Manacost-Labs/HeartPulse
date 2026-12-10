import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  arenaAverageWinsTrend,
  cardCounts,
  historyFilters,
  historyMode,
  historyModePatch,
  historyNarrowed,
  pageWindow,
} from '../src/modules/playerStats/model/cabinetGames';
import { cabinetQuery, parseCabinetFilters } from '../src/modules/playerStats/model/cabinetRoutes';
import {
  ARENA_GAME_FIXTURE,
  ARENA_HISTORY_FIXTURE,
  ARENA_STATS_FIXTURE,
  BATTLEGROUNDS_GAME_FIXTURE,
  CONSTRUCTED_GAME_FIXTURE,
  EMPTY_HISTORY_FIXTURE,
  HISTORY_FIXTURE,
} from '../src/modules/playerStats/ui/cabinet/cabinetGamesFixtures';

// The components import their stylesheets; Node has no loader for them (same stub as player-cabinet-ui).
register('data:text/javascript,export async function load(url, context, next) { return url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, context); }');
const { CabinetArenaBody } = await import('../src/modules/playerStats/ui/cabinet/CabinetArenaPage');
const { CabinetHistoryBody, CabinetHistoryFilters } = await import('../src/modules/playerStats/ui/cabinet/CabinetHistoryPage');
const { CabinetGameBody, CabinetGameNotFound } = await import('../src/modules/playerStats/ui/cabinet/CabinetGamePage');

const filters = (search: string) => historyFilters(parseCabinetFilters(search));

test('the average-wins line ends at the summary average, oldest run first', () => {
  const points = arenaAverageWinsTrend(ARENA_STATS_FIXTURE.runs);
  assert.equal(points.length, ARENA_STATS_FIXTURE.runs.length);
  assert.ok(points.every((point, index) => index === 0 || point.startedAt >= points[index - 1].startedAt));
  assert.equal(points[0].value, points[0].run.wins);
  assert.equal(points.at(-1)?.value.toFixed(2), ARENA_STATS_FIXTURE.summary.averageWins?.toFixed(2));
});

test('repeated cards are counted once, in the order they first appear', () => {
  assert.deepEqual(cardCounts(['A', 'B', 'A', 'C', 'A']), [{ cardId: 'A', count: 3 }, { cardId: 'B', count: 1 }, { cardId: 'C', count: 1 }]);
});

test('history filters drop what the mode cannot filter by instead of asking the API for a 400', () => {
  assert.equal(historyMode(parseCabinetFilters('?hero=BG20_HERO_242')), 'battlegrounds');
  const battlegrounds = filters('?mode=battlegrounds&class=MAGE&deck=AbCdEfGh12345678&duos=1');
  assert.equal(cabinetQuery(battlegrounds), '?mode=battlegrounds&duos=1');
  assert.equal(cabinetQuery(filters('?mode=arena&hero=BG20_HERO_242&deck=AbCdEfGh12345678&class=MAGE')), '?mode=arena&class=MAGE');
  assert.equal(cabinetQuery(filters('?mode=wild&deck=AbCdEfGh12345678&opponentClass=ROGUE')), '?mode=wild&opponentClass=ROGUE&deck=AbCdEfGh12345678');
});

test('switching the mode keeps the period and the filters the new mode still has', () => {
  const current = filters('?mode=standard&period=30&class=MAGE&deck=AbCdEfGh12345678');
  assert.deepEqual(historyModePatch(current, 'arena'),
    { mode: 'arena', duos: null, heroCardId: null, playerClass: 'MAGE', opponentClass: null, deckId: null });
  assert.deepEqual(historyModePatch(current, 'battlegrounds'),
    { mode: 'battlegrounds', duos: null, heroCardId: null, playerClass: null, opponentClass: null, deckId: null });
  assert.equal(historyMode(parseCabinetFilters('?duos=0')), 'battlegrounds', 'Solo implies Battlegrounds');
  assert.equal(cabinetQuery(filters('?mode=standard&duos=0')), '?mode=standard', 'no Solo outside Battlegrounds');
  assert.equal(historyNarrowed(parseCabinetFilters('?duos=0')), true);
  assert.equal(historyNarrowed(parseCabinetFilters('?page=4')), false);
  assert.equal(historyNarrowed(parseCabinetFilters('?opponentClass=MAGE')), true);
});

test('page numbers keep the first, the last and the neighbours of the current page', () => {
  assert.deepEqual(pageWindow(1, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(pageWindow(5, 20), [1, null, 4, 5, 6, null, 20]);
  assert.deepEqual(pageWindow(2, 250), [1, 2, 3, null, 250]);
});

test('Арена shows the summary, the average-wins line, runs with Underground marked and the classes', () => {
  const html = renderToStaticMarkup(<CabinetArenaBody stats={ARENA_STATS_FIXTURE} latest={ARENA_HISTORY_FIXTURE} filters={filters('?period=30')} />);
  assert.match(html, /Среднее побед после каждого забега/);
  // The line's points are runs, and its texts say so.
  assert.match(html, /aria-label="Среднее побед после каждого из 12 забегов"/);
  assert.match(html, /Стрелки влево и вправо выбирают забег</);
  assert.match(html, /12–1, Паладин/);
  assert.match(html, /Подземелье/);
  assert.match(html, /Показать все забеги \(12\)/);
  assert.match(html, /<table class="player-cabinet-table">/);
  assert.match(html, /href="\/me\/games\/\?mode=arena&amp;period=30"/);
  assert.match(html, /href="\/me\/games\/0199b2d2-7cc7-7d75-bcea-7d28b628f101\/"/);
  const empty = renderToStaticMarkup(<CabinetArenaBody stats={{ ...ARENA_STATS_FIXTURE, games: 0, runs: [], classes: [],
    summary: { ...ARENA_STATS_FIXTURE.summary, runs: 0 } }} latest={null} filters={filters('?period=7')} />);
  assert.match(empty, /За выбранный период игр нет/);
  assert.match(empty, /href="\/me\/arena\/"/);
});

test('История игр lists the rows with their game pages, the 5 000 note and the page links', () => {
  const html = renderToStaticMarkup(<CabinetHistoryBody history={HISTORY_FIXTURE} filters={filters('?page=3')} onPage={() => {}} />);
  assert.equal(html.match(/class="player-cabinet-game"/g)?.length, HISTORY_FIXTURE.games.length);
  assert.match(html, /более старые в истории не показываются/);
  assert.match(html, /<nav class="player-cabinet-pages" aria-label="Страницы истории">/);
  assert.match(html, /href="\/me\/games\/\?page=2" rel="prev"/);
  assert.match(html, /href="\/me\/games\/\?page=3" aria-current="page"/);
  assert.match(html, /href="\/me\/games\/\?page=250"/);
});

test('a filter with no games offers to reset it; the page past the end leads back to the first', () => {
  const narrowed = renderToStaticMarkup(<CabinetHistoryBody history={EMPTY_HISTORY_FIXTURE} filters={filters('?mode=arena&class=MAGE')} onPage={() => {}} />);
  assert.match(narrowed, /За выбранный период игр нет/);
  assert.match(narrowed, /href="\/me\/games\/"[^>]*>Сбросить фильтры/);
  const past = renderToStaticMarkup(<CabinetHistoryBody history={{ ...EMPTY_HISTORY_FIXTURE, pagination: { page: 9, pageSize: 20, totalItems: 30, totalPages: 2 } }}
    filters={filters('?page=9')} onPage={() => {}} />);
  assert.match(past, /На этой странице игр нет/);
  assert.match(past, /href="\/me\/games\/"/);
});

test('history filters: classes outside Battlegrounds, Solo/Duos inside it, hero and deck as removable chips', () => {
  const names = { hero: 'Гафф Рунический Тотем', deck: 'Blood DK' };
  const constructed = renderToStaticMarkup(<CabinetHistoryFilters filters={filters('?mode=standard&deck=AbCdEfGh12345678')} names={names} setFilters={() => {}} />);
  assert.match(constructed, /Мой класс/);
  assert.match(constructed, /Класс соперника/);
  assert.match(constructed, /Колода: Blood DK/);
  assert.match(constructed, /aria-pressed="true">Стандарт</);
  const battlegrounds = renderToStaticMarkup(<CabinetHistoryFilters filters={filters('?hero=BG20_HERO_242&duos=1')} names={names} setFilters={() => {}} />);
  assert.doesNotMatch(battlegrounds, /Мой класс/);
  assert.match(battlegrounds, /aria-pressed="true">Дуо</);
  assert.match(battlegrounds, /Герой: Гафф Рунический Тотем/);
  // Solo, Duos or both: three choices.
  const solo = renderToStaticMarkup(<CabinetHistoryFilters filters={filters('?mode=battlegrounds&duos=0')} names={names} setFilters={() => {}} />);
  assert.match(solo, /aria-pressed="true">Соло</);
  assert.match(solo, /aria-pressed="false">Соло и дуо</);
  const both = renderToStaticMarkup(<CabinetHistoryFilters filters={filters('?mode=battlegrounds')} names={names} setFilters={() => {}} />);
  assert.match(both, /aria-pressed="true">Соло и дуо</);
});

test('a constructed game shows its header, rank change, deck code, links, replay and card lists', () => {
  const { game, cards } = CONSTRUCTED_GAME_FIXTURE;
  const html = renderToStaticMarkup(<CabinetGameBody game={game} names={cards} />);
  assert.match(html, /<h1>Победа: Рыцарь смерти против Мага<\/h1>/);
  assert.match(html, /Стандарт, рейтинговая игра/);
  assert.match(html, /<dt>Ранг<\/dt><dd><span>Алмаз 5<\/span>/, 'stars only: one rank, no arrow');
  assert.match(html, /Скопировать код колоды/);
  assert.match(html, /href="\/me\/standard\/decks\/AbCdEfGh12345678\/"/);
  assert.match(html, /href="\/me\/games\/\?mode=standard&amp;deck=AbCdEfGh12345678"/);
  assert.match(html, /<iframe class="player-cabinet-replay" src="\/embed\/replay\/Ab3dE5gH9k\/"/);
  assert.match(html, /href="\/replay\/Ab3dE5gH9k\/"/);
  assert.match(html, /Стартовая рука/);
  assert.match(html, /заменена/);
  assert.match(html, /Нерубский яйцеклад<\/span><small aria-label="2 копии">×2/);
  assert.match(html, /Карты соперника/);
});

test('a Battlegrounds game shows the place, rating change, final board and combats without a replay', () => {
  const { game, cards } = BATTLEGROUNDS_GAME_FIXTURE;
  const html = renderToStaticMarkup(<CabinetGameBody game={game} names={cards} />);
  assert.match(html, /<h1>Гафф Рунический Тотем: 2-е место<\/h1>/);
  assert.match(html, /6\s?412 → 6\s?451/);
  assert.match(html, /\+39/);
  assert.match(html, /Стол в конце игры/);
  assert.match(html, /Бои по ходам/);
  assert.match(html, /href="\/me\/battlegrounds\/heroes\/BG20_HERO_242\/"/);
  assert.doesNotMatch(html, /iframe/);
  assert.doesNotMatch(html, /Карты партии/, 'no empty card section');
});

test('an Arena game names Underground and the run score before it; an unknown game says it is not found', () => {
  const { game, cards } = ARENA_GAME_FIXTURE;
  const html = renderToStaticMarkup(<CabinetGameBody game={game} names={cards} />);
  assert.match(html, /Подземелье, игра 3/);
  assert.match(html, /Счёт забега до игры/);
  assert.match(html, /2–0/);
  assert.doesNotMatch(html, /Скопировать код колоды/, 'no deck code, no button');
  const missing = renderToStaticMarkup(<CabinetGameNotFound />);
  assert.match(missing, /<h1>Игра не найдена<\/h1>/);
  assert.match(missing, /href="\/me\/games\/"/);
});
