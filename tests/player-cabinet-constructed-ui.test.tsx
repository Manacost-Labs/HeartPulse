import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseCabinetFilters } from '../src/modules/playerStats/model/cabinetRoutes';
import {
  BLOOD_DK_ID,
  CONSTRUCTED_FIXTURE,
  CONSTRUCTED_SUBSCRIPTION_FIXTURE,
  DECK_FIXTURE,
  constructedHistory,
} from '../src/modules/playerStats/ui/cabinet/constructed/constructedFixtures';

// The components import their stylesheets; Node has no loader for them (same stub as player-cabinet-ui).
register('data:text/javascript,export async function load(url, context, next) { return url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, context); }');
const { CabinetConstructedBody } = await import('../src/modules/playerStats/ui/cabinet/constructed/CabinetConstructedPage');
const { CabinetDeckBody } = await import('../src/modules/playerStats/ui/cabinet/constructed/CabinetDeckPage');

const filters = parseCabinetFilters('?period=30');
const history = { data: constructedHistory(CONSTRUCTED_FIXTURE.recentGames), status: 'ready', retry: () => {} };
const formatPage = (stats = CONSTRUCTED_FIXTURE, grid = true) => renderToStaticMarkup(
  <CabinetConstructedBody stats={stats} format="standard" filters={filters} history={history}
    matchupGrid={grid ? () => <table data-testid="heat-grid" /> : undefined} />,
);

test('the format page shows the numbers, rank line, decks, matchups, opponents and latest games', () => {
  const html = formatPage();
  for (const title of ['Результаты за период', 'Прогресс по рангу', 'Мои колоды', 'Ваш класс против классов соперников', 'Архетипы соперников', 'Последние игры']) {
    assert.match(html, new RegExp(`<h2[^>]*>${title}</h2>`));
  }
  assert.match(html, /<dt>Первый ход<\/dt><dd data-tone="better">60%<\/dd>/);
  assert.match(html, /<dt>С монетой<\/dt>/);
  assert.match(html, /<dt>Ранг сейчас<\/dt><dd>Алмаз 5<\/dd><dd class="player-cabinet-kpis__caption">лучший: Легенда №4\s210<\/dd>/);
  assert.match(html, /data-testid="heat-grid"/);
  assert.match(html, /Все игры за период, где трекер узнал архетип соперника/);
  assert.doesNotMatch(html, /По последним/, 'the archetypes are the whole period, not a sample');
  // At most ten latest games, each opening its own page, and the full history keeps the format and period.
  assert.equal(html.match(/class="player-cabinet-game"/g)?.length, 10);
  assert.match(html, /href="\/me\/games\/0199b2d2-/);
  assert.match(html, /href="\/me\/games\/\?mode=standard&amp;period=30"/);
});

test('every deck row opens its page with the period and can copy its code', () => {
  const html = formatPage();
  assert.match(html, new RegExp(`href="/me/standard/decks/${BLOOD_DK_ID}/\\?period=30"`));
  assert.match(html, /aria-label="Скопировать код: Кровь и лёд"/);
  // A deck without a code gets no copy button.
  assert.doesNotMatch(html, /Скопировать код: Elemental Shaman/);
  assert.match(html, /aria-label="Колоды"/);
  assert.match(html, /<button type="button" data-column="games" aria-pressed="true" aria-label="Игр: сортировка по убыванию">/);
  assert.match(html, /<small>26–15<\/small><small>в среднем 52,4%<\/small>/);
  // Fewer than five games: the rate is muted with a hint, not a label.
  assert.match(html, /<li class="player-cabinet-deck" data-low="true">/);
});

test('without the subscription the page hides every comparison and says what opens it', () => {
  const html = formatPage(CONSTRUCTED_SUBSCRIPTION_FIXTURE);
  assert.doesNotMatch(html, /в среднем \d/);
  assert.match(html, /href="\/\?login#account-access">подписка на разделы Стандарта/);
});

test('the matchup grid needs the composition and opponent classes; no recognised archetype hides that section', () => {
  const plain = formatPage({ ...CONSTRUCTED_FIXTURE, opponentArchetypes: [],
    rankSeries: CONSTRUCTED_FIXTURE.rankSeries.slice(0, 1) }, false);
  assert.doesNotMatch(plain, /Ваш класс против классов соперников/);
  assert.doesNotMatch(plain, /Архетипы соперников/);
  assert.doesNotMatch(plain, /Прогресс по рангу/);
});

test('the deck page compares with the archetype, draws its win rate and links opponents to the deck games', () => {
  const html = renderToStaticMarkup(
    <CabinetDeckBody answer={DECK_FIXTURE} deck={DECK_FIXTURE.deck!} format="standard" deckId={BLOOD_DK_ID} filters={filters} history={history} />,
  );
  assert.match(html, /<dt>Архетип в среднем<\/dt><dd>52,4%<\/dd>/);
  assert.doesNotMatch(html, /Ранг сейчас/);
  assert.match(html, /<h2[^>]*>Винрейт колоды<\/h2>/);
  assert.match(html, /<h2[^>]*>Против классов<\/h2>/);
  assert.match(html, new RegExp(`href="/me/games/\\?mode=standard&amp;period=30&amp;opponentClass=MAGE&amp;deck=${BLOOD_DK_ID}"`));
  assert.match(html, /<h2[^>]*>Против архетипов<\/h2>/);
  assert.match(html, new RegExp(`href="/me/games/\\?mode=standard&amp;period=30&amp;deck=${BLOOD_DK_ID}">Все 24 игры`));
  // The deck's own games name the opponent, not the deck every row would repeat.
  const rows = html.slice(html.indexOf('id="cabinet-deck-games"'));
  assert.match(rows, /<strong>Против: Spell Mage<\/strong><small>Стандарт, рейтинговая<\/small>/);
  assert.doesNotMatch(rows, /<strong>Кровь и лёд<\/strong>/);
});

test('a failed games request keeps the statistics and offers a retry', () => {
  const html = renderToStaticMarkup(
    <CabinetConstructedBody stats={CONSTRUCTED_FIXTURE} format="wild" filters={filters}
      history={{ data: null, status: 'error', message: 'Не удалось загрузить игры', retry: () => {} }} />,
  );
  assert.match(html, /Мои колоды/);
  assert.match(html, /role="alert"><p>Не удалось загрузить игры<\/p>/);
  assert.match(html, /href="\/me\/wild\/decks\//);
});
