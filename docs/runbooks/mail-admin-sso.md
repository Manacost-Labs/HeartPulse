# Web mail administrator SSO runbook

`https://inbox.hs-manacost.ru` uses the same hand-off as Cover
(`docs/runbooks/cover-admin-sso.md`, `docs/specs/cover-admin-sso.md`) with its
own secrets, audience, cookie and proxy header, so a Cover ticket or session is
never accepted by the mail host and the other way round.

Web mail (Cover values in parentheses):

- Routes: `/api/auth/mail/{start,callback,authorize}`
  (`/api/auth/cover/...`).
- Audience and host: `inbox.hs-manacost.ru` (`cover.hs-manacost.ru`).
- Env: `MAIL_SSO_SIGNING_SECRET`, `MAIL_SSO_PROXY_KEY`, `MAIL_SSO_ORIGIN`
  (`COVER_SSO_*`).
- Cookie: `mail_admin_session`, host-only, Secure, HttpOnly, SameSite=Lax,
  8 hours (`cover_admin_session`).
- Proxy header: `X-Mail-Sso-Key` (`X-Cover-Sso-Key`).

## Preconditions

- `MAIL_SSO_SIGNING_SECRET` and `MAIL_SSO_PROXY_KEY` are distinct random values
  of at least 32 characters, different from the Cover ones. Without them (or
  with fewer characters) all three routes answer 503.
- `MAIL_SSO_ORIGIN` defaults to `https://inbox.hs-manacost.ru`; any other host
  is refused (503).
- The Nginx gateway mirrors the Cover one: callback location
  `/_hearthpulse/callback` proxied to `/api/auth/mail/callback` with
  `access_log off`, internal `auth_request` location proxied to
  `/api/auth/mail/authorize` with `X-Mail-Sso-Key`, and a 401 redirect to
  `https://hearthpulse.net/api/auth/mail/start`.

## Verify

1. An anonymous request to the mail host redirects to HearthPulse.
2. A signed-in non-administrator gets 403 from `start` and no
   `mail_admin_session` cookie.
3. An administrator returns to the mail host with the host-only cookie.
4. Removing the `admin` role denies the next mail request (the role is checked
   on every `authorize`).
5. A Cover session cookie sent to the mail host is rejected.

## Rollback

Revert the HearthPulse PR (Cover is unaffected). Mail stays inactive while its
env variables or the Nginx gateway are absent; restore the previous Nginx file,
run `nginx -t`, reload only after it succeeds, and remove the unused variables
only after the previous configuration is active.
