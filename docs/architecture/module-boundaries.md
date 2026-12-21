# Module boundaries

The domain-independent entity JSON-LD graph builder lives in
`shared/entitySeoStructuredData.ts`. Express SEO routes and the Next.js
Battleground detail pages compose their own public entity data through it,
keeping canonical and breadcrumb structure consistent across renderers.

`server/modules/battlegroundLibrary` owns anonymous card-detail projections
for base, additional and archive categories. The public routes expose bounded
identity fields; paid statistics remain behind the existing authorization API.
`apps/public-web/lib/battlegroundLibraryDetailRoute.tsx` composes their shared
Next.js metadata, canonical redirects and JSON-LD for current and archive URLs.

## Public navigation

`src/modules/deckBuilder/public.ts` owns the anonymous constructed-deck
workbench at `/standard/deck-builder/`: selection rules, catalog validation,
filter lifetimes, responsive gallery and Koloda tile rows. The Next client
composition injects existing deckstring encoding, size policy and Deckview
rendering. The module owns nested Zilliax/E.T.C. sideboards, bounded code
presentation, lazy public game-rule reads and Rune/Tourist selection policy.
Catalog request cancellation lives in `useDeckCatalog`; legality metadata and
Rune state live in `useDeckLegality`. No administrative resolver or permission
gate enters this module.
The existing administrative `/deck-builder/` keeps its separate owner.

`apps/public-web/ui/PublicNavigationLayout.tsx` composes the persistent public
menu and one shared viewer-access provider in the Next root layout.
`src/app/shell/PublicNavigationController.tsx` owns drawer/group state and the
existing navigation UI, with its menu feedback (pressed link, compact rail
preference, tooltip, patch badge, drawer gesture) in sibling `src/app/shell`
hooks; the header palette (`src/components/globalSearch/`) reads the route
definitions of `src/app/routing` and the public search and archetype teaser
APIs, and reuses the vendored Valyro `useListNavigation`. `PublicPageShell`
owns only route-specific surfaces, utility header and content, with standalone
navigation for isolated previews.
A narrow context reports each page's update timestamp to the persistent menu.
Page data stays in route/domain loaders; the layout adds no domain-wide barrel.
`PublicNavigationBridge` adapts existing callback navigation and real public
anchors to App Router, guarded by the canonical route-ownership policy.
Framework-independent prefetch freshness, bounded markers and cancellable intent
live in `src/shared/navigation/routePrefetch.ts`, with injected router, permission
and timer ports. DOM eligibility, connection reads and React transitions stay in
the Next adapter. `src/shared/ui/NavigationProgress.tsx` owns only delayed status
presentation, so changing feedback does not alter route or access policy.
Its scoped stylesheet is included by `src/index.css`, already loaded by the
persistent layout, to avoid an extra render-blocking request on every route.

## Public home

`src/modules/home/public.ts` owns the home summary presentation, article
teasers and navigation sections. The Next home route
(`apps/public-web/app/page.tsx`) loads the anonymous summary and articles on
the server. Authentication stays in the browser through the Express APIs.

## Cosmetics catalog

`src/modules/cosmetics/public.ts` owns the public catalog filter and request
contract used by the React view and the Next.js listing routes.
`src/features/Cosmetics.tsx` remains the transitional presentation owner;
Express still owns `/api/cosmetics/*` and the Next composition owns only HTML.
The JSON-LD graph of a cosmetics detail page is built by
`shared/cosmeticsSeoStructuredData.ts` (cosmetics routes, section names,
identifiers) on top of the domain-independent entity builder; the Next page and
`server/cosmeticsSeoRoutes.ts` both use it.

Titles and descriptions of detail pages (cards, cosmetics, Battleground cards,
guides) are built by `shared/entityPageTitles.ts`: one ladder of variants that
fits 60 characters, shared by `server/*SeoRoutes.ts`, the Next.js metadata and
the browser views, so the three renderers cannot drift apart. Root `shared/`
holds contracts common to Express, Next.js and the browser, not `src/shared`.
It cannot import `src/` (the server must not), so its length limits and
`fitMetaDescription` live in `shared/metaText.ts`, kept equal to
`src/shared/seo/metaDescription.ts`, which the client-only code uses.

