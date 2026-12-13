# Manacost reader v1

## User outcome

A reader starts login on Manacost, authenticates with HearthPulse, and returns
to the original local article with a Manacost-only opaque session. Saved articles
and a profile use the same Manacost visual language, without WordPress accounts.
Cancellation returns safely without creating a session. Save intent may be
replayed idempotently after login; comment submission must never be automatic.

## Email forms on Manacost

The [Reader email contract](reader-email.md) lets Manacost render its own
sign-in, registration and code forms. The browser sends the credentials
directly to HearthPulse. The user may confirm the Reader grant on Manacost along
with the code. A single-use record binds this approval to the verified session
and the exact authorization request. Older forms still require the provider
consent page. Both paths use the same Reader session and code exchange.

## Native social entry on Manacost

The Reader shows the profile ID, name and up to 30 days of access beside the
provider buttons. A click prepares a browser-bound Reader attempt and submits
a top-level URL-encoded POST to `/identity/reader/social` with `method`
(`telegram`, `google`, `discord`, `yandex`), `consent=reader-30d`, `state`,
`nonce` and `codeChallenge`. Only exact enabled Reader origins are accepted.
No user identifier, callback URL or linking target is accepted from the form.

A 303 goes directly to the chosen provider. Its signed browser state and PKCE
checks remain mandatory. A five-minute encrypted, single-use record binds the
provider and state to the Reader request. On cancellation the valid callback
returns to Manacost with `login=failed`. Only successful external authentication
can bind a grant to the newly issued session. The usual one-minute proof
includes every OIDC parameter and the session hash. The existing Reader
callback validates its own attempt and returns to the original page. No
HearthPulse page or automatic account linking is part of this flow.

## Optional Reader entry choice

The Reader BFF may set OIDC `login_hint=manacost:<method>` for `telegram`,
`google`, `discord`, `yandex` or `register`. Only the exact Reader clients can
receive this optional `method` in the browser-bound guest interaction's existing
`GET /identity/interaction/:uid/client` response. A fresh, remembered interaction
can open the enabled sign-in provider once or select email registration. On
failure, cancellation or late responses the ordinary chooser remains available.
A Reader start cannot initiate account linking. Credentials remain with
HearthPulse and its providers. Session validation and explicit consent still apply.

## Security acceptance criteria

- Static, confidential clients; separate staging configuration except the
  explicitly enabled exact production-to-test bridge described in the ADR.
  Only exact HTTPS redirect URLs; no wildcard or dynamic registration.
- Code-only flow, mandatory S256 PKCE, state, nonce and browser-bound login
  attempts; one successful exchange only, including concurrent replay.
- Validate issuer, audience, signature, expiry and nonce with an OIDC client
  library. ID tokens cannot authorize Reader API operations.
- Reader cookie: `__Host-manacost_reader`, Secure, HttpOnly, SameSite=Lax,
  Path=/, no Domain. Opaque random identifiers; hashed storage keys; encrypted
  upstream tokens at rest with deployment-managed keys.
- Only the exact staging or production Reader client may explicitly request
  `offline_access` and receive consent for up to 30 days. Its original grant,
  binding and refresh family deadlines never slide; access tokens remain 300
  seconds. New consumer
  cookies have Max-Age 2,592,000; existing/no-refresh sessions remain short.
- Refresh uses a durable one-shot claim and atomic active-session comparison.
  Concurrent reads/writes share rotation; logout must win. Invalid or ambiguous
  token responses end local login with a cleared cookie and family revocation,
  not a retry of a potentially consumed refresh token. Parent access remains
  checked online and refresh tokens never reach JavaScript or profile DTOs.
- CSRF and Origin checks on mutations. Auth/API responses are private no-store
  at every cache layer. Public article HTML remains anonymous/cacheable.
- Authoritative identity epoch and grant status checked online on personal
  operations, token issuance and renewal. Reset/block/global logout invalidate
  old access; refresh reuse revokes the whole grant. No positive cache in v1.
- Local logout removes the local session even during identity-provider outage;
  upstream revocation uses a durable retry queue.
- Private paths fail closed on dependency outage, bounded by a shared five-second
  request budget; public articles keep working. Never log cookies/tokens/codes.
- Article key is `(site_id, wp_post_id)`. WordPress remains article-policy
  authority; bookmarks cannot expose unpublished/VIP metadata on stale access.
  Signed versioned metadata events do not replace live access checks.

## Delivery slices

1. Provider and BFF persistence foundations, protocol/storage adversarial tests.
2. Existing identity/epoch adapter, OIDC interactions, server-side BFF exchange,
   rate limits, private proxy configuration and logout/revocation integration.
3. WordPress UI mount, authoritative article policy, Reader API and saved list.
4. Staging browser tests: guest/login/cancel/logout/expiry/block/reset/outage,
   mobile and desktop, both cache-cold and cache-warm pages; independent review.
5. Exact reviewed release activation with rollback. Comments remain disabled.

## Current implementation status

The first login/profile vertical slice is implemented behind disabled deployment
flags. Existing login returns to browser-bound consent. The BFF uses openid-client
to verify the signed ID token, state and nonce, then introspection/userinfo on every
private profile read. A transactional local session comparison makes logout win
against an in-flight re-login. Validated cancellation returns to the local page.

