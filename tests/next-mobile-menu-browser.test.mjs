import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { launchBrowser } from '../scripts/lib/browser-launch.mjs';
import { startNextServer } from '../scripts/lib/next-server.mjs';
import { closeLocal, listenLocal } from './helpers/publicCardFixture.mjs';
import { waitForFocus } from './helpers/browserUserView.mjs';

// The support pages and the guest tier list need no data; every `/api/` call
// (the shell's session check) answers "signed out", uncacheable as in
// production.
function signedOut(response) {
  response.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' })
    .end('{"error":"Unavailable"}');
}

async function startGateway(nextOrigin) {
  const next = new URL(nextOrigin);
  const server = http.createServer((request, response) => {
    if (request.url.startsWith('/api/')) { signedOut(response); return; }
    const upstream = http.request(next, { method: request.method, path: request.url, headers: request.headers },
      answer => { response.writeHead(answer.statusCode, answer.headers); answer.pipe(response); });
    request.pipe(upstream);
  });
  return { server, origin: await listenLocal(server) };
}

async function phonePage(browser, { javaScript = true } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  if (!javaScript) await page.setJavaScriptEnabled(false);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  return { page, pageErrors };
}

const drawerState = page => page.evaluate(() => {
  const menu = document.querySelector('#arena-mobile-menu');
  const backdrop = document.querySelector('.arena-mobile-drawer-backdrop');
  return {
    open: Boolean(menu?.matches(':popover-open')),
    shown: Boolean(menu) && getComputedStyle(menu).display !== 'none' && menu.getBoundingClientRect().height > 0,
    backdrop: Boolean(backdrop) && getComputedStyle(backdrop).display !== 'none',
    expanded: document.querySelector('.arena-mobile-nav-toggle')?.getAttribute('aria-expanded'),
    locked: document.body.style.position,
    settled: Boolean(menu) && menu.getAnimations().length === 0,
  };
});

async function waitForDrawer(page, expected) {
  const deadline = Date.now() + 5_000;
  for (;;) {
    const state = await drawerState(page);
    if (Object.entries(expected).every(([key, value]) => state[key] === value)) return state;
    assert.ok(Date.now() < deadline, `drawer state ${JSON.stringify(state)} never matched ${JSON.stringify(expected)}`);
    await delay(25);
  }
}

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

