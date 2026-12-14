import assert from 'node:assert/strict';
import { applyDocumentPageMeta, resolvePublicUrlPolicy } from '../src/shared/seo/publicUrlPolicy';
import { shareImageUrl } from '../shared/shareImages';
import { tabFromPath } from '../src/app/routing/navigationRoutes';

const ORIGIN = 'https://hearthpulse.net';

async function expectPolicy(
  pathname: string,
  expected: {
    routeId: string;
    robots: string;
    canonicalUrl: string | null;
    known?: boolean;
  },
  search = '',
): Promise<void> {
  const actual = await resolvePublicUrlPolicy(pathname, search);
  assert.equal(actual.routeId, expected.routeId, `${pathname}${search} route`);
  assert.equal(actual.robots, expected.robots, `${pathname}${search} robots`);
  assert.equal(actual.canonicalUrl, expected.canonicalUrl, `${pathname}${search} canonical`);
  if (expected.known !== undefined) assert.equal(actual.known, expected.known, `${pathname}${search} known`);
}

const INDEX_ROBOTS = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

for (const format of ['standard', 'wild']) {
  for (const segment of ['blizzard:12345', 'blizzard%3A12345', 'blizzard%3a12345']) {
    await expectPolicy(`/standard/cards/${format}/${segment}/`, {
      routeId: 'standard-card-detail', robots: INDEX_ROBOTS,
      canonicalUrl: `${ORIGIN}/standard/cards/${format}/blizzard%3A12345/`, known: true,
    });
  }
  for (const segment of ['blizzard%253A12345', 'blizzard%3A0', '%ZZ', 'blizzard%3A12%2F34']) {
    const policy = await resolvePublicUrlPolicy(`/standard/cards/${format}/${segment}/`);
    assert.notEqual(policy.routeId, 'standard-card-detail');
  }
}

await expectPolicy('/', {
  routeId: 'home',
  robots: INDEX_ROBOTS,
  canonicalUrl: `${ORIGIN}/`,
});
await expectPolicy('/standard/matchups', {
  routeId: 'standard-matchups',
  robots: INDEX_ROBOTS,
  canonicalUrl: `${ORIGIN}/standard/matchups/`,
});
await expectPolicy('/standard/matchups/', {
  routeId: 'standard-matchups',
  robots: INDEX_ROBOTS,
  canonicalUrl: `${ORIGIN}/standard/matchups/`,
});
await expectPolicy('/standard/cards/standard/CATA_785', {
  routeId: 'standard-card-detail',
  robots: INDEX_ROBOTS,
  canonicalUrl: `${ORIGIN}/standard/cards/standard/CATA_785/`,
});
// The Arena and Battlegrounds pages moved to hs-manacost.ru: their routes are known
// permanent redirects, never index entries and without a canonical of their own.
for (const [path, routeId] of [
  ['/tierlist', 'tierlist'],
  ['/tierlist/', 'tierlist'],
  ['/heroes/76521', 'bg-hero-detail'],
  ['/library/minions/example-123', 'bg-library-detail'],
  ['/library/minions/%D1%81%D1%83%D1%89%D0%B5%D1%81%D1%82%D0%B2%D0%BE-123', 'bg-library-detail'],
]) {
  await expectPolicy(path, { routeId, robots: 'noindex, follow', canonicalUrl: null, known: true });
}

for (const invalidPath of [
  '/articlesevil',
  '/heroes/not-a-number',
  '/standard/cards/classic/CATA_785',
  '/standard/cards/standard/bad-id!',
  '/standard/cards/standard/A',
  `/standard/cards/standard/${'A'.repeat(81)}`,
  '/id/01',
  '/id/2147483648',
  '/id/%31',
]) {
  await expectPolicy(invalidPath, {
    routeId: 'unknown-path',
    robots: 'noindex, nofollow',
    canonicalUrl: null,
    known: false,
  });
}
assert.equal(tabFromPath('/articlesevil'), 'home', 'navigation matching must respect route boundaries');
assert.equal(tabFromPath('/articles/guide'), 'articles');

await expectPolicy('/admin', {
  routeId: 'admin-panel',
  robots: 'noindex, nofollow',
  canonicalUrl: null,
});
await expectPolicy('/admin', {
  routeId: 'admin-panel',
  robots: 'noindex, nofollow',
  canonicalUrl: null,
}, '?section=users');
await expectPolicy('/', {
  routeId: 'home',
  robots: 'noindex, nofollow',
  canonicalUrl: `${ORIGIN}/`,
}, '?login');
await expectPolicy('/', {
  routeId: 'home',
  robots: 'noindex, nofollow',
  canonicalUrl: `${ORIGIN}/`,
}, '?admin&section=users');
await expectPolicy('/standard/cards/standard', {
  routeId: 'standard-cards-format',
  robots: 'noindex, follow',
  canonicalUrl: `${ORIGIN}/standard/cards/standard/`,
}, '?sort=winrate');
// Fun decks draw their filters on the server since #683: a filtered copy is a crawl path, not an index entry (#538).
for (const query of ['?format=wild', '?class=mage', '?tag=combo', '?sort=games']) {
  await expectPolicy('/standard/fun-decks', {
    routeId: 'fun-decks',
    robots: 'noindex, follow',
    canonicalUrl: `${ORIGIN}/standard/fun-decks/`,
  }, query);
}
// The library root paginates like a format listing: page N is a crawl path, not an index entry (#538).
await expectPolicy('/standard/cards', {
  routeId: 'standard-cards',
  robots: 'noindex, follow',
  canonicalUrl: `${ORIGIN}/standard/cards/`,
}, '?page=2');

