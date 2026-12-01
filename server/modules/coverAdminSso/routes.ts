import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  COVER_APP, KOLODAHS_APP, MAIL_APP, HANDOFF_TTL_MS, MIN_SHARED_SECRET_LENGTH, SESSION_TTL_MS, cookieValue, decodePayload, encodePayload,
  normalizeOrigin, proxyAuthorized, setSession,
  type AdminSsoApp, type AdminSsoCommon, type AdminSsoPayload, type AdminSsoPurpose, type AdminSsoUser,
  type CoverAdminSsoDependencies, type KolodahsAdminSsoDependencies, type MailAdminSsoDependencies,
} from './shared.js';

type AdminSsoHandlers = { start: RequestHandler; callback: RequestHandler; authorize: RequestHandler };

/** Handlers shared by every protected app; they never receive a HearthPulse session token. */
function createHandlers<User extends AdminSsoUser>(
  app: AdminSsoApp,
  origin: string,
  dependencies: AdminSsoCommon<User>,
): AdminSsoHandlers {
  const normalizedOrigin = normalizeOrigin(origin, app.host);
  const now = dependencies.now ?? Date.now;
  const random = dependencies.random ?? randomBytes;

  const unavailable = (response: Response) => {
    dependencies.setPrivateNoStore(response);
    response.status(503).json({ error: app.unavailableError });
  };
  const configured = () => Boolean(
    normalizedOrigin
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
      if (!configured() || !normalizedOrigin) return unavailable(response);
      dependencies.setPrivateNoStore(response);
      const user = dependencies.authenticate(request);
      if (!user) return response.redirect(303, app.loginRedirect);
      if (!dependencies.isAdmin(user)) return response.status(403).json({ error: app.forbiddenStartError });

      const ticket = encodePayload(newPayload(user.id, 'handoff', HANDOFF_TTL_MS), dependencies.signingSecret);
      const callback = new URL('/_hearthpulse/callback', normalizedOrigin);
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
      if (!user || !dependencies.isAdmin(user)) return response.status(403).json({ error: app.revokedError });

      setSession(response, app.cookie, encodePayload(newPayload(user.id, 'session', SESSION_TTL_MS), dependencies.signingSecret));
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
      if (!user || !dependencies.isAdmin(user)) return response.status(403).end();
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
  const handlers = createHandlers(COVER_APP, dependencies.coverOrigin, dependencies);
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
  const handlers = createHandlers(MAIL_APP, dependencies.mailOrigin, dependencies);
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
  const handlers = createHandlers(KOLODAHS_APP, dependencies.kolodahsOrigin, dependencies);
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
