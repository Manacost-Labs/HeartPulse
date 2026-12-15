import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { EXTERNAL_PAGE_REDIRECTS, externalRedirectTarget } from '../apps/public-web/externalRedirects.mjs';
import { MANACOST_BG_CARDS } from '../apps/public-web/manacostBattlegroundCards.mjs';
import { createPublicSeoModel } from '../scripts/lib/public-seo-model.mjs';
import { DATA_PAGES } from '../scripts/lib/post-deploy-data-pages.mjs';
import { WEB_VITAL_ROUTE_TEMPLATES } from '../shared/webVitalsDimensions.ts';
import { startNextServer } from '../scripts/lib/next-server.mjs';

const ASSEMBLE = 'https://hs-manacost.ru/standard/assemble/';
const M = 'https://hs-manacost.ru';
const target = (path, query = '') => externalRedirectTarget(path, new URLSearchParams(query));

/**
 * Every old address of the Arena and Battlegrounds pages and its exact page on hs-manacost.ru (owner request of
 * 2026-12-14; each target answered 200 on that day). The same table is in docs/specs/external-page-redirects.md.
 */
const MOVED_PAGES = [
  ['/arena', `${M}/arena/`],
  ['/classes', `${M}/arena/class-tier-list/`],
  ['/legendaries', `${M}/arena/legendary-groups/`],
  ['/tierlist', `${M}/arena/card-tier-list/`],
  ['/tierlist/mage', `${M}/arena/card-tier-list/mage/`],
  ['/tierlist/death-knight', `${M}/arena/card-tier-list/death-knight/`],
  ['/tierlist/neutral', `${M}/arena/card-tier-list/neutral/`],
  ['/battlegrounds', `${M}/battlegrounds/`],
  ['/battlegrounds/tier-list', `${M}/battleground/strategies/`],
  ['/battlegrounds/strategies', `${M}/battleground/strategies/`],
  ['/battlegrounds/lobby', `${M}/battleground/strategies/`],
  ['/battlegrounds/tier-builder', `${M}/battlegrounds/`],
  ['/battlegrounds/builds/demon-self-damage', `${M}/battleground/strategies/`],
  ['/heroes', `${M}/battleground/heroes/`],
  ['/heroes/57944', `${M}/battleground/heroes/`],
  ['/library', `${M}/library/battlegrounds/`],
  ['/library/archive', `${M}/library/battlegrounds/`],
  ['/library/minions', `${M}/library/battlegrounds/minions/`],
  ['/library/spells', `${M}/library/battlegrounds/spells/`],
  ['/library/anomalies', `${M}/library/battlegrounds/anomalies/`],
  ['/library/quests', `${M}/library/battlegrounds/quests/`],
  ['/library/rewards', `${M}/library/battlegrounds/rewards/`],
  ['/library/darkmoon-prizes', `${M}/library/battlegrounds/darkmoon-prizes/`],
  ['/library/trinkets', `${M}/library/battlegrounds/trinkets/`],
  // No list of Dark Gifts there: the library; the Timewarped cards have their own page.
  ['/library/dark-gifts', `${M}/library/battlegrounds/`],
  ['/library/timewarped', `${M}/library/battlegrounds/timewarped-minions/`],
  ['/library/archive/minions', `${M}/library/battlegrounds/minions/?pool=archive`],
  ['/library/archive/spells', `${M}/library/battlegrounds/spells/?pool=archive`],
  ['/library/archive/trinkets', `${M}/library/battlegrounds/trinkets/?pool=archive`],
  // A card's own page, found by its dbfId whatever the old (Russian, often percent-encoded) slug.
  ['/library/minions/%D0%B1%D0%B0%D1%8E%D0%B1%D0%BE%D1%82-98582', `${M}/library/battlegrounds/minions/lullabot-98582/`],
  ['/library/minions/any-old-slug-98582', `${M}/library/battlegrounds/minions/lullabot-98582/`],
  ['/library/archive/minions/x-98582', `${M}/library/battlegrounds/minions/lullabot-98582/`],
  // A card that site does not list: the list of its kind (the archive's for an archived one).
  ['/library/minions/unknown-999999999', `${M}/library/battlegrounds/minions/`],
  ['/library/archive/spells/unknown-999999999', `${M}/library/battlegrounds/spells/?pool=archive`],
  ['/library/dark-gifts/unknown-999999999', `${M}/library/battlegrounds/`],
  ['/library/timewarped/unknown-999999999', `${M}/library/battlegrounds/timewarped-minions/`],
  ['/standard/assemble', ASSEMBLE],
];

