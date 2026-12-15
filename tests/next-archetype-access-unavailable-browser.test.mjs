import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { launchBrowser } from '../scripts/lib/browser-launch.mjs';
import { startNextServer } from '../scripts/lib/next-server.mjs';
import { createPublicWebGateway } from '../scripts/public-web-gateway.mjs';
import { closeLocal, listenLocal } from './helpers/publicCardFixture.mjs';
import { isMenuBackgroundRead, MENU_PATCH_ARCHIVE } from './helpers/menuBackgroundReads.mjs';

// A session check that keeps failing ends in a gate that can retry, on the archetype detail page: the paid page that
// stayed on HearthPulse once Arena and Battlegrounds, whose pages were closed whole, moved to hs-manacost.ru
// (docs/specs/instant-viewer-access.md). A failed check is neither a grant nor a refusal: no subscription pitch while it
// fails, a bounded number of attempts within the check's deadline, then «Повторить проверку», which lets the subscriber
// in once the server recovers (the inline locks then give way to the paid sections).
const PATH = '/standard/archetypes/wild/xl-band-warrior/';
const READY_MS = 30_000;
const READER = { id: 'unavailable-reader', name: 'Подписчица', email: 'reader@example.test', role: 'user', adminAllowed: false };
const ACCESS = { hasAccess: true, active: true, entitlements: { standard: true, wild: true }, source: 'boosty', checkedAt: null,
  stale: false, message: '', boosty: { checked: true, hasAccess: true }, patreon: {}, telegram: {} };
const deckCode = index => `AAEBAQcG${'ABCDEFGH'[index]}KiBALxogTzogQAAQXzogSB8QTzogTyogSK8QSB8QSL8QSC8QSM8QSC8QQAAA==`;
const CARDS = Array.from({ length: 30 }, (_, index) => ({ id: `TST_${200 + index}`, name: `Тестовая карта ${index + 1}`,
  cost: 1 + (index % 8), rarity: 'COMMON', count: 1, hasPage: true }));
const BUILDS = Array.from({ length: 4 }, (_, index) => ({ deckCode: deckCode(index), games: 3000 - index * 10, winrate: 55.5,
  updatedAt: '2026-11-19T00:00:00.000Z', sampleRank: 'all', samplePeriod: 'past_week', cards: CARDS }));
const item = { slug: 'xl-band-warrior', archetype: 'XL Band Warrior', archetypeLabel: 'XL Воин группы', translated: true,
  classKey: 'warrior', format: 'wild', games: 14800, winrate: 61.2, popularity: 20.4, turns: 7.9, durationMinutes: 8,
  climbingSpeed: 1.24, deckCount: BUILDS.length, sourceUrl: 'https://www.hsguru.com/meta' };
const base = { format: 'wild', formatLabel: 'Вольный', patch: '36.0.3', minimumGames: 50, updatedAt: '2026-11-19T12:00:00.000Z' };
const teaser = { ...base, item: { ...item, builds: BUILDS }, featuredBuild: null, buildsTotal: BUILDS.length, buildsOffset: 0, nextOffset: null };

const cookiesOf = request => Object.fromEntries((request.headers.cookie ?? '').split(';').map(part => part.trim().split('='))
  .filter(([name]) => name));

/**
 * Express as the fixture stands it, behind the public gateway: the cookie `reader=1` is the subscriber's session,
 * `fail=session` makes the session check answer 503 and `fail=status` the subscription service 429. Every check is
 * recorded with the test's `t` cookie.
 */
function startExpress() {
  const requests = [];
  const server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://fixture');
    const cookies = cookiesOf(request);
    const send = (body, status = 200) => response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' })
      .end(JSON.stringify(body));
    if (pathname === '/api/auth/me' || pathname === '/api/subscription/status') requests.push({ t: cookies.t, pathname });
    if (pathname === '/api/auth/me') {
      if (cookies.fail === 'session') return send({ error: 'down' }, 503);
      return send(cookies.reader === '1' ? { user: READER } : { user: null, adminAllowed: false, contestAdminAllowed: false });
    }
    if (pathname === '/api/subscription/status') {
      if (cookies.reader !== '1') return send({ error: 'guest' }, 401);
      if (cookies.fail === 'status') return send({ error: 'busy' }, 429);
      return send(ACCESS);
    }
    if (pathname === `/api/constructed-archetypes/teaser/wild/${item.slug}`) return send(teaser);
    if (pathname === '/api/constructed-archetypes/teaser') return send({ ...base, coverage: {}, items: [{ ...item, builds: [] }] });
    if (pathname === `/api/constructed-archetypes/wild/${item.slug}`) {
      if (cookies.reader !== '1' || cookies.fail) return send({ error: 'denied' }, 403);
      const section = new URL(request.url, 'http://fixture').searchParams.get('section');
      if (section === 'core') {
        return send({ ...base, item: { ...item, builds: BUILDS.map(({ cards: _cards, ...build }) => ({ ...build, sourceUrl: '', classKey: 'warrior' })) },
          history: [], analysis: null, featuredBuild: null });
      }
      if (section === 'history') return send({ history: [] });
      if (section === 'ranks') return send({ ranks: { ranks: [], periods: [], cells: [], updatedAt: null } });
      return send({ analysis: null });
    }
    if (isMenuBackgroundRead(pathname)) return send(MENU_PATCH_ARCHIVE);
    if (pathname.startsWith('/api/')) return send({ error: 'guest' }, 401);
    return response.writeHead(204).end();
  });
  return { server, requests };
}

