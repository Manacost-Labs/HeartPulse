import type { PublicResourceSource } from '../shared/publicResourceUrl.js';

/** What the resource proxy accepts from a source: addresses, types, sizes and redirects. */
export type FetchResource = (url: string, init?: RequestInit) => Promise<Response>;

export const USER_AGENT = 'Mozilla/5.0 (compatible; ManacostArena/1.0)';
export const MAX_PUBLIC_RESOURCE_BYTES = 32 * 1024 * 1024;
export const PUBLIC_CACHE_HEADER = 'public, max-age=86400, stale-while-revalidate=604800';
/**
 * A resource the source does not have. Pages walk fallback chains of
 * candidate pictures; a cacheable 404 lets the edge (it honours this header
 * over its own 200-only rule) and the browser skip the dead candidate for an
 * hour instead of asking the source again for every visitor.
 */
export const NOT_FOUND_CACHE_HEADER = 'public, max-age=3600';
const MAX_PUBLIC_RESOURCE_REDIRECTS = 3;

function isAllowedFinalUrl(value: string, source: PublicResourceSource): boolean {
  try {
    const finalUrl = new URL(value);
    return finalUrl.origin === source.origin
      && source.allowedPathPrefixes.some(prefix => finalUrl.pathname.startsWith(prefix));
  } catch {
    return false;
  }
}

function isAllowedPublicContentType(contentType: string): boolean {
  if (/^image\/svg\+xml(?:;|$)/i.test(contentType)) return false;
  return /^(?:image|video|audio)\//i.test(contentType)
    || /^application\/json(?:;|$)/i.test(contentType);
}

export async function readLimitedResourceBody(body: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PUBLIC_RESOURCE_BYTES) {
        await reader.cancel('public resource exceeded the transformation size limit');
        throw new Error('Public resource exceeded the transformation size limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

/** The image type of a file by its first bytes (PNG, JPEG, GIF, WebP); null for anything else. */
export function sniffedImageType(body: Uint8Array): string | null {
  const starts = (offset: number, ...bytes: number[]) => bytes.every((byte, index) => body[offset + index] === byte);
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return null;
}

export const isUntypedImage = (contentType: string, source: PublicResourceSource) =>
  source.untypedImages === true && /^application\/octet-stream(?:;|$)/.test(contentType);

/** The source's answer after the redirects that stay on the source's allowed paths. */
export async function fetchAllowedResource(
  fetchResource: FetchResource, target: URL, source: PublicResourceSource, headers: Record<string, string>,
): Promise<{ upstream: Response; finalUrl: string }> {
  let currentUrl = target;
  for (let redirectCount = 0; redirectCount <= MAX_PUBLIC_RESOURCE_REDIRECTS; redirectCount += 1) {
    const upstream = await fetchResource(currentUrl.toString(), {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
    if (upstream.status < 300 || upstream.status >= 400) return { upstream, finalUrl: upstream.url || currentUrl.toString() };
    const location = upstream.headers.get('location');
    await upstream.body?.cancel();
    if (!location) throw new Error('Public resource redirect is missing a location');
    const nextUrl = new URL(location, currentUrl);
    if (!isAllowedFinalUrl(nextUrl.toString(), source)) {
      throw new Error('Public resource redirect left the source allowlist');
    }
    currentUrl = nextUrl;
  }
  throw new Error('Public resource exceeded the redirect limit');
}

/** Whether the source's answer may be passed on: allowed final address, type and size. */
export function acceptableUpstream(upstream: Response, finalUrl: string, source: PublicResourceSource, contentType: string): boolean {
  const contentLength = Number(upstream.headers.get('content-length'));
  return upstream.ok
    && isAllowedFinalUrl(finalUrl, source)
    && (isAllowedPublicContentType(contentType) || isUntypedImage(contentType, source))
    && !(Number.isFinite(contentLength) && contentLength > MAX_PUBLIC_RESOURCE_BYTES);
}