test('«Сборка» goes to hs-manacost.ru with only the format and the card it understands', () => {
  for (const path of ['/standard/assemble', '/standard/assemble/']) {
    assert.equal(target(path), ASSEMBLE);
    assert.equal(target(path, 'format=wild&card=BE_044'), `${ASSEMBLE}?format=wild&card=BE_044`);
    assert.equal(target(path, 'card=BE_044&format=wild'), `${ASSEMBLE}?format=wild&card=BE_044`, 'the target order, not the request order');
    assert.equal(target(path, 'card=BE_044'), `${ASSEMBLE}?card=BE_044`);
    assert.equal(target(path, 'format=standard&card=BE_044&utm_source=x&login'), `${ASSEMBLE}?card=BE_044`, 'Standard is the default; other keys are dropped');
    assert.equal(target(path, 'format=WILD&card=../x'), ASSEMBLE, 'values the target does not understand are dropped');
  }
});

test('every old Arena and Battlegrounds address goes to its exact page, slash or not, in one redirect', () => {
  for (const [from, to] of MOVED_PAGES) {
    for (const path of [from, `${from}/`]) {
      assert.equal(target(path), to, path);
      // Tracking and the old page state never reach the new site.
      assert.equal(target(path, 'utm_source=x&page=2&list=spells&tribes=DEMON'), to, `${path} drops keys the target does not read`);
    }
  }
});

test('the old class view and the archive keep the one query the new page understands', () => {
  for (const path of ['/tierlist', '/tierlist/']) {
    assert.equal(target(path, 'class=mage'), `${M}/arena/card-tier-list/mage/`);
    assert.equal(target(path, 'utm_source=x&class=demon-hunter&x=1'), `${M}/arena/card-tier-list/demon-hunter/`);
    assert.equal(target(path, 'class=any'), `${M}/arena/card-tier-list/neutral/`, 'the neutral cards were `any`');
    for (const query of ['class=__all__', 'class=', 'class=Mage', 'class=mage-x', 'class=../x', 'subclass=mage']) {
      assert.equal(target(path, query), `${M}/arena/card-tier-list/`, `${query}: the whole tier list`);
    }
  }
  assert.equal(target('/library/archive/minions/', 'pool=active&utm_source=x'), `${M}/library/battlegrounds/minions/?pool=archive`,
    'the archive says so itself; nothing else is carried');
});

test('an unknown segment of a moved section is not redirected (Next answers its 404)', () => {
  for (const path of ['/tierlist/unknown/', '/tierlist/Mage/', '/tierlist/any/', '/tierlist/mage/extra/', '/heroes/0/', '/heroes/01/',
    '/heroes/abc/', '/battlegrounds/builds/Bad_Slug/', '/battlegrounds/unknown/', '/library/weapons/', '/library/minions/no-dbf-id/',
    '/library/archive/dark-gifts/', '/library/archive/timewarped/x-1/', '/library/minions/x-0/', '/library/minions/a/b-1/',
    '/arena/draft/', '/classes/x/', '/legendaries/x/']) {
    assert.equal(target(path), null, path);
  }
});

