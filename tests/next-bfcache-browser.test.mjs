import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { launchBrowser } from '../scripts/lib/browser-launch.mjs';
import { startNextServer } from '../scripts/lib/next-server.mjs';
import { closeLocal, listenLocal } from './helpers/publicCardFixture.mjs';
import { OPEN_FRAME } from './fixtures/viciousGoldSentinels.mjs';

// A well-formed paid report (the sentinel REPORT is for the open-frame field checks, not for drawing).
const row = (deck, deckLabel, cls, classLabel, classIcon, frequency) => ({ deck, deckLabel, class: cls, classLabel, classIcon,
  frequency, archetypeSlug: null, build: null });
const REPORT = {
  title: 'Vicious Syndicate Gold', format: 'Standard', games: 917_331, source: 'Vicious Syndicate Live',
  sourceUrl: 'https://www.vicioussyndicate.com/data-reaper-live/', updatedAt: '2026-11-20T08:15:00.000Z', minimumDeckFrequency: 0.5,
  timeRanges: { distribution: 'lastDay', tierLadder: 'lastWeek', tierMatchups: 'last2Weeks' },
  classDistribution: [{ class: 'Warrior', classLabel: 'Воин', classIcon: 'warrior', frequency: 58.4 },
    { class: 'Mage', classLabel: 'Маг', classIcon: 'mage', frequency: 41.6 }],
  deckDistribution: [row('Dragon Warrior', 'Драконий Воин', 'Warrior', 'Воин', 'warrior', 17.73),
    row('Protoss Mage', 'Протосс Маг', 'Mage', 'Маг', 'mage', 9.47)],
  tierList: [{ rankBracket: 'All ranks', rankLabel: 'Все ранги', decks: [
    { ...row('Protoss Mage', 'Протосс Маг', 'Mage', 'Маг', 'mage'), rank: 1, winrate: 54.91 }] }],
  buildCoverage: { found: 0, total: 2 },
};

const READER = { id: 'bf-reader', email: 'reader@example.test', name: 'Читатель Кэша', role: 'user' };
const OTHER = { id: 'bf-other', email: 'other@example.test', name: 'Другой Посетитель', role: 'user' };
const SUBSCRIBED = { hasAccess: true, entitlements: { standard: true, arena: true }, source: 'boosty', checkedAt: null,
  stale: false, message: '', boosty: { checked: true, hasAccess: true }, patreon: {}, telegram: {} };
const UNSUBSCRIBED = { ...SUBSCRIBED, hasAccess: false, entitlements: {}, boosty: { checked: true, hasAccess: false } };
const ACCOUNTS = { reader: { user: READER, subscription: SUBSCRIBED }, other: { user: OTHER, subscription: UNSUBSCRIBED } };

// Stands where nginx and Express do: pages go to Next.js, `/api/` is answered
// here with Express's `no-store` header. `bf_session` names the account; the
// server ends a session on sign-out or revocation (`sessions.delete`).
async function startGateway(nextOrigin) {
  const sessions = new Set(Object.keys(ACCOUNTS));
  const gateway = { subscriptionDelay: 0, meDelay: 0 };
  const next = new URL(nextOrigin);
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://gateway');
    const name = /(?:^|;\s*)bf_session=(\w+)/.exec(request.headers.cookie ?? '')?.[1];
    const account = name && sessions.has(name) ? ACCOUNTS[name] : null;
    const json = (status, payload) => response.writeHead(status, { 'Content-Type': 'application/json',
      'Cache-Control': 'private, no-store' }).end(JSON.stringify(payload));
    if (url.pathname === '/api/auth/me') {
      // `meDelay`: the session answer is late too.
      return setTimeout(() => json(200, { user: account?.user ?? null }), gateway.meDelay);
    }
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      sessions.delete(name);
      return json(200, { ok: true });
    }
    if (url.pathname === '/api/subscription/status') {
      if (!account) return json(401, { error: 'guest' });
      // `subscriptionDelay`: the subscription answer is late, or never comes ('hang').
      if (gateway.subscriptionDelay === 'hang') return undefined;
      if (gateway.subscriptionDelay === 'error') return json(503, { error: 'unavailable' });
      return setTimeout(() => json(200, account.subscription), gateway.subscriptionDelay);
    }
    // VS Gold, the paid page of these scenarios: the open frame for everyone, the paid report only for the plan.
    if (url.pathname === '/api/vicious-syndicate-gold/public') return json(200, OPEN_FRAME);
    if (url.pathname === '/api/vicious-syndicate-gold' || url.pathname === '/api/vicious-syndicate-gold/builds') {
      if (!account?.subscription.entitlements.standard) return json(401, { error: 'guest' });
      return json(200, url.pathname.endsWith('/builds') ? { builds: [], buildCoverage: REPORT.buildCoverage } : REPORT);
    }
    if (url.pathname.startsWith('/api/')) return json(401, { error: 'guest' });
    const upstream = http.request(next, { method: request.method, path: request.url, headers: request.headers },
      answer => { response.writeHead(answer.statusCode, answer.headers); answer.pipe(response); });
    request.pipe(upstream);
  });
  return Object.assign(gateway, { server, origin: await listenLocal(server), sessions });
}

