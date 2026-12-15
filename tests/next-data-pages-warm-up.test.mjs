import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import test from 'node:test';
import express from 'express';
import { DATA_PAGES } from '../scripts/lib/post-deploy-data-pages.mjs';
import { startNextServer } from '../scripts/lib/next-server.mjs';
import { openAnswer as matchupsOpenAnswer } from './helpers/standardMatchupsOpenFixture.ts';

// The deploy warm-up (`scripts/warm-prerendered-pages.mjs`) against the real built pages and the real
// revalidate route. The ISR data pages are prerendered without Express, so their build copy has no data;
// right after a deploy the warm-up must have them regenerated with data, and must never fail the deploy.

const MATCHUPS = '/standard/matchups/';
const MATCHUPS_DATA = 'ui-matchup-matrix__grid';
const MATCHUPS_COPY = 'Сводка появится после загрузки';

function startLegacy(state) {
  const app = express();
  app.get('/api/auth/me', (_request, response) => response.json({ user: null }));
  app.get('/api/standard/matchups/public', (request, response) => (state.down
    ? response.status(503).set('Retry-After', '60').json({ error: 'no snapshot' })
    : response.json(matchupsOpenAnswer({ noise: true, format: request.query.format === 'wild' ? 'wild' : 'standard' }))));
  // The other sources the revalidate route probes before it marks a page stale: they answer while `state.down` is false.
  app.get(['/api/articles', '/api/winrates/public-teaser', '/api/standard-meta/public'], (_request, response) => (state.down
    ? response.status(503).json({ error: 'no snapshot' }) : response.json([{ id: 'probe' }])));
  return app;
}

async function warmStand({ articlesReadyAfterMs = 0, expressRecoversAfterFirstRevalidation = false }) {
  assert.equal(existsSync('apps/public-web/.next/BUILD_ID'), true, 'run build:next before this test');
  const state = { down: expressRecoversAfterFirstRevalidation };
  const legacyServer = startLegacy(state).listen(0, '127.0.0.1');
  await once(legacyServer, 'listening');
  const legacyOrigin = `http://127.0.0.1:${legacyServer.address().port}`;
  const next = await startNextServer({ legacyOrigin });
  const revalidations = [];
  const opened = Date.now();
  // One public address for the warm-up: Express under /api, Next for everything else.
  const gateway = createServer(async (incoming, response) => {
    // The warm-up asks this to know that Express is up at all; the data sources behind the pages follow `state.down`.
    if (incoming.url === '/api/articles') {
      response.writeHead(Date.now() - opened >= articlesReadyAfterMs ? 200 : 503, { 'Content-Type': 'application/json' }).end('[]');
      return;
    }
    const target = incoming.url.startsWith('/api/') ? legacyOrigin : next.origin;
    const answer = await fetch(`${target}${incoming.url}`, { method: incoming.method, redirect: 'manual' });
    const body = await answer.text();
    if (incoming.method === 'POST' && incoming.url.startsWith('/health/next/revalidate/')) {
      revalidations.push(JSON.parse(body).revalidated);
      // Express recovers only after the first regeneration has already run on nothing.
      if (expressRecoversAfterFirstRevalidation && revalidations.length === 1) setTimeout(() => { state.down = false; }, 600);
    }
    response.writeHead(answer.status, { 'Content-Type': answer.headers.get('content-type') ?? 'text/html',
      'X-Nextjs-Cache': answer.headers.get('x-nextjs-cache') ?? 'none' }).end(body);
  });
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const address = `http://127.0.0.1:${gateway.address().port}`;
  const warm = async env => {
    const child = spawn(process.execPath, ['scripts/warm-prerendered-pages.mjs'], { env: { PATH: process.env.PATH,
      PRODUCTION_BASE_URL: address, NEXT_LOCAL_ORIGIN: address, EXPRESS_LOCAL_ORIGIN: address, WARM_ONLY: MATCHUPS, WARM_DELAY_MS: '300', ...env } });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const [code] = await once(child, 'exit');
    return { code, output };
  };
  const close = async () => {
    gateway.closeAllConnections();
    await new Promise(done => gateway.close(done));
    await next.close();
    legacyServer.closeAllConnections();
    await new Promise(done => legacyServer.close(done));
  };
  return { next, revalidations, warm, close };
}

const pageHtml = async (origin, path) => (await (await fetch(`${origin}${path}`)).text()).replaceAll('<!-- -->', '');

