import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { registerHooks } from 'node:module';
import type { Article } from '../src/modules/articles/public';

const styles = registerHooks({ resolve(specifier, context, nextResolve) {
  return specifier.endsWith('.css')
    ? { url: 'data:text/javascript,export{}', shortCircuit: true }
    : nextResolve(specifier, context);
} });
const { ArticlesTab } = await import('../src/modules/articles/public');
styles.deregister();

const article = (id: string, url: string): Article => ({
  id, url, title: `Статья ${id}`, date: '2026-09-30', image: '/cover.png', excerpt: '', tag: 'Арена',
});
const html = renderToStaticMarkup(
  <ArticlesTab data={{ articles: [
    article('open', 'https://example.test/open/'),
    article('vip', 'https://kolodahearthstone.com/vip/'),
    article('broken', '#'),
  ], updatedAt: null }} loading={false} onNavigate={() => undefined} />,
);
const cards = [...html.matchAll(/<article [^>]*>([\s\S]*?)<\/article>/g)].map(match => match[1]);
assert.equal(cards.length, 3);

// Crawlers follow only real links: every card with a public URL renders one,
// the VIP card included (its click still goes through the access flow).
for (const [card, href] of [[cards[0], 'https://example.test/open/'], [cards[1], 'https://kolodahearthstone.com/vip/']]) {
  const link = card.match(/^<a ([^>]*)>/)?.[1] ?? '';
  assert.match(link, new RegExp(`href="${href}"`), 'the card target is a real link to the article');
  assert.match(link, /target="_blank"/);
  assert.match(link, /rel="noopener"/);
  assert.match(link, /aria-label="Читать статью: Статья /);
}
assert.doesNotMatch(cards[2], /<a |href=/, 'a card without a public URL links nowhere');
assert.doesNotMatch(cards[2].split('article-vote-row')[0], /<button/, 'and is not a fake button either');

// A zero vote count is not printed (rows of «0» read as a dead site); a real
// count is, and both vote buttons stay. Editors' «Поля Сражений» tag is shown
// in sentence case on the filter chip and the card.
const voted = renderToStaticMarkup(
  <ArticlesTab data={{ articles: [
    { ...article('zero', 'https://example.test/zero/'), likes: 0, dislikes: 0 },
    { ...article('liked', 'https://example.test/liked/'), date: '2026-09-29', likes: 3, dislikes: 0, tag: 'Поля Сражений' },
  ], updatedAt: null }} loading={false} onNavigate={() => undefined} />,
);
const voteRows = [...voted.matchAll(/<div class="article-vote-row[^"]*">([\s\S]*?)<\/div>/g)].map(match => match[1]);
const counts = (row: string) => [...row.matchAll(/<button [^>]*>[\s\S]*?<\/svg>(?:<span>(\d+)<\/span>)?<\/button>/g)].map(match => match[1] ?? '');
assert.deepEqual(voteRows.map(counts), [['', ''], ['3', '']]);
assert.match(voted, />Поля сражений<\/button>/);
assert.match(voted, /article-tag[^>]*>Поля сражений</);
assert.doesNotMatch(voted, /Поля Сражений/);

console.log('article card link tests passed');