test('the card table is the synced hs-manacost.ru sitemap: card paths only, every value a page of the library', () => {
  const entries = Object.entries(MANACOST_BG_CARDS);
  assert.ok(entries.length >= 500, `a full table (${entries.length} cards): run scripts/sync-manacost-bg-card-redirects.mjs`);
  assert.ok(Object.isFrozen(MANACOST_BG_CARDS));
  for (const [dbfId, path] of entries) {
    assert.match(dbfId, /^[1-9][0-9]{0,8}$/, `${dbfId}: a dbfId`);
    assert.match(path, new RegExp(`^(?:minions|spells|anomalies|quests|rewards|darkmoon-prizes|trinkets)/(?:[a-z0-9-]*-)?${dbfId}$`),
      `${dbfId}: a card page of hs-manacost.ru with the same dbfId`);
  }
  // A key of Object.prototype is not a card.
  for (const key of ['constructor', '__proto__', 'toString']) {
    assert.equal(target(`/library/minions/x-${key}/`), null);
  }
});

test('other paths are not redirected', () => {
  for (const path of ['/', '/standard/', '/standard/assemble/x/', '/standard/assembled/', '/standard/cards/standard/BE_044/', '/Standard/assemble/',
    '/me/arena/', '/me/battlegrounds/', '/me/battlegrounds/heroes/BG20_HERO_242/', '/api/bg/heroes/public/1', '/Arena/', '/arenas/',
    '/heroesx/', '/libraryx/', '/cosmetics/heroes/']) {
    assert.equal(target(path, 'format=wild&card=BE_044'), null, path);
  }
});

test('a path parameter is substituted only when its rule accepts it', () => {
  const redirects = [{ from: '/heroes/:dbfId', to: 'https://hs-manacost.ru/battlegrounds/heroes/:dbfId/', params: { dbfId: /^[1-9][0-9]{0,9}$/ },
    query: [{ from: 'tab', to: 'view', match: /^stats$/ }] }];
  assert.equal(externalRedirectTarget('/heroes/123/', new URLSearchParams('tab=stats&x=1'), redirects),
    'https://hs-manacost.ru/battlegrounds/heroes/123/?view=stats');
  assert.equal(externalRedirectTarget('/heroes/abc/', new URLSearchParams(), redirects), null);
  assert.equal(externalRedirectTarget('/heroes/', new URLSearchParams(), redirects), null);
  // A parameter without a rule is never trusted.
  assert.equal(externalRedirectTarget('/x/1/', new URLSearchParams(), [{ from: '/x/:id', to: 'https://hs-manacost.ru/x/:id/' }]), null);
});

test('a stateful RegExp (g or y flag) is refused, not trusted', () => {
  const entry = rule => [{ from: '/x/:id', to: 'https://hs-manacost.ru/x/:id/', params: { id: rule } }];
  assert.throws(() => externalRedirectTarget('/x/1/', new URLSearchParams(), entry(/^\d+$/g)), /stateful/);
  assert.throws(() => externalRedirectTarget('/x/1/', new URLSearchParams(), entry(/^\d+$/y)), /stateful/);
  assert.throws(() => externalRedirectTarget('/a/', new URLSearchParams(),
    [{ from: '/a', to: 'https://hs-manacost.ru/a/', query: [{ from: 'q', match: /^x$/g }] }]), /stateful/);
  assert.equal(externalRedirectTarget('/x/1/', new URLSearchParams(), entry(/^\d+$/)), 'https://hs-manacost.ru/x/1/');
});

