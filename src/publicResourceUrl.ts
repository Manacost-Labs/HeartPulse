export { publicResourceUrl } from '../shared/publicResourceUrl';
import { publicResourceUrl } from '../shared/publicResourceUrl';

const PROXY_PATH = '/api/public-resource/';

/**
 * A proxied picture resized to `width` px and re-encoded as WebP by the resource proxy. Pages pass twice
 * the widest CSS size they draw it at. A proxied URL may be relative or absolute (server-rendered pages
 * get `https://hearthpulse.net/api/public-resource/…`); any other URL is returned as it is.
 */
export function publicResourceImageUrl(
  value: unknown,
  options: { width: number; quality?: number },
): string {
  const source = publicResourceUrl(value);
  let url: URL;
  try {
    url = new URL(source, 'https://relative.invalid');
  } catch {
    return source;
  }
  if (!url.pathname.startsWith(PROXY_PATH)) return source;
  url.searchParams.set('width', String(Math.round(options.width)));
  url.searchParams.set('quality', String(Math.round(options.quality ?? 82)));
  url.searchParams.set('format', 'webp');
  return url.origin === 'https://relative.invalid' ? `${url.pathname}${url.search}` : url.href;
}