test('the mobile drawer opens before hydration, animates both ways and closes as a page leaves', async () => {
  const express = http.createServer((request, response) => signedOut(response));
  let next;
  let gateway;
  let browser;
  try {
    next = await startNextServer({ legacyOrigin: await listenLocal(express) });
    gateway = await startGateway(next.origin);
    browser = await launchBrowser({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
      headless: true, args: ['--no-sandbox', '--disable-features=BackForwardCache'] });

    // Before (here: without) JavaScript the toggle opens the drawer natively,
    // and its links are plain anchors to canonical URLs.
    const plain = await phonePage(browser, { javaScript: false });
    await plain.page.goto(`${gateway.origin}/privacy/`, { waitUntil: 'networkidle2' });
    assert.deepEqual(await drawerState(plain.page), { open: false, shown: false, backdrop: false, expanded: 'false', locked: '', settled: true });
    await plain.page.click('.arena-mobile-nav-toggle');
    await waitForDrawer(plain.page, { open: true, shown: true, backdrop: true });
    // The drawer slides in on a transition: click once it has stopped moving.
    await waitForDrawer(plain.page, { settled: true });
    // Without JavaScript the drawer lists the items of one mode; Home is always there.
    await plain.page.click('#arena-mobile-menu a[href="/"]');
    await plain.page.waitForFunction(() => location.pathname === '/', { timeout: 10_000 });

    const { page, pageErrors } = await phonePage(browser);
    await page.goto(`${gateway.origin}/faq/`, { waitUntil: 'networkidle2' });
    await page.evaluate(() => document.querySelector('script[type="speculationrules"]')?.remove());

    // After hydration React owns the state: open drops in, close lifts out
    // (still on screen for the exit, then gone), Escape returns focus. The
    // state is read when the opacity transition starts (`transitionrun`), not
    // after a number of frames: a slow runner can finish a 90 ms exit first.
    const sampleAfter = change => page.evaluate(action => {
      const menu = document.querySelector('#arena-mobile-menu');
      const read = fading => ({ open: menu.matches(':popover-open'), display: getComputedStyle(menu).display, fading });
      const started = new Promise(resolve => {
        const timer = setTimeout(() => { menu.removeEventListener('transitionrun', onRun); resolve(read(false)); }, 3000);
        function onRun(event) {
          if (event.target !== menu || event.propertyName !== 'opacity') return;
          clearTimeout(timer);
          menu.removeEventListener('transitionrun', onRun);
          resolve(read(true));
        }
        menu.addEventListener('transitionrun', onRun);
      });
      if (action === 'open') document.querySelector('.arena-mobile-nav-toggle').click();
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return started;
    }, change);
    assert.deepEqual(await sampleAfter('open'), { open: true, display: 'grid', fading: true }, 'the drawer drops in');
    await waitForDrawer(page, { open: true, shown: true, backdrop: true, expanded: 'true', locked: 'fixed' });
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#arena-mobile-menu')).opacity === '1');
    assert.deepEqual(await sampleAfter('close'), { open: false, display: 'grid', fading: true }, 'the drawer lifts out before it goes');
    await waitForDrawer(page, { shown: false, backdrop: false, expanded: 'false', locked: '' });
    await waitForFocus(page, 'button', 'Открыть меню');

    // The drawer keeps its own scroll between openings, and a horizontal swipe
    // towards its edge closes it (a vertical move stays a native scroll).
    await page.click('.arena-mobile-nav-toggle');
    await waitForDrawer(page, { open: true, shown: true, locked: 'fixed' });
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#arena-mobile-menu')).opacity === '1');
    // A low phone window makes the list longer than the drawer.
    await page.setViewport({ width: 390, height: 500 });
    // Scroll by a part of the overflow, not a fixed offset: the list length
    // follows the menu, and a clamped scrollTop would never match.
    const kept = await page.evaluate(() => {
      const menu = document.querySelector('#arena-mobile-menu');
      menu.scrollTop = Math.min(160, Math.floor((menu.scrollHeight - menu.clientHeight) / 2));
      return menu.scrollTop;
    });
    assert.ok(kept > 0, 'the drawer list is longer than a low phone window');
    await page.keyboard.press('Escape');
    await waitForDrawer(page, { shown: false, locked: '' });
    await page.click('.arena-mobile-nav-toggle');
    await waitForDrawer(page, { open: true, shown: true });
    await page.waitForFunction(top => document.querySelector('#arena-mobile-menu').scrollTop === top, { timeout: 2_000 }, kept);
    await page.evaluate(() => {
      const menu = document.querySelector('#arena-mobile-menu');
      const point = (type, x, y) => menu.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y }));
      point('pointerdown', 300, 400);
      point('pointermove', 260, 404);
      point('pointermove', 120, 410);
      point('pointerup', 120, 410);
    });
    await waitForDrawer(page, { open: false, shown: false, expanded: 'false', locked: '' });

    // A drawer the browser opened itself (the toggle before hydration) is
    // adopted: the page locks behind it, and a tap outside it (here on the
    // empty middle of the top bar) lets the browser close it again.
    await page.evaluate(() => document.querySelector('#arena-mobile-menu').showPopover());
    await waitForDrawer(page, { open: true, expanded: 'true', locked: 'fixed' });
    const outside = await page.evaluate(() => {
      const brand = document.querySelector('.arena-mobile-brand').getBoundingClientRect();
      const toggle = document.querySelector('.arena-mobile-nav-toggle').getBoundingClientRect();
      return { x: (brand.right + toggle.left) / 2, y: toggle.top + toggle.height / 2 };
    });
    await page.mouse.click(outside.x, outside.y);
    await waitForDrawer(page, { open: false, shown: false, expanded: 'false', locked: '' });

    // A page restored from the back/forward cache never comes back with the
    // drawer open and the page locked.
    await page.click('.arena-mobile-nav-toggle');
    await waitForDrawer(page, { open: true, locked: 'fixed' });
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await waitForDrawer(page, { open: false, shown: false, locked: '' });
    assert.equal(await page.evaluate(() => document.body.style.getPropertyValue('--page-scroll-lock-offset')), '');

    // Client navigation must release the drawer's scroll lock before Next
    // records the history entry, so Back restores the reading position.
    await page.goto(`${gateway.origin}/faq/`, { waitUntil: 'networkidle2' });
    await page.evaluate(() => {
      document.querySelector('script[type="speculationrules"]')?.remove();
      document.body.style.setProperty('--page-scroll-lock-offset', '0px', 'important');
      scrollTo(0, 600);
    });
    await page.click('.arena-mobile-nav-toggle');
    await waitForDrawer(page, { open: true, shown: true, locked: 'fixed' });
    assert.deepEqual(await page.evaluate(() => {
      const header = document.querySelector('.arena-mobile-topbar').getBoundingClientRect();
      const toggle = document.querySelector('.arena-mobile-nav-toggle').getBoundingClientRect();
      return { top: Math.round(header.top), closeVisible: toggle.top >= 0 && toggle.bottom <= innerHeight };
    }), { top: 0, closeVisible: true }, 'the locked page keeps its sticky header and close button on screen');
    await page.evaluate(() => addEventListener('pagehide', () => sessionStorage.setItem('left-at',
      JSON.stringify({ y: scrollY, locked: document.body.style.position }))));
    // The drawer slides in on a transition: click once it is on screen.
    await page.waitForFunction(() => document.querySelector('#arena-mobile-menu').getBoundingClientRect().left >= 0
      && !document.querySelector('#arena-mobile-menu').getAnimations().length, { timeout: 5_000 });
    await openModeFor(page, '#arena-mobile-menu .hp-nav-list a[href="/standard/matchups/"]');
    await page.click('#arena-mobile-menu .hp-nav-list a[href="/standard/matchups/"]');
    await page.waitForFunction(() => location.pathname === '/standard/matchups/' && document.readyState === 'complete', { timeout: 10_000 });
    assert.equal(await page.evaluate(() => sessionStorage.getItem('left-at')), null, 'client navigation keeps the document');
    assert.deepEqual(await page.evaluate(() => ({
      position: document.body.style.position,
      offset: document.body.style.getPropertyValue('--page-scroll-lock-offset'),
      priority: document.body.style.getPropertyPriority('--page-scroll-lock-offset'),
    })), { position: '', offset: '0px', priority: 'important' }, 'unlock restores the original inline offset');
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => location.pathname === '/faq/' && document.readyState === 'complete' && scrollY > 0,
      { timeout: 10_000 }).catch(() => {});
    assert.deepEqual(await page.evaluate(() => ({ y: Math.round(scrollY),
      type: performance.getEntriesByType('navigation')[0].type })), { y: 600, type: 'navigate' },
    'Back restores the reading position in the same document');
    assert.deepEqual(pageErrors, []);
  } finally {
    if (browser) await browser.close();
    if (gateway) await closeLocal(gateway.server);
    if (next) await next.close();
    await closeLocal(express);
  }
});
