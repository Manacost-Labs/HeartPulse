import type { Response as ExpressResponse } from 'express';
import {
  battlegroundImageTransformCacheKey,
  optimizedBattlegroundImageOrNull,
  type BattlegroundImageTransform,
} from './battlegroundImageOptimization.js';
import { createConcurrencyLimit, type PublicResourceTransformStore } from './publicResourceTransformCache.js';
import {
  acceptableUpstream, fetchAllowedResource, isUntypedImage, NOT_FOUND_CACHE_HEADER, PUBLIC_CACHE_HEADER,
  readLimitedResourceBody, sniffedImageType, USER_AGENT, type FetchResource,
} from './publicResourceUpstream.js';
import type { PublicResourceSource } from '../shared/publicResourceUrl.js';

/** A resized request's outcome, shared by the requests joined on it. */
type ResizedResource =
  | { status: 404 | 502 }
  | { status: number; body: Buffer; contentType: string; headers: Record<string, string>; optimized: boolean };

const validatorHeaders = (upstream: Response): Record<string, string> => Object.fromEntries(
  (['etag', 'last-modified'] as const).flatMap(name => {
    const value = upstream.headers.get(name);
    return value ? [[name, value]] : [];
  }),
);

async function resizedResource(
  fetchResource: FetchResource, target: URL, source: PublicResourceSource,
  optimize: (body: Buffer) => Promise<{ body: Buffer; contentType: string } | null>,
): Promise<ResizedResource> {
  const { upstream, finalUrl } = await fetchAllowedResource(fetchResource, target, source, { 'User-Agent': USER_AGENT });
  if (upstream.status === 404 || upstream.status === 410) {
    await upstream.body?.cancel();
    return { status: 404 };
  }
  const contentType = String(upstream.headers.get('content-type') ?? '').trim().toLowerCase();
  if (!acceptableUpstream(upstream, finalUrl, source, contentType)) {
    await upstream.body?.cancel();
    return { status: 502 };
  }
  const body = upstream.body ? await readLimitedResourceBody(upstream.body) : Buffer.alloc(0);
  const imageType = isUntypedImage(contentType, source) ? sniffedImageType(body) : contentType.startsWith('image/') ? contentType : null;
  if (isUntypedImage(contentType, source) && !imageType) return { status: 502 };
  const optimized = imageType ? await optimize(body) : null;
  if (optimized) return { status: 200, body: optimized.body, contentType: optimized.contentType, headers: {}, optimized: true };
  // Not an image, or one sharp cannot read: the original, so asking for a smaller copy never costs a picture.
  return { status: imageType ? 200 : upstream.status, body, contentType: imageType ?? contentType, headers: validatorHeaders(upstream), optimized: false };
}

function sendResized(response: ExpressResponse, resized: ResizedResource, cache: 'HIT' | 'MISS'): unknown {
  if (resized.status === 404) {
    response.set('Cache-Control', NOT_FOUND_CACHE_HEADER);
    return response.status(404).json({ error: 'Ресурс не найден' });
  }
  if (!('body' in resized)) return response.status(502).json({ error: 'Источник вернул некорректный ресурс' });
  response.status(resized.status);
  response.set('Cache-Control', PUBLIC_CACHE_HEADER);
  response.set('Content-Type', resized.contentType);
  response.set('Content-Length', String(resized.body.byteLength));
  response.set('Cross-Origin-Resource-Policy', 'same-origin');
  response.set('X-Content-Type-Options', 'nosniff');
  response.set('X-Public-Resource-Cache', cache);
  for (const [name, value] of Object.entries(resized.headers)) response.set(name, value);
  return response.end(resized.body);
}

/**
 * The resized answer of the resource proxy: the copy kept on disk, or one download and one sharp pass shared by
 * the requests that ask for it meanwhile, with at most `concurrency` passes at once. sharp works on libuv's pool
 * of four threads, which file reads also use: a page of 72 cold pictures resized all at once held every other
 * request's files behind them.
 */
export function createResizedResourceSender(options: {
  fetchResource: FetchResource; transformStore: PublicResourceTransformStore; concurrency: number;
}) {
  const { fetchResource, transformStore } = options;
  const limitTransforms = createConcurrencyLimit(options.concurrency);
  return async function sendResizedResource(
    response: ExpressResponse, target: URL, source: PublicResourceSource, transform: BattlegroundImageTransform,
  ): Promise<unknown> {
    const key = transformStore.key(target.toString(), battlegroundImageTransformCacheKey(transform));
    const kept = await transformStore.read(key);
    if (kept) return sendResized(response, { status: 200, body: kept, contentType: 'image/webp', headers: {}, optimized: true }, 'HIT');
    const resized = await transformStore.run(key, async () => {
      const result = await resizedResource(fetchResource, target, source,
        body => limitTransforms(() => optimizedBattlegroundImageOrNull(body, transform)));
      if ('optimized' in result && result.optimized) await transformStore.write(key, result.body);
      return result;
    });
    return sendResized(response, resized, 'MISS');
  };
}
