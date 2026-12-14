# Battlegrounds builders

> **Moved to hs-manacost.ru (2026-12-14).** The HearthPulse pages this spec
> describes were no longer rendered: each old address answers one permanent
> redirect to its page on hs-manacost.ru
> (`docs/specs/external-page-redirects.md`). The `/api/bg/tier-lists` data stays
> on HearthPulse. The rest of this document is kept as the record of how the
> pages worked; its page tests were removed with the pages.

## Objective and acceptance

The strategy and tier-list builders use HearthPulse's parchment, burgundy and
brass controls. Their existing subscriber routes, live card pools, saved quick
slots, annotations and PNG/WebP exports remain available.

- Search and filters initially render at most 60 catalog cards; more cards are
  available explicitly. Searching does not rebuild unchanged tier rows.
- A card can move to any tier with a native control, including on touch devices
  and with a keyboard. Strategy cards fit all five columns without overlap.
- Local drafts survive reloads and navigation. Undo recovers an accidental edit
  or clear. Invalid or obsolete cards in drafts are ignored. The strategy
  editor saves nothing until it has read the stored draft, so board controls
  used while the library loads cannot overwrite it.
- On mobile, Library and Board buttons switch the visible panel and show the
  number of placed cards, without scrolling past the entire catalog. The board
  appears before quick slots and community slots. Switching brings the selected
  panel into view below the sticky controls.
- Guided tours retain all seven steps on mobile. While a tour is open, both
  editor panels are visible so discovery and highlighting work. Closing the tour
  restores the selected panel without changing the draft.
- Export reports unavailable images and never silently omits a placed card.
  Export feedback is separate from draft-save feedback.
- Both builders fill the available desktop workspace beside the site sidebar,
  including ultrawide screens. The strategy heading is
  «Конструктор стратегий Полей сражений».
- Desktop library width is adjustable with a range, draggable divider or arrow
  keys. Width persists locally; narrow screens keep the tabbed layout. Library
  search, width and filter controls stay outside the independently scrolling
  catalog. No sticky overlay may obscure their touch targets.
- Strategy boards support 1–10 rows of five slots. Reducing rows preserves every
  card and repacks displaced slots; the minimum row count fits all placed cards.
  Rows and grid visibility participate in draft restoration and undo. The visible
  grid matches slot centers; exports retain the selected rows and grid.
- Workspace and export controls appear above the board. Mobile Board navigation
  brings the actual canvas into view below the sticky controls.
- Desktop and mobile views have no horizontal overflow, unreadable controls or
  editor errors. Unmounting stops the editor's global listeners and timers.

## Tier builder on VaryloUI (2026-10-21)

`/battlegrounds/tier-builder/` no longer runs the classic
`hero-tier-builder.js`. Its board is the vendored VaryloUI `gaming/tier-list`
(`src/features/BattlegroundTierBuilder.tsx`, a chunk of its own loaded by
`apps/public-web/ui/lazyBattlegrounds.tsx`), restyled through
`src/shared/ui/varyloParchment.css`. What it keeps:

- Data: the classic runtime `/bg-legacy/shared.js`, `tier-data.js` and
  `accessories-data.js` still loads the synchronized minion, trinket and hero
  pools with their bundled fallbacks; spells and English names come from the
  same `/api/battlegrounds-*` reads. Cards and filters live in
  `src/modules/battlegrounds/model/tierBuilder.ts`.
- Saving: the same browser draft `hearthpulse-tier-draft-v1`
  (`{ version: 1, draft: { POOL, S, A, B, C, D } }`), restored through
  `restoreTierPlacements`, saved 250 ms after a change and on unmount, with the
  same undo history and status texts. The export background choice keeps
  `hero-tier-builder-background-mode-v1`.
- Saved tier ids the current pool does not know stay in the stored draft, in
  their tiers, while other cards change: a trinket or spell source that failed
  or fell back for one visit hides its cards only until it recovers.
  «Все в пул» lets go of them too. Undo history entries are the draft read back
  against the pool, so undo after «Все в пул» returns to the earlier board.
- Export: «Скачать всё PNG/WebP» draws the same 2400 px image of every
  non-empty tier; VaryloUI adds copy as text and JSON download.

What changed: cards move by mouse drag, long press on touch, or the keyboard
(Space picks up, arrows move, Space drops, Escape cancels) instead of the
per-card tier select and arrow buttons. The pool is the last row of the tier
list; it shows 60 filtered cards with «Показать ещё» and scrolls inside, so
the tiers stay within reach while dragging. The per-tier PNG/WebP buttons, the
cards-per-row slider and the mobile Library/Board switch are gone; on a phone
the type, level and size filters start folded. The sidebar divider of the
classic workspace applies only to the strategy builder now.