// Express as Next.js reads it on the server: VS Gold's open frame prints into the HTML; anything else is refused.
function startExpress() {
  return http.createServer((request, response) => {
    if (new URL(request.url, 'http://express').pathname !== '/api/vicious-syndicate-gold/public') return response.writeHead(401).end();
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(OPEN_FRAME));
  });
}

// Navigates like a link the visitor follows (renderer-initiated, not prerendered).
async function follow(page, path) {
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.evaluate(href => { location.href = href; }, path)]);
}

async function back(page, steps = 1) {
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.evaluate(count => history.go(-count), steps)]);
}

// What the restored document shows: inside `pageshow` (after the page's own
// listener), on the first frame after it, and later while it re-checks.
async function watchRestore(page) {
  await page.evaluate(() => {
    window.__restoreMarker = true;
    window.__restored = null;
    if (window.__restoreWatched) return;
    window.__restoreWatched = true;
    const snapshot = () => ({
      // VS Gold's paid report: the open frame carries `data-locked`, the report does not.
      paid: Boolean(document.querySelector('div.vsgold:not([data-locked])')),
      reader: document.body.textContent.includes('Читатель Кэша'),
      avatar: Boolean(document.querySelector('.arena-sidebar-profile-avatar')),
    });
    addEventListener('pageshow', event => {
      if (!event.persisted) return;
      window.__restored = { event: snapshot(), later: [] };
      requestAnimationFrame(() => { window.__restored.frame = snapshot(); });
      for (const wait of [300, 1000, 2500, 6500]) setTimeout(() => window.__restored.later.push(snapshot()), wait);
    });
  });
}

async function restoredState(page, settled = 0) {
  await page.waitForFunction(count => window.__restored?.frame && window.__restored.later.length >= count,
    { timeout: 10000 }, settled).catch(() => null);
  return page.evaluate(() => ({ marker: window.__restoreMarker === true, restored: window.__restored ?? null }));
}

// Arena and Battlegrounds, whose pages were closed whole, moved to hs-manacost.ru: VS Gold is the paid page here.
const PAID_PAGE = '/standard/vicious-gold/';
const PAID_VIEW = 'div.vsgold:not([data-locked])';
// Where a guest's page settles: the open frame with its locks drawn.
const LOCKED_VIEW = '.vsgold[data-locked][data-access-settled]';

async function openReader(browser, origin, account, path = PAID_PAGE, paid = PAID_VIEW) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.setCookie({ name: 'bf_session', value: account, url: origin });
  await page.goto(`${origin}${path}`, { waitUntil: 'load' });
  await page.waitForSelector(paid, { timeout: 15000 });
  await page.waitForFunction(() => document.body.textContent.includes('Читатель Кэша'));
  await watchRestore(page);
  return { page, pageErrors };
}

const SHOWN = { paid: true, reader: true, avatar: true };
const HIDDEN = { paid: false, reader: false, avatar: false };