test('every moved path reaches the proxy and is a permanent redirect in the route inventory, outside the sitemap', () => {
  const proxy = readFileSync('apps/public-web/proxy.ts', 'utf8');
  const matcher = [...proxy.slice(proxy.indexOf('export const config')).matchAll(/'([^']+)'/g)].map(match => match[1]);
  const covered = from => matcher.some(entry => entry === from
    || (entry.endsWith('/:path*') && (from === entry.slice(0, -7) || from.startsWith(`${entry.slice(0, -7)}/`))));
  const inventory = JSON.parse(readFileSync('src/shared/seo/publicRouteInventory.json', 'utf8'));
  const seo = createPublicSeoModel();
  const sitemap = seo.staticSitemapXml();
  for (const { from, to, base } of EXTERNAL_PAGE_REDIRECTS) {
    // A target computed per request is listed by the page it falls back to.
    const listed = typeof to === 'function' ? base : to;
    assert.ok(new URL(listed).protocol === 'https:', `${from}: an absolute https target`);
    assert.ok(covered(from), `${from} must be in the proxy matcher`);
    const route = inventory.routes.find(item => item.pattern === from);
    assert.ok(route, `${from} stays in the route inventory`);
    assert.deepEqual([route.kind, route.htmlStrategy, route.expectedStatus, route.sitemap, route.canonicalPolicy, route.redirectTarget],
      ['external-redirect', 'external-redirect', 301, false, 'none', listed], `${from} is a permanent redirect to the new site`);
    assert.equal(seo.seoPages.has(from), false, `${from} has no SEO page`);
    assert.doesNotMatch(sitemap, new RegExp(`hearthpulse\\.net${from}/`), `${from} is not in the sitemap`);
    assert.equal(existsSync(`apps/public-web/app${from.replace(/:([A-Za-z]+)/g, '[$1]')}/page.tsx`), false, `${from} has no page left`);
  }
  // No page of the app is left under a moved section (a dynamic segment, a catch-all or a route group would hide there).
  for (const section of ['arena', 'classes', 'legendaries', 'tierlist', 'battlegrounds', 'heroes', 'library']) {
    assert.equal(existsSync(`apps/public-web/app/${section}`), false, `apps/public-web/app/${section} is gone`);
  }
});

test('nginx hands both address forms of a moved section to the proxy, so the visitor takes one hop', () => {
  const routing = readFileSync('deploy/nginx/arena-html-routing.conf', 'utf8');
  const location = routing.match(/location ~ \^\/\(\?:([a-z|/-]+)\)\(\?:\/\.\*\)\?\$ \{\n[^}]*rewrite \^\(\.\*\[\^\/\]\)\$ \$1\/ break;[^}]*proxy_pass http:\/\/127\.0\.0\.1:4321;/);
  assert.ok(location, 'one moved-pages location adds the slash inside and proxies to Next');
  const sections = new RegExp(`^/(?:${location[1]})(?:/|$)`);
  for (const { from } of EXTERNAL_PAGE_REDIRECTS) {
    assert.match(from, sections, `${from} is in the moved-pages location`);
  }
  // nginx takes the first regex location that matches: for every old address, slash or not, that is this one.
  const regexLocations = [...routing.matchAll(/^location ~(\*?) "?([^"\n]+?)"? \{$/gm)]
    .map(match => ({ regex: new RegExp(match[2], match[1] ? 'i' : ''), at: match.index }));
  for (const [from] of MOVED_PAGES) {
    for (const path of [from, `${from}/`]) {
      const first = regexLocations.find(candidate => candidate.regex.test(decodeURIComponent(path)));
      assert.equal(first?.at, location.index, `${path} reaches the moved-pages location first`);
    }
  }
  // No exact or prefix location (they win over regex ones) is left on a moved address.
  assert.doesNotMatch(routing, /^location (?:=|\^~) \/(?:arena|classes|legendaries|tierlist|battlegrounds|heroes|library|standard\/assemble)\b/m);
});

test('no warm-up, revalidation, screenshot, SEO or web-vitals list requests a moved page', () => {
  const moved = path => {
    const url = new URL(path, 'https://hearthpulse.net');
    return externalRedirectTarget(url.pathname, url.searchParams) !== null;
  };
  // Lists inside sources that cannot be imported outside Next.js: their quoted absolute paths.
  const quotedPaths = file => [...readFileSync(file, 'utf8').matchAll(/['`](\/[^'`\s]*)['`]/g)].map(match => match[1]);
  const seo = createPublicSeoModel();
  const structured = JSON.parse(readFileSync('config/public-seo-structured-data.json', 'utf8'));
  const lists = {
    'post-deploy warm-up (DATA_PAGES)': DATA_PAGES.map(page => page.path),
    'revalidate route': quotedPaths('apps/public-web/app/health/next/revalidate/route.ts'),
    'README screenshots': quotedPaths('scripts/capture-github-screenshots.mjs'),
    'SEO pages': [...seo.seoPages.keys()],
    'structured data': Object.keys(structured.pages),
    'web-vitals routes': [...WEB_VITAL_ROUTE_TEMPLATES],
  };
  for (const [name, paths] of Object.entries(lists)) {
    assert.ok(paths.length > 0, `${name}: the list was read`);
    assert.deepEqual(paths.filter(moved), [], `${name} must not request a page that moved to another site`);
  }
});

