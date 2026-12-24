import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import express from 'express';
import { createPublicResourceRouter, sniffedImageType } from '../server/publicResourceRoutes.js';

const compressedPayload = JSON.stringify({
  cards: Array.from({ length: 500 }, (_, index) => ({
    id: `TEST_${index}`,
    name: `Проверка полного декодированного ответа ${index}`,
  })),
});
const compressedUpstream = express();
compressedUpstream.get('/gzip.json', (_request, response) => {
  const body = gzipSync(compressedPayload);
  response.status(200);
  response.set('Content-Type', 'application/json');
  response.set('Content-Encoding', 'gzip');
  response.set('Content-Length', String(body.byteLength));
  response.end(body);
});
const compressedServer = compressedUpstream.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  compressedServer.once('listening', resolve);
  compressedServer.once('error', reject);
});
const compressedAddress = compressedServer.address();
assert.ok(compressedAddress && typeof compressedAddress === 'object');
const compressedOrigin = `http://127.0.0.1:${compressedAddress.port}`;

let forbiddenRedirectHits = 0;
const forbiddenTarget = express();
forbiddenTarget.get('/private.png', (_request, response) => {
  forbiddenRedirectHits += 1;
  response.type('png').send(new Uint8Array([7]));
});
const forbiddenServer = forbiddenTarget.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  forbiddenServer.once('listening', resolve);
  forbiddenServer.once('error', reject);
});
const forbiddenAddress = forbiddenServer.address();
assert.ok(forbiddenAddress && typeof forbiddenAddress === 'object');
const forbiddenOrigin = `http://127.0.0.1:${forbiddenAddress.port}`;

const redirectSource = express();
redirectSource.get('/redirect.png', (_request, response) => {
  response.redirect(302, `${forbiddenOrigin}/private.png`);
});
const redirectServer = redirectSource.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  redirectServer.once('listening', resolve);
  redirectServer.once('error', reject);
});
const redirectAddress = redirectServer.address();
assert.ok(redirectAddress && typeof redirectAddress === 'object');
const redirectOrigin = `http://127.0.0.1:${redirectAddress.port}`;

const upstreamCalls: Array<{ url: string; headers: HeadersInit | undefined; redirect: RequestRedirect | undefined }> = [];
const app = express();
app.use('/api', createPublicResourceRouter({
  fetchResource: async (url, init) => {
    upstreamCalls.push({ url, headers: init?.headers, redirect: init?.redirect });
    const pathname = new URL(url).pathname;
    if (pathname.endsWith('/redirect-live.png')) {
      const response = await fetch(`${redirectOrigin}/redirect.png`, init);
      Object.defineProperty(response, 'url', { value: url });
      return response;
    }
    if (pathname === '/wiki/Special:Redirect/file/Pet_EndScreen.png') {
      return new Response(null, { status: 301, headers: {
        location: 'https://hearthstone.wiki.gg/images/Pet_EndScreen.png?rev=1',
      } });
    }
    if (pathname.endsWith('/gzip.json')) {
      const response = await fetch(`${compressedOrigin}/gzip.json`, init);
      Object.defineProperty(response, 'url', { value: url });
      return response;
    }
    if (pathname.endsWith('/redirect-off-origin.png')) {
      const response = new Response(new Uint8Array([9]), {
        status: 200,
        headers: { 'content-type': 'image/png', 'content-length': '1' },
      });
      Object.defineProperty(response, 'url', { value: 'https://evil.example/stolen.png' });
      return response;
    }
    if (pathname.endsWith('/missing.jpg')) {
      return new Response('<html>Not Found</html>', { status: 404, headers: { 'content-type': 'text/html' } });
    }
    if (pathname.endsWith('/too-large.png')) {
      return new Response(new Uint8Array([9]), {
        status: 200,
        headers: { 'content-type': 'image/png', 'content-length': String(33 * 1024 * 1024) },
      });
    }
    if (pathname.endsWith('/wrong-type.svg')) {
      return new Response('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', {
        status: 200,
        headers: { 'content-type': 'image/svg+xml' },
      });
    }
    if (pathname.endsWith('/cards.json')) {
      return new Response('{"cards":[]}', {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"json-v1"' },
      });
    }
    if (pathname.endsWith('/undecodable.png')) {
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/png' } });
    }
    if (pathname.endsWith('/transform.png')) {
      return new Response(Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    }
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 206,
      headers: {
        'content-type': 'image/webp',
        'content-length': '3',
        'content-range': 'bytes 0-2/3',
        'accept-ranges': 'bytes',
        etag: '"image-v1"',
      },
    });
  },
}));

