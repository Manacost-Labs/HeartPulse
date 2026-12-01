const ADMIN_SSO_START_PATHS = ['/api/auth/cover/start', '/api/auth/mail/start', '/api/auth/kolodahs/start'];
// The manacost.app hand-off names its site; the server checks the same zone pattern before issuing a ticket.
const MANACOST_START = /^\/api\/auth\/manacost\/start\?site=(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)?manacost\.app$/;

function ssoReturnTo(): string {
  const returnTo = new URLSearchParams(window.location.search).get('returnTo') ?? '';
  return ADMIN_SSO_START_PATHS.includes(returnTo) || MANACOST_START.test(returnTo) ? returnTo : '';
}

/** Resume only a fixed server-side administrator hand-off (Cover, web mail, kolodahs.ru, a manacost.app site) after login. */
export function continueToCoverAfterLogin(): void {
  const returnTo = ssoReturnTo();
  if (returnTo) window.location.assign(returnTo);
}

export function coverSsoReturnTo(): string {
  return ssoReturnTo();
}