test('the built app answers GET and HEAD of the moved page with a 301 and no page', { timeout: 180000 }, async () => {
  if (!existsSync('apps/public-web/.next/BUILD_ID')) {
    const built = spawnSync('npm', ['run', 'build:next'], { encoding: 'utf8', timeout: 170000 });
    assert.equal(built.status, 0, (built.stdout + built.stderr).slice(-2500));
  }
  // The redirect is answered before any data read, so no Express origin is needed.
  const next = await startNextServer({ legacyOrigin: 'http://127.0.0.1:9' });
  try {
    const moved = async (method, path, location) => {
      const response = await fetch(`${next.origin}${path}`, { method, redirect: 'manual' });
      assert.equal(response.status, 301, `${method} ${path}`);
      assert.equal(response.headers.get('location'), location, `${method} ${path}`);
      // No page is rendered: HEAD is empty, and Next's router writes only the target URL as the body of a GET redirect.
      assert.equal(await response.text(), method === 'HEAD' ? '' : location, `${method} ${path} renders no page`);
      assert.equal(response.headers.get('cache-control'), 'public, max-age=86400', `${method} ${path}`);
      assert.equal(response.headers.get('x-hearthpulse-edge-cache'), null, `${method} ${path} is not an edge-cached document`);
    };
    const wild = `${ASSEMBLE}?format=wild&card=BE_044`;
    for (const method of ['GET', 'HEAD']) {
      await moved(method, '/standard/assemble/', ASSEMBLE);
      await moved(method, '/standard/assemble/?format=wild&card=BE_044', wild);
      await moved(method, '/standard/assemble/?card=BE_044&format=wild&utm_source=qa', wild);
      // The slash-less address first gets the canonical slash with its query (nginx 301 in production, Next's own
      // trailing-slash 308 here, both before the proxy), then the same single redirect.
      const slashless = await fetch(`${next.origin}/standard/assemble?format=wild&card=BE_044`, { method, redirect: 'manual' });
      assert.ok([301, 308].includes(slashless.status), `${method} slash-less: ${slashless.status}`);
      assert.equal(slashless.headers.get('location'), '/standard/assemble/?format=wild&card=BE_044');
      await moved(method, slashless.headers.get('location'), wild);
    }
    // The Arena and Battlegrounds addresses, as nginx hands them to Next (with the slash).
    for (const [from, to] of MOVED_PAGES) {
      await moved('GET', `${from}/`, to);
    }
    await moved('HEAD', '/tierlist/?class=any&utm_source=qa', `${M}/arena/card-tier-list/neutral/`);
    await moved('GET', '/library/archive/minions/?pool=x', `${M}/library/battlegrounds/minions/?pool=archive`);
    for (const path of ['/tierlist/unknown/', '/heroes/0/', '/library/weapons/', '/arena/draft/']) {
      const missing = await fetch(`${next.origin}${path}`, { redirect: 'manual' });
      assert.equal(missing.status, 404, `${path} keeps its 404`);
    }
    const unknown = await fetch(`${next.origin}/standard/assemble-nothing/`, { redirect: 'manual' });
    assert.equal(unknown.status, 404, 'an unknown path keeps its 404');
    assert.equal(unknown.headers.get('location'), null);
  } finally {
    await next.close();
  }
});
