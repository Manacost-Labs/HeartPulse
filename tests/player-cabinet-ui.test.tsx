import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { register } from 'node:module';
import type { CabinetState } from '../src/modules/playerStats/public';
import {
  CABINET_MODES_FIXTURE,
  LATEST_GAMES_FIXTURE,
  OVERVIEW_DUOS_ONLY_FIXTURE,
  OVERVIEW_FIXTURE,
} from '../src/modules/playerStats/ui/cabinet/cabinetFixtures';
import { parseCabinetFilters } from '../src/modules/playerStats/model/cabinetRoutes';

// The components import their stylesheets; Node has no loader for them (same stub as account-dashboard-ui).
register('data:text/javascript,export async function load(url, context, next) { return url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, context); }');
const { CabinetGameRow, CabinetLayout, CabinetPlaceholder } = await import('../src/modules/playerStats/public');
const { CabinetProvider } = await import('../src/modules/playerStats/ui/cabinet/CabinetContext');
const { CabinetOverviewBody } = await import('../src/modules/playerStats/ui/cabinet/CabinetOverviewPage');

const LOGIN = '/?login&returnTo=%2Fme%2Fgames%2F';
const shell = (state: CabinetState, current: 'overview' | 'battlegrounds' | 'games' = 'overview') => renderToStaticMarkup(
  <CabinetLayout current={current} accountName="Arena_Fan" state={state} loginHref={LOGIN} onRetry={() => {}}>
    <p>тело страницы</p>
  </CabinetLayout>,
);

test('the shell renders the page only once the account and its games are known', () => {
  const ready = shell({ status: 'ready', modes: CABINET_MODES_FIXTURE });
  assert.match(ready, /тело страницы/);
  assert.match(ready, /<nav class="player-cabinet-nav" aria-label="Разделы статистики">/);
  assert.match(ready, /Arena_Fan/);
  assert.match(ready, /href="\/\?login"[^>]*>.*Аккаунт/);

  const checking = shell({ status: 'checking' });
  assert.doesNotMatch(checking, /тело страницы/);
  assert.match(checking, /aria-busy="true"/);
  assert.match(checking, /player-cabinet-skeleton/);
});

test('a signed-out visitor is asked to sign in and comes back to the same page', () => {
  const html = shell({ status: 'signed-out' });
  assert.doesNotMatch(html, /тело страницы/);
  assert.match(html, /<h1>Войдите, чтобы увидеть свою статистику<\/h1>/);
  assert.match(html, /href="\/\?login&amp;returnTo=%2Fme%2Fgames%2F"/);
  assert.doesNotMatch(html, />Аккаунт</, 'no account link without an account');
});

test('switched off, without games and after a failure the shell says so itself', () => {
  assert.match(shell({ status: 'off' }), /<h1>Статистика пока недоступна<\/h1>/);
  const empty = shell({ status: 'ready', modes: { battlegrounds: 0, standard: 0, wild: 0, arena: 0 } });
  assert.match(empty, /<h1>Пока игр нет<\/h1>/);
  assert.match(empty, /href="\/download\/"/);
  assert.doesNotMatch(empty, /тело страницы/);
  const failed = shell({ status: 'error' });
  assert.match(failed, /role="alert"/);
  assert.match(failed, />Повторить</);
});

test('the navigation marks the current section and counts games per mode', () => {
  const html = shell({ status: 'ready', modes: CABINET_MODES_FIXTURE }, 'battlegrounds');
  const links = [...html.matchAll(/<a href="(\/me\/[^"]*)"( aria-current="page")?>/g)].map(match => [match[1], Boolean(match[2])]);
  assert.deepEqual(links, [['/me/', false], ['/me/battlegrounds/', true], ['/me/standard/', false], ['/me/wild/', false],
    ['/me/arena/', false], ['/me/games/', false]]);
  assert.match(html, /aria-label="214 игр">214</);
  assert.equal(shell({ status: 'checking' }, 'games').match(/<small/g), null, 'no counts before they are known');
});

test('Обзор shows every mode, the trends and the latest games linking to their pages', () => {
  const html = renderToStaticMarkup(
    <CabinetProvider value={{ modes: CABINET_MODES_FIXTURE }}>
      <CabinetOverviewBody overview={OVERVIEW_FIXTURE} filters={parseCabinetFilters('?period=30')} />
    </CabinetProvider>,
  );
  for (const mode of ['battlegrounds', 'standard', 'wild', 'arena']) {
    assert.match(html, new RegExp(`data-mode="${mode}" href="/me/${mode}/\\?period=30"`), `${mode} links to its page with the period`);
  }
  assert.match(html, /Дуо: 28 игр, среднее место 2,21/);
  assert.match(html, /Лучший ранг<\/dt><dd>Легенда №4[\s ]?210/);
  assert.match(html, /Лучший забег<\/dt><dd>9–3, Паладин/);
  assert.match(html, /Рейтинг Полей сражений/);
  assert.match(html, /Ранг в Стандарте/);
  assert.doesNotMatch(html, /Ранг в Вольном/, 'a line needs at least two points');
  assert.equal(html.match(/class="player-cabinet-game"/g)?.length, LATEST_GAMES_FIXTURE.length);
  assert.match(html, /href="\/me\/games\/0199b2d2-7cc7-7d75-bcea-7d28b628ef01\/"/);
  assert.match(html, /href="\/replay\/Ab3dE5gH9k\/"/);
  assert.match(html, /href="\/me\/games\/\?period=30"[^>]*>Вся история/);
});

test('an account with only Duos games sees its Duos numbers and modes without games say so', () => {
  const html = renderToStaticMarkup(
    <CabinetProvider value={{ modes: { battlegrounds: 28, standard: 0, wild: 4, arena: 0 } }}>
      <CabinetOverviewBody overview={OVERVIEW_DUOS_ONLY_FIXTURE} filters={parseCabinetFilters('')} />
    </CabinetProvider>,
  );
  assert.match(html, /Только дуо/);
  assert.match(html, /Среднее место<\/dt><dd>2,21/);
  assert.match(html, /data-mode="standard"[\s\S]*?Пока нет игр/);
  assert.match(html, /data-mode="wild"[\s\S]*?Нет игр за период/);
  assert.doesNotMatch(html, /player-cabinet-trends/);
});

test('a game row reads the same for every mode', () => {
  const row = (index: number) => renderToStaticMarkup(<ul><CabinetGameRow game={LATEST_GAMES_FIXTURE[index]} names={OVERVIEW_FIXTURE.cards} /></ul>);
  assert.match(row(0), /Гафф Рунический Тотем[\s\S]*2-е место[\s\S]*6[\s ]?451 \(\+39\)/);
  assert.match(row(1), /Blood DK[\s\S]*Стандарт · против: Spell Mage[\s\S]*Победа[\s\S]*Алмаз 5/);
  assert.match(row(3), /Паладин[\s\S]*Арена, игра 5 · против: Разбойник[\s\S]*Поражение/);
  assert.doesNotMatch(row(5), /Легенда|Алмаз/, 'a casual game has no rank');
  assert.doesNotMatch(row(1), /\/replay\//, 'no replay, no link');
});

test('a page another release fills says so and links what exists', () => {
  const html = renderToStaticMarkup(<CabinetPlaceholder title="Арена" links={[{ href: '/me/', label: 'Обзор всех режимов' }]} />);
  assert.match(html, /<h1>Арена<\/h1>/);
  assert.match(html, /Страница скоро появится/);
  assert.match(html, /href="\/me\/"/);
});
