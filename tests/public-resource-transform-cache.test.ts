import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { createPublicResourceRouter } from '../server/publicResourceRoutes.js';
import { createConcurrencyLimit, createPublicResourceTransformStore } from '../server/publicResourceTransformCache.js';

const DAY_MS = 86_400_000;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const tick = () => new Promise(resolve => setImmediate(resolve));

// The limit holds at most `limit` tasks at once, in arrival order, and a caller arriving as a slot frees cannot jump in.
{
  const limit = createConcurrencyLimit(2);
  let active = 0;
  let peak = 0;
  const started: number[] = [];
  const releases: Array<() => void> = [];
  const tasks = [0, 1, 2, 3, 4].map(index => limit(async () => {
    started.push(index);
    active += 1;
    peak = Math.max(peak, active);
    await new Promise<void>(resolve => releases.push(resolve));
    active -= 1;
    return index;
  }));
  await tick();
  assert.deepEqual(started, [0, 1]);
  releases.shift()?.();
  const late = limit(async () => { started.push(9); return 9; });
  await tick();
  assert.deepEqual(started, [0, 1, 2], 'the freed slot goes to the first waiting task');
  while (releases.length) { releases.shift()?.(); await tick(); }
  assert.deepEqual(await Promise.all(tasks), [0, 1, 2, 3, 4]);
  assert.equal(await late, 9);
  assert.equal(peak, 2);
}

// A kept copy is read back until it expires; pruning removes the expired ones, stale temporary files and the oldest
// copies over the size limit.
{
  const directory = mkdtempSync(join(tmpdir(), 'public-resource-cache-'));
  try {
    let now = Date.now();
    const store = createPublicResourceTransformStore({ directory, maxAgeMs: 7 * DAY_MS, maxBytes: 10, now: () => now });
    const key = store.key('https://api.example/uploads/cards/A.png', 'webp:w480:q82');
    assert.notEqual(key, store.key('https://api.example/uploads/cards/A.png', 'webp:w240:q82'), 'each size is its own copy');
    assert.equal(await store.read(key), null);
    await store.write(key, Buffer.from('abcd'));
    assert.deepEqual(await store.read(key), Buffer.from('abcd'));
    now += 8 * DAY_MS;
    assert.equal(await store.read(key), null, 'an expired copy is cut again');

    now = Date.now();
    const keys = ['a', 'b', 'c'].map(name => store.key(name, 'v'));
    for (const [index, name] of keys.entries()) {
      await store.write(name, Buffer.from('xxxx'));
      const path = join(directory, name.slice(0, 2), `${name}.webp`);
      utimesSync(path, new Date(now - (3 - index) * 1000), new Date(now - (3 - index) * 1000));
    }
    const expiredFolder = join(directory, key.slice(0, 2));
    const expired = join(expiredFolder, `${key}.webp`);
    utimesSync(expired, new Date(now - 8 * DAY_MS), new Date(now - 8 * DAY_MS));
    mkdirSync(join(directory, 'ff'), { recursive: true });
    const temporary = join(directory, 'ff', 'x.webp.1.tmp');
    writeFileSync(temporary, 'half');
    utimesSync(temporary, new Date(now - 2 * DAY_MS), new Date(now - 2 * DAY_MS));
    const result = await store.prune();
    assert.deepEqual(result, { removed: 3, kept: 2, bytes: 8 });
    const left = readdirSync(directory).flatMap(folder => readdirSync(join(directory, folder)));
    assert.deepEqual(left.sort(), [`${keys[1]}.webp`, `${keys[2]}.webp`].sort(), 'the oldest copy went first');
    assert.ok(statSync(join(directory, keys[2].slice(0, 2), `${keys[2]}.webp`)).isFile());
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

// Through the route: identical requests share one download and one resize, the copy is kept on disk, and the
// next request (from another edge) is answered from it without asking the source.
{
  const directory = mkdtempSync(join(tmpdir(), 'public-resource-route-cache-'));
  const calls: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const app = express();
  app.use('/api', createPublicResourceRouter({
    transformStore: createPublicResourceTransformStore({ directory }),
    fetchResource: async url => {
      calls.push(url);
      await gate;
      return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
    },
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/api/public-resource/db/uploads/cards/A.png?v=1&width=480&quality=82&format=webp`;
  try {
    const first = [fetch(url), fetch(url), fetch(url)];
    while (calls.length === 0) await tick();
    release();
    const answers = await Promise.all(first);
    assert.equal(calls.length, 1, 'three edges asking at once cost one download');
    for (const answer of answers) {
      assert.equal(answer.status, 200);
      assert.equal(answer.headers.get('content-type'), 'image/webp');
      assert.equal(answer.headers.get('x-public-resource-cache'), 'MISS');
      assert.ok((await answer.arrayBuffer()).byteLength > 0);
    }
    const kept = await fetch(url);
    assert.equal(kept.status, 200);
    assert.equal(kept.headers.get('x-public-resource-cache'), 'HIT');
    assert.equal(kept.headers.get('cache-control'), 'public, max-age=86400, stale-while-revalidate=604800');
    assert.equal(kept.headers.get('content-type'), 'image/webp');
    assert.equal(calls.length, 1, 'a kept copy does not reach the source');
    assert.equal(calls[0], 'https://api.kolodahearthstone.com/uploads/cards/A.png?v=1');
    const other = await fetch(url.replace('width=480', 'width=240'));
    assert.equal(other.headers.get('x-public-resource-cache'), 'MISS');
    assert.equal(calls.length, 2, 'another size is its own copy');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(directory, { recursive: true, force: true });
  }
}

console.log('public resource transform cache tests passed');