`shared/deckstring.ts` is the only reader and writer of deck codes in the
server and the browser. It adapts `@manacost-labs/deckstrings`: the package
refuses damaged codes and orders the cards of several sideboards by owner,
while the site opens such codes and keeps its stored codes byte for byte.
Browser code and the server outside `server/modules` import the adapter, not
the package. Server modules cannot import root `shared/`, so composition passes
them the reader; `chatCommands` writes plain card lists, for which the package
gives the same code, and calls it directly.

## Editorial articles

`src/modules/articles/public.ts` owns the public article listing, filters,
vote controls and subscription-aware article links. The Next.js page
(`apps/public-web/app/articles/page.tsx`) imports the three legacy stylesheets
the listing needs. Arena pages remain in `DeferredRoutes.tsx`. Request handling
stays in the existing Express article API; the client module contains only
presentation and its narrow API adapter.
Generic breadcrumbs and section banners are shared UI primitives under
`src/shared/ui/EditorialRouteChrome.tsx`. The single loading state of a data
section is `src/shared/ui/LoadingSurface.tsx` (a view imports its
`LoadingSurface.css` next to it; the pulse keyframes are global), and
`src/shared/ui/useViewerTimeZone.ts` keeps dates in server-rendered views
identical between server and hydration.

## Public contests

`src/modules/contests/public.ts` owns the public contest list and participation
UI. `src/features/Contests.tsx` re-exports this component; the administrator
workspace stays in that feature until its separate migration.
The module calls the existing Express contest API and depends only on the
identity and subscription public contracts for participation state.

## Battlegrounds builder workbench

`src/modules/battlegrounds` owns bounded editor catalogs, validated browser-local
placements, undo history and classic editor session lifetimes. `public.ts`
exposes the versioned workbench port; `public.css` exposes scoped editor styles.
`src/features/Battlegrounds.tsx` composes markup and classic script loading and
must dispose its mounted root. Classic scripts keep rendering and export wiring;
they consume the module port and stop their global listeners and animation frames
on unmount. The draft and interaction contracts are documented in
`docs/specs/battleground-builders.md`.

## Battlegrounds library controls

The Battlegrounds client module owns compact library controls. The legacy
listing supplies catalog state, navigation and selection callbacks; the control
view performs no data requests or permission checks.
The surface reuses the site's timber border asset, renders the seven tavern-tier
badges with accessible button names, and clips creature icons to circular badges.
These presentation rules preserve the library query and pool membership contracts.
The same module owns the injected browser-memory library resource and its React
observer. The legacy listing supplies transport and normalization; Next composition
supplies the viewer scope after the permission gate. Scope changes invalidate
cached and pending reads, and disposed observers ignore late results.

## Battlegrounds minion type icons

`src/modules/battlegrounds/public.ts` exposes the Russian-name and slug icon
mappings owned by the Battlegrounds module. The library and card detail views
consume this contract so new minion types keep consistent icons.

## Analytics surfaces

`src/shared/ui/analytics/` owns domain-independent SVG charts, observed scales,
keyboard selection, TanStack row models, native-table surfaces and browser-local
PNG/SVG/CSV export. Views import individual components rather than an eager
application-wide barrel. Native-table surfaces preserve domain-owned pagination
and sorting; they export the rendered rows and label that scope explicitly.

`src/modules/battlegrounds/model/heroAnalytics.ts` normalizes hero values and
tavern distributions. Its `ui/HeroAnalytics.tsx` composes shared charts and
tables behind explicit exports in `public.ts`. Minion statistics of the library
detail page come from `server/modules/battlegroundLibrary/minionStats.ts`,
which validates the hs-data-api answer in `minionStatsContract.ts`. The browser
mirror of that response and its request live in `model/minionStats.ts` of this
module; the view model and VaryloUI presentation live in
`src/features/BattlegroundMinion*`, because modules may not import `src/vendor`.
Legacy Battlegrounds views own loading, tabs and permission checks. Analytics
adapters perform no requests and introduce no new access path.

## Purpose

