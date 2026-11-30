const ADMIN_SSO_START_PATHS = ['/api/auth/cover/start', '/api/auth/mail/start'];

function ssoReturnTo(): string {
  const returnTo = new URLSearchParams(window.location.search).get('returnTo') ?? '';
  return ADMIN_SSO_START_PATHS.includes(returnTo) ? returnTo : '';
}

/** Resume only the fixed server-side Cover or web-mail hand-off after an interactive login. */
export function continueToCoverAfterLogin(): void {
  const returnTo = ssoReturnTo();
  if (returnTo) window.location.assign(returnTo);
}

export function coverSsoReturnTo(): string {
  return ssoReturnTo();
}