const noindex = await resolvePublicUrlPolicy('/', '?login');
const indexableAgain = await resolvePublicUrlPolicy('/faq');
assert.equal(noindex.indexPolicy, 'noindex-nofollow');
assert.equal(indexableAgain.indexPolicy, 'index', 'policy resolution must not retain prior navigation state');
// /articles is a collection of kolodahearthstone.com articles: noindex, follow, no canonical.
const articlesPolicy = await resolvePublicUrlPolicy('/articles');
assert.equal(articlesPolicy.indexPolicy, 'noindex-follow');
assert.equal(articlesPolicy.robots, 'noindex, follow');
assert.equal(articlesPolicy.canonicalUrl, null);

// Next renders each route's metadata and JSON-LD through React, which removes
// those nodes itself on navigation. A node taken out by this code makes that
// removal throw and the page falls into the global error screen, so the fakes
// of server-rendered nodes refuse to be removed.
const reactOwned = (what: string) => () => { throw new Error(`${what} belongs to React and must not be removed`); };
const nodes = new Map<string, any>();
const trackedNode = (selector: string, value: string) => {
  const node: any = {
    content: selector.startsWith('meta') ? value : '',
    href: selector.startsWith('link') ? value : '',
    rel: '',
    attributes: {} as Record<string, string>,
    setAttribute(name: string, attribute: string) { this.attributes[name] = attribute; },
    removeAttribute(name: 'href' | 'content') { this[name] = ''; },
    remove: reactOwned(selector),
  };
  nodes.set(selector, node);
  return node;
};
trackedNode('link[rel="canonical"]', `${ORIGIN}/faq/`);
trackedNode('meta[property="og:url"]', `${ORIGIN}/faq/`);
const jsonLd = (entityPath?: string) => ({ type: 'application/ld+json', dataset: entityPath ? { entityPath } : {}, remove: reactOwned('JSON-LD') });
const structuredDataNode = jsonLd();
const entityStructuredDataNode = jsonLd('/standard/cards/standard/CARD_1');
// Next writes entity paths with the trailing slash the site serves.
const ownStructuredDataNode = jsonLd('/faq/');
const scripts = [structuredDataNode, entityStructuredDataNode, ownStructuredDataNode];
const active = (node: { type: string }) => node.type === 'application/ld+json';
const fakeDocument: any = {
  title: '',
  head: {
    appendChild(node: any) {
      const selector = node.rel === 'canonical'
        ? 'link[rel="canonical"]'
        : node.attributes.name
          ? `meta[name="${node.attributes.name}"]`
          : `meta[property="${node.attributes.property}"]`;
      nodes.set(selector, node);
      return node;
    },
  },
  createElement() {
    return {
      content: '',
      href: '',
      rel: '',
      attributes: {} as Record<string, string>,
      setAttribute(name: string, value: string) { this.attributes[name] = value; },
      removeAttribute(name: 'href' | 'content') { this[name] = ''; },
    };
  },
  querySelector(selector: string) { return nodes.get(selector) ?? null; },
  querySelectorAll(selector: string) {
    if (selector.includes('[data-server-entity-jsonld]')) return scripts.filter(node => active(node) && node.dataset.entityPath);
    return selector === 'script[type="application/ld+json"]' ? scripts.filter(active) : [];
  },
};
Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: { location: { pathname: '/faq/', search: '' } },
});
try {
  await applyDocumentPageMeta({
    title: 'Статьи',
    description: 'Описание статей',
    pathname: '/faq',
    search: '',
    image: 'javascript:alert(1)',
  });
  assert.equal(active(entityStructuredDataNode), false,
    'indexable SPA navigation must turn off JSON-LD belonging to the previous entity path');
  assert.equal(active(ownStructuredDataNode), true,
    'the JSON-LD of the current page stays on although its path ends with a slash');
  assert.equal(active(structuredDataNode), true,
    'indexable SPA navigation must not turn off unrelated structured data globally');
  assert.equal(
    nodes.get('meta[property="og:image"]')?.content,
    shareImageUrl('default', ORIGIN),
    'unsafe client image protocols must fall back to the public preview image',
  );
  assert.equal(nodes.get('meta[name="twitter:image"]')?.content, shareImageUrl('default', ORIGIN));

  (globalThis.window as any).location.pathname = '/articlesevil';
  await applyDocumentPageMeta({
    title: 'Статьи',
    description: 'Описание статей',
    pathname: '/articlesevil',
    search: '',
  });
  assert.equal(fakeDocument.title, 'Страница не найдена | HearthPulse');
  assert.equal(nodes.get('meta[name="robots"]')?.content, 'noindex, nofollow');
  assert.equal(nodes.get('link[rel="canonical"]')?.href, '', 'unknown client route must clear the stale canonical');
  assert.equal(nodes.get('meta[property="og:url"]')?.content, '', 'unknown client route must clear the stale og:url');
  assert.deepEqual(scripts.filter(active), [], 'unknown client route must turn off stale JSON-LD');

  (globalThis.window as any).location.pathname = '/faq/';
  await applyDocumentPageMeta({ title: 'Статьи', description: 'Описание статей', pathname: '/faq', search: '' });
  assert.equal(nodes.get('link[rel="canonical"]')?.href, `${ORIGIN}/faq/`, 'a known route fills the cleared canonical again');
  assert.equal(nodes.get('meta[property="og:url"]')?.content, `${ORIGIN}/faq/`);
} finally {
  delete (globalThis as any).document;
  delete (globalThis as any).window;
}

console.log('public URL policy assertions passed');
