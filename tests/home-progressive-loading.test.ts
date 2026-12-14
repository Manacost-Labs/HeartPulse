import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homeSummaryData } from '../apps/public-web/lib/homeSummaryData';

const homeSource = readFileSync(new URL('../src/modules/home/ui/Home.tsx', import.meta.url), 'utf8');

assert.match(
  homeSource,
  /function DeferredHomeSection[\s\S]*IntersectionObserver/,
  'below-the-fold home sections must wait for viewport proximity before mounting their lazy modules',
);

assert.match(homeSource, /<DeferredHomeSection label="Подборка статей" fallback=\{<HomeLatestArticlesSkeleton \/>\} eager=\{serverArticles\}>/,
  'Next can include latest articles in server HTML without changing legacy lazy loading');

// The Arena and Battlegrounds directories moved to hs-manacost.ru with their pages.
for (const name of ['HomeArenaDirectory', 'HomeBattlegrounds']) {
  assert.doesNotMatch(homeSource, new RegExp(`\\b${name}\\b`), `${name} is gone from the home page`);
}
assert.match(homeSource, /href="#home-articles-heading"/, 'the page index links to #home-articles-heading');
// The deferred articles section waits behind its own fitted skeleton, which
// loads eagerly with the section stylesheet, not behind a generic 18 rem panel.
assert.match(homeSource, /<React\.Suspense fallback=\{<HomeLatestArticlesSkeleton \/>\}>/,
  'the lazy articles section falls back to its fitted skeleton');
assert.match(homeSource, /^import \{ HomeLatestArticlesSkeleton \} from '\.\/HomeLatestArticlesSkeleton';$/m);
const skeletonSource = readFileSync(new URL('../src/modules/home/ui/HomeLatestArticlesSkeleton.tsx', import.meta.url), 'utf8');
assert.match(skeletonSource, /^import '\.\/HomeLatestArticles\.css';$/m, 'the fallback has the section geometry before the lazy chunk arrives');
assert.match(skeletonSource, /<LoadingSurface label="Загружаем подборку статей" quiet/);

console.log('home progressive-loading contracts passed');

const publicSummary = homeSummaryData({
  topClasses: [
    { id: 'mage', name: 'Маг', winrate: 55.4, privateRank: 1 },
    { id: 'broken', name: 'Нет данных', winrate: Number.NaN },
  ],
  viewer: { email: 'private@example.test' },
});
assert.deepEqual(publicSummary.topClasses, [{ id: 'mage', name: 'Маг', winrate: 55.4 }]);
assert.deepEqual(publicSummary.topCards, []);
assert.doesNotMatch(JSON.stringify(publicSummary), /privateRank|private@example/);