The remembered-login extension requests `openid profile offline_access` only
for an exact staging or production Reader client. Consent explicitly discloses
the 30-day maximum and early revocation by the original HearthPulse session.
Ineligible offline
requests receive `invalid_scope`, never an implicit grant or consent loop.
Provider endpoint tests cover fixed expiry, later rotation, replay, consumed-token
revocation and expired grants. The coordinated BFF release needs independent
review, a consistent private backup and separate real-account browser acceptance.

The exact canonical parent browser session acts as the security generation: every
grant binds to its session hash and stable user ID. Block/reset/delete/logout are
checked against canonical users and sessions on token issue, userinfo and introspection.
Ordinary parent logout also closes this reader session; other devices are not matched
by email. Independent long-lived reader sessions will need an explicit
security epoch.

UI: `GET /reader-api/v1/me` returns `{user:{displayName},csrfToken,profileUrl}`;
401 means no active session; 503 means unavailable identity. No tokens or user IDs
are exposed in this DTO. `POST /reader-auth/logout` requires Origin and
`X-Reader-CSRF` and returns 204. Public HTML always contains an anonymous shell.

## Consent page and client context (E20 S1)

The OIDC consent page at `GET /identity/interaction/:uid` states that the visitor
signs in **through hearthpulse.net** and **into which site**: heading
"Вход через hearthpulse.net" followed, inside the same heading, by
`в <name> (<host>)` (the parenthesis wraps together with the host), the
HearthPulse mark as inline SVG (the page CSP is `default-src 'none'`, so no
`<img>`, not even `data:`), light and dark colour schemes, no external
resource. The form, CSRF check, `decision` values and every response header
are unchanged.

The destination name comes from code, not from environment: `clientPresentation()`
in `server/modules/browserIdentity/configuration.ts` returns
`Манакост / hs-manacost.ru` for `manacost-reader-production` and
`Манакост — тест / test.hs-manacost.ru` for `manacost-reader-staging` (only for
the exact registered callback). Any other client is shown by its callback host.
`validateIdentityOptions` and the client allowlist are not touched.

`GET /identity/interaction/:uid/client` returns `{"name":"Манакост","host":"hs-manacost.ru"}`
for the live interaction held by the requesting browser. It needs no HearthPulse
session (the login card needs it for guests) and exposes no account data.
It answers `404` with an empty body when the interaction cookie is missing,
belongs to another uid, expired, already decided or consumed, and `405` for any
method other than GET. Headers are the shared private ones (no-store, CSP,
noindex); there is no CORS, and the interaction cookie (`Path=/identity/interaction/<uid>`)
is what scopes the answer to one browser.

### Sign-in card names the site (E20 S2)

A guest sent to `/?login#reader_interaction=<uid>` sees, above the form of the
card "Вход в HearthPulse", the note "Вход через hearthpulse.net", "для сайта
**`<name>`**", "(`<host>`)" (three rows) and the line "Пароль вводится только
на hearthpulse.net". When the name equals the host it is shown once. The
note appears in sign-in, registration, password recovery and the code step, and
again after a social sign-in returns to `/?login`.

Name and host come only from `GET /identity/interaction/<uid>/client`,
requested with `credentials: 'same-origin'` and `cache: 'no-store'` when the
handle in `sessionStorage` (`hp_reader_interaction`, ten minutes) is alive and
nobody is signed in. They are rendered as text and never taken from the URL, so
a forged link with an unknown uid never shows a name. A sign-in without a handle
makes no `/identity/` request and reserves nothing. Reading the handle for the
note (`incomingReaderInteraction`, `pendingReaderInteraction`) does not consume
or extend it; the redirect to `/identity/interaction/<uid>` after sign-in and
the removal of the handle are unchanged.

The place for the note is held from the first frame (E20 S2 follow-up). As soon
as a live handle is known (the fragment of `/?login`, or `sessionStorage`) and
nobody is signed in, the card shows the neutral words "Вход через
hearthpulse.net" and "Пароль вводится только на hearthpulse.net". The note is
laid out in fixed rows, the same at every width: "Вход через hearthpulse.net",
then "для сайта `<name>`" on one line, then "(`<host>`)" on its own line, then
the password line. The two middle rows are empty but keep their line until the
answer arrives (or when it never does), so the form below does not move. Only
the name is ever cut, to its one line with an ellipsis (the full text stays in
the page); the host is always shown whole and wraps only if it cannot fit a
line, so a name that imitates another host cannot hide where the sign-in goes.
When the name equals the host, the second row reads "для сайта" and the third
shows the host. The handle is read once, on the first render, so the note stays
even where `sessionStorage` cannot be read. A `404`, any other status, a
network failure or an answer of an unexpected shape leaves the neutral words
without a name: removing the note would move the form by the height of the
note, and the neutral words are true for any handle and say nothing a forged
link could choose.

The measurement runs on the built page with its real stylesheet and Inter, at
320 to 1280 px (`tests/login-site-steady-browser.test.mjs`).

An expired or unknown interaction on the consent URL answers `400` with
"Вход истёк. Вернитесь на сайт, с которого начали вход, и начните заново."
