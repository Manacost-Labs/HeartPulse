import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import express from 'express';
import { startNextServer } from '../scripts/lib/next-server.mjs';
import { createWinrateRouter } from '../server/winrateRoutes.ts';
import { buildClassesFixture, closedValues, OPEN_ROWS } from './helpers/classesTeaserFixture.ts';
// The built /heroes/ page (E21 OL2a): hosted here until its own file can be added to tests/test-suites.json.
import './next-heroes-ranking.check.mjs';
// The built tier list and strategies pages (E21 R7): hosted here for the same reason.
import './next-builds-open.check.mjs';
import './next-bg-build-page.check.mjs';

// The built /classes/ page against an Express that serves the real open-slice
// projection: a guest and a robot get the same HTML with the order of the
// classes (place, winrate to 0.1, sample), the date and the source, and no
// closed value (an exact winrate, wins, a breakdown) is in the HTML, the RSC
// payload (`self.__next_f`) or the JSON-LD. Without data the page is a 200.

const CLOSED = closedValues();
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const ROBOT_UA = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

function startLegacy(state) {
  const app = express();
  app.use((request, _response, next) => {
    state.reads.push({ path: request.originalUrl, cookie: request.headers.cookie ?? '' });
    next();
  });
  app.get('/api/auth/me', (_request, response) => response.json({ user: null }));
  app.use('/api', createWinrateRouter({
    // Nobody is a subscriber here: only the open slice may be answered.
    accessGuard: (_request, response) => { response.status(401).json({ error: 'authentication required' }); },
    cache: state.cache,
    redisKey: source => `winrates:${source}`,
    redisGet: async () => null,
    redisSet: async () => undefined,
    fetchSource: async () => {
      if (state.down) throw new Error('origin down');
      return buildClassesFixture();
    },
    loadSnapshot: () => null,
    memoryTtlMs: 0,
    redisTtlSeconds: 60,
    onError: () => undefined,
  }));
  return app;
}

const guestHtml = async (origin, headers = {}) => {
  const response = await fetch(`${origin}/classes/`, { headers });
  assert.equal(response.status, 200);
  return response.text();
};