The constructed-cards client module owns catalog URL state and API query
construction. Its legacy feature entry re-exports the public module contract
for existing callers; server and browser adapters share the same pure model.
The module also owns catalog URL/history synchronization, debounced request
lifecycle and bounded idle warming through injected transport ports. The legacy
feature composes the presentation from the Next.js server seed.
Responsive thumbnail selection and observer lifetimes belong to
`src/modules/constructedCards/model/galleryImageLoading.ts` and
`galleryImageObserver.ts`; the legacy image composition owns markup and React refs.
Its declared `public/index.ts` entry separates gallery loading from the existing
presentation/hooks barrel, keeping image code out of unrelated initial bundles.
The inventory declares it as `publicIndexEntry`; validation requires that exact
canonical regular file and does not permit imports from other internal paths.
The legacy image adapter owns the platform CDN retry, including pre-hydration
failures; it adds no selection policy. The module stylesheet enters through
`public.css`, keeping the catalog's existing CSS request graph.

The constructed-card module also owns case-normalized facet values and the
Koloda tile presentation. Legacy catalog composition supplies public tile/art
URLs, card names and mana; the module renders a readable fallback on image failure.
The Next catalog seed preserves only the public tile and horizontal image fields.

The Battlegrounds module owns hero-tier cache lifetimes and mounted-consumer
retry scheduling and the React subscription hook. The legacy feature
(`src/features/Battlegrounds.tsx`) injects live API and local snapshot loaders;
it retains source normalization and rendering while consuming the module's
public resource contract. Disposing a view stops its timers and callbacks.

`src/modules/adminWorkspace` owns the tab-wide cache of admin section data
(`useAdminResource`, `invalidateAdminResources`, `prefetchAdminResource`) and
the shared look of section content. Modules may not import `src/vendor`, so
the Valyro console frame (`AppShell`, `Sidebar`, `CommandPalette` under the
`manacost` theme) lives in `src/features/adminConsole/`, which also owns the
section list, URL parsing and the section containers (`sections/`), each
owning its state; `src/features/Contests.tsx` keeps access, history and the
toast. `src/modules/adminCrm` reads through the same cache
([admin console](../specs/admin-valyro-console.md)).

`src/modules/arenaClasses` owns validated class statistics, account-scoped
browser caching, request lifecycle and ranking presentation. The Arena classes
page composes this module with its permission gate and page chrome; the page
shell shows only the update timestamp.

`src/modules/arenaTierList` owns the shared Arena tier-list source and card-data
contract plus an account-scoped browser client, companion-card filter and React
loading hooks with response validation, ETag refresh and stale fallback. The
Next.js page composes the Arena presentation of `DeferredRoutes.tsx` through a
client adapter (`apps/public-web/ui/TierListPageClient.tsx`). Class/search and
rarity/mana controls plus tier badges are module-owned UI; the legacy view
supplies state, result counts and callbacks. Card grids and source switching
remain in the legacy presentation.

`src/modules/arenaLegendaries` owns the Arena legendary-group response types
used by the Next.js page. The client request, response validation,
account-scoped cache and React loading live here. The page composes the legacy
presentation through a client adapter
(`apps/public-web/ui/LegendariesPageClient.tsx`); the presentation has not
moved into this module yet.

`src/modules/standardMatchups` owns the Standard matchup response contract
used by the Next.js page. The protected
account-scoped browser client also lives here, with response validation and
ETag refresh. React loading is account- and format-scoped. The module owns
the matrix model (`model/matrix.ts`: archetypes, pairs, confidence). Modules
may not import `src/vendor`, so the presentation over the vendored VaryloUI
`MatchupMatrix` lives in `src/features/StandardMatchupMatrix.tsx`. For the
same reason the adapter over the vendored ValyroUI `PageTransition`
(`ViewSwitch`, `useListTransition`, the route presets) lives in
`src/components/transitions/`; shared `RouteTransition` receives the entrance
keyframes from the navigation bridge instead of importing the presets. The page
frame, format switch and archetype overview temporarily stay in
`src/features/StandardMatchups.tsx`, which accepts the controlled client
without invoking its legacy browser cache.

