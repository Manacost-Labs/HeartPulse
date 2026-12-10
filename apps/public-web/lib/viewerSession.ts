import { cookies, headers } from 'next/headers';

const sessionCookieNames = ['__Host-manacost_auth_token', 'manacost_auth_token'] as const;

/** What a server-side read needs of the visitor: their cookies and the address chain nginx forwarded. */
export type Viewer = { cookie: (name: string) => string | undefined; forwardedFor: string | null };

/** The visitor of the current server render (`proxy.ts` builds its own from the request). */
export async function currentViewer(): Promise<Viewer> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return { cookie: name => cookieStore.get(name)?.value, forwardedFor: headerList.get('x-forwarded-for') };
}

/**
 * A server-side read of Express as the visitor (their site session), for a
 * decision about the response — access, a real 404 — never for data rendered
 * into HTML. Null when the visitor sends no session. The session goes only to
 * a loopback HTTP origin; the forwarded address goes with it, so Express
 * rate-limits the visitor rather than Next's own address.
 */
export async function fetchAsViewer(path: string, viewer: Viewer, timeoutMs = 5_000): Promise<Response | null> {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Express path must be origin-relative');
  const sessionCookies = sessionCookieNames.flatMap(name => {
    const value = viewer.cookie(name);
    return value && value.length <= 512 ? [`${name}=${encodeURIComponent(value)}`] : [];
  });
  if (sessionCookies.length === 0) return null;

  const origin = new URL(process.env.LEGACY_WEB_ORIGIN ?? 'http://127.0.0.1:3001');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)
    || origin.protocol !== 'http:' || origin.username || origin.password || origin.pathname !== '/') {
    throw new Error('Viewer session origin must be a loopback HTTP origin');
  }
  const forwardedFor = viewer.forwardedFor?.trim();
  return fetch(new URL(path, origin), {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: 'application/json', Cookie: sessionCookies.join('; '), ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}) },
  });
}