const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});
const address = server.address();
assert.ok(address && typeof address === 'object');
const baseUrl = `http://127.0.0.1:${address.port}/api/public-resource`;

try {
  const image = await fetch(`${baseUrl}/db/uploads/cards/TEST.webp`, {
    headers: { Range: 'bytes=0-2', Cookie: 'private=1', Authorization: 'Bearer secret' },
  });
  assert.equal(image.status, 206);
  assert.equal(image.headers.get('content-type'), 'image/webp');
  assert.equal(image.headers.get('content-range'), 'bytes 0-2/3');
  assert.equal(image.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
  assert.match(image.headers.get('cache-control') ?? '', /stale-while-revalidate/);
  assert.deepEqual([...new Uint8Array(await image.arrayBuffer())], [1, 2, 3]);
  assert.equal(upstreamCalls[0]?.url, 'https://api.kolodahearthstone.com/uploads/cards/TEST.webp');
  assert.deepEqual(upstreamCalls[0]?.headers, {
    'User-Agent': 'Mozilla/5.0 (compatible; ManacostArena/1.0)',
    Range: 'bytes=0-2',
  }, 'credentials and unrelated browser headers must never be forwarded');
  assert.equal(upstreamCalls[0]?.redirect, 'manual');

  const json = await fetch(`${baseUrl}/hsjson-api/v1/latest/ruRU/cards.json`);
  assert.equal(json.status, 200);
  assert.match(json.headers.get('content-type') ?? '', /^application\/json/);
  assert.deepEqual(await json.json(), { cards: [] });
  assert.equal(upstreamCalls[1]?.url, 'https://api.hearthstonejson.com/v1/latest/ruRU/cards.json');

  const transformed = await fetch(`${baseUrl}/db/uploads/transform.png?width=384&quality=82&format=webp`);
  assert.equal(transformed.status, 200);
  assert.equal(transformed.headers.get('content-type'), 'image/webp');
  assert.ok((await transformed.arrayBuffer()).byteLength > 0);
  assert.equal(
    upstreamCalls[2]?.url,
    'https://api.kolodahearthstone.com/uploads/transform.png',
    'image transformation parameters must not be forwarded to the upstream source',
  );
  // A picture the optimizer cannot read (or one over its pixel limit) is sent as it is, not refused.
  const untransformable = await fetch(`${baseUrl}/db/uploads/undecodable.png?width=384`);
  assert.equal(untransformable.status, 200);
  assert.equal(untransformable.headers.get('content-type'), 'image/png');
  assert.deepEqual([...new Uint8Array(await untransformable.arrayBuffer())], [1, 2, 3]);

  const missingSource = await fetch(`${baseUrl}/evil/uploads/cards/TEST.webp`);
  assert.equal(missingSource.status, 400);

  const rejectedPath = await fetch(`${baseUrl}/db/api/v1/private.json`);
  assert.equal(rejectedPath.status, 400);

  const rejectedType = await fetch(`${baseUrl}/wiki/images/wrong-type.svg`);
  assert.equal(rejectedType.status, 502);

  const rejectedRedirect = await fetch(`${baseUrl}/db/uploads/redirect-off-origin.png`);
  assert.equal(rejectedRedirect.status, 502);

  const rejectedLiveRedirect = await fetch(`${baseUrl}/db/uploads/redirect-live.png`);
  assert.equal(rejectedLiveRedirect.status, 502);
  assert.equal(forbiddenRedirectHits, 0, 'an off-allowlist redirect target must never be contacted');

  const decompressed = await fetch(`${baseUrl}/hsjson-api/v1/gzip.json`);
  assert.equal(decompressed.status, 200);
  assert.equal(await decompressed.text(), compressedPayload);
  assert.notEqual(
    decompressed.headers.get('content-length'),
    String(gzipSync(compressedPayload).byteLength),
    'a compressed upstream length must not be reused for the decoded body',
  );
  assert.match(decompressed.headers.get('cache-control') ?? '', /stale-while-revalidate/);

  const deckviewPreview = await fetch(
    `${baseUrl}/deckview/static/generated/render-cache/aa/deck.preview-v1.webp`,
  );
  assert.equal(deckviewPreview.status, 206);
  assert.equal(
    upstreamCalls.at(-1)?.url,
    'https://api.decks.hs-manacost.ru/static/generated/render-cache/aa/deck.preview-v1.webp',
  );

  const battlegroundCard = await fetch(
    `${baseUrl}/bg/api/card-art?id=BG32_MagicItem_205&locale=ruRU&size=512x`,
  );
  assert.equal(battlegroundCard.status, 206);
  assert.equal(
    upstreamCalls.at(-1)?.url,
    'https://bg.kolodahearthstone.ru/api/card-art?id=BG32_MagicItem_205&locale=ruRU&size=512x',
    'the proxy must preserve the localized card-art query while retaining the fixed origin',
  );

  const rejectedLargeResource = await fetch(`${baseUrl}/db/uploads/too-large.png`);
  assert.equal(rejectedLargeResource.status, 502);

  // A picture the source does not have is a 404 the edge and the browser may
  // keep for an hour, so fallback chains move on at once instead of asking the
  // source again for every visitor (it was an uncached 502).
  for (const path of ['/db/uploads/art/missing.jpg', '/db/uploads/art/missing.jpg?width=96']) {
    const missing = await fetch(`${baseUrl}${path}`);
    assert.equal(missing.status, 404, path);
    assert.equal(missing.headers.get('cache-control'), 'public, max-age=3600', path);
    assert.deepEqual(await missing.json(), { error: 'Ресурс не найден' }, path);
  }

  const wikiRedirect = await fetch(`${baseUrl}/wiki/wiki/Special:Redirect/file/Pet_EndScreen.png`);
  assert.equal(wikiRedirect.status, 206);
  assert.deepEqual(upstreamCalls.slice(-2).map(call => call.url), [
    'https://hearthstone.wiki.gg/wiki/Special:Redirect/file/Pet_EndScreen.png',
    'https://hearthstone.wiki.gg/images/Pet_EndScreen.png?rev=1',
  ]);

  assert.equal(upstreamCalls.length, 15, 'rejected source and path must not reach the network');
} finally {
  await Promise.all([
    new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
    new Promise<void>((resolve, reject) => compressedServer.close(error => error ? reject(error) : resolve())),
    new Promise<void>((resolve, reject) => forbiddenServer.close(error => error ? reject(error) : resolve())),
    new Promise<void>((resolve, reject) => redirectServer.close(error => error ? reject(error) : resolve())),
  ]);
}

// Blizzard's card CDN sends its PNG renders as `application/octet-stream` (a new hero's portrait in the hero library):
// the proxy serves them by the type their bytes have, and nothing that is not an image; other sources stay strict.
{
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  const html = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');
  assert.equal(sniffedImageType(png), 'image/png');
  assert.equal(sniffedImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(sniffedImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50])), 'image/webp');
  assert.equal(sniffedImageType(html), null);
  const octet = (body: Uint8Array) => new Response(Buffer.from(body), { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
  const app = express();
  app.use('/api', createPublicResourceRouter({
    fetchResource: async url => octet(url.includes('/hearthstone/page') ? html : png),
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/api/public-resource`;
  try {
    const portrait = await fetch(`${base}/blizzard/hearthstone/ed170ca9.png`);
    assert.equal(portrait.status, 200);
    assert.equal(portrait.headers.get('content-type'), 'image/png');
    assert.equal(portrait.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(new Uint8Array(await portrait.arrayBuffer()), png);
    assert.equal((await fetch(`${base}/blizzard/hearthstone/page.png`)).status, 502, 'bytes that are no image are refused');
    assert.equal((await fetch(`${base}/wiki/images/Card.png`)).status, 502, 'a source that types its images stays strict');
    assert.equal((await fetch(`${base}/blizzard/other/x.png`)).status, 400, 'only the card renders of the CDN');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

console.log('public resource route tests passed');
