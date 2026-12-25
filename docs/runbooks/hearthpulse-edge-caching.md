<!-- markdownlint-disable MD013 -->

# HearthPulse edge caching

How `hearthpulse.net` documents and files are cached between the browser, the
Novosibirsk edge `186.246.28.244` and the origin, and how to install a change
to it. The Moscow edge named in the measurements below went silent on
2026-12-22 and is retired. The browser contract is in
[public document caching](../specs/public-document-caching.md).

## Path of a request

`hearthpulse.net` resolves to Novosibirsk. The edge runs
`deploy/nginx/hearthpulse-shadow-app.conf` and reaches the origin
(`151.80.21.140`, nginx → Next on `127.0.0.1:4321`, Express on `:3101`)
through local SSH reverse tunnels (`127.0.0.1:18443-18445` on the edge). The
edge keeps its upstream connections alive; every request that the edge does
not answer itself still costs at least one tunnel round trip.

Measured from the origin host on 2026-10-20 (release `51d3637b`):

| | Moscow | Novosibirsk |
| --- | --- | --- |
| client → edge TCP round trip | 47 ms | 92 ms |
| `robots.txt` (one tunnel trip) after TLS | 95 ms | 190 ms |
| `/tierlist/` after TLS | 160-210 ms | 390-410 ms |
| `/_next/static/…`, `/assets/`, `/wallpaper/` | `HIT`, about 1 RTT | `BYPASS`, 380-790 ms |
| `cdn.hearthpulse.net/api/card-image/…` | `HIT` | `BYPASS` |
| Next on the origin, direct | 4-9 ms | 4-9 ms |

The application itself is fast; the time is transport. Novosibirsk is slower
for three reasons: it is farther from both visitors and the origin (twice the
round trip of Moscow), every document crosses that longer tunnel two or three
times (the HTML body passes the tunnel's TCP slow start before brotli emits its
first bytes), and on 2026-10-20 it answered every build asset, public file and
`cdn.hearthpulse.net` card image with `X-Proxy-Cache: BYPASS`, so a page's
20-40 files each crossed the tunnel. Its three versioned files matched the
repository (the only live addition on both edges is the MCP snippet include,
now versioned), so the cause was elsewhere on that host; the edge tuning of
the same day restored `HIT`. `deploy/monitor-hearthpulse-shadow.sh` now fails
whenever an edge answers public files or CDN cards with `BYPASS`.

Release delivery: documents always come from the origin, so every edge names
the current release's chunks, and `/_next/static/` is proxied to the origin
through the edge cache. Since 2026-10-23 the monitor also fetches the first
`/_next/static/chunks/*.js` of each edge's own home page through that edge and
fails unless it answers `200` with a JavaScript type: an edge that serves the
new HTML but cannot deliver its build would otherwise render a blank page.

## What each layer keeps

| Response | Browser | Edge |
| --- | --- | --- |
| `/_next/static/`, `/assets/`, `/fonts/`, `/wallpaper/`, `/uploads/`, icons | `immutable`, 30 d to 1 y | `hs_arena_cache`, as long as the origin allows |
| `/api/article-cover`, `/api/public-resource/` | `public, max-age=86400, stale-while-revalidate=604800` | `hs_arena_cache`, as long as the origin allows |
| Card images on `cdn.hearthpulse.net` | `immutable`, 30 d | local mirror, then `hs_arena_cache` |
| Anonymous public documents and their RSC payloads | `private, no-cache`, restorable by Back | `hearthpulse_documents`: 60 s, ISR pages without server data 300 s; an expired copy is answered while it refreshes in the background; never served more than 10 min after it was stored; dropped after 10 min without a visit |
| `/?login`, admin, account, profile documents | `no-store` | never |
| Other `/api/` responses | Express's header (`/api/auth/me`: `no-store`) | never |
| `/runtime-config.js` | `no-store` | never |

