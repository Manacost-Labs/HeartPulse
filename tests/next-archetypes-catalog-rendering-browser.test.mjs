import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import http from 'node:http';
import test from 'node:test';
import { launchBrowser } from '../scripts/lib/browser-launch.mjs';
import { startNextServer } from '../scripts/lib/next-server.mjs';
import { closeLocal, listenLocal } from './helpers/publicCardFixture.mjs';
import { role } from './helpers/browserUserView.mjs';

// Each format's catalog has its own page (#543): the switch is two links.
const WILD = role('link', 'Вольный Карты всех дополнений');
const STANDARD = role('link', 'Стандарт Карты текущей ротации');

const chromiumPath = [process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/google-chrome'].find(candidate => candidate && existsSync(candidate));
const CLASSES = ['deathknight', 'demonhunter', 'druid', 'hunter', 'mage', 'paladin', 'priest', 'rogue', 'shaman', 'warlock', 'warrior'];
// The production standard catalog lists about 90 archetypes.
const catalog = JSON.stringify({
  format: 'standard', formatLabel: 'Стандарт', patch: '36.6.3', minimumGames: 50,
  updatedAt: '2026-10-07T10:00:00.000Z', coverage: {},
  items: Array.from({ length: 90 }, (_, index) => ({
    slug: `archetype-${index + 1}`, archetype: `Archetype ${index + 1}`, archetypeLabel: `Архетип ${index + 1}`,
    translated: true, classKey: CLASSES[index % CLASSES.length], format: 'standard',
    games: 128_000 - index * 1_000, winrate: 48 + (index % 9) / 2, popularity: 10 - index / 10,
    turns: 11, durationMinutes: 10.5, climbingSpeed: 0.2, deckCount: 4 + (index % 20), builds: [], sourceUrl: '',
  })),
});

let delayNextCatalog = false, failNextBrowserCatalog = false;
let authGate = Promise.resolve();
function answerApi(request, response) {
  const url = new URL(request.url, 'http://fixture');
  const format = url.searchParams.get('format') === 'wild' ? 'wild' : 'standard';
  let payload;
  if (url.pathname === '/api/constructed-archetypes/teaser') {
    payload = JSON.parse(catalog); payload.format = format;
    payload.formatLabel = format === 'wild' ? 'Вольный' : 'Стандарт';
    payload.items = payload.items.map(item => ({ ...item, format }));
  } else if (url.pathname === '/api/subscription/status') payload = { entitlements: { standard: true }, active: true };
  else payload = { user: { id: 'catalog-reader', name: 'Игрок', email: 'reader@example.test', role: 'user' } };
  const answer = () => { if (!response.destroyed) { response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(payload)); } };
  if (url.pathname === '/api/auth/me') { void authGate.then(answer); return; }
  if (url.pathname === '/api/constructed-archetypes/teaser' && delayNextCatalog) {
    delayNextCatalog = false; setTimeout(answer, 800); return;
  }
  if (url.pathname === '/api/constructed-archetypes/teaser' && failNextBrowserCatalog) { failNextBrowserCatalog = false; response.writeHead(502).end('{"error":"Каталог временно недоступен"}'); return; }
  answer();
}

async function startGateway(nextOrigin) {
  const next = new URL(nextOrigin);
  const server = http.createServer((request, response) => {
    if (request.url.startsWith('/api/')) return answerApi(request, response);
    const upstream = http.request(next, { method: request.method, path: request.url, headers: request.headers },
      answer => { response.writeHead(answer.statusCode, answer.headers); answer.pipe(response); });
    // A page still open while the server is restarted must not crash the test with its aborted request.
    upstream.on('error', () => response.destroy());
    request.pipe(upstream);
  });
  return { server, origin: await listenLocal(server) };
}

