# HearthPulse public web (Next.js)

This app renders every public HTML page of `https://hearthpulse.net`
(Next.js 16 App Router, React 19, webpack build). Express in `server/` owns
`/api/`, `/identity/`, sessions, subscriptions, sitemaps and data jobs. Nginx
decides which process answers each URL: `deploy/nginx/arena-html-routing.conf`
sends HTML routes and `/_next/` to Next on `127.0.0.1:4321` and APIs to
Express on `127.0.0.1:3101`. Static files come from the release `dist/`
directory: a copy of `public/` plus generated sitemaps.

Most pages still render legacy React views from `src/` on the client. Treat
that as migration debt: new behavior belongs in `src/modules/<domain>`
behind its `public.ts`, not in `src/features/`.

`/standard/deck-builder/` is the anonymous deck workbench in the Constructors
menu. `PublicDeckBuilderPageClient` composes `src/modules/deckBuilder/public.ts`
with the existing deckstring, size and Deckview ports. The old `/deck-builder/`
is a separate administrator workspace and retains its permission gate.

## Layout

<!-- markdownlint-disable MD013 -->
| Path | Owns |
| --- | --- |
| `app/<route>/page.tsx` | URL, metadata, anonymous server-side data, then the page: one client page component, or server-rendered content inside a client shell |
| `app/layout.tsx`, `app/not-found.tsx`, `app/error.tsx` | Document shell with the site-wide head tags, analytics script and field focus mode; real 404 and the generic error page for every route |
| `ui/*PageClient.tsx` | Client page: viewer access, data hooks and the legacy view inside `PublicPageShell` |
| `ui/PublicSupportPage.tsx`, `ui/PublicSupportShell.tsx` | `/faq/`, `/privacy/`, `/terms/`: content rendered on the server, passed as children to the client shell |
| `app/me/layout.tsx`, `ui/PlayerCabinetLayoutClient.tsx`, `ui/PlayerCabinetPages.tsx` | The signed-in player's statistics section `/me/`: the nested layout keeps the shell (navigation, mode counts, session state) mounted across its pages; each `app/me/**/page.tsx` renders one page body; private, `noindex`, outside the SEO registry ([spec](../../docs/specs/player-stats-pages.md)) |
| `ui/usePublicAccess.ts` | Shared browser session, subscription and admin state in the persistent layout; shows the remembered viewer of this session at once (`ui/viewerHint.ts`), quietly re-checks on route changes and on a page restored from the back/forward cache (`ui/restoredPageAccess.ts`) |
| `ui/lazyBattlegrounds.tsx` | The paid Battlegrounds views, loaded only for a viewer who may open them |
| `ui/lazyPaidView.ts` | On-demand loading of a paid view (`moduleLoader`, `useLoadedModule`, `usePaidViewPrefetch`); Battlegrounds use it |
| `ui/PageBannerPreload.tsx` | Head preload of the page-banner art, for pages whose LCP is that banner |
| `ui/HomePageContent.tsx`, `ui/useHomeFirstPaint.ts`, `ui/homeFeedRequests.ts` | Home feed recovery: only missing anonymous feeds load in the browser, with cancelled lifetimes and soft settlement through the home module's DOM ports; request code loads only when recovery is needed |
| `ui/PublicNavigationLayout.tsx` | Persistent menu and viewer access; composes the route-owned content without moving data loaders into the layout. The menu's compact rail is applied before first paint by the head script from `src/app/shell/navigationPreference.ts`; its styles are `src/app/shell/PublicNavigation.css`, imported by `app/layout.tsx` after the parchment theme |
| `ui/PublicNavigationBridge.tsx` | App Router adapter for legacy callbacks and public anchors; cancellable intent and pending feedback; preserves native modified/external/download/identity/API/admin links |
| `src/shared/ui/RouteTransition.tsx`, `routeEntrance.ts` | One 140 ms entrance of a navigated page's content, at commit or as each section replaces its skeleton; no document snapshot, nothing waits for it; first paint, Back/Forward, query/hash-only changes and reduced motion stay immediate |
| `ui/routeResponses.ts` | Observes the router's full page fetches so a click joins a prefetch still downloading instead of rendering the page twice |
| `ui/navigation.ts` | `navigate()` and `navigateTab()` use the mounted App Router adapter; native document navigation remains the fallback |
| `lib/authPrefetch.ts` | Inline head script that starts the session check (`/api/auth/me`) while the document parses |
| `lib/analyticsLoader.ts` | Inline Plausible loader: canonical host only, after a prerendered page is opened |
| `lib/expressApi.ts` | `fetchPublicExpress()`: anonymous server reads of Express `/api/` paths |
| `lib/seoPageMetadata.ts` | Metadata of pages in `config/public-seo-pages.json` |
| `lib/public*.ts` | Server-only loaders that validate public Express projections |
| `lib/ogImage.tsx`, `app/og/…/route.tsx` | Link-preview PNGs (`next/og`, the OTF of `HSDisplay`, card art from `/api/card-image/`), cached in the process; [spec](../../docs/specs/embeds-and-oembed.md) |
| `lib/embedDocument.ts`, `lib/embedBodies.ts`, `app/embed/…/route.ts` | Embeds for other sites' iframes and their oEmbed: hand-written HTML outside the layout, `frame-ancestors *`, no site scripts |
| `app/download/page.tsx`, `ui/MadeWithHearthpulse.tsx` | The app's download landing and the «Сделано в Hearthpulse» band of shared pages |
| `lib/publicFirstPaintRead.ts` | `readFirstPaintJson()`: a server read that only improves the first paint; `null` after 600 ms or on any failure, so the page falls back to its browser request (the ISR teasers use it; the data pages use `firstPaintStore.ts`) |
| `lib/firstPaintStore.ts`, `lib/publicDataProbe.ts` | Last good anonymous Express answers of the data pages (home, leaderboards, cosmetics, streamers, patch notes, archetypes, fun decks) and the probe in `proxy.ts` that decides between the page and a 503; [spec](../../docs/specs/public-document-caching.md#data-pages-and-the-last-good-copy) |
| `lib/runtimeClientConfig.ts` | Root-managed runtime switches (card-image CDN) for server rendering and the inline document config |
| `proxy.ts` | Request proxy for card, hero, library and cosmetics detail probes, the data pages' 503 when they have no data, and the home page's `Cache-Control` |
| `externalRedirects.mjs` | The map of pages moved to another site, answered first by `proxy.ts` with one 301; [spec](../../docs/specs/external-page-redirects.md) |
| `documentCaching.mjs` | Which public documents send `private, no-cache` instead of `no-store` and the edge-cache marker (`next.config.mjs` `headers()`) |
| `lib/inlineScripts.ts`, `ui/InlineScript.tsx`, `contentSecurityPolicy.mjs`, `inlineScriptHashes.json` | Every executable inline script, rendered only through `<InlineScript id>`, and the Content-Security-Policy that allows them by sha256 (report-only behind a build flag); [spec](../../docs/specs/csp.md) |
<!-- markdownlint-enable MD013 -->

## Rules

- The constructed-card catalog selects its first-row thumbnails through browser
  media queries from `src/modules/constructedCards/model/galleryImageLoading.ts`.
  Its first server/client tree is identical: only two thumbnails are
  unconditional, and wider-row candidates live in `<picture>` sources.
  The module owns the observer lifetime; the legacy adapter supplies CDN retry.
  Import the gallery contract from its declared `public/index.ts` entry to
  avoid adding its code to pages sharing the module's presentation barrel.
  See [image-loading contract](../../docs/specs/card-catalog-image-loading.md).
- Public page headings share the heroes banner: use `SectionBanner` from
  `src/shared/ui/EditorialRouteChrome.tsx` for simple titles. Its artwork and
  responsive frame live in `src/shared/ui/PublicPageBanner.css`, loaded by
  `src/index.css`; `TraditionalModeBanner.css` is a compatibility import for
  existing headings with summaries. Constructed card and archetype details
  put their single H1 in the existing identity/metrics header, without a
  duplicate tavern banner. Battleground hero and library details also put
  the entity H1 in their
  art/facts identity, without a duplicate tavern banner. Other detail pages
  keep the H1 banner before their art/facts layout, whose contextual names
  use H2. The home page keeps
  its original hero with the title, paladin, actions and class summary
  together. Admin headers remain
  separate. See [public page header contract](../../docs/specs/public-page-headers.md).
- Import siblings with `./`; import everything else as `@/<repository path>`
  (for example `@/src/modules/subscriptions/public`). Never `../`, never
  `server/`. `tests/next-import-paths.test.mjs` enforces this.
- The default constructed-card catalog reuses validated anonymous seeds for 30
  seconds in the Next process, with at most one Standard and one Wild entry.
  Concurrent default reads coalesce. A caller waits for Express at most two
  seconds; the read itself goes on for up to ten and warms the cache when it
  succeeds, so a slow but live Express costs one 503, not an outage. The
  catalog check of `proxy.ts` is skipped for script fetches (RSC, menu
  prefetch). On a failure or timeout the last good catalog of that format is
  served (up to six hours, five seconds of backoff before the next try);
  without one the read throws `CatalogUnavailableError` and `proxy.ts` answers
  a 503 with `Retry-After` and no noindex, because a page cannot set a status.
  The store hangs off `globalThis` (`lib/defaultCatalogStore.ts`) so the proxy
  and the pages share it. The last good projection of each card (500 entries,
  `lib/cardLastGood.ts`) is kept apart from the 4 KiB header, so a large card
  survives too; `proxy.ts` and the card page wait for Express two seconds.
  Filtered, ranked, sorted and paged requests have their own entries keyed by
  the normalized API request (at most 100 entries), so they too fall back to
  their last good version. Table/gallery presentation shares the same seed.
  See [cache
  contract](../../docs/specs/public-card-catalog-response-cache.md).
- Server components fetch only anonymous public projections through
  `fetchPublicExpress()`. A read that only puts data into the first paint (the
  meta teaser) goes through `readFirstPaintJson()`: it never holds the document
  longer than its budget and never fails it, and the page then loads the same
  data in the browser. The data pages (home, leaderboards, cosmetics lists,
  streamers, patch notes, the archetype catalog, fun decks) read through
  `lib/firstPaintStore.ts`: a read that misses the 600 ms budget is answered
  from the last good copy, and `proxy.ts` answers 503 when a page has no data at
  all. Seed the client state with exactly the request the page would make, so it
  does not fetch it again. Viewer-specific or paid data is requested in the
  browser from `/api/` via hooks and `usePublicAccess()`; it must never appear
  in server-rendered HTML. The one exception is `lib/viewerSession.ts`: it
  forwards the session cookie to a loopback-only Express origin to decide a
  response, never its content — `lib/adminAccess.ts` authorizes admin
  documents — so it must not use the anonymous client.
- Anything every document needs goes into `app/layout.tsx`: search-engine
  verification, icons, theme color, the Plausible loader (it runs only on
  `hearthpulse.net`), the inline runtime switches and client wiring such as
  `ui/FieldFocusMode.tsx` and `ui/WebVitalsReporter.tsx`;
  `tests/next-document-head-browser.test.mjs` checks the rendered document.
- An entity page that cannot be verified must answer `503`, which a page
  component cannot do. `proxy.ts` reads the public projection of card, hero,
  library and cosmetics details and returns the retryable `503` document
  itself; an absent entity stays the page's own `404`. For cards, heroes and
  library cards it hands the projection to the page in a request header
  (`lib/publicProjectionHeader.ts`), so one request reads Express once.
- `app/error.tsx` catches errors of every route without its own boundary, so
  its copy names no section. Section-specific error copy belongs in that
  segment's `error.tsx` (`app/standard/cards/`, `app/articles/`,
  `app/contests/`). Every `error.tsx` renders inside the page shell and
  calls `ui/useRouteErrorRecovery.ts` with its own scope and copy. The hook
  posts the caught error once to `/api/telemetry/client-errors` (Express
  writes it to the journal as `[client-interface-error]` with the release,
  the route and, for a server render error, the `digest` that the Next.js log
  prints next to the full error) and returns the heading, the text, the
  button label and the action. A chunk that cannot load means the tab
  outlived a deploy, so every page then offers a full reload; any other error
  keeps the page's copy and the `retry` prop of Next.js, which fetches and
  renders the route again. The alert element carries `data-app-error`: the
  production observer and browser QA recognise an error page by it.
  `tests/next-error-boundary-browser.test.mjs` checks the copy, the marker,
  the report and the reload after a missing chunk.
