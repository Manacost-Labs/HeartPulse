import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { launchBrowser } from '../scripts/lib/browser-launch.mjs';
import { startNextServer } from '../scripts/lib/next-server.mjs';

// The host contract only. Prometeusz tests its renderer with the asset pack separately.
const id = 'MobileDuo1';
const replay = {
  id, kind: 'battlegrounds', createdAt: '2026-01-03T17:20:00Z', cardNames: { BG_TEST: 'Герой' },
  header: { summary: { mode: 'Duos', gameType: 'GT_BATTLEGROUNDS_DUO', heroCardId: 'BG_TEST' } },
  text: 'HPR5\n{}\nT 3 55\nM PASS -\nF 3 89\nf WIN 0 4\n',
};
const player = `<script>
  window.addEventListener('message', e => {
    if (e.origin === location.origin && e.data.type === 'hp-replay-goto') document.title = 'step ' + e.data.step;
  });
  parent.postMessage({ type: 'hearthpulse-replay:layout', panelHeight: 306 }, location.origin);
  parent.postMessage({ type: 'hp-replay-ready', mode: 'battlegrounds', steps: 20,
    turns: [{ turn: 3, kind: 'turn', side: null, firstStep: 2, combatStep: 9, lastStep: 19 }] }, location.origin);
</script>`;

test('a shared replay fits a phone, seeks to the tavern or the combat, and keeps the text after a renderer failure', { timeout: 120_000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'public-replay-'));
  const api = createServer((request, response) => {
    if (request.url === '/api/v1/replays/' + id) {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(replay));
    } else response.writeHead(404).end();
  });
  let next;
  let browser;
  try {
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    mkdirSync(join(root, 'test'));
    writeFileSync(join(root, 'current.json'), '{"build":"test"}');
    writeFileSync(join(root, 'test', 'manifest.json'), '{}');
    writeFileSync(join(root, 'app.html'), player);
    next = await startNextServer({
      legacyOrigin: 'http://127.0.0.1:' + api.address().port,
      env: { REPLAY_PLAYER_DIR: root, REPLAY_ASSETS_DIR: root },
    });
    browser = await launchBrowser({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.origin !== next.origin) return void request.abort();
      if (url.pathname === '/replay-player/app.html') return void request.respond({ contentType: 'text/html', body: player });
      void request.continue();
    });
    await page.evaluateOnNewDocument(() => {
      const context = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (name, ...options) {
        return name === 'webgl2' ? { getExtension: () => null } : context.call(this, name, ...options);
      };
    });
    await page.setViewport({ width: 320, height: 800, isMobile: true });
    await page.goto(next.origin + '/replay/' + id + '/', { waitUntil: 'domcontentloaded' });
    const frame = '.replay-page__player iframe';
    const combat = '.replay-page__jump[aria-label^="Бой"]';
    await page.waitForSelector('.replay-page__jump', { visible: true });
    for (const width of [320, 390, 768, 1366]) {
      await page.setViewport({ width, height: 800, isMobile: true });
      const rect = await page.$eval(frame, element => {
        const { left, right, width, height } = element.getBoundingClientRect();
        return { left, right, width, height, viewport: innerWidth };
      });
      // The board above a two-player panel must still occupy the available width on a phone.
      if (width <= 390) assert.ok(Math.abs(rect.height - rect.width * 9 / 16 - 306) <= 1, JSON.stringify(rect));
      // The site shell clips overflow. Its scrollWidth alone would miss the cut-off controls.
      assert.ok(rect.left >= -1 && rect.right <= rect.viewport + 1 && rect.height >= 320 && rect.width >= 300, JSON.stringify(rect));
    }
    for (const [selector, step] of [[combat, 9], ['.replay-page__jump', 2]]) {
      await page.click(selector);
      await page.waitForFunction((s, value) => document.querySelector(s).contentDocument.title === 'step ' + value, {}, frame, step);
    }
    const top = await page.$eval(frame, element => element.getBoundingClientRect().top);
    assert.ok(top >= 48, `player starts behind the sticky header at ${top}px`);
    await page.evaluate(() => {
      const message = { type: 'hearthpulse-replay:state', state: 'error', error: 'webgl-unavailable' };
      window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: window, data: message }));
    });
    assert.ok(await page.$(frame), 'a message from the wrong window is ignored');
    const child = await (await page.$(frame)).contentFrame();
    await child.evaluate(() => parent.postMessage({ type: 'hearthpulse-replay:state', state: 'error', error: 'webgl-unavailable' }, location.origin));
    await page.waitForSelector(frame, { hidden: true });
    assert.equal(await page.$('.replay-page__jump'), null);
    assert.match(await page.$eval('.replay-page__timeline', element => element.innerText), /передаёт карту напарнику/);
  } finally {
    await browser?.close();
    await next?.close();
    api.closeAllConnections();
    await new Promise(resolve => api.close(resolve));
    rmSync(root, { recursive: true, force: true });
  }
});