test('public documents allow the back/forward cache and account documents keep no-store', async () => {
  // The pages that print Express data are served only with it (a 503 otherwise, and no edge marker for the home page).
  const answers = {
    '/api/home/summary': { topClasses: [] }, '/api/articles': { articles: [] },
    '/api/cosmetics/heroes': { items: [], pagination: { page: 1, perPage: 24, total: 0, totalPages: 0 }, updatedAt: null, source: 'fixture' },
  };
  const express = http.createServer((request, response) => {
    const answer = answers[new URL(request.url, 'http://fixture').pathname];
    if (!answer) return response.writeHead(401).end();
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(answer));
  });
  let next;
  try {
    next = await startNextServer({ legacyOrigin: await listenLocal(express) });
    const header = async (path, init) => {
      const response = await fetch(`${next.origin}${path}`, { redirect: 'manual', ...init });
      await response.arrayBuffer();
      return `${response.status} ${response.headers.get('cache-control')}`;
    };
    // Only anonymous public documents invite the regional edge to keep a copy.
    const edge = async path => (await fetch(`${next.origin}${path}`, { redirect: 'manual' })).headers.get('x-hearthpulse-edge-cache');
    for (const path of ['/', '/standard/matchups/', '/standard/vicious-gold/', '/guides-archive/', '/cosmetics/']) {
      assert.equal(await header(path), '200 private, no-cache', path);
    }
    assert.equal(await header('/standard/matchups/', { method: 'HEAD' }), '200 private, no-cache');
    for (const path of ['/', '/?utm_source=x', '/standard/matchups/']) assert.equal(await edge(path), 'anonymous', path);
    for (const path of ['/?login', '/?login=1', '/admin/', '/id/abc/', '/faq/']) assert.equal(await edge(path), null, path);
    // Like Cache-Control, the marker rides on every status of a listed family;
    // the edge stores only a 200, so this 503 is never kept.
    assert.equal(await edge('/standard/cards/standard/CARD_QA_1/'), 'anonymous');
    // The account page, cookie-dependent admin documents, profiles and errors keep Next's no-store.
    const noStore = 'private, no-cache, no-store, max-age=0, must-revalidate';
    for (const path of ['/?login', '/admin/', '/deck-builder/', '/archetypes/']) {
      assert.equal(await header(path), `200 ${noStore}`, path);
    }
    for (const path of ['/id/abc/', '/profiles/abc/', '/no-such-page/']) {
      assert.equal(await header(path), `404 ${noStore}`, path);
    }
    // proxy.ts answers an unverifiable entity itself; its 503 is never cached.
    assert.equal(await header('/standard/cards/standard/CARD_QA_1/'), '503 private, no-store');
    // Arena and Battlegrounds moved to hs-manacost.ru: their old addresses are permanent redirects, never kept here.
    for (const path of ['/tierlist/', '/heroes/123/']) assert.match(await header(path), /^301 public, max-age=86400$/, path);
    // Prerendered support pages keep their own caching.
    assert.equal(await header('/faq/'), '200 s-maxage=31536000');
  } finally {
    if (next) await next.close();
    await closeLocal(express);
  }
});