- `app/global-error.tsx` takes over when the root layout itself fails, for
  example when a network blip loses both a page chunk and the chunk of its
  `error.tsx`. It replaces the Next.js default (an English page on black)
  with a Russian one in inline styles, reports the error as scope `global`,
  and after a chunk failure reloads once by itself;
  `src/components/chunkReloadGuard.ts` keeps a second failure within 30 s
  from looping. `tests/global-error-page.test.tsx` checks its markup; a
  browser test cannot stage this failure reliably, because a blocked initial
  chunk may also just stop hydration without any error.
- An error page must not need code that is loaded separately, or a missing
  chunk fails the error page too and Next.js replaces the document with its
  built-in "This page couldn't load" screen. Wrap a part of the page that a
  visitor can do without (the support prompt in the shell) in `OptionalSurface`
  from `src/components/OptionalSurface.tsx`: it renders nothing when that part
  fails and reports the failure. There is no custom `global-error.tsx`: it is
  part of the first load of every page and would cost about 1.8 KB of gzip
  JavaScript there. So when the shell itself throws, the error page fails
  with it and the visitor sees the built-in screen.
- Link to pages with their trailing slash (`/standard/meta/`). The slash-less URL
  answers with an uncached 301, which costs a round trip per click and keeps
  the link out of the canonical router cache. `navigate()` adds the slash for
  scripted navigation; an `href` has to carry it itself, written out or through
  `canonicalPagePath()` from `src/app/routing/canonicalPagePath.ts`. Modules
  under `src/modules/` may not import `src/app/`, so they write the slash out.
  `tests/next-canonical-links-browser.test.mjs` reads every link of the main
  pages, in the server HTML and after hydration, for a guest and a
  subscriber, and fails on a page URL without the slash.