// Each archetype row is a nested grid with a filtered class icon. Rendering all
// 90 at once cost a phone (CPU x4) about 0.55 s of blocking time; rows outside
// the viewport now skip style, layout and paint until they approach it.
test('the archetype catalog renders only the rows near the viewport', { timeout: 90_000 }, async () => {
  // What the server reads (the gateway answers the browser itself): the catalog can be switched off for it.
  let serverCatalogDown = false;
  const legacy = http.createServer((request, response) => {
    if (serverCatalogDown && request.url.startsWith('/api/constructed-archetypes/teaser')) return response.writeHead(503).end('{}');
    return answerApi(request, response);
  });
  let next, gateway, browser;
  try {
    const legacyOrigin = await listenLocal(legacy);
    next = await startNextServer({ legacyOrigin });
    gateway = await startGateway(next.origin);
    browser = await launchBrowser({ executablePath: chromiumPath,
      headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    const dataReads = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/constructed-archetypes')) dataReads.push(request.url());
    });
    await page.setViewport({ width: 390, height: 844, isMobile: true });
    await page.evaluateOnNewDocument(() => {
      window.__layoutShift = 0;
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__layoutShift += entry.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(`${gateway.origin}/standard/archetypes/`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.archetype-row');
    // On a phone the banner and filters push the list below the fold.
    await page.$eval('.archetype-row', row => row.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const rendered = await page.$$eval('.archetype-row', rows => ({
      count: rows.length,
      links: rows.filter(row => row.querySelector('a.archetype-row__open[href]')).length,
      // The row keeps its box; content-visibility skips what is inside it.
      first: rows[0].querySelector('h2').checkVisibility({ contentVisibilityAuto: true }),
      far: rows[80].querySelector('h2').checkVisibility({ contentVisibilityAuto: true }),
    }));
    assert.equal(rendered.count, 90);
    assert.equal(rendered.links, 90, 'skipped rows stay in the document for search engines and assistive technology');
    assert.equal(rendered.first, true, 'a row in the viewport is rendered');
    assert.equal(rendered.far, false, 'a row far below the viewport must skip rendering');

    const before = await page.evaluate(() => window.__layoutShift);
    await page.evaluate(async () => {
      while (scrollY + innerHeight < document.documentElement.scrollHeight - 2) {
        scrollBy(0, 400);
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    });
    await new Promise(resolve => setTimeout(resolve, 300));
    const scrolled = await page.evaluate(() => window.__layoutShift);
    assert.ok(scrolled - before < 0.01, `scrolling the catalog shifted visible content by ${(scrolled - before).toFixed(4)}`);
    // At the very bottom the footer fills a phone screen, so bring the row back.
    await page.$eval('.archetype-row:last-child', row => row.scrollIntoView({ block: 'center' }));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.$eval('.archetype-row:last-child h2', title => title.checkVisibility({ contentVisibilityAuto: true })), true,
      'the last row renders once it is scrolled into view');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(dataReads, [], 'subscribers reuse the anonymous server summary without a protected catalog read');
    await page.evaluate(() => scrollTo(0, 0));
    await page.click(WILD);
    await page.waitForFunction(() => location.pathname === '/standard/archetypes/wild/'
      && document.querySelector('.archetype-row__open')?.getAttribute('href')?.includes('/wild/'));
    assert.equal(await page.$eval('h1', heading => heading.textContent), 'Архетипы Вольного формата');
    await page.click(STANDARD);
    await page.waitForFunction(() => location.pathname === '/standard/archetypes/'
      && document.querySelector('.archetype-row__open')?.getAttribute('href')?.includes('/standard/'));
    assert.deepEqual(dataReads, [], 'each format page arrives with its server summary, without a browser read');
    await page.type(role('searchbox', 'Найти архетип'), 'Архетип 2');
    await page.waitForFunction(() => document.querySelectorAll('.archetype-row').length > 0 && document.querySelectorAll('.archetype-row').length < 90);
    assert.deepEqual(dataReads, [], 'local search does not read the server');
    delayNextCatalog = true;
    let releaseAuth;
    authGate = new Promise(resolve => { releaseAuth = resolve; });
    try {
      const pending = await browser.newPage();
      await pending.goto(`${gateway.origin}/standard/archetypes/`, { waitUntil: 'domcontentloaded' });
      await pending.waitForSelector('.archetype-row', { timeout: 3000 });
      assert.equal(await pending.$$eval('.archetype-row', rows => rows.length), 90, 'missing-seed recovery must not await authentication');
      releaseAuth();
      await pending.close();
    } finally { releaseAuth(); }
    // The server keeps the last good catalog, so every document is seeded from it. The recovery needs a
    // server with none and with no catalog to read: a restarted one, reached by a client-side navigation
    // (only documents are probed and answered with a 503).
    await page.close();
    await next.close();
    await closeLocal(gateway.server);
    next = await startNextServer({ legacyOrigin });
    gateway = await startGateway(next.origin);
    serverCatalogDown = true;
    // A document of either list without any catalog is a 503 for the crawler to retry, not an empty page (#543 for Wild).
    for (const path of ['/standard/archetypes/', '/standard/archetypes/wild/']) {
      assert.equal((await fetch(`${gateway.origin}${path}`)).status, 503, path);
    }
    const recovery = await browser.newPage(); const recoveryReads = [];
    recovery.on('request', request => { if (new URL(request.url()).pathname === '/api/constructed-archetypes/teaser') recoveryReads.push(request.url()); });
    await recovery.goto(`${gateway.origin}/faq/`, { waitUntil: 'networkidle0' });
    failNextBrowserCatalog = true;
    await recovery.evaluate(() => window.next.router.push('/standard/archetypes/'));
    await recovery.waitForSelector('.archetypes-state [role="alert"], .archetypes-state[role="alert"]');
    await recovery.click('.archetypes-state button');
    await recovery.waitForSelector('.archetype-row');
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(recoveryReads.length, 2, 'one failed read and one explicit retry');
    await recovery.type(role('searchbox', 'Найти архетип'), 'Архетип 2');
    await recovery.waitForFunction(() => document.querySelectorAll('.archetype-row').length > 0 && document.querySelectorAll('.archetype-row').length < 90);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(recoveryReads.length, 2, 'search after retry must not restart a settled catalog read');
    // The Wild page of a server without a catalog reads Wild's in the browser, once.
    await recovery.click(WILD);
    await recovery.waitForFunction(() => location.pathname === '/standard/archetypes/wild/'
      && document.querySelector('.archetype-row__open')?.getAttribute('href')?.includes('/wild/'));
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(recoveryReads.length, 3, 'one browser read of the Wild catalog');
    assert.ok(recoveryReads[2].includes('format=wild'), recoveryReads[2]);
    await recovery.close();
  } finally {
    if (browser) await browser.close();
    if (gateway) await closeLocal(gateway.server);
    if (next) await next.close();
    await closeLocal(legacy);
  }
});

// «Назад» from an archetype: the App Router renders the catalog again while the browser restores the scroll position.
// The class (kept in the address), the sort and the search (kept in the history entry) must come back with it, or the
// reader lands in the middle of a list they never chose.
test('Back from an archetype returns the class, the sort and the search the reader left', { timeout: 90_000 }, async () => {
  const legacy = http.createServer(answerApi);
  let next, gateway, browser;
  try {
    const legacyOrigin = await listenLocal(legacy);
    next = await startNextServer({ legacyOrigin });
    gateway = await startGateway(next.origin);
    browser = await launchBrowser({ executablePath: chromiumPath, headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.goto(`${gateway.origin}/standard/archetypes/`, { waitUntil: 'networkidle0' });
    await page.waitForSelector('.archetype-row');
    const view = () => page.evaluate(() => ({
      pressed: [...document.querySelectorAll('main button[aria-pressed="true"]')].map(button => button.getAttribute('aria-label')),
      sort: document.querySelector('.archetypes-sort select').value,
      search: document.querySelector('.archetypes-search input').value,
      rows: [...document.querySelectorAll('.archetype-row h2')].map(heading => heading.textContent),
    }));
    await page.click('main button[aria-label^="Маг:"]');
    await page.waitForFunction(() => document.querySelector('main button[aria-label^="Маг:"]')?.getAttribute('aria-pressed') === 'true');
    await page.select('.archetypes-sort select', 'winrate');
    await page.type('.archetypes-search input', 'Архетип');
    // The search is written to the history entry once typing settles.
    await new Promise(resolve => setTimeout(resolve, 600));
    const left = await view();
    assert.deepEqual(left, {
      pressed: ['Маг: 8 архетипов'], sort: 'winrate', search: 'Архетип',
      rows: ['Архетип 27', 'Архетип 71', 'Архетип 16', 'Архетип 60', 'Архетип 5', 'Архетип 49', 'Архетип 38', 'Архетип 82'],
    });

    await page.click('.archetype-row a.archetype-row__open');
    await page.waitForFunction(() => location.pathname.startsWith('/standard/archetypes/standard/'));
    await page.goBack();
    await page.waitForFunction(() => location.pathname === '/standard/archetypes' || location.pathname === '/standard/archetypes/');
    await page.waitForSelector('.archetype-row');
    assert.deepEqual(await view(), left, '«Назад» returns the catalog as the reader left it');
    assert.match(page.url(), /class=mage/);
  } finally {
    if (browser) await browser.close();
    if (gateway) await closeLocal(gateway.server);
    if (next) await next.close();
    await closeLocal(legacy);
  }
});