test('Back restores public pages from the back/forward cache and never shows a signed-out viewer paid data', async () => {
  const express = startExpress();
  let next; let gateway; let browser;
  try {
    next = await startNextServer({ legacyOrigin: await listenLocal(express) });
    gateway = await startGateway(next.origin);
    browser = await launchBrowser({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      headless: true, args: ['--no-sandbox'] });

    // A guest goes from one public page to another and back.
    const guest = await browser.newPage();
    await guest.setViewport({ width: 1440, height: 900 });
    const cdp = await guest.createCDPSession();
    await cdp.send('Page.enable');
    const notRestored = [];
    cdp.on('Page.backForwardCacheNotUsed', event => notRestored.push(...event.notRestoredExplanations.map(item => item.reason)));
    await guest.goto(`${gateway.origin}${PAID_PAGE}`, { waitUntil: 'load' });
    await guest.waitForSelector(LOCKED_VIEW);
    await guest.evaluate(() => scrollTo(0, 600));
    await watchRestore(guest);
    await follow(guest, '/faq/');
    await back(guest);
    const guestState = await restoredState(guest);
    assert.deepEqual(notRestored, [], 'the guest page must be restorable');
    assert.equal(guestState.marker, true, 'Back must restore the same document, not reload it');
    assert.equal(await guest.evaluate(() => scrollY), 600, 'the restored page keeps its scroll position');
    await guest.close();

    // A phone visitor who leaves through the open menu comes back to a closed,
    // scrollable page, not to the menu the document was left with.
    const phone = await browser.newPage();
    await phone.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await phone.goto(`${gateway.origin}${PAID_PAGE}`, { waitUntil: 'load' });
    await phone.click('button[aria-controls="arena-mobile-menu"]');
    await phone.waitForSelector('#arena-mobile-menu', { visible: true });
    await watchRestore(phone);
    await follow(phone, '/faq/');
    await back(phone);
    const phoneState = await restoredState(phone);
    assert.equal(phoneState.marker, true, 'the phone page must be restored');
    // The drawer stays in the page as a closed popover: it must be neither
    // open nor on screen.
    assert.deepEqual(await phone.evaluate(() => {
      const menu = document.querySelector('#arena-mobile-menu');
      return {
        menu: Boolean(menu && (menu.matches(':popover-open') || menu.hasAttribute('data-open')
          || getComputedStyle(menu).display !== 'none')),
        expanded: document.querySelector('button[aria-controls="arena-mobile-menu"]')?.getAttribute('aria-expanded'),
        locked: getComputedStyle(document.body).overflow === 'hidden' || getComputedStyle(document.body).position === 'fixed',
      };
    }), { menu: false, expanded: 'false', locked: false });
    await phone.close();

    // A subscriber's restored page hides the viewer before its first frame,
    // since a frozen page cannot know whether the session still holds, and
    // shows the paid view again once the server confirms it.
    const { page: reader, pageErrors } = await openReader(browser, gateway.origin, 'reader');
    await follow(reader, '/faq/');
    await back(reader);
    const kept = await restoredState(reader, 2);
    assert.equal(kept.marker, true, 'the subscriber page must be restored');
    assert.deepEqual({ event: kept.restored.event, frame: kept.restored.frame, later: kept.restored.later[1] },
      { event: HIDDEN, frame: HIDDEN, later: SHOWN }, 'an unchanged session gets the paid view back after the check');

    // The session is revoked on the server while the page is frozen, and no
    // page of ours hears of it: the restored page still never shows the viewer.
    await watchRestore(reader);
    await follow(reader, '/faq/');
    await reader.waitForFunction(() => document.body.textContent.includes('Читатель Кэша'), { timeout: 15000 });
    gateway.sessions.delete('reader');
    await back(reader);
    const revoked = await restoredState(reader, 3);
    assert.equal(revoked.marker, true);
    for (const [moment, shown] of [['event', revoked.restored.event], ['frame', revoked.restored.frame],
      ...revoked.restored.later.map((shown, index) => [`check ${index}`, shown])]) {
      assert.deepEqual(shown, HIDDEN, `revoked while frozen, ${moment}: the viewer and the paid view stay hidden`);
    }
    await reader.waitForSelector(LOCKED_VIEW, { timeout: 15000 });
    gateway.sessions.add('reader');

    await reader.goto(`${gateway.origin}${PAID_PAGE}`, { waitUntil: 'load' });
    await reader.waitForSelector(PAID_VIEW, { timeout: 15000 });
    await watchRestore(reader);

    // The subscriber signs out on the account page, then goes Back.
    await watchRestore(reader);
    await follow(reader, '/?login');
    const logout = await reader.waitForSelector('.account-logout', { timeout: 15000 });
    await logout.evaluate(button => button.click());
    await reader.waitForFunction(() => !document.querySelector('.account-logout'));
    for (let attempt = 0; gateway.sessions.has('reader') && attempt < 50; attempt += 1) await delay(50);
    assert.equal(gateway.sessions.has('reader'), false, 'the account page must end the session');
    await back(reader);
    const signedOut = await restoredState(reader);
    assert.equal(signedOut.marker, true, 'the paid page must come back from the back/forward cache');
    assert.deepEqual({ event: signedOut.restored.event, frame: signedOut.restored.frame }, { event: HIDDEN, frame: HIDDEN },
      'a page restored after sign-out must hide the paid view and the signed-in header before its first frame');
    await reader.waitForSelector(LOCKED_VIEW, { timeout: 10000 });
    assert.equal(await reader.$(PAID_VIEW), null);
    assert.equal(await reader.$('.arena-sidebar-profile-avatar'), null);
    assert.deepEqual(pageErrors, []);
    await reader.close();

  } finally {
    if (browser) await browser.close();
    if (gateway) await closeLocal(gateway.server);
    if (next) await next.close();
    await closeLocal(express);
  }
});

