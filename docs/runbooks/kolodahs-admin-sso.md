# kolodahs.ru administrator SSO runbook

`https://kolodahs.ru` (the deck-image generator) uses the same hand-off as Cover
(`docs/runbooks/cover-admin-sso.md`, `docs/specs/cover-admin-sso.md`) and web
mail (`docs/runbooks/mail-admin-sso.md`) with its own secrets, audience, cookie
and proxy header, so a Cover or mail ticket or session is never accepted by
kolodahs.ru and the other way round.

kolodahs.ru (Cover values in parentheses):

- Routes: `/api/auth/kolodahs/{start,callback,authorize}`
  (`/api/auth/cover/...`).
- Audience and host: `kolodahs.ru` (`cover.hs-manacost.ru`).
- Env: `KOLODAHS_SSO_SIGNING_SECRET`, `KOLODAHS_SSO_PROXY_KEY`,
  `KOLODAHS_SSO_ORIGIN` (`COVER_SSO_*`).
- Cookie: `kolodahs_admin_session`, host-only, Secure, HttpOnly, SameSite=Lax,
  8 hours (`cover_admin_session`).
- Proxy header: `X-Kolodahs-Sso-Key` (`X-Cover-Sso-Key`).

## Preconditions

- `KOLODAHS_SSO_SIGNING_SECRET` and `KOLODAHS_SSO_PROXY_KEY` are distinct random
  values of at least 32 characters, different from the Cover and mail ones.
  Without them (or with fewer characters) all three routes answer 503.
- `KOLODAHS_SSO_ORIGIN` defaults to `https://kolodahs.ru`; any other host
  (including `www.kolodahs.ru`) is refused (503).
- The Nginx gateway mirrors the Cover one: callback location
  `/_hearthpulse/callback` proxied to `/api/auth/kolodahs/callback` with
  `access_log off`, internal `auth_request` location proxied to
  `/api/auth/kolodahs/authorize` with `X-Kolodahs-Sso-Key`, and a 401 redirect
  to `https://hearthpulse.net/api/auth/kolodahs/start`.
- Machine paths of kolodahs.ru stay outside the gateway: the key-protected
  `/api/` used by the deck bot and the hs-manacost.ru arena feed, and the
  rendered images and card files they link to.

## Verify

1. An anonymous request to a kolodahs.ru page redirects to HearthPulse.
2. A signed-in non-administrator gets 403 from `start` and no
   `kolodahs_admin_session` cookie.
3. An administrator returns to kolodahs.ru with the host-only cookie.
4. Removing the `admin` role denies the next kolodahs.ru request (the role is
   checked on every `authorize`).
5. A Cover or mail session cookie sent to kolodahs.ru is rejected.
6. The kolodahs.ru API and image paths still answer without the cookie.

## Rollback

Revert the HearthPulse PR (Cover and mail are unaffected). kolodahs.ru stays
open while its env variables or the Nginx gateway are absent; restore the
previous Nginx file, run `nginx -t`, reload only after it succeeds, and remove
the unused variables only after the previous configuration is active.