## Implementation and ownership

New editor behavior belongs to `src/modules/battlegrounds`, exposed through its
`public.ts` and a versioned bridge to the two classic scripts in
`public/bg-legacy/`. `src/features/Battlegrounds.tsx` owns composition and the
static markup. Editor styles remain scoped to `.strategy-builder-page`; the
public content width is owned by `src/battlegrounds-shell.css`. No dependency,
API, permission, deployment infrastructure or subscription changes are required.

The separate [Manacost MCP](https://github.com/Manacost-Labs/mcp) owns server-side
PNG tools `render_battlegrounds_strategy` and `render_battlegrounds_tier_list`.
They resolve original cards from Koloda by ID, return native MCP image content
and do not write browser drafts or bypass this site's subscriber access rules.

Classic asset URLs remain stable. If a previously opened route loads a new
script without its versioned bridge, the script reloads the page before opening
an editor. Already saved local drafts survive that refresh. The refresh uses
the standard [Location.reload](https://developer.mozilla.org/en-US/docs/Web/API/Location/reload)
API; it does not request a browser-specific cache bypass.

Use typed contracts and native DOM controls, matching the existing
`legacy/heroRosterBridge.ts` install pattern. Escape card names and use
`textContent` for new labels. Tests belong in `tests/`, registered exactly once.

## Work and verification

1. Reproduce editor interaction and layout issues locally with bundled card data.
2. Add focused model tests, implement bounded catalog rendering and draft/undo
   lifecycle, then verify search, moves, reload and undo.
3. Apply the existing site palette and compact responsive layout; verify both
   builders in Chrome at desktop and mobile widths, including PNG/WebP export.

Commands: `npx tsx --test tests/battleground-builder-workbench.test.ts`,
`npm run test:registry`, `npm run lint`, `npm run lint:architecture`,
`npm run security:semgrep`, `npm run build:static`, `npm run build:next`,
`node --test tests/battleground-builders-browser.test.mjs`, `npm run test:storybook`,
`npm run build-storybook`.

## Draft contract

Drafts are local to this browser and versioned separately for each editor.
They are not account storage or publication. Only placement identities, slots,
row count, grid visibility, highlights and annotations are saved; no
credentials, paid statistics or library payloads are copied. Storage failures
keep the in-memory editor usable and must be communicated by the editor.

## Open builds (`/battlegrounds/tier-list/`, `/battlegrounds/strategies/`)

Since E21 R7 (#442) both pages publish their builds to every visitor in the
server HTML; the interactive tier lists, the strategy builder and the closed
statistics keep requiring the `battlegrounds` entitlement.

Express answers `GET /api/bg/tier-lists/public?list=compositions|strategies`
from `server/battlegroundBuildsPublicRoutes.ts`. The source and its base slice
are fixed by the server (`compositions` is the HSReplay list, `strategies` the
Firestone list, both read from the loopback Battlegrounds service without
`mmr` or `timeRange`); `source`, `mmr`, `timeRange` or another `list` is a 400.
The projection (`server/battlegroundBuildsPublicProjection.ts`) copies fields
by name (an allowlist):

- build: `key`, `tier`, `title`, `description` (the conditions for going into
  the build), `difficulty`, `archetype`;
- open figures of the base slice: `avgPlacement` (1..8, two digits) and
  `popularity` (percent, one digit), `null` when the source has none (HSReplay
  gives neither today);
- minions: `coreCards` (up to 6) and `additionalCards` (up to 8, the example
  board) with `dbfId`, `cardId`, `name` (Russian), `image` (same-origin
  public-resource path), `frame` (the framed render, same origin) and `text`
  (the card's own text, plain): public facts of the card that the tier list's
  strategy card and its lightbox show (fields added for the guest tier list,
  additive);
- `updatedAt` (`fetchedAt`), `source`, `list`.

Closed and never copied: sample sizes (`games`), `firstPlace`, the placement
distribution, top-four and first-place popularity, confidence intervals, other
rating ranges, trinkets by range, the fork analysis, `whenToCommit` and the
card-level figures. A row with no key, no name or no key minion is skipped.
The route has its own store per list (five minutes, own ETag) and answers a
failing source in this order: the stored projection with `warning: "stale"`,
the last raw answer kept on disk (`os.tmpdir()/hearthpulse-bg-builds-public`)
projected again with `warning: "fallback"`, and else a 503 with `Retry-After`
(never a 502 or an empty list). `/api/bg/tier-lists` and `/api/bg-comps` stay
behind the access guard.

The Next pages read the list anonymously
(`apps/public-web/lib/publicBattlegroundBuilds.ts`, keeping the last good
list of the process and re-parsing field by field in
`publicBattlegroundBuildsData.ts`). The tier list is prerendered (ISR five
minutes); the strategies page stays rendered per request, because its robots
policy depends on the query. The strategies page renders
`BattlegroundBuildsPublicList`: tiers S to D, each build with its title, facts
(tribe, difficulty, average place, popularity), conditions, key minions,
the rest of the example board and a link to `/battlegrounds/tier-builder/`.
Firestone names and describes its strategies in English. The page writes a
name the way the HSReplay compositions read («Mech APM» → «Механизмы: APM»,
`apps/public-web/lib/publicBattlegroundBuildTitle.ts`: the tribe, then the build
from a glossary, an unknown build keeping its source spelling); the same name
goes into the JSON-LD and into the tier list's Firestone source. The tribe of
the name is the fact «Тип» (the source's archetype is used when the name has
none). An English description is not body text: it waits in a collapsed
`<details>` «Описание из Firestone (на английском)» with `lang="en"`; a
Russian one stays a paragraph.

The tier list renders the subscriber's tier list itself
(`src/features/BattlegroundTierList.tsx`, moved out of the monolith) on the
open builds, through `apps/public-web/ui/BattlegroundTierListOpenView.tsx`: a
tier-list source whose `peek` answers the HSReplay compositions in the server
render, and whose Firestone slice is read from the open `list=strategies`
projection when the viewer picks that source. The view starts on «Стратегии»
with HSReplay (the subscriber's view starts on «Существа»); the tabs
«Существа», «Заклинания» and «Аксессуары» stay in place with a lock
(`.paywalled-builds`) that opens the inline subscription offer, and their
protected lists are never requested. Each tier shows its first page (6
strategies, the rest with «Показать ещё»), except tier S, which is printed
whole: its builds lead the page and the description names them. The server
render ignores the address and applies it after hydration; the toolbar's time
is written in Moscow time («МСК»), so server and browser print the same text.

A guest, a robot and a signed-in visitor without a subscription get the same
HTML; a subscriber keeps the open view on screen until the paid chunk has loaded
and the paid view replaces it in one render. A failed read never turns into an
empty page: the page uses the last good list of the process, and with none the
tier list's regeneration throws, so Next keeps the copy it has (the strategies
page, which has no copy to keep, says the builds are temporarily unavailable;
the tier list's build copy shows its toolbar and that notice).
Only the build, which has no Express, renders without the list.

JSON-LD: `ItemList` of the printed builds (anchors `#build-<key>`; on the
tier list `printedOpenBuilds`, the builds its server HTML holds) and a
`Dataset` with `isAccessibleForFree: false` and `hasPart` pointing at
`.paywalled-builds`, the closed part (the strategies page's note under the
list, the tier list's locked tabs). The strategies page is a `CollectionPage`
for that reason (it names the printed list). Production observer entries
`battlegrounds-tier-list-open-builds` (`.bg-tierlist-strategy`) and
`battlegrounds-strategies-open-builds` (`.bg-builds-public article`) check the
open builds.

Warm-up and edge rules for both pages are handled by the final E21 slice
(#476): the page paths are `/battlegrounds/tier-list` and
`/battlegrounds/strategies`; the tier list's warm-up marker is
`bg-tierlist-strategy__cards`.

## Default list and the lobby picker (`/battlegrounds/lobby/`)

The tier list opens on Firestone's strategies for a guest: they carry the
base-range average place, shown large beside the build's name and coloured by
its quarter of the list (`src/features/battlegroundPlacementBands.ts`). Both
open lists come with the page (HSReplay's compositions are the second source of
the same tab); the description of the page names tier S of the Firestone list.

The open projection also carries each card's minion types (`races`: the known
codes, `ALL` for every type) and tavern tier (1–7): public facts of the card.
`/battlegrounds/lobby/` (ISR, five minutes; free, `entitlement: null`) prints
every Firestone build as a row, best average place first. In the browser the
visitor picks up to five types of the lobby (`?tribes=DEMON,DRAGON`, not
indexed); a build is open when each key minion has a picked type (a minion of
several types needs one, of every type or none needs nothing), the rest fold
under «Недоступны в этом лобби» (`src/features/battlegroundLobby.ts`). The
«Пул существ» tab reads the library's open minion listing and shows the picked
types' minions and the ones without a type, by tavern tier.

## Build pages (`/battlegrounds/builds/<name>/`)

Each open Firestone build has a page: its key without the source prefix
(`firestone-demon-self-damage` → `demon-self-damage`,
`src/features/battlegroundBuildPaths.ts`); other keys have none. The page (ISR,
five minutes; 404 for a name no build has) prints the Russian name, the tier,
the average place coloured by its quarter of the list, the popularity and the
difficulty, then «Путь к сборке»: the key and additional cards grouped by the
tavern tier they are bought at, the key ones marked. «Как играть» shows
Firestone's community tips: the server reads Firestone's open
`bgs-comps-strategies` file (`server/battlegroundBuildTips.ts`) every six hours
in the background, keeps the last good copy, and the open strategies carry up
to three English tips of their build (author, «когда переходить», text, date),
matched by name. The tier list, the hub and the lobby link the builds there.
The closed figures (first places, top-4, sample size) stay in the subscriber's
tier list.

## Boundaries

Always validate restored placements against the current card pool and preserve
existing URLs and access checks. Production integration needs the owner's
explicit authorization. Never modify sibling worktrees or user sessions.

## Verification evidence (2026-10-11)

The shortened strategy heading and full-width shell are checked by
`tests/next-bg-builders-browser.test.mjs` at 3560, 1440, 390 and 320 pixels.
Chrome DevTools review confirms 3262 pixels of content in a 3302-pixel workspace
at 3560×1942, with no horizontal overflow in either editor or at 390×844.

The release suite exposed a flaky archetype-fixture click after the responsive
viewport checks. Its locator now waits for stable bounds before the same native
click, as specified by [Puppeteer's interaction contract](https://pptr.dev/guides/page-interactions).
No archetype product behavior or assertion is changed.

- Seven model tests cover row resizing, grid centers, bounded paging, history,
  valid tier identities, occupied
  slots and validated strategy drafts. Existing hero and accessory contracts pass.
- The built Next.js browser test uses the subscriber QA fixture at 1440×900 and
  390×844. It checks 60-card paging, row reuse while searching, native tier moves,
  reload restoration (including loading a new asset from an old route bundle),
  undo after clearing, double taps, keyboard movement,
  readable catalog names and bringing the mobile board into view,
  non-overlapping strategy cards and PNG/WebP signatures for both editors.
  Additional assertions cover divider dragging and keyboard resizing, safe row
  reduction, restoring row count and toggling the aligned grid.
  A target-size audit verifies that catalog scrolling does not obscure filters.
- The existing guest/subscriber browser contract still checks access boundaries,
  anonymous SEO and image exports. Subscriber interactions now use the visible
  mobile panel and native tier selector.
- Mobile browser tests open and dismiss both seven-step guided tours, preserving
  the selected panel. The full observatory also checks tour navigation and
  contrast, including the muted board hint and community-card counts.
- An unavailable-art fixture verifies that export reports failure, restores its
  button and does not download an incomplete board. Draft status cannot overwrite
  that error.
- TypeScript, architecture/catalog, test registry, documentation, static/Next.js
  builds, Storybook checks/build and selected-source Semgrep pass. Classic editor
  JavaScript is scanned explicitly because the standard changed-source wrapper
  excludes `public/`.
- React Doctor reports two existing host warnings: transition-all and function
  complexity. Both occur in unchanged code; no new diagnostic is attributed to
  workbench behavior.

Chrome DevTools MCP also reviewed both built routes with local bundled minion
art at desktop and mobile widths. Native tier selection, panel switching,
card placement, accessible control names and horizontal overflow were checked.
No editor exception or card-image request failure was observed. The subscriber
QA fixture deliberately requests a missing avatar, and the host emits an existing
unused CSS-preload warning; these are outside the editor changes. An unthrottled
local tier-builder trace measured LCP 229 ms and CLS 0.01; these are laboratory
observations, not real-user guarantees.

Browser checks use isolated local sessions and test catalog responses. They do
not prove production API availability or real-user performance. Production
integration and deployment follow the owner authorization and immutable release
contracts in `DEPLOYMENT.md`. A failed release uses the existing previous-release
rollback; browser drafts and shared server data are preserved.
