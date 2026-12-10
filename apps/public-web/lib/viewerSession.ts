import 'server-only';
import { cookies, headers } from 'next/headers';

const sessionCookieNames = ['__Host-manacost_auth_token', 'manacost_auth_token'] as const;

/**
 * A server-side read of Express as the visitor (their site session), for a
 * decision about the response — access, a real 404 — never for data rendered
 * into HTML. Null when the visitor sends no session. The session goes only to
 * a loopback HTTP origin; the visitor's forwarded address goes with it, so
 * Express rate-limits the visitor, not Next's own address.
 */
export async function fetchAsViewer(path: string, timeoutMs = 5_000): Promise<Response | null> {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Express path must be origin-relative');
  const cookieStore = await cookies();
  const sessionCookies = sessionCookieNames.flatMap(name => {
    const value = cookieStore.get(name)?.value;
    return value && value.length <= 512 ? [`${name}=${encodeURIComponent(value)}`] : [];
  });
  if (sessionCookies.length === 0) return null;

  const origin = new URL(process.env.LEGACY_WEB_ORIGIN ?? 'http://127.0.0.1:3001');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)
    || origin.protocol !== 'http:' || origin.username || origin.password || origin.pathname !== '/') {
    throw new Error('Viewer session origin must be a loopback HTTP origin');
  }
  const forwardedFor = (await headers()).get('x-forwarded-for')?.trim();
  return fetch(new URL(path, origin), {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: 'application/json', Cookie: sessionCookies.join('; '), ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}) },
  });
}