Each edge caches the resource proxy on its own, so a cold resized picture
(`/api/public-resource/…?width=`) reaches the origin once per edge. The origin
keeps the resized copies in `$SERVER_DATA_DIR/public-resource-cache/`
(`server/publicResourceTransformCache.ts`): seven days, at most 1.5 GB, the
oldest pruned first a minute after the start and every six hours. A request for
a copy being cut waits for the same download and sharp pass, and at most three
passes run at once (`server/publicResourceResize.ts`): sharp shares libuv's
four threads with file reads. The answer carries `X-Public-Resource-Cache:
HIT` (kept copy) or `MISS`.

The edge stores a document only when all of these hold
(`arena-edge-cache-path.conf`): the request has no `Cookie` and no
`Authorization` header, the status is `200`, the response has no `Set-Cookie`,
it carries `X-HearthPulse-Edge-Cache: anonymous` (set by
`apps/public-web/documentCaching.mjs` only for the route families whose server
modules read no cookies), its type is HTML or an RSC payload and its `Vary`
names exactly the RSC headers that are part of the cache key. The edge blanks
Next-internal request headers outside the key (`X-Middleware-Prefetch` makes
Next answer a marked `{}`), and takes no cache lock: nginx re-checks a lock
only every 500 ms, so identical never-stored requests such as `/?login` or the
RSC prefetches of unmarked routes would queue one after another, while a
waiter saves nothing (the origin answers in milliseconds, the tunnel trip is
paid either way). A request with a cookie neither reads nor fills the
copy, so a signed-in or paying visitor always receives the origin's own
rendering and no viewer data can enter the shared copy. The marker never
reaches the browser. Prerendered pages (`/faq/`) send `s-maxage=31536000`;
the edge ignores `Cache-Control` for documents and never trusts that value.

The key joins a ten-minute epoch of the edge clock and the RSC request
headers with `|` and puts the URI last. A
request whose `RSC` or `Next-Router-Prefetch` is not empty or `1`, or whose
other key headers contain `|`, bypasses the copy, so two different requests
can never share an entry.

