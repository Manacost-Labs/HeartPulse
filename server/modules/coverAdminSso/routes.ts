import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type RequestHandler, type Response } from 'express';

const HANDOFF_TTL_MS = 2 * 60_000;
const SESSION_TTL_MS = 8 * 60 * 60_000;
const MIN_SHARED_SECRET_LENGTH = 32;

type AdminSsoPurpose = 'handoff' | 'session';

/** One protected web application behind the shared HearthPulse administrator hand-off. */
type AdminSsoApp = {
  host: 'cover.hs-manacost.ru' | 'inbox.hs-manacost.ru';
  cookie: string;
  proxyHeader: string;
  unavailableError: string;
  forbiddenStartError: string;
  invalidTicketError: string;
  usedTicketError: string;
  revokedError: string;
  loginRedirect: string;
};

const COVER_APP: AdminSsoApp = {
  host: 'cover.hs-manacost.ru',
  cookie: 'cover_admin_session',
  proxyHeader: 'x-cover-sso-key',
  unavailableError: 'Cover SSO is not configured',
  forbiddenStartError: 'Доступ к Cover разрешён только администраторам HearthPulse',
  invalidTicketError: 'Недействительный или устаревший вход Cover',
  usedTicketError: 'Вход Cover уже использован',
  revokedError: 'Доступ к Cover больше не разрешён',
  loginRedirect: '/?login&returnTo=%2Fapi%2Fauth%2Fcover%2Fstart',
};

const MAIL_APP: AdminSsoApp = {
  host: 'inbox.hs-manacost.ru',
  cookie: 'mail_admin_session',
  proxyHeader: 'x-mail-sso-key',
  unavailableError: 'Mail SSO is not configured',
  forbiddenStartError: 'Доступ к почте разрешён только администраторам HearthPulse',
  invalidTicketError: 'Недействительный или устаревший вход в почту',
  usedTicketError: 'Вход в почту уже использован',
  revokedError: 'Доступ к почте больше не разрешён',
  loginRedirect: '/?login&returnTo=%2Fapi%2Fauth%2Fmail%2Fstart',
};

type AdminSsoPayload = {
  v: 1;
  audience: AdminSsoApp['host'];
  purpose: AdminSsoPurpose;
  userId: string;
  expiresAt: number;
  nonce: string;
};

type AdminSsoUser = { id: string };

type AdminSsoCommon<User extends AdminSsoUser> = {
  authenticate: (request: Request) => User | null;
  resolveUser: (userId: string) => User | null;
  isAdmin: (user: User) => boolean;
  redeemHandoff: (ticketHash: string, expiresAt: number) => boolean;
  signingSecret: string;
  proxyKey: string;
  setPrivateNoStore: (response: Response) => void;
  now?: () => number;
  random?: (size: number) => Buffer;
};

export type CoverAdminSsoDependencies<User extends AdminSsoUser> = AdminSsoCommon<User> & { coverOrigin: string };
export type MailAdminSsoDependencies<User extends AdminSsoUser> = AdminSsoCommon<User> & { mailOrigin: string };

function fixedTimeEquals(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

function encodePayload(payload: AdminSsoPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded, secret)}`;
}

function decodePayload(value: string, secret: string, host: AdminSsoApp['host'], purpose: AdminSsoPurpose, now: number): AdminSsoPayload | null {
  if (!value || value.length > 2_048 || !secret) return null;
  const [encoded, signature, extra] = value.split('.');
  if (!encoded || !signature || extra || !fixedTimeEquals(sign(encoded, secret), signature)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<AdminSsoPayload>;
    if (
      payload.v !== 1
      || payload.audience !== host
      || payload.purpose !== purpose
      || typeof payload.userId !== 'string'
      || !payload.userId
      || payload.userId.length > 240
      || typeof payload.expiresAt !== 'number'
      || !Number.isFinite(payload.expiresAt)
      || payload.expiresAt <= now
      || typeof payload.nonce !== 'string'
      || payload.nonce.length < 16
    ) return null;
    return payload as AdminSsoPayload;
  } catch {
    return null;
  }
}

function cookieValue(request: Request, name: string): string {
  for (const part of String(request.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key !== name) continue;
    try {
      return decodeURIComponent(value.join('='));
    } catch {
      return '';
    }
  }
  return '';
}

function normalizeOrigin(value: string, host: AdminSsoApp['host']): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== host || url.pathname !== '/' || url.search || url.hash) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

function proxyAuthorized(request: Request, header: string, proxyKey: string): boolean {
  return Boolean(proxyKey) && fixedTimeEquals(String(request.headers[header] ?? ''), proxyKey);
}

function setSession(response: Response, cookie: string, value: string) {
  response.append('Set-Cookie', [
    `${cookie}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ].join('; '));
}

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

/** Web mail runs a keyed auth_request per request; only that keyed internal GET may bypass the public API limiter. */
export function isKeyedMailAuthorize(request: Request, proxyKey: string): boolean {
  return request.method === 'GET'
    && request.path === '/auth/mail/authorize'
    && proxyKey.length >= MIN_SHARED_SECRET_LENGTH
    && proxyAuthorized(request, MAIL_APP.proxyHeader, proxyKey);
}
