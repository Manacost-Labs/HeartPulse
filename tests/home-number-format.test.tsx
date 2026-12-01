import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { registerHooks } from 'node:module';

const styles = registerHooks({ resolve(specifier, context, nextResolve) {
  return specifier.endsWith('.css')
    ? { url: 'data:text/javascript,export{}', shortCircuit: true }
    : nextResolve(specifier, context);
} });
const { HomeHero } = await import('../src/modules/home/ui/HomeHero');
const { WeeklyDecksBoard } = await import('../src/features/WeeklyDecksLeaderboard');
styles.deregister();

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// Win rates are ru-RU with one decimal everywhere on the home page: «53,4%»,
// never «53.4%», and «60,0%» beside «57,9%», never a bare «60%».
const hero = text(renderToStaticMarkup(
  <HomeHero loadingHomeSummary={false} onNavigate={() => undefined} homeSummaryData={{
    topClasses: [
      { id: 'dk', name: 'Рыцарь смерти', winrate: 53.44 },
      { id: 'hunter', name: 'Охотник', winrate: 52 },
      { id: 'shaman', name: 'Шаман', winrate: 51.25 },
    ],
    topCards: [], topLegendaries: [],
  }} />,
));
assert.match(hero, /Рыцарь смерти 53,4%/);
assert.match(hero, /Охотник 52,0%/);
assert.doesNotMatch(hero, /\d\.\d%/, 'no dot decimal separator');
// The board is the Arena's, while the H1 names the whole site's meta.
assert.match(hero, /Арена: топ классов/);
assert.match(hero, /Рейтинг классов Арены/);

const row = (slug: string, winrate: number, place: number) => ({
  slug, archetypeLabel: slug, classKey: null, winrate, games: 1000, place, widerPlace: null, trend: null,
});
const board = text(renderToStaticMarkup(
  <WeeklyDecksBoard period="past_week" onPeriodChange={() => undefined} onRetry={() => undefined}
    state={{ status: 'ready', rows: [row('first', 60, 1), row('second', 57.94, 2)] }} />,
));
assert.match(board, /60,0%/);
assert.match(board, /57,9%/);
assert.doesNotMatch(board, /60%/);

console.log('home number format tests passed');