// A restored page shows an account only together with its confirmed
// subscription: late or missing subscription answers, a page frozen as a guest
// whose visitor signed in elsewhere, and the retry after a failed check. The
// scenarios wait out answers and deadlines, so they run side by side, each
// with its own gateway and browser context, on one Next server.
test('a restored page shows an account only with its confirmed subscription', async () => {
  const express = startExpress();
  let next; let browser; const gateways = [];
  try {
    next = await startNextServer({ legacyOrigin: await listenLocal(express) });
    browser = await launchBrowser({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      headless: true, args: ['--no-sandbox'] });
    const scenario = async run => {
      const gateway = await startGateway(next.origin);
      gateways.push(gateway);
      const context = await browser.createBrowserContext();
      try { await run(gateway, context); } finally { await context.close(); }
    };

    // The session answers at once but the subscription late, or never.
    const subscriber = subscriptionDelay => scenario(async (gateway, context) => {
      const { page: reader } = await openReader(context, gateway.origin, 'reader');
      await follow(reader, '/faq/');
      await reader.waitForFunction(() => document.body.textContent.includes('Читатель Кэша'), { timeout: 15000 });
      gateway.subscriptionDelay = subscriptionDelay;
      await back(reader);
      const partial = await restoredState(reader, 2);
      for (const [moment, shown] of [['event', partial.restored.event], ['frame', partial.restored.frame],
        ['300 ms', partial.restored.later[0]], ['1 s', partial.restored.later[1]]]) {
        assert.deepEqual(shown, HIDDEN, `subscription ${subscriptionDelay}, ${moment}: no account before its subscription`);
      }
      if (subscriptionDelay === 'hang') {
        // The check gives up after its deadline; the page then settles on its open frame.
        await reader.waitForSelector(LOCKED_VIEW, { timeout: 20000 });
        assert.equal(await reader.evaluate(() => document.body.textContent.includes('Читатель Кэша')), false,
          'a subscription that never answers leaves the restored page without the account');
        assert.equal(await reader.$(PAID_VIEW), null, 'nor its paid report');
      } else {
        await reader.waitForSelector(PAID_VIEW, { timeout: 15000 });
      }
    });

    // A page frozen as a guest; meanwhile the visitor signs in elsewhere.
    const signedInElsewhere = subscriptionDelay => scenario(async (gateway, context) => {
      const guestPage = await context.newPage();
      await guestPage.setViewport({ width: 1440, height: 900 });
      await guestPage.goto(`${gateway.origin}${PAID_PAGE}`, { waitUntil: 'load' });
      await guestPage.waitForSelector(LOCKED_VIEW, { timeout: 15000 });
      await watchRestore(guestPage);
      await follow(guestPage, '/faq/');
      await guestPage.setCookie({ name: 'bf_session', value: 'reader', url: gateway.origin });
      gateway.subscriptionDelay = subscriptionDelay;
      gateway.meDelay = 1200;
      await back(guestPage);
      const signedIn = await restoredState(guestPage, 2);
      assert.equal(signedIn.marker, true);
      for (const [moment, shown] of [['event', signedIn.restored.event], ['frame', signedIn.restored.frame],
        ['300 ms', signedIn.restored.later[0]], ['1 s', signedIn.restored.later[1]]]) {
        assert.equal(shown.reader, false, `guest page, subscription ${subscriptionDelay}, ${moment}: no account before its subscription`);
      }
      // The whole-page gate these scenarios once covered left with Arena and Battlegrounds; VS Gold keeps the
      // guest's inline locks until the answers arrive, which shows no account or paid value.
      gateway.meDelay = 0;
      if (subscriptionDelay !== 'error') {
        await guestPage.waitForSelector(PAID_VIEW, { timeout: 15000 });
        return;
      }
      await guestPage.waitForSelector(LOCKED_VIEW, { timeout: 20000 });
      assert.equal(await guestPage.evaluate(() => document.body.textContent.includes('Читатель Кэша')), false,
        'a failed subscription check leaves the restored page without the account');
      assert.equal(await guestPage.$(PAID_VIEW), null, 'nor its paid report');
    });

    await Promise.all([subscriber(2500), subscriber('hang'), signedInElsewhere(2500), signedInElsewhere('error')]);
  } finally {
    if (browser) await browser.close();
    for (const gateway of gateways) await closeLocal(gateway.server);
    if (next) await next.close();
    await closeLocal(express);
  }
});