`server/modules/accountSignIns` owns the read-only list of sign-in providers
linked to the current account (`GET /api/account/linked-providers`). It reads
only the provider column of the viewer's identities and maps storage spellings
to public names; linking itself stays with each provider's start route. The
account page in `src/modules/identity` cannot import the vendored Valyro
`BillingPlanCard`, so `src/features/AccountBillingPlanCard.tsx` wraps it and
the `/?login` composition supplies it through the identity module's
`AccountPlanCardSlot`; without it the module shows its own plain plate.

The player's statistics section `/me/` ([spec](../specs/player-stats-pages.md))
is owned by `src/modules/playerStats`: the address model, the cabinet API
client and hooks, and a vendor-free shell (`ui/cabinet/`) exported through
`public.ts`. `apps/public-web/app/me/` holds one route file per address and a
nested layout that keeps the shell mounted; a page that wants the Valyro views
of `src/features/playerStats` composes them in its `apps/public-web` page
component. Path-parameter patterns shared by the API, the module and the
Next routes live in `shared/playerCabinetIds.ts`. The server reads come from
`server/modules/playerGames` (`service/cabinet.ts`, `routes/cabinetRoutes.ts`)
on top of its statistics service; tracker events are read through the
ingestion repository's `getEvent`/`listEvents`, scoped by the session's account.

`server/modules/accountSessions` owns the current account's session list
(`GET /api/account/sessions`), the throttled activity record on `sessions`
(last seen, browser and system, coarse edge region; no IP address) and the
revocation of the account's other sessions. Composition supplies the current
session, the site CSRF rule and a rate limiter; the module's statements are
scoped by `user_id` and never rewrite the whole session table.

Application authorization owns protocol contracts and token policy separately
inside `server/modules/applicationAuth`. Composition injects the canonical
current-account resolver; the module rechecks eligibility when approving,
exchanging, refreshing and authenticating credentials. Tracker ingestion shares
this authenticator and cannot bypass account blocking.

This document is the architectural contract for new code and incremental
refactoring in HearthPulse. It defines ownership and dependency direction so the
application can be changed without first understanding a multi-thousand-line
file.

The migration is incremental. Existing routes and APIs stay available while
one independently deployable vertical slice at a time moves behind a focused
module boundary.

The checked inventory and owner lookup commands live in
[`module-catalog.md`](module-catalog.md). A new physical module is incomplete
until it has exactly one entry in `config/architecture-catalog.json`.

The decision and its trade-offs are recorded in
[`docs/decisions/002-domain-modules-and-documentation-contract.md`](../decisions/002-domain-modules-and-documentation-contract.md).

## Consolidated inventories

`config/module-boundaries.json` governs the resolved import graph, focused
commands and migration-area coverage. `config/architecture-catalog.json`
provides product ownership, routes and operational context. Every physical
module appears in both inventories. `lint:architecture` checks both the graph
and the independently ratcheted `config/architecture-debt.json`; moving an owner
must remove obsolete exceptions rather than increase the allowance.

Application route manifests, lazy loaders and history synchronization live in
`src/app/routing`. Identity owns login, profile and Telegram-link presentation;
subscriptions owns entitlement contracts. Reader continuation wraps the lazy
account route. Current public URLs, removed legacy pages, Cover continuation,
Patreon and Google/Discord/Yandex sign-in remain available as before the move.

## Core principles

1. Organize business behavior by domain, not only by technical file type.
2. Give every domain one owner and a narrow public contract.
3. Keep dependency direction one-way: `app -> modules -> shared`.
4. Separate orchestration, domain policy, external data and presentation.
5. Extract a complete vertical slice instead of moving unrelated helpers.
6. Preserve public URLs, API shapes, permissions and observable behavior during
   a structural migration.
7. Prefer explicit duplication inside two domains over premature shared code.
   Promote code to `shared` only after its domain-independent contract is clear.

## Target client structure

```text
src/
  app/
    providers/
    routing/
    shell/
  modules/
    <domain>/
      routes/
      model/
      api/
      hooks/
      ui/
      public.ts
      public.css  # optional eager style contract
  shared/
    api/
    config/
    lib/
    ui/
```