/** Samples, on every frame and DOM change from the first one, whether the subscription gate or the retry gate shows. */
function recordFrames() {
  window.__frames = [];
  const visible = element => element && getComputedStyle(element).visibility !== 'hidden' && element.getClientRects().length > 0;
  const sample = () => {
    if (!document.body) return;
    window.__frames.push({
      at: performance.now(),
      unavailable: Boolean(document.querySelector('.arena-access-unavailable')),
      gate: [...document.querySelectorAll('.arena-paywall:not(.arena-access-unavailable), .arena-inline-paywall')].some(visible),
    });
  };
  const everyFrame = () => { sample(); requestAnimationFrame(everyFrame); };
  requestAnimationFrame(everyFrame);
  new MutationObserver(sample).observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
}

test('a session check that keeps failing on the archetype page ends in a gate that can retry', { timeout: 180_000 }, async () => {
  const express = startExpress();
  const legacyOrigin = await listenLocal(express.server);
  let next; let gateway; let browser;
  try {
    next = await startNextServer({ legacyOrigin });
    gateway = createPublicWebGateway({ legacyOrigin, nextOrigin: next.origin, enabled: true, pagesEnabled: true });
    const origin = await listenLocal(gateway);
    browser = await launchBrowser({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
    // With and without this browser's memory of a session; the session check or the subscription service failing.
    // The variants wait out the same deadline, so they run side by side.
    await Promise.all([['session', false, true], ['status', true, true], ['session', false, false]].map(async ([fail, expectsViewer, remembered]) => {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setViewport({ width: 1280, height: 900 });
      const t = `failing-${fail}-${remembered}`;
      for (const [name, value] of Object.entries({ reader: '1', fail, t })) await page.setCookie({ name, value, url: origin });
      if (remembered) await page.evaluateOnNewDocument(() => localStorage.setItem('hs_arena_auth_cookie_hint', '1'));
      await page.evaluateOnNewDocument(recordFrames);
      await page.goto(`${origin}${PATH}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.arena-access-unavailable', { timeout: READY_MS });
      // The page's own clock: from its start to the retry offer, within the check's 10 s deadline plus loading.
      const offeredAt = await page.evaluate(() => window.__frames.find(frame => frame.unavailable)?.at ?? Infinity);
      assert.ok(offeredAt < 20_000, `${fail}: the check ends within its deadline (${Math.round(offeredAt)} ms)`);
      assert.match(await page.$eval('.arena-access-unavailable', node => node.textContent), /Не удалось проверить доступ/, fail);
      // Neither a grant nor a refusal: no subscription pitch in any frame while the check fails. (The page's inline
      // locks on the paid frames are its open layer for every viewer without confirmed access, this one included.)
      const frames = await page.evaluate(() => window.__frames);
      assert.deepEqual(frames.filter(frame => frame.gate).length, 0, `${fail}: no subscription gate frame`);
      const retry = await page.$$eval('.arena-access-unavailable button', buttons => buttons.map(button => button.textContent));
      assert.ok(retry.some(label => label.includes('Повторить проверку')), `${fail}: ${retry}`);
      assert.equal(await page.evaluate(() => document.body.textContent.includes('Подписчица')), expectsViewer,
        `${fail}: the header shows the confirmed account only`);
      // Bounded: no endless polling once the gate is shown. A request sent just before the page gave up can arrive a
      // little later on a busy runner, so count from a second after, then wait longer than the longest retry delay.
      const failing = fail === 'session' ? '/api/auth/me' : '/api/subscription/status';
      const counted = () => express.requests.filter(request => request.t === t && request.pathname === failing).length;
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 1_000)));
      const checks = counted();
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 3_500)));
      assert.equal(counted(), checks, `${fail}: no more checks after giving up`);
      assert.ok(checks <= 10, `${fail}: ${checks} checks`);
      // The retry runs the check again; a recovered server lets the subscriber in.
      await page.deleteCookie({ name: 'fail', url: origin });
      await page.click('.arena-access-unavailable button');
      await page.waitForFunction(() => !document.querySelector('.arena-access-unavailable')
        && document.body.textContent.includes('Подписчица') && document.querySelector('.archetype-builds'), { timeout: READY_MS });
      await page.waitForFunction(() => !document.querySelector('.paid-lock'), { timeout: READY_MS });
      await context.close();
    }));
  } finally {
    if (browser) await browser.close();
    if (gateway) await closeLocal(gateway);
    if (next) await next.close();
    await closeLocal(express.server);
  }
});