test('the guest HTML of /classes/ carries the open order of the classes and nothing closed', async () => {
  assert.equal(existsSync('apps/public-web/.next/BUILD_ID'), true, 'run build:next before this test');
  // The build copy of the page is made without Express: it has no slice.
  const state = { reads: [], down: true, cache: new Map() };
  const legacy = startLegacy(state);
  const legacyServer = legacy.listen(0, '127.0.0.1');
  await once(legacyServer, 'listening');
  const next = await startNextServer({ legacyOrigin: `http://127.0.0.1:${legacyServer.address().port}`,
    env: { NODE_OPTIONS: `--require=${resolve('tests/helpers/shiftableClock.cjs')}` } });
  // /classes/ is a five-minute ISR page. Move the server's clock past that window and request until the
  // regenerated copy (stale-while-revalidate: the first answer is the old one) satisfies `ready`.
  const regenerated = async (ready, phase, headers = { 'User-Agent': BROWSER_UA, Cookie: 'session=guest-fixture' }) => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      // Every attempt moves the clock again: a regeneration still running from an earlier request stamps its copy
      // with the shifted time, and that copy must not count as fresh.
      process.kill(next.pid, 'SIGUSR2');
      const html = await guestHtml(next.origin, headers);
      if (ready(html)) return html;
      await delay(250);
    }
    return assert.fail(`the page was not regenerated: ${phase}; reads ${JSON.stringify(state.reads.map(read => read.path))}; ${next.output().slice(-300)}`);
  };
  // The open ranking is the subscriber's board: only rows with data carry a meter label (the skeleton has none).
  const hasSlice = html => html.includes('arena-class-meter-label');
  try {
    const buildCopy = await guestHtml(next.origin);
    assert.equal(hasSlice(buildCopy), false, 'the copy made without Express has no ranking but is a 200 page');
    assert.match(buildCopy, /class="paywalled-classes"/);
    state.down = false;
    const html = await regenerated(hasSlice, 'ranking appears');

    const start = html.indexOf('<ol aria-label="Рейтинг классов"');
    assert.ok(start > 0, 'the ranking is in the server HTML');
    const board = html.slice(start, html.indexOf('</ol>', start));
    const rows = board.split('<li ').slice(1).map(item => ({
      place: Number(item.match(/data-rank="(\d+)"/)?.[1]),
      name: item.match(/<span class="font-hs[^"]*">([^<]+)<\/span>/)?.[1],
      winrate: item.match(/<span class="arena-class-meter-label[^"]*">([^<]+)<\/span>/)?.[1],
      // HSReplay counts drafts, and the board says so.
      sample: item.match(/>([\d\s\u00a0]+)(?:<!-- -->)? (?:<!-- -->)?забегов<\/span>/)?.[1].replace(/[\s\u00a0]/g, ''),
    }));
    assert.deepEqual(rows, OPEN_ROWS.map(row => ({
      place: row.place, name: row.name, winrate: `${row.winrate.toFixed(1).replace('.', ',')}%`, sample: String(row.sample),
    })), 'all eleven classes in order, as the subscriber board writes them');
    assert.match(html, /Данные на <time dateTime="2026-11-15T17:00:03\.639Z">15 ноября 2026, 20:00 МСК<\/time>(?:<!-- -->)? · источник HSReplay<\/p>/, 'date and source, and no explanatory sentence');
    assert.ok(html.indexOf('<h1') < start, 'the ranking stands right after the H1: it is the page content, not a block below it');
    assert.doesNotMatch(html, /arena-paywall/, 'no subscription gate covers the open ranking');
    // The closed part is the lock under the ranking: it carries the class the JSON-LD names, the open rows do not.
    assert.match(html, /<button type="button" class="classes-paid-more paywalled-classes"/, 'the lock carries the closed class');
    assert.doesNotMatch(board, /paywalled-classes/, 'the open ranking is not marked closed');

    // Nothing closed in the HTML, in the RSC payload and in the JSON-LD: each is checked on its own.
    assert.match(html, /self\.__next_f/, 'the page carries an RSC payload');
    const payload = [...html.matchAll(/<script>self\.__next_f\.push\(([\s\S]*?)\)<\/script>/g)].map(match => match[1]).join('\n');
    const jsonLd = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => match[1]);
    assert.ok(payload.length > 0 && jsonLd.length > 0, 'both are present, so the checks below are not vacuous');
    for (const [name, text] of [['HTML', html], ['RSC payload', payload], ['JSON-LD', jsonLd.join('\n')]]) {
      assert.deepEqual(CLOSED.filter(value => text.includes(value)), [], `${name} has no closed value`);
    }
    const graph = JSON.parse(jsonLd.find(text => text.includes('Dataset')))['@graph'];
    const dataset = graph.find(node => node['@type'] === 'Dataset');
    assert.equal(dataset.isAccessibleForFree, false);
    assert.deepEqual(dataset.hasPart, { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.paywalled-classes' });
    assert.equal('license' in dataset, false, 'no license on the dataset');
    assert.equal('creator' in dataset, false, 'the site is no creator of the data');
    assert.equal(dataset.dateModified, '2026-11-15T17:00:03.639Z', 'dated by the data the page prints');

    // The server reads the projection anonymously.
    const reads = state.reads.filter(read => read.path.startsWith('/api/winrates'));
    assert.ok(reads.length > 0 && reads.every(read => read.path === '/api/winrates/public-teaser'), 'only the open projection is read');
    assert.deepEqual([...new Set(state.reads.map(read => read.cookie))], [''], 'cookies are never forwarded');

    // A robot and a guest get the same document. A regeneration started by the loop above may still land, so
    // wait until the page is stable (two copies in a row are equal) before comparing the two viewers.
    let settled = await guestHtml(next.origin);
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await delay(250);
      const again = await guestHtml(next.origin);
      if (again === settled) break;
      settled = again;
    }
    assert.equal(await guestHtml(next.origin, { 'User-Agent': ROBOT_UA }), await guestHtml(next.origin, { 'User-Agent': BROWSER_UA }),
      'the HTML does not depend on the user agent');

    // No data at runtime (Express without a copy, the source down): a failed regeneration keeps the last good
    // ranking — for a guest and for a robot — and never publishes the copy without it (#631).
    state.cache.clear();
    state.down = true;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      process.kill(next.pid, 'SIGUSR2');
      for (const headers of [{ 'User-Agent': BROWSER_UA }, { 'User-Agent': ROBOT_UA }]) {
        const kept = await guestHtml(next.origin, headers);
        assert.ok(hasSlice(kept), 'the last good ranking stays while the source is down');
        assert.doesNotMatch(kept, /О странице/, 'no explanation block is printed');
      }
      await delay(300);
    }
  } finally {
    await next.close();
    legacyServer.closeAllConnections();
    await new Promise(done => legacyServer.close(done));
  }
});