The folders are responsibilities, not a requirement to create empty
directories. A small module may need only `model/`, `ui/` and `public.ts`.
`public.css` exists only when application composition must load an eager style
contract without importing a module's private UI stylesheet.

### `src/app`

Owns application composition:

- providers and application-wide lifecycle;
- the route manifest and lazy route selection;
- shell layout and application-level error boundaries;
- wiring modules to platform dependencies.

It must not own card, deck, account, subscription or Battlegrounds policy.

### `src/modules/<domain>`

Owns one coherent user or business capability. Examples include constructed
cards, Battlegrounds, decks, profiles, subscriptions and editorial content.

- `routes/` composes a route from module parts and translates route parameters.
- `model/` contains pure types, validation, transformations and policy.
- `api/` owns requests, response validation, cache keys and transport errors.
- `hooks/` owns browser state and asynchronous UI orchestration.
- `ui/` renders typed data and emits user intent.
- `public.ts` exposes the smallest stable contract needed outside the module.
- `public.css`, when declared, is the only supported cross-boundary stylesheet
  entry and delegates to module-owned CSS. The constructed-card module exposes
  its catalog banner styles this way while its legacy route composition migrates.

Other modules must not import an internal path such as
`modules/cards/model/privatePolicy`. They use the narrow public contract. Avoid
an application-wide barrel that eagerly imports every domain or hides bundle
ownership.

### `src/shared`

Contains domain-independent platform capabilities:

- HTTP primitives and typed transport errors;
- generic accessible UI primitives;
- environment and runtime configuration;
- small language-level helpers with no feature ownership.

`shared` is not a dumping ground. Do not create catch-all `utils`, `common`,
`helpers` or `misc` modules. A candidate belongs in `shared` only when its name,
tests and contract make sense without referring to one product domain.

## Target server structure

```text
server/
  app/
    createApp.ts
    middleware/
    registerRoutes.ts
  modules/
    <domain>/
      routes/
      service/
      repository/
      model/
      schema/
      public.ts
  shared/
    auth/
    cache/
    db/
    http/
    observability/
```

The account-credentials slice lives in `server/modules/accountCredentials`.
Its HTTP router, service, code-issuance policy and SQLite repository own
registration/login. Composition injects delivery and the legacy account-insert
adapter to preserve profile, identity and contact side effects. It persists
only the affected account/code after SMTP, as specified in
[authentication persistence](../specs/authentication-persistence.md).

### `server/app`

Is the composition root. It creates infrastructure, registers middleware and
routers, and supplies dependencies. It does not implement domain decisions or
database queries.

### `server/modules/<domain>`

`constructedArchetypes` owns the per-format catalog snapshot cache and source
document guard. Composition injects the existing normalized source reader;
HTTP routes still own access checks and teaser serialization. Its public
cache contract includes bounded stale reads, coalesced background refresh,
source deadlines and invalidation of pending reads. The protected detail
handler owns compatible core/history/analysis projections
through injected reads; access guards and media enrichment remain in composition.
Legacy source normalization remains outside this extracted slice. See the
[operating contract](../runbooks/constructed-archetypes-performance.md).

`battlegroundLibrary` owns the anonymous minion/spell projection route. The
legacy catalog loader is injected, so this module cannot access protected
statistics or process-wide session state.

- `routes/` validates the HTTP boundary, applies authorization and serializes
  the response.
- `service/` implements use cases and domain orchestration without Express
  globals.
- `repository/` owns persistence and upstream-provider access.
- `model/` owns pure domain types and policy.
- `schema/` owns request, response and external-data validation.
- `public.ts` declares the route registration or service contract used by the
  composition root.

Dependencies such as databases, clocks, caches and provider clients are
received explicitly. Domain services must not reach into process-wide mutable
state when an explicit dependency can describe the contract.

## Dependency rules

Source imports follow these boundaries:

| Source | May import |
| --- | --- |
| `app` composition | `public.ts`/`public/index.ts`, `public.css`, `shared` |
| Module route | its hooks/services, adapters, UI and model |
| Module hook or service | its model and explicit ports |
| Module API or repository adapter | its model/schema and `shared` |
| Module UI | its model and `shared/ui` |
| Module model | other files in the same pure model |
| `shared` | other focused `shared` primitives |

