import type { Request, RequestHandler, Response } from 'express';
import {
  MANACOST_APP, MIN_SHARED_SECRET_LENGTH, cookieValue, decodePayload, proxyAuthorized,
  type AdminSsoCommon, type AdminSsoUser,
} from './shared.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export type ManacostSiteApiDependencies<User extends AdminSsoUser> = Pick<
  AdminSsoCommon<User>, 'resolveUser' | 'isAdmin' | 'signingSecret' | 'proxyKey' | 'setPrivateNoStore' | 'now'
>;

export type ManacostSiteApiAuth<User extends AdminSsoUser> = {
  /** The administrator behind a keyed request with a valid zone session, else null. */
  authenticate: (request: Request) => User | null;
  /** Express guard for the mounted admin routers; see `createManacostSiteApiAuth`. */
  guard: RequestHandler;
};

function keyed(request: Request, signingSecret: string, proxyKey: string): boolean {
  return signingSecret.length >= MIN_SHARED_SECRET_LENGTH
    && proxyKey.length >= MIN_SHARED_SECRET_LENGTH
    && proxyAuthorized(request, MANACOST_APP.proxyHeader, proxyKey);
}

/**
 * Lets a manacost.app site call a HearthPulse admin API through its own Nginx
 * (archetype.manacost.app → `/api/manacost/admin/archetype-translations`).
 *
 * The site's Nginx adds the zone gateway key and forwards only the
 * `manacost_admin_session` cookie; the per-site grant was already checked by
 * manacost-gate. This guard trusts no identity header: it verifies the signed
 * zone session itself and asks for the user's current administrator role on
 * every request, so a revoked or blocked admin loses access at once.
 *
 * Without the key the routes answer 404, as if they did not exist. A
 * state-changing request also needs `X-CSRF-Request: 1`: a page on another
 * manacost.app subdomain is same-site for the Lax cookie, but cannot send that
 * header cross-origin without a CORS preflight, which nothing allows.
 */
export function createManacostSiteApiAuth<User extends AdminSsoUser>(
  dependencies: ManacostSiteApiDependencies<User>,
): ManacostSiteApiAuth<User> {
  const now = dependencies.now ?? Date.now;
  const isKeyed = (request: Request) => keyed(request, dependencies.signingSecret, dependencies.proxyKey);

  const sessionUser = (request: Request): { user: User | null; signedIn: boolean } => {
    const session = decodePayload(
      cookieValue(request, MANACOST_APP.cookie), dependencies.signingSecret, MANACOST_APP.host, 'session', now(),
    );
    if (!session) return { user: null, signedIn: false };
    const user = dependencies.resolveUser(session.userId);
    return { user: user && dependencies.isAdmin(user) ? user : null, signedIn: true };
  };

  const authenticate = (request: Request): User | null => (isKeyed(request) ? sessionUser(request).user : null);

  const guard: RequestHandler = (request, response: Response, next) => {
    dependencies.setPrivateNoStore(response);
    if (!isKeyed(request)) return response.status(404).end();
    const { user, signedIn } = sessionUser(request);
    if (!signedIn) return response.status(401).json({ error: 'Требуется вход' });
    if (!user) return response.status(403).json({ error: 'Доступ разрешён только администраторам HearthPulse' });
    if (!SAFE_METHODS.has(request.method.toUpperCase()) && request.headers['x-csrf-request'] !== '1') {
      return response.status(403).json({ error: 'Запрос отклонён: обновите страницу' });
    }
    return next();
  };

  return { authenticate, guard };
}

/**
 * True for a `/api/manacost/*` request (path relative to `/api`) that carries
 * the zone gateway key: it may skip the public API rate budget, and its
 * router's guard still checks the session and the role.
 */
export function isKeyedManacostSiteApi(request: Request, sso: { signingSecret: string; proxyKey: string }): boolean {
  return request.path.startsWith('/manacost/') && keyed(request, sso.signingSecret, sso.proxyKey);
}