An expired copy is answered at once while one background request refreshes
it (`proxy_cache_use_stale updating`, `proxy_cache_background_update on`;
never `error` or `timeout`). Before 2026-10-27 there was no stale copy at all,
and a regional edge paid 0.6-1.4 s on every miss and once 5.7 s on an expired
copy while the origin answered in 1-22 ms. nginx keeps answering the expired
copy for as long as every refresh fails (a `502`, a `404` of a removed page,
a lost marker) and cannot bound its age itself (checked with nginx 1.30); the
epoch in the key bounds it: no copy is answered more than ten minutes after it
was stored, and the first request of every epoch, a miss, sees the origin's
own answer. A removed page or marker therefore stops being served within
10 min, and an origin outage shows its error after at most 10 min. The ISR
pages whose HTML holds no server data (`revalidate = 300` without
`/standard/meta/`, `/articles/`, `/tierlist/` and `/classes/`, whose build
copy is empty until `/health/next/revalidate/` runs after a deploy) stay fresh for 300 s, the
others for 60 s. After a deploy `scripts/warm-prerendered-pages.mjs` also
requests the dynamic pages that render Express data on the local Next origin
until each has its data (the table with the marker of each page's data is
`scripts/lib/post-deploy-data-pages.mjs`): a freshly started server has no last
good copy of the data (see [public document
caching](../specs/public-document-caching.md#data-pages-and-the-last-good-copy)).
A page without data is a 503 (or, for the home page, a copy without the edge
marker) and the edge never keeps it, but the warm-up still fills the copies so
that the first visitors and crawlers get the pages. The runner waits up to two
minutes for Express (`WARM_API_WAIT_MS`, asked on the host, not through the
edge), requests every page on the local Next origin (the edge still answers
with the copy of the release before, so a check there says nothing about
Next's own copy), revalidates again only the prerendered pages that still lack
their data (`POST /health/next/revalidate/?paths=/a,/b`; a revalidated page is
expired, and the next visitor waits for its render), and gives up after five
minutes (`WARM_TOTAL_MS`). The meta, matchups and Vicious Gold pages render from the last
good open slice (`apps/public-web/lib/pageLastGood.ts`: memory, and a file in
`shared/server-data/next-page-last-good-v1/` that outlives releases;
`PAGE_LAST_GOOD_DIR` overrides the directory) when Express does not answer
during a regeneration, so a restart or a revalidation while Express is busy
gives a 200 with the last good page, never a 500 or the stub. A page that stays without data is reported per page and as
`::warning::`; the deploy is not failed. Immutable assets and
public media keep serving stale copies on origin errors. Content-hashed Next assets of
earlier releases stay on the origin for 35 days, so a document cached just
before a deploy still loads. An RSC payload of the earlier build may still be
answered from its copy until it expires (60 s, 300 s on the ISR pages, at
most the epoch); Next answers such a build mismatch with a full navigation.

Side effects of the background refresh:

- On an HTTP/1.1 keep-alive connection nginx starts the next request only
  after the refresh finished, so `curl` loops and bots on HTTP/1.1 still see
  one origin trip after a `STALE` answer. Browsers use HTTP/2 and do not.
- The eight ISR pages render the runtime switches of the moment Next renders
  them: the build copy has them off for up to 5 min after a deploy, and a
  switch flip (`cardImageCdn` and the other root-managed switches, which Next
  itself picks up within 30 s) reaches these documents only after Next's
  `revalidate` plus the edge's 300 s, about 10 min. For an immediate effect
  purge the document cache on the edge (Rollback below).

## Install

The order keeps every step compatible with the application releases before
and after it. Nothing is cached until both the application marker (step 2)
and the edge configuration (step 3) are live. Run every step from the reviewed
`main` checkout (`$REL`).

### 1. Origin (home page restorable by Back)

```bash
REL=/srv/projects/web/arena.hs-manacost.ru   # reviewed main checkout
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
sudo cp -a /etc/nginx/conf.d/31-arena-seo-map.conf /etc/nginx/conf.d/31-arena-seo-map.conf.pre-edge-cache-$STAMP
sudo cp -a /etc/nginx/snippets/arena-html-routing.conf /etc/nginx/snippets/arena-html-routing.conf.pre-edge-cache-$STAMP
node "$REL/tests/nginx-html-routing.test.mjs"
sudo install -m 0644 -o root -g root "$REL/deploy/nginx/arena-seo-map.conf" /etc/nginx/conf.d/31-arena-seo-map.conf
sudo install -m 0644 -o root -g root "$REL/deploy/nginx/arena-html-routing.conf" /etc/nginx/snippets/arena-html-routing.conf
sudo nginx -t && sudo systemctl reload nginx
```

If `nginx -t` fails, restore both `.pre-edge-cache-$STAMP` copies, run
`sudo nginx -t` and reload. Check through an edge:

```bash
curl -s -o /dev/null -D- https://hearthpulse.net/ | grep -i '^cache-control'
curl -s -o /dev/null -D- 'https://hearthpulse.net/?login' | grep -iE '^(cache-control|pragma|x-robots-tag)'
```

`/` must show exactly one `cache-control: private, no-cache`; `/?login` must
show `no-store`, `pragma: no-cache` and `x-robots-tag: noindex, nofollow`.

### 2. Application

Push the reviewed commit to `main`. CI passes the new
`--allow-nginx-contract-hash`, and the deployer refuses the release unless the
origin files from step 1 are installed. After the deploy,
`curl -sI https://hearthpulse.net/tierlist/` shows
`x-hearthpulse-edge-cache: anonymous` until step 3 hides it.

### 3. Each edge

No deploy step installs edge nginx files: the deployer only verifies the
origin's. `deploy/install-hearthpulse-edge-nginx.sh` does it from the origin as
root, through the static-sync topology `/etc/hs-arena/edge-static-sync.conf`
(its `ARENA_STATIC_EDGE_SPECS` entries and root-only SSH identities). It
handles `34-arena-edge-cache-path.conf`, `hearthpulse-shadow-app.conf`,
`hearthpulse-shadow-cdn.conf` and `hearthpulse-legacy-hs-arena.conf`
([Retired hs-arena.ru](#retired-hs-arenaru)); a vhost with no
`sites-enabled` link to it is enabled. Per edge it saves `nginx -T` and the replaced
files under `/root/hearthpulse-nginx-backup/<UTC stamp>/`, installs, runs
`nginx -t` and reloads; a failed test, or a warning that another server also
declares one of the managed names, restores that edge and stops before the
next one. Name the edges explicitly and leave out a quarantined one
(`HEARTHPULSE_MONITOR_QUARANTINED_REGIONS`):

```bash
REL=/var/www/koloda/data/www/hs-arena.ru/current   # after step 2
sudo bash "$REL/deploy/install-hearthpulse-edge-nginx.sh" --check 186.246.28.244 | tee /root/hearthpulse-edge-drift.diff
sudo bash "$REL/deploy/install-hearthpulse-edge-nginx.sh" --install 186.246.28.244
```

`--check` prints a unified diff per file and edge (exit `1` on drift) and the
configuration files that `nginx -T` loads, which must include
`sites-enabled/hearthpulse-shadow-app.conf` and no second HearthPulse server.
Keep its Novosibirsk output with the rollout report. If an edge address is
not in the topology the script refuses it (exit `2`); add the edge there
first. Before step 2 the script is not in the release yet: run it from the
reviewed checkout with `HEARTHPULSE_EDGE_NGINX_RELEASE=$REL_CHECKOUT`.

Manual fallback, as root on the edge, with the files copied from
`$REL/deploy/nginx/`:

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
nginx -T > /root/nginx-T.pre-edge-cache-$STAMP.txt
nginx -T | grep -n 'server_name hearthpulse.net;'   # must name sites-enabled/hearthpulse-shadow-app.conf
readlink -f /etc/nginx/sites-enabled/hearthpulse-shadow-app.conf
df -h /var/cache/nginx                              # needs 8 GB min_free plus 1 GB
cp -a /etc/nginx/conf.d/34-arena-edge-cache-path.conf /root/34-arena-edge-cache-path.conf.pre-edge-cache-$STAMP
cp -a /etc/nginx/sites-available/hearthpulse-shadow-app.conf /root/hearthpulse-shadow-app.conf.pre-edge-cache-$STAMP
install -m 0644 -o root -g root arena-edge-cache-path.conf /etc/nginx/conf.d/34-arena-edge-cache-path.conf
install -m 0644 -o root -g root hearthpulse-shadow-app.conf /etc/nginx/sites-available/hearthpulse-shadow-app.conf
nginx -t && systemctl reload nginx
```

On both edges, first compare the installed files with the release
(`--check`); on 2026-10-20 they differed only by this change and the MCP
include. `hearthpulse-shadow-cdn.conf` is unchanged and already current on both.
Afterwards a repeated
`curl -sI --resolve cdn.hearthpulse.net:443:$IP https://cdn.hearthpulse.net/api/card-image/DINO_410/full.webp`
must show `X-Proxy-Cache` `HIT` or `LOCAL`. If the `server_name hearthpulse.net` server comes
from any file other than `sites-available/hearthpulse-shadow-app.conf`, stop
and reconcile that first; two servers for one name make nginx pick the first.
If `nginx -t` fails, restore both backups, `nginx -t`, reload.

Check every edge (`IP` is the edge address):

```bash
r="--resolve hearthpulse.net:443:$IP"
curl -sI $r https://hearthpulse.net/favicon.ico | grep -i x-proxy-cache         # HIT or MISS, never BYPASS
for i in 1 2; do curl -s -o /dev/null -D- $r https://hearthpulse.net/tierlist/ | grep -iE '^(x-proxy-cache|cache-control|x-hearthpulse)'; done
curl -s -o /dev/null -D- $r -H 'Cookie: probe=1' https://hearthpulse.net/tierlist/ | grep -i x-proxy-cache   # BYPASS
curl -s -o /dev/null -D- $r 'https://hearthpulse.net/?login' | grep -iE '^(x-proxy-cache|cache-control)'      # never HIT, no-store
curl -s -o /dev/null -D- $r https://hearthpulse.net/api/auth/me | grep -iE '^(x-proxy-cache|cache-control)'  # BYPASS, no-store
curl -sI $r 'https://hearthpulse.net/api/article-cover?url=…' | grep -i x-proxy-cache                       # HIT on repeat
```

The second `/tierlist/` must be `HIT` with `cache-control: private, no-cache`
and no `x-hearthpulse-edge-cache`. Then run
`bash $REL/deploy/monitor-hearthpulse-shadow.sh` and the production smoke
suite.

## Retired hs-arena.ru

`deploy/nginx/hearthpulse-legacy-hs-arena.conf` answers `hs-arena.ru` and
`www.hs-arena.ru` with one `301` to `https://hearthpulse.net$request_uri` on 80
and 443. The ACME path on 80 is served from `/var/www/letsencrypt`.

Both names still resolve to the retired Moscow address, so the site does not
open. The zone is in another Cloudflare account (NS `suzanne`/`bjorn`) than the
origin's DNS-01 tokens: only the owner can change its records. The certificate
was renewed on Moscow alone. Novosibirsk holds the last copy in
`/etc/nginx/ssl/hs-arena.ru/`, valid until 2027-03-06, and the daily job that
refreshed it was removed on 2026-12-25 together with its source.

To bring the names back:

1. The owner points the A record of `hs-arena.ru` at `186.246.28.244`; `www` is a
   CNAME to it. Until then whoever gets the retired address can answer for the
   domain and obtain a certificate for it.
2. On Novosibirsk, as root, with `certbot` installed first (it was not there on
   2026-12-25):

   ```bash
   certbot certonly --webroot -w /var/www/letsencrypt -d hs-arena.ru -d www.hs-arena.ru \
     --deploy-hook 'nginx -t && systemctl reload nginx'
   ln -sfn /etc/letsencrypt/live/hs-arena.ru/fullchain.pem /etc/nginx/ssl/hs-arena.ru/fullchain.pem
   ln -sfn /etc/letsencrypt/live/hs-arena.ru/privkey.pem /etc/nginx/ssl/hs-arena.ru/privkey.pem
   nginx -t && systemctl reload nginx
   ```

3. Check that both names answer `301 https://hearthpulse.net/render?x=1` for
   `/render?x=1` over HTTP and HTTPS.

## Rollback

- Document cache only, on one edge: restore the two `/root/*.pre-edge-cache-*`
  copies, `nginx -t`, reload, then
  `find /var/cache/nginx/hearthpulse-documents -type f -delete`.
- Unpublish or emergency content fix: the same `find … -delete` on the edge, so the page disappears at once instead of within 10 min. It is safe while nginx runs; the next visit refills the
  copy.
- Origin: restore the two `.pre-edge-cache-*` files, `nginx -t`, reload. The
  deployer then reports drift against this release until the application is
  rolled back to the previous release as well (see
  [the deployer contract](production-deployer-contract.md)).
- Application: the normal release rollback, then the `find … -delete` on
  both edges (required). Without the marker no edge stores a new document,
  and stored entries stop being served within 10 min; the purge removes them
  at once.

## Not changed, follow-ups

- HTTP/3: neither edge advertises `Alt-Svc`. Enabling it needs an nginx with
  `ngx_http_v3_module` on both edges, UDP 443 open and `listen 443 quic`; it
  saves one round trip per new connection. Owner/root decision.
- Per-edge Web Vitals: the HearthPulse vhost does not forward
  `X-Arena-Edge-Region`, so RUM reports both RF edges as `origin`. Forwarding
  it (a `map $server_addr` on each edge) is the evidence needed before
  deciding whether Novosibirsk should stay in the `hearthpulse.net` answer
  (see [the GeoDNS policy](../operations/arena-geodns-edge-cache.md)).
- Card pages load images from `cdn.hearthpulse.net` without a
  `<link rel="preconnect">`; the first card image pays a separate connection.
