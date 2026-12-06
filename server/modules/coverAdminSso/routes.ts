import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { normalizeManacostHost } from './gateSnapshot.js';
import {
  COVER_APP, KOLODAHS_APP, MAIL_APP, MANACOST_APP, MANACOST_UNKNOWN_SITE_ERROR, HANDOFF_TTL_MS, MIN_SHARED_SECRET_LENGTH, SESSION_TTL_MS,
  cookieValue, decodePayload, encodePayload, manacostSiteOrigin, normalizeOrigin, proxyAuthorized, setSession,
  type AdminSsoApp, type AdminSsoCommon, type AdminSsoPayload, type AdminSsoPurpose, type AdminSsoUser,
  type CoverAdminSsoDependencies, type KolodahsAdminSsoDependencies, type MailAdminSsoDependencies, type ManacostAdminSsoDependencies,
} from './shared.js';

type MemberAccess<User extends AdminSsoUser> = {
  isActiveUser?: (user: User) => boolean;
  isGrantedMember?: (userId: string, host?: string) => boolean;
};

type AdminSsoHandlers = { start: RequestHandler; callback: RequestHandler; authorize: RequestHandler };

/** Where a start request may send its hand-off ticket, and how an anonymous visitor resumes it after login. */
type HandoffTarget = {
  /** False when a fixed origin is misconfigured; every route then answers 503. */
  configured: boolean;
  /** Origin for this start request, or null when it names no allowed site. */
  originFor: (request: Request) => string | null;
  loginRedirectFor: (request: Request) => string;
  unknownSiteError: string;
};

function fixedTarget(app: AdminSsoApp, origin: string): HandoffTarget {
  const normalizedOrigin = normalizeOrigin(origin, app.host);
  return {
    configured: Boolean(normalizedOrigin),
    originFor: () => normalizedOrigin,
    loginRedirectFor: () => app.loginRedirect,
    unknownSiteError: app.unavailableError,
  };
}

/** The site is part of the resumed start path, so login returns to the same manacost.app host. */
const manacostSiteTarget: HandoffTarget = {
  configured: true,
  originFor: request => manacostSiteOrigin(request.query.site),
  loginRedirectFor: request => `${MANACOST_APP.loginRedirect}${encodeURIComponent(`?site=${String(request.query.site)}`)}`,
  unknownSiteError: MANACOST_UNKNOWN_SITE_ERROR,
};

/** Resolves whether a user may access this app: always admins, plus granted active members for manacost.app. */
function resolveAccessRole<User extends AdminSsoUser>(
  user: User | null,
  isAdmin: (user: User) => boolean,
  memberAccess?: MemberAccess<User>,
  hostToCheck?: string,
): 'admin' | 'user' | null {
  if (!user) return null;
  if (isAdmin(user)) return 'admin';
  if (!memberAccess?.isGrantedMember) return null;
  if (memberAccess.isActiveUser && !memberAccess.isActiveUser(user)) return null;
  return memberAccess.isGrantedMember(user.id, hostToCheck) ? 'user' : null;
}

