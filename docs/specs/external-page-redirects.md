# Pages moved to another site

Some public pages move from HearthPulse to hs-manacost.ru. Their old addresses
answer one permanent redirect to the new page instead of a 404, so links,
bookmarks and search results keep working and pass their signals on.

## Contract

- `GET` and `HEAD` of a moved path answer `301` with an absolute `Location`
  on the new site and `Cache-Control: public, max-age=86400`. No page renders
  and no data is read. Other methods are not redirected.
- Both forms take one hop. The slash form `/<path>/` gets the 301 directly. In
  production nginx's moved-pages location (`deploy/nginx/arena-html-routing.conf`,
  before the canonical slash redirects) passes the slash-less `/<path>` on to
  Next.js with the slash already added, so it gets the same single 301. Without
  nginx (a bare Next.js server) the slash-less form first takes Next's own
  trailing-slash `308`.
- Only the query keys and values that the new page understands are carried
  over, in the order the new site uses; every other key (tracking, login,
  stale state) is dropped.
- A moved route stays in `src/shared/seo/publicRouteInventory.json` as
  `kind: "external-redirect"`, `htmlStrategy: "external-redirect"`,
  `expectedStatus: 301`, `redirectTarget: "<to>"`, `sitemap: false`,
  `canonicalPolicy: "none"`. This kind is distinct from `redirect` (an Express
  resolver answering 302 on this site). It has no entry in
  `config/public-seo-pages.json` or `config/public-seo-structured-data.json`, so
  it leaves the sitemap, and no `page.tsx` under `apps/public-web/app/`.
- Unknown paths keep their own answer (the Next.js 404, noindex), also under a
  moved prefix (`/heroes/abc/`, `/library/unknown/`).

Moved pages (every target answered `200` when the batch was added):

- `/standard/assemble/` → `/standard/assemble/`, carrying `format=wild` and
  `card=<id>` (`[A-Za-z0-9_]{2,80}`)
- `/arena/` → `/arena/`
- `/classes/` → `/arena/class-tier-list/`
- `/legendaries/` → `/arena/legendary-groups/`
- `/tierlist/` → `/arena/card-tier-list/`; `?class=<slug>` opens
  `/arena/card-tier-list/<slug>/` (`any` → `neutral`)
- `/tierlist/<class>/` (the eleven classes and `neutral`) →
  `/arena/card-tier-list/<class>/`
- `/battlegrounds/` → `/battlegrounds/`
- `/battlegrounds/tier-list/`, `/battlegrounds/strategies/`,
  `/battlegrounds/lobby/`, `/battlegrounds/builds/<slug>/` →
  `/battleground/strategies/`
- `/battlegrounds/tier-builder/` → `/battlegrounds/` (no counterpart there)
- `/heroes/`, `/heroes/<dbfId>/` → `/battleground/heroes/` (no page per hero
  there)
- `/library/`, `/library/archive/` → `/library/battlegrounds/`
- `/library/<kind>/` (minions, spells, anomalies, quests, rewards,
  darkmoon-prizes, trinkets) → `/library/battlegrounds/<kind>/`
- `/library/archive/<kind>/` → `/library/battlegrounds/<kind>/?pool=archive`
- `/library/timewarped/` → `/library/battlegrounds/timewarped-minions/`
- `/library/dark-gifts/` → `/library/battlegrounds/` (no page there)
- `/library/[archive/]<kind>/<slug>-<dbfId>/` → the card's own page
  `/library/battlegrounds/<path>/` from
  `apps/public-web/manacostBattlegroundCards.mjs`, else the list of its kind

The card table is synced from the hs-manacost.ru sitemap by
`scripts/sync-manacost-bg-card-redirects.mjs` (`--check` compares it with the
live sitemap): the new card slugs are English, so the old Russian slug cannot be
reused without a second redirect there.

What stays on HearthPulse: the JSON APIs of Arena and Battlegrounds
(`/api/tierlist`, `/api/winrates`, `/api/legendaries`, `/api/bg/*`), the
personal statistics in the account (`/me/arena/`, `/me/battlegrounds/`) and the
shared components those use.

## Where it lives

`apps/public-web/externalRedirects.mjs` holds the one declarative map,
`EXTERNAL_PAGE_REDIRECTS`. `apps/public-web/proxy.ts` asks
`externalRedirectTarget(pathname, searchParams)` first, before any card, catalog
or data probe. Next.js needs the literal `config.matcher` of `proxy.ts`, so every
moved `from` must also be listed there.

## Adding a batch

1. Add one entry per old path to `EXTERNAL_PAGE_REDIRECTS`:

   ```js
   {
     from: '/heroes/:dbfId',
     to: 'https://hs-manacost.ru/battlegrounds/heroes/:dbfId/',
     params: { dbfId: /^[1-9][0-9]{0,9}$/ },
     query: [{ from: 'tab', to: 'view', match: /^stats$/ }],
   }
   ```

   `from` has no trailing slash. A `:name` segment captures one path segment and
   must have a `params.name` rule; a segment the rule rejects is not redirected.
   Rules must not use the `g` or `y` flag: compiling such an entry throws.
   `:name` in `to` is replaced by the captured value. A list root and its
   details are separate entries (`/heroes` and `/heroes/:dbfId`).
2. Add `'<from>/:path*'` (or the literal path) to `config.matcher` in
   `proxy.ts`.
3. Delete the page, its route-only code and menu items, its
   `public-seo-pages.json`, structured-data, warm-up and web-vitals entries, and
   mark its inventory route as an `external-redirect` (above). Remove a family from
   `PUBLIC_DOCUMENT_SOURCES` (`documentCaching.mjs`) when no page is left in it.
4. Add the prefix to the moved-pages location of
   `deploy/nginx/arena-html-routing.conf` and take it out of the canonical slash
   redirects, so both forms reach Next.js in one hop. This changes the nginx
   contract hash: update `--allow-nginx-contract-hash` in `.github/workflows/ci.yml`
   and `tests/workflow-contract.test.mjs`, and plan the root install of
   `docs/runbooks/production-deployer-contract.md`.
5. `tests/external-page-redirects.test.mjs` checks every entry against the
   matcher, the inventory, the SEO pages, the sitemap and every warm-up,
   revalidation, screenshot and web-vitals list, and runs the built app. Add the
   new paths to its cases. `tests/route-inventory.test.ts` and
   `tests/nginx-html-routing.test.mjs` check the `external-redirect` routes.