test('the post-deploy warm-up revalidates again until /standard/matchups/ carries its data', async () => {
  const stand = await warmStand({ expressRecoversAfterFirstRevalidation: true });
  try {
    const response = await fetch(`${stand.next.origin}${MATCHUPS}`);
    const before = (await response.text()).replaceAll('<!-- -->', '');
    assert.equal(response.status, 200);
    assert.ok(['HIT', 'STALE', 'MISS'].includes(response.headers.get('x-nextjs-cache')), `an ISR page: ${response.headers.get('x-nextjs-cache')}`);
    assert.equal(before.includes(MATCHUPS_DATA), false, 'the build copy has no data');
    assert.ok(before.includes(MATCHUPS_COPY), 'the build copy says the data comes later');
    const { code, output } = await stand.warm({ WARM_TOTAL_MS: '30000' });
    assert.equal(code, 0, output);
    assert.ok(stand.revalidations.length >= 2, `a page left without data is revalidated again: ${output}`);
    // The first call finds every source down: nothing is marked stale. Once Express is back, the route regenerates exactly
    // the pages whose source answers (the stand serves no Vicious Gold, Wild or guide source, so those keep their copy).
    assert.deepEqual(stand.revalidations[0], [], 'a page whose source is down is not marked stale');
    assert.deepEqual([...stand.revalidations.at(-1)].sort(),
      ['/articles', '/standard', '/standard/matchups', '/standard/meta', '/standard/meta/wild'].sort(),
      'the real route regenerates exactly the pages whose source answers');
    assert.match(output, /\[warm\] \/standard\/matchups\/: with data/, output);
    // What a visitor gets right after the warm-up, with no clock shifted and no second request needed.
    const after = await pageHtml(stand.next.origin, MATCHUPS);
    assert.ok(after.includes(MATCHUPS_DATA), 'the matrix is in the served HTML');
    assert.equal(after.includes(MATCHUPS_COPY), false, 'the page no longer says the data comes later');
    assert.ok(after.includes('Открытый архетип 1'), 'with the real archetypes');
  } finally {
    await stand.close();
  }
});

test('the post-deploy warm-up waits for a cold Express and warns for every page when it never comes', async () => {
  const late = await warmStand({ articlesReadyAfterMs: 1500 });
  try {
    const { code, output } = await late.warm({ WARM_API_WAIT_MS: '20000', WARM_TOTAL_MS: '30000' });
    assert.equal(code, 0, output);
    assert.match(output, /\[warm\] \/standard\/matchups\/: with data/, 'Express came up after the runner started: it waited');
    assert.doesNotMatch(output, /::warning::/);
  } finally {
    await late.close();
  }
  const absent = await warmStand({ articlesReadyAfterMs: 1e9 });
  try {
    const { code, output } = await absent.warm({ WARM_ONLY: `${MATCHUPS},/standard/meta/`, WARM_API_WAIT_MS: '1200', WARM_TOTAL_MS: '5000' });
    assert.equal(code, 0, 'the deploy is never failed');
    assert.ok(absent.revalidations.every(paths => paths.length === 0), 'nothing is regenerated while Express is down');
    for (const path of [MATCHUPS, '/standard/meta/']) assert.match(output, new RegExp(`\\[warm\\] ${path}: without data`), `${path} is named`);
    // Named in the order of DATA_PAGES.
    assert.match(output, /::warning::pages without data after the deploy warm-up: \/standard\/meta\/, \/standard\/matchups\//, output);
  } finally {
    await absent.close();
  }
});

// The warm-up table lists exactly the ISR pages the real revalidate route regenerates (that literal is asserted against
// the real route by the warm-up test above).
test('DATA_PAGES marked isr are the 8 pages of the revalidate route', () => {
  const expected = ['/articles', '/guides-archive', '/standard', '/standard/matchups', '/standard/meta', '/standard/meta/wild',
    '/standard/vicious-gold', '/wild'];
  assert.deepEqual(DATA_PAGES.filter(page => page.isr).map(page => page.path.replace(/\/$/, '')).sort(), expected);
  for (const moved of ['/tierlist', '/classes', '/legendaries', '/heroes', '/library', '/arena', '/battlegrounds']) {
    assert.equal(DATA_PAGES.some(page => page.path.startsWith(`${moved}/`)), false, `${moved}/ moved to hs-manacost.ru and is not warmed`);
  }
});
