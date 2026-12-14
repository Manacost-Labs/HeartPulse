# Arena class statistics

> **Moved to hs-manacost.ru (2026-12-14).** The HearthPulse page this spec
> describes is no longer rendered: each old address answers one permanent
> redirect to its page on hs-manacost.ru
> (`docs/specs/external-page-redirects.md`). The `/api/winrates` data it reads
> stays on HearthPulse. The rest of this document is kept as the record of how
> the page worked; its page tests were removed with the pages.

The `/classes` view displays only validated responses from `/api/winrates` or
previously validated responses cached for the same account and source. Static
example percentages belong exclusively to Storybook fixtures. The existing
server subscription checks and browser permission gate remain authoritative.
The Next.js route server-renders the public heading, the description and the
open slice of the ranking (see below); account identity, subscription state
and anything beyond that slice are never embedded in shared HTML. The browser
loads statistics only after entitlement or administrator access succeeds.

Ranking meters use the actual 0–100% winrate, including a zero-width fill for
zero wins. The page ends with the ranking: there is no chart disclosure under
it (removed in E22 D1; the shared bar chart stays for other pages).
Class icons, ranking order and loading/error/retry states remain in the compact
ranking; unavailable sample counts are explicit rather than shown as zero.

The view distinguishes initial loading, real results, an empty dataset, a
failed request with no usable data and stale real data. A stale notice means
that the latest update could not be confirmed, the server reports a fallback,
or the dataset timestamp is over six hours old. The visible source and update
timestamp describe the displayed dataset. Missing timestamps are explicit.
Empty and error states contain no fabricated rankings. A retry button requests
the source again; old requests cannot update the view after account changes or
unmounting.

Cache keys use `arena-classes:v3:<account>:<source>`. Entries expire after six
hours; the unscoped legacy keys are not reused. Invalid payloads, including the
former `initial` dataset, never enter the cache. HTTP 401 or 403 clears the
account's source entry and removes its displayed data. Storage failure does not
prevent network loading. A 304 without valid cached data retries without an
ETag; stale cache headers on a 304 remain visible as stale.

The deterministic client tests cover outage without cache, empty data, fresh
data, stale fallback, account isolation, cache expiry, authorization rejection,
304 recovery and invalid responses. Storybook covers each rendered state and
the retry action at desktop and mobile widths.

The module now also owns the page presentation shared by Vite and Next.js.
Its lazy JavaScript chunk is capped at 10,000 bytes. The remaining Arena route
stays capped at 73,675 bytes.
Vite uses explicit chunk ownership so the module cannot absorb a shared React runtime
and enter the initial dependency graph. The
[Rollup chunk contract](https://rollupjs.org/configuration-options/#output-onlyexplicitmanualchunks)
applies to the function form of `manualChunks`.

The Next page also permits a verified administrator without an Arena
entitlement, matching the protected Express API. Anonymous visitors do not
request the protected statistics endpoint.

## Open slice for guests and robots

`GET /api/winrates/public-teaser` (no access guard, default HSReplay source
only) answers with `{ updatedAt, source, classes: [{ place, id, name, winrate,
sample }], sampleUnit }`. `winrate` is rounded to 0.1 percentage point, `sample`
is the class sample size (`null` when the source gives none) and `sampleUnit`
says what it counts: `drafts` for HSReplay (`num_drafts`), `games` for
Firestone. `source` is «HSReplay» or «Firestone». The Next route renders it as the
page's content right after the H1 (#410) for everyone who has no access, with
the same HTML for guests and robots and no subscription gate over it. The
closed part is the last column («Ещё», hatched, behind a lock button that opens
the subscription offer); the column and its lock carry `.paywalled-classes`. A
subscriber gets the full ranking in its place once its data has arrived, so the
page does not shift. Without a snapshot the page shows the full ranking behind
its gate as before. Per-card and per-period breakdowns, history, comparison and
any finer winrate stay closed and never reach the HTML, the RSC payload, the
JSON-LD or the projection. The full `GET /api/winrates` is unchanged. Details
and tests: `docs/specs/seo-foundation.md`, section «Открытый слой и платная
разметка».
