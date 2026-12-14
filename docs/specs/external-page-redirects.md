# Pages moved to another site

Some public pages move from HearthPulse to hs-manacost.ru. Their old addresses
answer one permanent redirect to the new page instead of a 404, so links,
bookmarks and search results keep working and pass their signals on.

## Contract

- `GET` and `HEAD` of a moved path answer `301` with an absolute `Location`
  on the new site and `Cache-Control: public, max-age=86400`. No page renders
  and no data is read. Other methods are not redirected.
- The slash form `/<path>/` gets the 301 directly. The slash-less `/<path>` first
  gets the canonical slash with its query (nginx `301` in production, Next's own
  trailing-slash `308` without nginx), then that 301: two permanent hops.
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
- Unknown paths keep their own answer (the Next.js 404).

Moved pages:

- `/standard/assemble/` → `https://hs-manacost.ru/standard/assemble/`, carrying
  `format=wild` and `card=<id>` (`[A-Za-z0-9_]{2,80}`).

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
4. Keep the nginx contract: the path must still reach Next.js
   (`deploy/nginx/arena-html-routing.conf`). Routing a moved path straight to
   Next.js (one hop for the slash-less form) changes the nginx contract hash and
   needs the root install of `docs/runbooks/production-deployer-contract.md`.
5. `tests/external-page-redirects.test.mjs` checks every entry against the
   matcher, the inventory, the SEO pages, the sitemap and every warm-up,
   revalidation, screenshot and web-vitals list, and runs the built app. Add the
   new paths to its cases. `tests/route-inventory.test.ts` and
   `tests/nginx-html-routing.test.mjs` check the `external-redirect` routes.
