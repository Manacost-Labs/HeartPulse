import type { NextFunction, Request, Response } from 'express';

export function readerOrigin(request: Request) {
  const origin = request.headers.origin;
  return origin === 'https://hs-manacost.ru' || origin === 'https://test.hs-manacost.ru' ? origin : null;
}

export function isReaderCredentialPath(request: Request) {
  return request.originalUrl === '/api/auth/login' || request.originalUrl === '/api/auth/register';
}

/** Only the two code-request paths are readable by the Reader. Never use an existing browser session. */
export function readerCredentialCors(
  request: Request, response: Response, next: NextFunction, allowedOrigins?: ReadonlySet<string>,
): boolean {
  const origin = readerOrigin(request);
  if (!origin || !isReaderCredentialPath(request)) return false;

  response.vary('Origin');
  response.set('Cache-Control', 'private, no-store');
  const preflight = request.method === 'OPTIONS';
  const valid = preflight
    ? request.get('Access-Control-Request-Method') === 'POST'
      && request.get('Access-Control-Request-Headers')?.toLowerCase() === 'content-type'
    : request.method === 'POST' && request.is('application/json');
  if (!allowedOrigins?.has(origin) || !valid || request.headers.cookie || request.headers.authorization || request.headers['x-api-key']) {
    response.sendStatus(403);
    return true;
  }
  response.set('Access-Control-Allow-Origin', origin);
  if (preflight) {
    response.set('Access-Control-Allow-Methods', 'POST');
    response.set('Access-Control-Allow-Headers', 'Content-Type');
    response.sendStatus(204);
  } else next();
  return true;
}