// The session can end without a sign-out on our pages (expiry, revocation on
// another device) and another account can sign in through a redirect. The
// page that observed those answers recorded them, so the restored page of the
// first account hides before its first frame, also when the browser is
// offline and the re-check cannot reach the server.
test('a page restored after an account switch or offline never shows the previous viewer', async () => {
  const express = startExpress();
  let next; let gateway; let browser;
  try {
    next = await startNextServer({ legacyOrigin: await listenLocal(express) });
    gateway = await startGateway(next.origin);
    browser = await launchBrowser({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      headless: true, args: ['--no-sandbox'] });
    for (const offline of [false, true]) {
      gateway.sessions.add('reader');
      const context = await browser.createBrowserContext();
      const { page, pageErrors } = await openReader(context, gateway.origin, 'reader');
      gateway.sessions.delete('reader');
      await follow(page, '/?login');
      await page.waitForFunction(() => localStorage.getItem('hs_arena_auth_cookie_hint') === null);
      await page.setCookie({ name: 'bf_session', value: 'other', url: gateway.origin });
      await follow(page, '/?login&telegram=ok');
      await page.waitForFunction(() => document.body.textContent.includes('Другой Посетитель'));
      if (offline) await page.setOfflineMode(true);
      await back(page, 2);
      const state = await restoredState(page, 4);
      assert.equal(state.marker, true, 'the first account\'s page must come back from the back/forward cache');
      for (const [moment, shown] of [['event', state.restored.event], ['frame', state.restored.frame],
        ...state.restored.later.map((shown, index) => [`check ${index}`, shown])]) {
        assert.equal(shown.paid, false, `offline=${offline} ${moment}: the previous viewer's paid view must stay hidden`);
        assert.equal(shown.reader, false, `offline=${offline} ${moment}: the previous viewer's name must stay hidden`);
      }
      if (!offline) {
        await page.waitForSelector(LOCKED_VIEW, { timeout: 10000 });
        assert.ok(await page.evaluate(() => document.body.textContent.includes('Другой Посетитель')));
      }
      assert.deepEqual(pageErrors, []);
      await context.close();
    }

    // Offline, a restored page cannot confirm even an unchanged viewer: it hides after the failed re-check.
    gateway.sessions.add('reader');
    const context = await browser.createBrowserContext();
    const { page } = await openReader(context, gateway.origin, 'reader');
    await follow(page, '/faq/');
    await page.setOfflineMode(true);
    await back(page);
    const offlineState = await restoredState(page, 3);
    assert.equal(offlineState.marker, true);
    assert.deepEqual(offlineState.restored.event, HIDDEN, 'a restored page hides its viewer until the server confirms it');
    assert.equal(offlineState.restored.later[2].paid, false, 'an unconfirmed restored page must not keep the paid view');
    await context.close();
  } finally {
    if (browser) await browser.close();
    if (gateway) await closeLocal(gateway.server);
    if (next) await next.close();
    await closeLocal(express);
  }
});

