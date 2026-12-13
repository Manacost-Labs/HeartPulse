import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { RateLimitExceededEventHandler } from 'express-rate-limit';
import { readerOrigin } from './modules/accountCredentials/public.js';

export type AuthVerificationResult<User> =
  | { ok: true; user: User; sessionToken: string }
  | { ok: false; status: number; error: string };

type AuthenticatedPayloadDependencies<User> = {
  serializeUser: (user: User) => unknown;
  isAdmin: (user: User) => boolean;
  isContestAdmin: (user: User) => boolean;
};

type ReaderAttempt = { origin: string; state: string; nonce: string; codeChallenge: string };

function validParameter(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value);
}

export type AuthVerificationRouterDependencies<User> = AuthenticatedPayloadDependencies<User> & {
  normalizeEmail: (value: unknown) => string;
  isRealEmail: (email: string) => boolean;
  verificationLimiter: RequestHandler;
  readerOrigins?: ReadonlySet<string>;
  beginReaderEmail?: (attempt: ReaderAttempt, sessionToken: string) => string;
  verify: (email: string, code: string) => AuthVerificationResult<User>;
  setAuthCookie: (request: Request, response: Response, token: string) => void;
  setPrivateNoStore: (response: Response) => void;
};

export function authenticatedUserPayload<User>(
  user: User,
  dependencies: AuthenticatedPayloadDependencies<User>,
) {
  return {
    success: true,
    user: dependencies.serializeUser(user),
    adminAllowed: dependencies.isAdmin(user),
    contestAdminAllowed: dependencies.isContestAdmin(user),
  };
}

type ReaderResult = 'ok' | 'invalid' | 'blocked' | 'limited' | 'unavailable';

/** Only the trusted site's full-page form may establish a session. The intent is a tab correlation, never a credential. */
function createReaderFormGuard(allowedOrigins?: ReadonlySet<string>): RequestHandler {
  return (request, response, next) => {
    response.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' });
    const origin = readerOrigin(request);
    const mode = request.get('Sec-Fetch-Mode');
    const destination = request.get('Sec-Fetch-Dest');
    if (!origin || !allowedOrigins?.has(origin) || request.originalUrl !== '/api/auth/reader/verify' || request.headers.authorization
      || (mode && mode !== 'navigate') || (destination && destination !== 'document')) {
      response.sendStatus(403);
      return;
    }
    const body = request.body;
    const direct = body && ['state', 'nonce', 'codeChallenge', 'consent'].some(key => Object.hasOwn(body, key));
    if (!request.is('application/x-www-form-urlencoded') || !body || Object.keys(body).length !== (direct ? 7 : 3)
      || typeof body.email !== 'string' || typeof body.code !== 'string'
      || typeof body.intent !== 'string' || !/^[a-f0-9]{64}$/.test(body.intent)
      || (direct && (body.consent !== 'reader-30d' || !validParameter(body.state)
        || !validParameter(body.nonce) || !validParameter(body.codeChallenge)))) {
      if (direct) response.redirect(303, origin + '/account/?login=failed');
      else response.sendStatus(400);
      return;
    }
    if (direct) response.locals.readerAttempt = { origin, state: body.state, nonce: body.nonce, codeChallenge: body.codeChallenge };
    response.locals.readerResult = (result: ReaderResult) => response.status(303)
      .set('Location', origin + '/account/#reader-email=' + result + '.' + body.intent).end();
    next();
  };
}

export const verificationLimitReached: RateLimitExceededEventHandler = (_request, response, _next, options) => {
  if (response.locals.readerResult) response.locals.readerResult('limited');
  else response.status(options.statusCode).send(options.message);
};

function readerVerification<User>(dependencies: AuthVerificationRouterDependencies<User>): RequestHandler {
  return (request, response) => {
    const finish: (result: ReaderResult) => void = response.locals.readerResult;
    const attempt: ReaderAttempt | undefined = response.locals.readerAttempt;
    if (attempt && !dependencies.beginReaderEmail) return finish('unavailable');
    const email = dependencies.normalizeEmail(request.body.email);
    if (email.length > 254 || !dependencies.isRealEmail(email) || !/^\d{6}$/.test(request.body.code)) {
      return finish('invalid');
    }
    try {
      const result = dependencies.verify(email, request.body.code);
      if (result.ok === false) return finish(result.status === 403 ? 'blocked' : 'invalid');
      const location = attempt && dependencies.beginReaderEmail?.(attempt, result.sessionToken);
      dependencies.setAuthCookie(request, response, result.sessionToken);
      if (location) response.status(303).set('Location', location).end();
      else finish('ok');
    } catch {
      finish('unavailable');
    }
  };
}

export function createAuthVerificationRouter<User>(
  dependencies: AuthVerificationRouterDependencies<User>,
): Router {
  const router = Router();

  router.post('/auth/verify', (request, response) => {
    dependencies.setPrivateNoStore(response);
    if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) {
      return response.status(400).json({ error: 'Тело запроса должно быть объектом' });
    }

    const body = request.body as Record<string, unknown>;
    const email = dependencies.normalizeEmail(body.email);
    if (email.length > 254 || !dependencies.isRealEmail(email)) {
      return response.status(400).json({ error: 'Укажите корректную почту' });
    }
    if (typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) {
      return response.status(400).json({ error: 'Укажите шестизначный код' });
    }

    try {
      const result = dependencies.verify(email, body.code);
      if (result.ok === false) return response.status(result.status).json({ error: result.error });
      dependencies.setAuthCookie(request, response, result.sessionToken);
      return response.json(authenticatedUserPayload(result.user, dependencies));
    } catch {
      return response.status(500).json({ error: 'Не удалось подтвердить вход' });
    }
  });

  const readerFormGuard = createReaderFormGuard(dependencies.readerOrigins);
  router.post('/auth/reader/verify', readerFormGuard, dependencies.verificationLimiter, readerVerification(dependencies));
  return router;
}