/** Handlers shared by every protected app; they never receive a HearthPulse session token. */
function createHandlers<User extends AdminSsoUser>(
  app: AdminSsoApp,
  target: HandoffTarget,
  dependencies: AdminSsoCommon<User>,
  memberAccess?: MemberAccess<User>,
): AdminSsoHandlers {
  const now = dependencies.now ?? Date.now;
  const random = dependencies.random ?? randomBytes;

  const unavailable = (response: Response) => {
    dependencies.setPrivateNoStore(response);
    response.status(503).json({ error: app.unavailableError });
  };
  const configured = () => Boolean(
    target.configured
    && dependencies.signingSecret.length >= MIN_SHARED_SECRET_LENGTH
    && dependencies.proxyKey.length >= MIN_SHARED_SECRET_LENGTH,
  );
  const newPayload = (userId: string, purpose: AdminSsoPurpose, ttlMs: number): AdminSsoPayload => ({
    v: 1,
    audience: app.host,
    purpose,
    userId,
    expiresAt: now() + ttlMs,
    nonce: random(18).toString('base64url'),
  });

  return {
    start: (request, response) => {
      if (!configured()) return unavailable(response);
      dependencies.setPrivateNoStore(response);
      const origin = target.originFor(request);
      if (!origin) return response.status(400).json({ error: target.unknownSiteError });
      const user = dependencies.authenticate(request);
      if (!user) return response.redirect(303, target.loginRedirectFor(request));
      if (!resolveAccessRole(user, dependencies.isAdmin, memberAccess)) {
        return response.status(403).json({ error: app.forbiddenStartError });
      }

      const ticket = encodePayload(newPayload(user.id, 'handoff', HANDOFF_TTL_MS), dependencies.signingSecret);
      const callback = new URL('/_hearthpulse/callback', origin);
      callback.searchParams.set('ticket', ticket);
      return response.redirect(303, callback.toString());
    },
    callback: (request, response) => {
      if (!configured()) return unavailable(response);
      dependencies.setPrivateNoStore(response);
      if (!proxyAuthorized(request, app.proxyHeader, dependencies.proxyKey)) return response.status(404).end();
      const ticket = String(request.query.ticket ?? '');
      const handoff = decodePayload(ticket, dependencies.signingSecret, app.host, 'handoff', now());
      if (!handoff) return response.status(400).json({ error: app.invalidTicketError });
      const ticketHash = createHash('sha256').update(ticket).digest('hex');
      if (!dependencies.redeemHandoff(ticketHash, handoff.expiresAt)) return response.status(400).json({ error: app.usedTicketError });
      const user = dependencies.resolveUser(handoff.userId);
      if (!user || !resolveAccessRole(user, dependencies.isAdmin, memberAccess)) {
        return response.status(403).json({ error: app.revokedError });
      }

      setSession(response, app, encodePayload(newPayload(user.id, 'session', SESSION_TTL_MS), dependencies.signingSecret));
      response.set('Referrer-Policy', 'no-referrer');
      return response.redirect(303, '/');
    },
    authorize: (request, response) => {
      if (!configured()) return unavailable(response);
      dependencies.setPrivateNoStore(response);
      if (!proxyAuthorized(request, app.proxyHeader, dependencies.proxyKey)) return response.status(404).end();
      const session = decodePayload(cookieValue(request, app.cookie), dependencies.signingSecret, app.host, 'session', now());
      if (!session) return response.status(401).end();
      const user = dependencies.resolveUser(session.userId);
      if (!user) return response.status(403).end();
      const host = normalizeManacostHost(request.headers.host);
      const role = resolveAccessRole(user, dependencies.isAdmin, memberAccess, host);
      if (!role) {
        if (resolveAccessRole(user, dependencies.isAdmin, memberAccess) === 'user') {
          response.set('X-Manacost-Denied', 'service');
        }
        return response.status(403).end();
      }
      if (app.identityHeaders) {
        // Header values must be Latin-1; the gateway forwards the name for the protected site to decode.
        response.set('X-HearthPulse-User-Id', user.id);
        response.set('X-HearthPulse-User-Name', encodeURIComponent(user.name ?? ''));
        response.set('X-HearthPulse-User-Role', role);
      }
      return response.status(204).end();
    },
  };
}

/**
 * Browser hand-off and Nginx auth_request boundary for Cover. The Cover host
 * never receives a HearthPulse session token; every protected request resolves
 * the user again and checks their current administrator role here.
 */
export function createCoverAdminSsoRouter<User extends AdminSsoUser>(
  dependencies: CoverAdminSsoDependencies<User>,
): Router {
  const router = Router();
  const handlers = createHandlers(COVER_APP, fixedTarget(COVER_APP, dependencies.coverOrigin), dependencies);
  router.get('/auth/cover/start', handlers.start);
  router.get('/auth/cover/callback', handlers.callback);
  router.get('/auth/cover/authorize', handlers.authorize);
  return router;
}