/** Makes the menu list the mode holding a link, as a reader does: open the mode switch and choose the mode's banner. */
async function openModeFor(page, linkSelector) {
  const mode = await page.evaluate(selector => {
    const link = document.querySelector(selector);
    return link && link.getClientRects().length === 0 ? link.closest('.hp-nav-list')?.dataset.for ?? null : null;
  }, linkSelector);
  if (!mode) return;
  const root = linkSelector.startsWith('#arena-mobile-menu') ? '#arena-mobile-menu' : '.arena-sidebar';
  await page.click(`${root} details.hp-mode > summary`);
  // The banners rise in one after another; press once the chosen one has settled.
  await page.waitForFunction(selector => {
    const card = document.querySelector(selector);
    return card?.checkVisibility() && !card.getAnimations({ subtree: true }).length && getComputedStyle(card).opacity === '1';
  }, {}, `${root} [data-mode-card][data-mode="${mode}"]`);
  const destination = await page.$eval(`${root} [data-mode-card][data-mode="${mode}"]`, card => new URL(card.href).pathname);
  await page.click(`${root} [data-mode-card][data-mode="${mode}"]`);
  await page.waitForFunction(path => location.pathname === path && !document.querySelector('[data-navigation-progress="pending"]'), { timeout: 15_000 }, destination);
  if (root === '#arena-mobile-menu' && !(await page.$eval(root, node => node.matches(':popover-open')))) {
    await page.click('button[aria-controls="arena-mobile-menu"]');
    await page.waitForFunction(selector => document.querySelector(selector)?.matches(':popover-open'), {}, root);
  }
  await page.waitForFunction(selector => document.querySelector(selector)?.getClientRects().length > 0, { timeout: 15_000 }, linkSelector);
}

test('client routes revalidate shared access after revocation and account changes', async () => {
  const legacy = http.createServer((_request, response) => response.writeHead(401).end());
  let next, gateway, browser;
  try {
    next = await startNextServer({ legacyOrigin: await listenLocal(legacy) });
    gateway = await startGateway(next.origin);
    browser = await launchBrowser({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
    const { page, pageErrors } = await openReader(browser, gateway.origin, 'reader');
    await page.evaluate(() => { window.__sharedMenu = document.querySelector('.arena-sidebar'); });
    assert.equal(await page.evaluate(() => window.__sharedMenu === document.querySelector('.arena-sidebar')), true);
    gateway.sessions.delete('reader');
    await openModeFor(page, '.arena-sidebar .hp-nav-list a[href="/standard/matchups/"]');
    await page.click('.arena-sidebar .hp-nav-list a[href="/standard/matchups/"]');
    await page.waitForFunction(() => location.pathname === '/standard/matchups/' && !document.body.textContent.includes('Читатель Кэша'));
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => location.pathname === '/standard/vicious-gold/');
    await page.waitForSelector('.vsgold');
    assert.equal(await page.$(PAID_VIEW), null, 'revoked access must not reappear on client Back');
    await page.setCookie({ name: 'bf_session', value: 'other', url: gateway.origin });
    await openModeFor(page, '.arena-sidebar .hp-nav-list a[href="/standard/archetypes/"]');
    await page.click('.arena-sidebar .hp-nav-list a[href="/standard/archetypes/"]');
    await page.waitForFunction(() => location.pathname === '/standard/archetypes/');
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => location.pathname === '/standard/vicious-gold/' && document.body.textContent.includes('Другой Посетитель'));
    await page.waitForSelector('.vsgold');
    assert.equal(await page.$(PAID_VIEW), null, 'the new account has no paid grants');
    assert.equal(await page.evaluate(() => window.__sharedMenu === document.querySelector('.arena-sidebar')), true);
    assert.deepEqual(pageErrors, []);
  } finally {
    if (browser) await browser.close();
    if (gateway) await closeLocal(gateway.server);
    if (next) await next.close();
    await closeLocal(legacy);
  }
});