Runtime calls may flow through an injected port to an adapter, but the pure
model does not import that adapter. Module composition selects the concrete
implementation.

The following rules are mandatory:

- Models do not import React, Express, DOM globals, routers or network clients.
- Views do not call raw `fetch`, databases or provider SDKs.
- Routes translate boundaries and compose behavior; they do not accumulate
  business policy.
- API clients and repositories validate untrusted external data before domain
  logic consumes it.
- Cross-module calls go through a documented public contract.
- Circular imports and domain-to-`app` imports are forbidden.
- A module may depend on `shared`; `shared` may not depend on a product module.
- Authorization remains visible at the server route or use-case boundary.

`npm run lint:architecture` analyzes the authored import graph and enforces
these rules. Runtime cycles are forbidden without exceptions. Any temporary
boundary violation or type-only cycle must exactly match
`config/architecture-debt.json` and include an owner, reason and removal
condition. New debt, drift and stale exceptions all fail the gate.

## File and change budgets

The CI ratchet in `scripts/check-module-size-budgets.mjs` prevents known
hotspots from growing. It is a migration ceiling, not permission to create new
large files.

Targets for extracted code are:

| Responsibility | Target |
| --- | ---: |
| Route entry or HTTP route adapter | below 300 lines |
| Model, API client, repository or service | below 250 lines |
| View component | below 500 lines |
| Application or server composition root | below 500 lines |

An exception requires a written reason in the task and the closest
architecture document. New behavior must not increase a ratcheted hotspot:
extract its owning slice first.

Keep a structural change independently reviewable:

- one domain slice per task;
- aim for no more than five authored files when practical;
- separate behavior changes from structural moves;
- lower the hotspot budget in the same change after an extraction;
- delete the old path only after callers and tests use the new boundary.

## Documentation contract

Documentation is part of the implementation, not follow-up work. Every task
states `Documentation impact` before editing: either the exact documents that
must change or `none` with a concrete reason.

[`docs/README.md`](../README.md) defines the single purpose of every
documentation directory. New ADRs belong only in `docs/decisions/`.

Use the owning document:

| Change | Required home |
| --- | --- |
| Module ownership, dependencies or application shape | `docs/architecture/` |
| Expensive or hard-to-reverse engineering decision | `docs/decisions/` |
| Public behavior, API, data or permission contract | `docs/specs/` |
| Production topology or deployed state | `docs/operations/` |
| Environment, cache, deploy, monitor or recovery procedure | `docs/runbooks/` |
| User- or maintainer-visible shipped change | a `changelog.d/` fragment |

Inline documentation has a different purpose:

- comment why a constraint exists, not what the next line does;
- record invariants, compatibility requirements and non-obvious security or
  performance trade-offs beside the code they constrain;
- add concise JSDoc to exported contracts when semantics, errors, side effects
  or ownership are not clear from the signature;
- do not preserve commented-out code or narrate obvious control flow.

Documentation and source changes ship in the same task and commit. A pure
internal refactor may need no new document, but the task must name the documents
reviewed and explain why their contracts remain accurate.

## Incremental migration workflow

For each hotspot:

1. Name the domain behavior and its current callers.
2. Record the current URL, API, permission, test and performance contracts.
3. Choose one narrow vertical slice and its public entry point.
4. Extract pure model behavior and cover it directly.
5. Move I/O behind an API client or repository boundary.
6. Reduce the original file to composition and delegation.
7. Verify compatibility, build output and relevant browser or endpoint signals.
8. Lower the line or bundle ratchet and update the owning documentation.

Do not begin with a shared abstraction. Begin with domain ownership; extract a
shared primitive only when multiple completed slices prove the same stable
contract.

## Definition of done for a module slice

- The domain and its public entry point are named.
- Dependencies follow `app -> modules -> shared`.
- Boundary data is validated and errors are explicit.
- Pure policy is directly testable without rendering the whole application or
  starting the full server.
- Public URLs, response shapes and permissions remain compatible unless a
  separately approved specification changes them.