/** Same boundary for the administrator web mail on inbox.hs-manacost.ru (own secrets, audience, cookie and proxy header). */
export function createMailAdminSsoRouter<User extends AdminSsoUser>(
  dependencies: MailAdminSsoDependencies<User>,
): Router {
  const router = Router();
  const handlers = createHandlers(MAIL_APP, fixedTarget(MAIL_APP, dependencies.mailOrigin), dependencies);
  router.get('/auth/mail/start', handlers.start);
  router.get('/auth/mail/callback', handlers.callback);
  router.get('/auth/mail/authorize', handlers.authorize);
  return router;
}

/** Mail settings from the environment; the origin may only be the inbox host (checked when routes are built). */
export function mailAdminSsoConfigFromEnv(env: NodeJS.ProcessEnv) {
  return {
    signingSecret: (env.MAIL_SSO_SIGNING_SECRET || '').trim(),
    proxyKey: (env.MAIL_SSO_PROXY_KEY || '').trim(),
    mailOrigin: (env.MAIL_SSO_ORIGIN || 'https://inbox.hs-manacost.ru').trim(),
  };
}

/** Same boundary for the kolodahs.ru deck-image generator (own secrets, audience, cookie and proxy header). */
export function createKolodahsAdminSsoRouter<User extends AdminSsoUser>(
  dependencies: KolodahsAdminSsoDependencies<User>,
): Router {
  const router = Router();
  const handlers = createHandlers(KOLODAHS_APP, fixedTarget(KOLODAHS_APP, dependencies.kolodahsOrigin), dependencies);
  router.get('/auth/kolodahs/start', handlers.start);
  router.get('/auth/kolodahs/callback', handlers.callback);
  router.get('/auth/kolodahs/authorize', handlers.authorize);
  return router;
}

/** Kolodahs settings from the environment; the origin may only be kolodahs.ru (checked when routes are built). */
export function kolodahsAdminSsoConfigFromEnv(env: NodeJS.ProcessEnv) {
  return {
    signingSecret: (env.KOLODAHS_SSO_SIGNING_SECRET || '').trim(),
    proxyKey: (env.KOLODAHS_SSO_PROXY_KEY || '').trim(),
    kolodahsOrigin: (env.KOLODAHS_SSO_ORIGIN || 'https://kolodahs.ru').trim(),
  };
}

/**
 * One boundary for every site of the manacost.app zone (own secrets, audience,
 * zone-wide cookie and proxy header). Authorize forwards the administrator's
 * identity so a protected application can map HearthPulse users to its own.
 */
export function createManacostAdminSsoRouter<User extends AdminSsoUser>(
  dependencies: ManacostAdminSsoDependencies<User>,
): Router {
  const router = Router();
  const handlers = createHandlers(MANACOST_APP, manacostSiteTarget, dependencies, {
    isActiveUser: dependencies.isActiveUser,
    isGrantedMember: dependencies.isGrantedMember,
  });
  router.get('/auth/manacost/start', handlers.start);
  router.get('/auth/manacost/callback', handlers.callback);
  router.get('/auth/manacost/authorize', handlers.authorize);
  return router;
}

/** manacost.app settings from the environment; allowed sites are fixed by the zone pattern, not configured. */
export function manacostAdminSsoConfigFromEnv(env: NodeJS.ProcessEnv) {
  return {
    signingSecret: (env.MANACOST_SSO_SIGNING_SECRET || '').trim(),
    proxyKey: (env.MANACOST_SSO_PROXY_KEY || '').trim(),
  };
}

const KEYED_AUTHORIZE = { mail: MAIL_APP, kolodahs: KOLODAHS_APP, manacost: MANACOST_APP } as const;

/**
 * True only for a gateway's correctly keyed internal authorize GET, which may
 * skip the public API rate budget (the router still checks the key itself).
 */
export function isKeyedAdminSsoAuthorize(request: Request, proxyKeys: Record<keyof typeof KEYED_AUTHORIZE, string>): boolean {
  if (request.method !== 'GET') return false;
  return (Object.keys(KEYED_AUTHORIZE) as Array<keyof typeof KEYED_AUTHORIZE>).some(name => (
    request.path === `/auth/${name}/authorize`
    && proxyKeys[name].length >= MIN_SHARED_SECRET_LENGTH
    && proxyAuthorized(request, KEYED_AUTHORIZE[name].proxyHeader, proxyKeys[name])
  ));
}