- Public links use App Router after hydration, preserving the actual menu DOM,
  its scroll and expanded desktop groups. A pointer dwell of `--motion-fast`, a
  primary mouse press, a touch on a menu link, or keyboard focus fully
  prefetches the route's RSC response and client code, including dynamic pages.
  The sidebar and mobile drawer prefetch only the destination the reader
  interacts with. A content link marked `data-route-prefetch` can also prefetch
  once when visible and the browser is idle. Next fetches a prerendered page in
  full or just the route tree for a dynamic page. Save-Data, offline
  and 2G connections skip all speculation. A click during a full prefetch waits
  for that response (`ui/routeResponses.ts`) instead of requesting the page
  again. The framework-independent lifecycle in `src/shared/navigation/` cancels
  abandoned intent and bounds freshness markers to 32. It does not execute a
  hidden document. Mobile navigation releases the drawer scroll lock before
  saving the history entry. Plain anchors still work before JavaScript, and
  Ctrl/Cmd-click, external/download links, hashes, authentication and API
  endpoints keep browser navigation. Code that cannot render a link (search
  results, the sign-in step of an action) calls `openPage()` from
  `src/shared/navigation/pageNavigation.ts`. Page content stays visible until
  the next route is ready; the chosen menu item is marked current at once
  (`useOptimistic`). When the pathname commits, the content of the shell's
  `data-route-content` box rises into place once at full opacity (a fade from 0
  showed the bright parchment for a frame: a blink); a page committed with
  skeletons shows them at once and settles each section in from a light dip as
  it replaces them (`ENTRANCE_OPACITY_FLOOR`). Focus moves to `#main-content`.
  First paint, Back/Forward, query/hash-only changes and reduced motion stay
  immediate. A page opened in the last 30 seconds is shown from the router cache
  (`staleTimes.dynamic`), because public pages render anonymously.
  `NavigationProgress` shows a gold line after `--motion-base` of a pending
  navigation that grows while the route loads, then fills and fades, without
  changing page geometry or blocking another destination.
  `tests/next-page-transitions-browser.test.mjs` covers this contract.
  See [navigation spec](../../docs/specs/public-client-navigation.md).
  The root access provider exposes a stable snapshot store, with guest state
  for SSR/hydration and verified updates before paint. Changing profile state
  must not invalidate unrelated unloaded Suspense boundaries or replace their
  server HTML with a loader (`tests/next-home-hydration-browser.test.mjs`).