- The original hotspot is smaller and its ratchet is lowered.
- There is no new catch-all helper folder or eager mega-barrel.
- `Documentation impact` is resolved; source, tests and docs agree.
- Focused tests, type checking, architecture lint and the production build pass.
- Runtime-visible changes receive the required browser or endpoint review.

Constructed card client routes belong to `src/modules/constructedCards`.
Its public contract validates identities and generates encoded links; shared
SEO policy only normalizes generic URL segments. Express and monitoring keep
runtime-specific adapters, checked against the same card URL specification.

The constructed-card server module owns public projections and the bounded
catalog/detail reader. HTTP adapters expose HTML and an allowlisted public JSON
read model. The frontend module exposes the identity presentation independently
of request state; the legacy feature composes it with existing interactive UI.

`apps/public-web` is a second composition root. Its server-only loader receives
the public Express projection; its client adapters compose existing card UI with
`src/app/shell/PublicPageShell.tsx`, and the FAQ and legal pages are server
components rendered inside the client `ui/PublicSupportShell.tsx`. The shell owns
navigation layout and focus/scroll behavior; domains retain their page content.
The composition root imports no database, credentials, Redis or background jobs.
Its TypeScript files import siblings with `./` and everything else through the
repository-root alias `@/<repository path>` (for example
`@/src/modules/subscriptions/public`), never through `../`. It reaches Express
over HTTP only and never imports `server/`; `src/`, `server/` and `shared/`
never import `apps/`. `tests/next-import-paths.test.mjs` enforces these rules.
Public navigation metadata lives in `src/app/routing/navigationDefinitions.ts`;
the page shell owns profile and mobile-menu focus behavior. Statistics query
policy/hooks and the public seed type belong to the card module. HTML entity
decoding is a domain-independent `shared/text` primitive.

`npm run lint:domains` enables strict TypeScript checks for the extracted Arena,
BG rankings, card and account slices. `lint:next` checks the isolated Next app;
its ambient types do not change the legacy server/test compiler contract.

The constructed-card server public contract `withCatalogCardMedia` attaches
Koloda catalog tiles to archetype analysis rows by card ID or DBF ID without
mutating statistics. Archetype HTTP composition injects the cached catalog
reader; the mulligan view reuses `ConstructedCardTile` through the client public
contract rather than duplicating its image/fallback presentation.

### `src/modules/constructedArchetypes`

Owns anonymous catalog reuse and independent core/history/analysis lifetimes,
section loading/error states, cancellation and synchronous hiding of protected
responses when access changes. The legacy page remains its presentation adapter;
Next composition keys protected detail mounts by viewer and entitlement. There
is no shared or persistent protected client cache.

The server `constructedCards` module owns separate public/full catalog readers,
statistics joins and the anonymous card projection. Legacy composition injects
catalog, patch, descriptor and cache-generation ports. Both result variants
share source catalogs, isolate their cached rows and honor parser invalidation.
Public identity does not depend on statistics or write statistics history.

### Battlegrounds minion board tokens

`src/shared/ui/minionBoardModel.ts` holds the pure Battlegrounds minion lineup
model, Companion 88×120 token geometry, stat shortening and accessible
labelling shared across client modules and `apps/public-web`.
`src/shared/ui/hprFinalBoard.ts` extracts visible `L PLAY` board state from
sanitized `.hpr` streams without reading hidden zones. `server/shared/minionBoard.ts`
holds the matching server metadata contract (`BoardCardMeta`, `MINION_KEYWORDS`)
and visible card-ID extractor for Express routes (equality with the client
keyword list is enforced in `tests/minion-board-model.test.ts`).
`src/shared/ui/MinionBoardRow.tsx` (with `minionBoardPreview.ts` and
`minionBoardSvg.ts`) is the reusable interactive lineup component used by
`/replay/<id>/` and the player cabinet
(`src/modules/playerStats/ui/MinionBoard.tsx`); `/embed/replay/<id>/` and
`/og/replay/<id>/` consume the same shared model and vector geometry via
`apps/public-web/lib/embedMinionBoard.ts` and
`apps/public-web/lib/ogMinionBoard.tsx`.
