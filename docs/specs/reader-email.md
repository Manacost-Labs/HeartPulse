# Reader email forms

The Manacost account page renders the form. The browser sends credentials to
HearthPulse over HTTPS. WordPress and the Reader backend receive neither a
password nor a confirmation code. The only supported page origins are
`https://hs-manacost.ru` and `https://test.hs-manacost.ru`. The mirror has no
Reader access. Both credentials and verification require an enabled,
validated Browser Identity client with the exact Reader ID and callback.
Production must explicitly enable the staging bridge for the test client.
The client-side scripts on the form's origin can read the password and code.
Keep unrelated scripts off this page and never copy form data into telemetry.

## Request a code

Use `POST /api/auth/login` with email and password, or
`POST /api/auth/register` with email, password, name, country and a boolean
`newsletterOptIn`. Declining marketing must keep registration available.
Use JSON, `credentials: 'omit'` and no authorization headers. Only POST with
the Content-Type header has a Reader preflight. Existing credential validation,
[delivery rules](authentication-persistence.md), limits and error bodies apply.
Successful responses have `success: true` and the normalized email. Never
automatically retry either request after an unknown outcome.

## Confirm the code

Submit a top-level HTML form as `application/x-www-form-urlencoded` to
`POST /api/auth/reader/verify`. Preserve the Origin header. Both supported forms send
`email`, a six-digit `code` and a fresh `intent` of 32 random bytes encoded
as 64 lowercase hex characters. Keep only the intent and a short expiry in
per-tab storage. Reject requests with a missing or untrusted origin, invalid
form shape or non-navigation Fetch Metadata. No arbitrary return URL is
accepted. The standard verification budget and one-use code consumption
apply. A successful verification sets only the normal HearthPulse host-bound
session cookie. JavaScript receives no session token.

### Consent on Manacost

Before submission, show the user that confirming signs them into Manacost,
shares their profile name and identifier and permits sign-in renewal for up to
30 days, subject to the original session. Include these four additional fields
together only when the user explicitly confirms this choice.

- `consent` is exactly `reader-30d`.
- `state`, `nonce` and `codeChallenge` are 43-character base64url values
  from the Reader backend's fresh browser-bound attempt. Keep the S256
  verifier on that backend.

On success HearthPulse redirects to its authorization endpoint. It selects the
registered client and callback from the request origin. A 60-second single-use
record ties the new canonical session to the complete set of authorization
parameters. Only a matching interaction may consume that record and proceed
directly to the standard grant and code exchange. The public login hint alone
confers no rights. Missing or changed sessions, expired records and replay
return to the registered site's `/account/?login=failed`. No client-provided
identity, scope or return URL is accepted. A changed provider account uses
the provider's logout and resume flow, with the exact script hash and registered
callback allowed by its response policy.

### Error and legacy returns

For verification errors and the original three-field submission the HTTP 303 destination is the originating site's
`/account/#reader-email=<result>.<intent>`. The result is `ok`, `invalid`,
`blocked`, `limited` or `unavailable`. Earlier network, global rate-limit or
request validation failures may instead produce HTTP errors. Never retry
verification automatically. Remove the fragment and consume the matching
unexpired tab intent once. Neither the result nor the intent proves a user's
identity. Only after a matching legacy success may the site start its existing
[same-origin Reader flow](manacost-reader-v1.md), including consent and PKCE.