- Home's independent summary/articles reads share the existing 600 ms
  first-paint budget. Missing feeds are `null`; successfully empty articles
  stay `[]` and do not retry. Only missing feeds load after hydration, without
  viewer cookies. Leaving home (including the account screen) cancels them.
  Recovery request code is lazy and absent from prepared pages; its ten-second
  lifetime includes code loading and body parsing, so late code cannot start an
  expired request. Unsuccessful responses cancel their unread bodies immediately.
  Feed updates use React transitions to preserve streamed sections while
  lazy code arrives. On settlement, the marked summary/article surfaces use
  the shared 220 ms opacity settle (`settleContent`); after a menu navigation
  the route entrance fades them in instead, once. Prepared first paint and
  reduced motion remain immediate. Shared first-paint readers forward
  their abort signal through `fetchPublicExpress`, covering stalled bodies
  and headers, and start no request after an expired budget.
- Storybook includes pure client UI stories from `apps/public-web/ui` alongside
  `src`; its `@/` alias has the same repository root as Next. Server route
  files and production do not load Storybook.
- Plausible is loaded once by the document layout and its existing tracker
  observes History API navigation. No extra pageview calls are added:
  [official SPA contract](https://plausible.io/docs/spa-support).
- `PublicPageShell` preloads the parchment page material
  (`--arena-parchment-texture`) at high priority. React sends the hint in the
  `Link` response header, or at the top of `<head>` for a prerendered page.
  A route can pass `parchmentPreload="tablet-up"` to restrict that hint to
  `media="(min-width: 768px)"`; phones then load the material through CSS.
  The current route assignments apply this restriction to
  `/guides-archive/`, cosmetics, and
  `/standard/matchups/`, `/standard/vicious-gold/`, `/standard/cards/` and
  its format catalogs, and `/articles/`. Matchups, Vicious Gold, card catalogs
  and articles render `<PageBannerPreload />` for the banner AVIF.
  `/standard/archetypes/` retains the parchment hint at every width: its
  format switch is the measured mobile LCP element. It also keeps its existing
  banner hint.
  `tests/next-lcp-image-preload.test.mjs` checks these explicit assignments.
  Remeasure LCP after a layout change before adding or removing a hint: the
  unified public banner changes the candidate on formerly text-only pages.
- Files in `public/` are served `immutable` for 30 days under names without a
  content hash: new bytes need a new file name (`arena-parchment-v2.webp`,
  `hsdisplay-2026-10.woff2`), never an overwrite. `assets.md` lists how each
  derived file was made.
- Gate paid pages with `PaywallGate` from `src/components/PaywallGate.tsx`.
  The production observer (`config/production-observer.json`) expects its
  `.arena-paywall` markup for guests. While `usePublicAccess()` is still
  checking, a full-page gate renders `PaywallPending`
  (`src/components/PaywallPending.tsx`): it reserves the gate's height
  (`--subscription-gate-min-height`), so the gate or the paid page replaces
  it without moving the footer, and it holds no data. Do not give it the
  `.arena-paywall` class, which QA reads as "the gate has rendered". Load a
  paid view that a guest never sees on demand, so guests download only the
  gate: `ui/lazyBattlegrounds.tsx` starts the download during the access
  check of a remembered session and renders a loaded view directly, without
  a Suspense boundary whose reveal throttle would delay it by about 300 ms,
  inside `.arena-paid-view`, which keeps the gate's height around the view's
  first render before its own data arrives.
  `tests/next-bundle-budgets.test.mjs` checks that the Battlegrounds routes do
  not load those views up front. `/standard/vicious-gold/` has no gate: a
  guest gets the report itself on its open frame, with locks
  (`docs/specs/vicious-gold-open-frame.md`); only its deck block loads on
  demand.
  A locked preview behind the gate keeps its loaders still
  (`PaywallGate.css`): give a loader a class, not an inline `animation`
  style, or it loops for the whole visit.
- Anonymous public documents send `Cache-Control: private, no-cache`
  (`documentCaching.mjs`, applied by `next.config.mjs` and, for `/`, by
  `proxy.ts`), so Back restores them from the back/forward cache instead of
  reloading them; every normal visit still revalidates. Their
  `X-HearthPulse-Edge-Cache: anonymous` lets the regional edge keep the `200`
  of a cookieless request for a minute and serve it to cookieless visitors;
  no other shared cache stores them. Add a new public route family there only
  if its server modules read no cookies
  (`tests/next-document-caching.test.mjs`); anything
  not listed keeps the header Next chooses (`no-store` on dynamic pages), as
  `/?login`, `/admin/`, `/deck-builder/`, `/archetypes/`, `/id/`,
  `/profiles/` and the `503` of `proxy.ts` do; Nginx forces `no-store` on the
  account and admin locations as well. A `404` or `500` inside a listed
  family carries the same header: it is never restored from the
  back/forward cache, but Back can show it from the HTTP cache until the
  visitor reloads. Every server answer about the viewer is recorded in this
  browser (`ui/restoredPageAccess.ts`); a restored page that shows a viewer
  hides it and any paid view synchronously before it checks the session, and
  shows it again only once the server confirms it. A view that keeps viewer
  data must derive it from the current viewer in render, not in an effect.
  Plausible counts no new pageview for a restored page. The contract is in
  `docs/specs/public-document-caching.md`;
  `tests/next-bfcache-browser.test.mjs` checks the headers, restores,
  sign-out and an account switch followed by Back.
- `lib/authPrefetch.ts` starts `/api/auth/me` from the document head; the
  first `fetchCurrentAuthUser()` call adopts that response once, within ten
  seconds, and every later call fetches. A page that never checks the session
  wastes one small request.
- Instant access (`docs/specs/instant-viewer-access.md`): a viewer this
  browser verified for the current session (`ui/viewerHint.ts`, bound to the
  server's readable `hp_viewer` cookie) is shown before the first client
  paint with `provisional: true` and `checking: false`, then confirmed or
  replaced by the session check. Access is one explicit state
  (`ui/accessState.ts`). Gate a paid page with `paidAccess(access,
  entitlement)`: render the paid view and its paid data only when
  `allowed`, the pending state while `pending`, and `PaywallGate` otherwise;
  it shows a retry when `unavailable` and the lock only for a refusal the
  server confirmed (`denied`). An
  account page that needs the full profile also waits while `provisional`.
  Never read the hint on the server or render from it in server HTML. A
  session answer is used only while the browser still holds the session it
  names (`viewerSession`). A check that keeps failing or hangs ends after ten
  seconds with a gate whose button retries (`subscription.unavailable`).
- Titles, descriptions, indexing, canonical URLs and robots come from
  `src/shared/seo/publicRouteInventory.json` and
  `config/public-seo-pages.json`; do not hand-write them in a page. A registry
  page uses `seoPageMetadata()` (query-dependent robots),
  `seoStaticPageMetadata()` (prerendered pages and noindex pages) or, inside a
  custom `generateMetadata`, `seoRegistryMetadata()`. The gallery, the
  Battlegrounds library listings and the two builders still assemble the same
  registry values in their own helpers. `tests/next-seo-page-metadata.test.mjs`
  compares every registry page with the registry. Robots
  are `policy.robots` from `resolvePublicUrlPolicy()`, or `INDEXABLE_ROBOTS`
  (`src/shared/seo/robots.ts`) for a page that is always indexable: both
  carry the preview directives (`max-image-preview:large` and friends) that
  a bare `{ index: true }` drops.
- Share images (`og:image`, `twitter:image`) are the committed 1200×630
  section previews of `shared/shareImages.ts`: `seoRegistryMetadata()` picks
  one by the path's section, other helpers name their section. After
  changing `scripts/share-images/`, run `npm run render:share-images` and bump
  `SHARE_IMAGE_VERSION`, since Telegram and VK cache a preview by its URL.
- JSON-LD of listing and hub pages lives in
  `config/public-seo-structured-data.json`; the page renders it with
  `<SeoStructuredData path="/route" />` (`src/seo/structuredData.ts` adds
  canonical URLs, breadcrumb links and the `Organization` node a `Dataset`
  points at). A page that prints the date of its data passes the teaser it
  shows: `<SeoStructuredData path="/route" data={teaser} />` writes
  `dateModified` from its `updatedAt`, and a page without a public date has
  none. Entity pages (card, cosmetic) build their own.

## Mode hubs

`/standard/` and `/wild/` are prerendered server pages (`revalidate = 300`)
built by `ui/ModeHubPage.tsx` inside the shared `ui/SharedPageShell.tsx`, so
they add no client code of their own. The text and the links of each hub live in
`lib/modeHubs.ts` (the Arena and Battlegrounds hubs moved to hs-manacost.ru,
`docs/specs/external-page-redirects.md`); a link goes only to an indexable page
of the route inventory, at its canonical address. The «Сейчас в режиме» block
(`ui/ModeHubNow.tsx`) prints a few rows of the open layer the source page
already gives a guest, with its date; without data it is not rendered. Nginx
routes each hub by an exact location (`= /standard/`), so the pages below a hub
keep their own rules. Query ownership: `docs/specs/seo-query-clusters.md`, «Mode
hubs».

## Add a public page

1. Register the URL policy in `src/shared/seo/publicRouteInventory.json` and
   the page in `config/public-seo-pages.json` (`"sitemap": true` when
   indexable, `false` for noindex pages). `seoPageMetadata()` fails when its
   module loads for an unregistered path. A page that ignores the query
   string and has no other request input (its data loads in the browser) uses
   `seoStaticPageMetadata()` and `export const revalidate = 300` instead of
   `dynamic`, so Next prerenders it and a menu link can prepare it cheaply
   (as `/guides-archive/` does). The template below is for a page with server reads.
2. Create `app/<route>/page.tsx`:

   ```tsx
   import { SeoStructuredData } from '@/apps/public-web/ui/SeoStructuredData';
   import { SomePageClient } from '@/apps/public-web/ui/SomePageClient';
   import { seoPageMetadata } from '@/apps/public-web/lib/seoPageMetadata';

   export const dynamic = 'force-dynamic';
   export const generateMetadata = seoPageMetadata('/some-route', 'Share alt');

   export default function Page() {
     return <>
       <SeoStructuredData path="/some-route" />
       <SomePageClient />
     </>;
   }
   ```

   Add the page's JSON-LD nodes to `config/public-seo-structured-data.json`
   when it is an indexable listing; omit `SeoStructuredData` otherwise.

3. Render content that needs no state, effects or handlers on the server:
   keep it out of `'use client'` modules and pass it as `children` to a small
   client shell, as `ui/PublicSupportPage.tsx` does with
   `ui/PublicSupportShell.tsx` for `/faq/`, `/privacy/` and `/terms/`. Its
   code and data then stay out of the browser bundle, but the rendered
   content also travels in the RSC payload of every HTML response instead
   of a cached chunk: `/faq/` lost 8.4 KiB of JavaScript and its document
   grew from 13.5 to 18.8 KiB gzip. No budget measures HTML. Links in it are
   plain anchors at canonical URLs: the browser loads the target as a
   document either way. Put interactive UI in
   `ui/SomePageClient.tsx` (`'use client'`), composed from the owning
   `src/modules/<domain>/public.ts`.
4. Route the URL to Next in `deploy/nginx/arena-html-routing.conf` and update
   `tests/nginx-html-routing.test.mjs`; add it to
   `apps/public-web/routeOwnership.mjs` so the local gateway and the Next test
   pilot route it to Next too. Activating an Nginx change in production
   follows `docs/runbooks/nextjs-production-cutover.md`. An anonymous public
   page of a new route family also goes into `documentCaching.mjs` and
   `tests/next-document-caching.test.mjs`.
5. Add `tests/next-<route>-browser.test.mjs` using
   `startPublicCardPilot({ pagesEnabled: true })` from
   `tests/helpers/publicCardPilot.mjs`, and register it in
   `tests/test-suites.json`.
6. Add the page template to `WEB_VITAL_ROUTE_TEMPLATES` in
   `shared/webVitalsDimensions.ts`; `tests/web-vitals-dimensions.test.ts`
   fails until the list matches the `app/` pages, and field Web Vitals would
   report the page as `other`.

## Commands

<!-- markdownlint-disable MD013 -->
| Command | Purpose |
| --- | --- |
| `npm run dev` | Express on port 3001, `next dev` on `127.0.0.1:4320` and the gateway on `http://localhost:3000` (pages, `/api`, files of `public/`, hot updates) |
| `npm run dev:next` | Only the Next dev server on `127.0.0.1:4320` |
| `npm run build:next` | Production build (required before Next browser tests) |
| `npm run lint:next` | TypeScript check of this app |
| `npm run agent:context -- apps/public-web` | Owner, routes, focused tests, docs and debt of this app |
| `npm run test:next-contracts` | Import, Express-client, search-param and navigation contracts |
| `npm run budget:next` | Gzip budgets of the initial JS and CSS per public route (`config/next-bundle-budgets.json`) |
| `node --test tests/next-<name>.test.mjs` | One Next test |
| `npm run verify:release` | Full release gate |
<!-- markdownlint-enable MD013 -->

`npm run dev` is the complete local site: open `http://localhost:3000`. The
gateway (`npm run dev:web`, `scripts/public-web-gateway.mjs`) sends pages and
`/_next/`, including the hot-update WebSocket, to `next dev`, serves the files
of `public/` itself and sends everything else to Express, as Nginx does in
production (see `docs/runbooks/nextjs-public-web.md`). Opening port 4320
directly gives pages without `/api` and without static files.

`next dev` rewrites `next-env.d.ts`, so that file is ignored by Git, and
`agentRules: false` in `next.config.mjs` stops it from writing its own
`AGENTS.md` and `CLAUDE.md` here. This version of Next.js differs from older
ones in routing, caching and configuration: check the bundled documentation in
`node_modules/next/dist/docs/` or Context7 before using an API from memory.

Browser tests reuse `apps/public-web/.next` and `dist/` when they exist, so
rebuild after changing source (`npm run build:next`, `npm run build:static`).

A browser test of a page runs on this runtime: `scripts/qa/nextRuntime.mjs`
with the QA fixture backend, or `tests/helpers/publicCardPilot.mjs` with the
Express fixture. A browser test of one component, or of a state that no page
can reach (two stacked dialogs, a page header without its page), opens a story
of the Storybook build through `tests/helpers/storybookStatic.mjs`; run
`npm run build-storybook` first. A story with the `fullPage` parameter renders
inside `<div id="root">`, as a page does in the layout, so dialogs isolate the
page behind them the same way. No test starts a development server, and every
browser test runs the production React: its development warnings (a missing
`key`, a state update during render) are not checked by these tests.

## Known debt

- Client-rendered wrappers around large legacy views (`src/features/*.tsx`);
  initial hydration and server data latency still affect the first visit.
- Legacy global CSS is imported per route from `src/`.
- `npm run qa:ci`, `verify:ci` and the nightly responsive QA run the browser
  QA against this app with the QA backend in `scripts/qa/`. Bundle budgets
  are `npm run budget:next`.
- Every page ships 149–214 KiB of gzip JavaScript and 30–62 KiB of CSS on
  first load. About 131 KiB of that JavaScript is React and the Next.js
  runtime, the same on every route; the rest is the hydrated legacy page
  shell and the route's own client components (measured on `/faq/` on
  2026-10-02). Server components remove only that rest: the help and legal
  pages went from 157.4 to 149.0 KiB. The budgets stop growth.
- The Vite application (`index.html`, `src/main.tsx`, `src/App.tsx` and its
  client router) is deleted. The Vite package stays as Storybook's bundler,
  configured in `.storybook/main.ts`; the owner decided on 2026-10-02 to keep
  it (see `docs/plans/nextjs-full-site-migration.md`).
