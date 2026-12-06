# manacost.app administrator SSO runbook

Every site of the `manacost.app` zone is open to HearthPulse administrators and
to non-admin HearthPulse accounts explicitly granted access on
`https://manacost.app/access`, through the same hand-off as Cover
(`docs/specs/cover-admin-sso.md`) with its own secrets, audience, cookie and
proxy header. A new site needs no HearthPulse change: it only includes the
gateway snippet.

manacost.app (Cover values in parentheses):

- Routes: `/api/auth/manacost/{start,callback,authorize}`
  (`/api/auth/cover/...`); `start` takes `?site=<host>`.
- Audience: `manacost.app` (`cover.hs-manacost.ru`). Allowed sites: the apex
  and one label below it, matching the zone's wildcard certificate.
- Env: `MANACOST_SSO_SIGNING_SECRET`, `MANACOST_SSO_PROXY_KEY`, and optional
  `MANACOST_GATE_SNAPSHOT_FILE` (path to `manacost-portal`'s `gate.json` for
  non-admin member grants; when unset, only HearthPulse admins are allowed).
- Cookie: `manacost_admin_session`, `Domain=manacost.app`, Secure, HttpOnly,
  SameSite=Lax, 8 hours (host-only `cover_admin_session`).
- Proxy header: `X-Manacost-Sso-Key` (`X-Cover-Sso-Key`).
- Identity for the site: `X-HearthPulse-User-Id`, `X-HearthPulse-User-Name`
  (URI-encoded), and `X-HearthPulse-User-Role` (`admin` | `user`) on a 204
  `authorize` (none for Cover). HearthPulse admin site APIs
  (`createManacostSiteApiAuth`) still require `role === 'admin'`.

## Preconditions

- `MANACOST_SSO_SIGNING_SECRET` and `MANACOST_SSO_PROXY_KEY` are distinct
  random values of at least 32 characters, different from the other apps.
  Without them all three routes answer 503.
- Every DNS record of the zone points at this server's Nginx. Never point a
  `manacost.app` name at a third-party host: it would receive hand-off tickets
  and the zone-wide session cookie.
- The site's Nginx server block includes the shared gateway snippet
  (server-side `/etc/nginx/snippets/manacost-app-sso.conf`): callback location
  `/_hearthpulse/callback` proxied to `/api/auth/manacost/callback` with
  `access_log off`, internal `auth_request` location proxied to
  `/api/auth/manacost/authorize` with `X-Manacost-Sso-Key`, and a 401 redirect
  to `https://hearthpulse.net/api/auth/manacost/start?site=$host`.
- A site that consumes the identity sets `X-HearthPulse-User-Id` and
  `X-HearthPulse-User-Name` from `auth_request_set` on every proxied request,
  which also replaces any value the browser sent. It keys its accounts on the
  id only: the name is a changeable, non-unique display name.

## Admin tools on manacost.app sites

A site may call a HearthPulse admin API through its own Nginx instead of the
browser calling hearthpulse.net. Today one route set does this:
archetype.manacost.app (archetype translations) →
`/api/manacost/admin/archetype-translations` (and its `/untranslated`,
`/deck-code`, `/sync` and `/:id` paths), the same
router, data, cache invalidation and audit log as
`/api/admin/archetype-translations` in the HearthPulse admin.

- The site's Nginx adds `X-Manacost-Sso-Key` and forwards only the
  `manacost_admin_session` cookie (`Cookie: manacost_admin_session=$cookie_manacost_admin_session`).
  The site's `auth_request` has already checked the per-site grant.
- HearthPulse (`createManacostSiteApiAuth`, `server/modules/coverAdminSso/siteApi.ts`)
  checks the key (404 without it), verifies the signed zone session (401), and
  asks for the current administrator role on every request (403). No identity
  header is trusted; the audit log records the real administrator id.
- `POST`/`PATCH` also need `X-CSRF-Request: 1`: sibling manacost.app pages are
  same-site for the Lax cookie, but cannot send the header cross-origin.
- The usual public API budget (120 requests a minute per client IP) applies,
  as in the HearthPulse admin.
- HearthPulse does not know the per-site grants: only the site's
  `auth_request` limits the tool to the admins switched on at
  manacost.app/access. The emergency fallback (pointing
  `/_hearthpulse_authorize` straight at HearthPulse) therefore opens the tool
  to every HearthPulse admin, and the key snippet must only ever be included
  in the archetype.manacost.app API location.
- The key lives in two root-only files: the zone snippet and
  `/etc/nginx/snippets/manacost-app-hearthpulse-api.conf`. After rotating
  `MANACOST_SSO_PROXY_KEY` (keep it hex, as `openssl rand -hex 32` makes it:
  the installer only copies a hex key), rerun the site's `deploy/install-nginx.sh`
  (it rewrites the second file from the first); until then the tool answers
  404, failing closed.

Check from the server: without the header the route answers 404; with the key
and no session it answers 401. Keep the key off the command line:

```sh
sudo bash -c 'umask 077; f=$(mktemp)
  grep -oP "X-Manacost-Sso-Key \"\K[^\"]+" \
    /etc/nginx/snippets/manacost-app-hearthpulse-api.conf \
    | sed "s/^/X-Manacost-Sso-Key: /" > "$f"
  curl -s -o /dev/null -w "%{http_code}\n" -H @"$f" \
    http://127.0.0.1:3101/api/manacost/admin/archetype-translations
  rm -f "$f"'
```

## Verify

1. An anonymous request to a site redirects to
   `/api/auth/manacost/start?site=<host>` on HearthPulse.
2. `start` with a host outside the zone answers 400.
3. A signed-in non-administrator gets 403 from `start` and no cookie.
4. An administrator returns to the site with the `Domain=manacost.app` cookie,
   and a second `manacost.app` site opens without another login.
5. Removing the `admin` role denies the next request on every site.
6. A Cover, mail or kolodahs.ru session cookie is rejected.

## Rollback

Revert the HearthPulse PR (the other apps are unaffected). The manacost.app
sites stay closed (503 from `authorize`) while the env variables are absent;
restore the previous Nginx files, run `nginx -t`, and reload only after it
succeeds.
