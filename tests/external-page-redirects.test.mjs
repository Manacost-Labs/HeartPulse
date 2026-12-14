import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { EXTERNAL_PAGE_REDIRECTS, externalRedirectTarget } from '../apps/public-web/externalRedirects.mjs';
import { createPublicSeoModel } from '../scripts/lib/public-seo-model.mjs';
import { DATA_PAGES } from '../scripts/lib/post-deploy-data-pages.mjs';
import { WEB_VITAL_ROUTE_TEMPLATES } from '../shared/webVitalsDimensions.ts';
import { startNextServer } from '../scripts/lib/next-server.mjs';

const ASSEMBLE = 'https://hs-manacost.ru/standard/assemble/';
const target = (path, query = '') => externalRedirectTarget(path, new URLSearchParams(query));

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

test('other paths are not redirected', () => {
  for (const path of ['/', '/standard/', '/standard/assemble/x/', '/standard/assembled/', '/standard/cards/standard/BE_044/', '/Standard/assemble/']) {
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
  for (const { from, to } of EXTERNAL_PAGE_REDIRECTS) {
    assert.ok(new URL(to).protocol === 'https:', `${from}: an absolute https target`);
    assert.ok(covered(from), `${from} must be in the proxy matcher`);
    const route = inventory.routes.find(item => item.pattern === from);
    assert.ok(route, `${from} stays in the route inventory`);
    assert.deepEqual([route.kind, route.htmlStrategy, route.expectedStatus, route.sitemap, route.canonicalPolicy, route.redirectTarget],
      ['external-redirect', 'external-redirect', 301, false, 'none', to], `${from} is a permanent redirect to the new site`);
    assert.equal(seo.seoPages.has(from), false, `${from} has no SEO page`);
    assert.doesNotMatch(sitemap, new RegExp(`hearthpulse\\.net${from}/`), `${from} is not in the sitemap`);
    assert.equal(existsSync(`apps/public-web/app${from.replace(/:([A-Za-z]+)/g, '[$1]')}/page.tsx`), false, `${from} has no page left`);
  }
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
    const unknown = await fetch(`${next.origin}/standard/assemble-nothing/`, { redirect: 'manual' });
    assert.equal(unknown.status, 404, 'an unknown path keeps its 404');
    assert.equal(unknown.headers.get('location'), null);
  } finally {
    await next.close();
  }
});
