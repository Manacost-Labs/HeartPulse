# Player statistics pages (`/me/`)

## Objective

A signed-in player opens a personal statistics section with its own address
per page, in the spirit of HSReplay «My Stats», instead of one tab of the
account page. Owner's decision of 2026-12-10: a separate section `/me/` with a
side navigation; account settings (subscription, sign-ins, contacts, decks,
the app's data export and deletion) stay on the account page `/?login`.
A public copy under `/id/<n>/` is not part of this version.

The data is the player's own games uploaded by the desktop tracker
([player game statistics](player-game-stats.md)); these pages add no upload
path and read only the account's own events.

Owners:

- `server/modules/playerGames`: the statistics, the game history, one game,
  per-hero and per-deck answers ([API](player-game-stats.md#cabinet-api)).
- `src/modules/playerStats`: client types, requests, hooks, the address model
  (`model/cabinetRoutes.ts`) and the section's vendor-free UI
  (`ui/cabinet/`): shell, side navigation, filters, header, states, Обзор.
- `apps/public-web/app/me/`: the Next routes; `ui/PlayerCabinetLayoutClient.tsx`
  composes the shell with `PublicPageShell` and the viewer's access.

## Why Next.js and a nested layout

The account page `/?login` and the public profile `/id/<n>/` are Next pages
of `apps/public-web` (README: every public HTML page is Next; new behaviour
goes into `src/modules/<domain>` behind `public.ts`). `/me/` follows them:

- One route file per address (`app/me/**/page.tsx`), so each page has its own
  URL, title, Back/Forward and code chunk, and the sessions that build the
  remaining pages each own their own route file and page component.
- `app/me/layout.tsx` holds the shell. A nested layout stays mounted while
  the visitor moves between `/me/` pages: the side navigation, the mode counts
  and the session state are loaded once, and only the page body changes.
- The section's UI lives in `src/modules/playerStats/ui/cabinet/` and imports
  no `src/vendor` kit (modules may not, `docs/architecture/module-boundaries.md`).
  A mode page that wants the existing Valyro-based views of
  `src/features/playerStats` (heat grid, deck cards, placement charts) imports
  them in its `apps/public-web` page component, the composition root, as the
  account page did through `AccountGameStatsSlot`.
- Viewer data is fetched in the browser from `/api/` and never rendered into
  server HTML (README «Rules»); the server render of every `/me/` page is the
  same anonymous shell with a loading state.

## Routes

All addresses end with `/` (`trailingSlash: true`); Nginx sends `/me` to
`/me/` and every `/me/…` address to Next with `noindex, nofollow` and
`Cache-Control: no-cache, no-store, must-revalidate`. Titles are
«{страница} — Моя статистика — HearthPulse»
(`apps/public-web/lib/playerCabinetMetadata.ts`, `robots: noindex, nofollow`).
Like `/?login`, the section is private and stays
out of the public SEO registry and the sitemap; the document caching list
(`documentCaching.mjs`) does not include it, so Next keeps `no-store`.

<!-- markdownlint-disable MD013 -->
| Address | Page | Built by |
| --- | --- | --- |
| `/me/` | Обзор | P1 |
| `/me/battlegrounds/` | Поля сражений | P2 |
| `/me/battlegrounds/heroes/<heroCardId>/` | one hero | P2 |
| `/me/standard/`, `/me/wild/` | Стандарт, Вольный | P3 |
| `/me/standard/decks/<deckId>/`, `/me/wild/decks/<deckId>/` | one own deck | P3 |
| `/me/arena/` | Арена | P4 |
| `/me/games/` | История игр | P4 |
| `/me/games/<gameId>/` | one game, with its web replay | P4 |
<!-- markdownlint-enable MD013 -->

Path parameters: `heroCardId` `[A-Za-z0-9_]{2,64}`, `deckId`
`[A-Za-z0-9_-]{16}`, `gameId` a tracker event UUID. The patterns live once in
`shared/playerCabinetIds.ts`, read by the API, the module and the routes.
Anything else answers HTTP 404 with the site's «Страница не найдена». For a
signed-in visitor's document the game and deck addresses also ask the
visitor's own API whether the item exists (`GET /api/account/games/<id>`
answering its 404 «Игра не найдена», the deck answer over all time with
`deck: null`) and answer 404 when it does not. Both run in `proxy.ts`
(`apps/public-web/lib/playerCabinetProxy.ts`, a rewrite to `/_not-found/`)
before rendering: the shell renders its page only in the browser, so a
`notFound()` of the page or of its metadata is never reached by the server
render and the document would go out as a 200. The read goes through
`lib/viewerSession.ts` (loopback only, the visitor's session and forwarded
address, three seconds); it decides the status only and renders nothing.
Without a session, for a client-side navigation or when the read fails, the
page renders and its own states apply. A hero without games is not a 404
(its empty state).

Every address and its query is built by `cabinetPath()` /
`cabinetHref()` in `src/modules/playerStats/model/cabinetRoutes.ts`; pages
never write `/me/...` strings by hand.

### Building a page

Each page owns its route file and one page component; nothing else in
the shell changes. A route file renders its `'use client'` component
(`apps/public-web/ui/PlayerCabinet<Name>Page.tsx`, composing
`src/modules/playerStats/public` and, if needed, the Valyro views of
`src/features/playerStats`). Read filters with `useCabinetFilters()`, data
with the typed hooks below, render `CabinetPageHeader` (the page's only
`h1`), `CabinetFilters`, `CabinetSection`s and the shared states.

### Filters in the address

Filters are query parameters, written with `history.replaceState` (a filter
change is not a Back step); a page number is written with `pushState`.
Defaults are left out, so the bare address is the default view. Unknown or
invalid values are ignored (the default applies), never an error page.

<!-- markdownlint-disable MD013 -->
| Parameter | Values | Default | Pages |
| --- | --- | --- | --- |
| `period` | `7`, `30`, `90`, `season`, `all` | `all` | every page |
| `duos` | `1` (Duos), `0` (Solo) | Solo on Поля сражений and hero; Solo and Duos on История | Поля сражений, hero, История (implies `mode=battlegrounds`) |
| `mmr` | `TOP_20_PERCENT`, `TOP_5_PERCENT`, `TOP_1_PERCENT` | `TOP_50_PERCENT` | Поля сражений, hero |
| `mode` | `battlegrounds`, `standard`, `wild`, `arena` | all modes | История |
| `class`, `opponentClass` | class keys (`MAGE`, …) | any | История |
| `hero` | hero card id | any | История |
| `deck` | deck id | any | История |
| `page` | 2, 3, … | 1 | История |
<!-- markdownlint-enable MD013 -->

`useCabinetFilters()` reads them (`useLocationSearch`, so Back/Forward and
other writers are followed) and returns `{ filters, setFilters(patch),
setPage(n) }`; `parseCabinetFilters(search)` and `cabinetQuery(filters)` are
the pure halves, shared with tests.

## Access, switch and states

The shell decides the state once per visit (and again when the session
changes), before a page body renders:

1. **Checking** — the session check (`usePublicAccess()`) or the mode counts
   are loading: the shell with its navigation and a body skeleton.
2. **Signed out** — no session: one card «Войдите, чтобы увидеть свою
   статистику» with «Войти» to `/?login&returnTo=<this address>`
   (`loginUrlReturningTo`), so the sign-in comes back to the same page and
   query. No statistics request is sent.
3. **Switched off** — `GET /api/account/game-stats/modes` answers 404
   (`PLAYER_STATS_ENABLED` is not `1`): «Статистика пока недоступна» and a link
   to the account page. The switch keeps its existing meaning; it is not read
   by Next.
4. **No games** — every mode count is 0: «Пока игр нет», what will appear (the
   three outline cards of the account page) and «Установить Hearthpulse»
   (`/download/`).
5. **Ready** — the page body. A mode without games still opens (its own empty
   state «В этом режиме пока нет игр»).
6. **Failed** — the counts request failed otherwise: «Не удалось загрузить
   статистику» with «Повторить».

Every page body has the same three states of its own data: skeleton while
the first answer loads (the previous answer stays on screen while a filter
change loads, `aria-busy`), an inline error with «Повторить» that keeps the
filters, and «За выбранный период игр нет» when filters leave nothing (with a
«Сбросить фильтры» link to the bare address).

## Layout and look

Same materials as the account page (`assets.md`, `design.md`
«Profile», [account page design](profile-workspace-design.md)): parchment
content, the large wooden frame (`/wallpaper/main-page-rail-border.png`,
8 px `border-image`, 6 px below 600 px) around each section, the site's
three-part section head (eyebrow with icon, HSDisplay title, one line of
description), Inter for data with tabular numerals, gold only for small
accents, green/red only for good/bad numbers. No white panels.

- **Shell** (`CabinetLayout`): a red tavern strip («Моя статистика», the
  account name and a link «Аккаунт» to `/?login`), then two columns from
  1024 px: the side navigation (14 rem, sticky) and the page body, which
  opens with the page's `CabinetPageHeader` (its only `h1`).
- **Side navigation** (`CabinetNav`, a `nav` «Разделы статистики»): Обзор,
  Поля сражений, Стандарт, Вольный, Арена, История игр, each with its mode
  icon and no count (`/modes` counts events: Standard and Wild share theirs
  and Arena's include run records); the current page (and its
  hero/deck/game sub-pages) is marked with `aria-current="page"` and the
  site's embossed plaque with a gold left rule. Plain links (`<a href>`): the
  public navigation bridge turns them into client navigations. The site menu
  marks only its own «Моя статистика» link on every `/me/` page, never
  «Главная» (`navigationPlace`: no mode, no item).
- **Phones and tablets (below 1024 px)**: the navigation becomes one row of
  chips under the header, scrolling sideways inside itself (never the page),
  with the current chip scrolled into view; every chip is at least 44 px
  high.
- **Filters** (`CabinetFilters`): one row of segmented controls under the
  page header — period always, Solo/Duos and the global bracket where the page
  passes them; wraps on phones. They are real buttons with `aria-pressed`.
- At 320, 390, 768 and 1440 px nothing overflows the page horizontally; wide
  tables scroll inside a labelled region.

## Pages

### Обзор `/me/` (P1)

Data: `GET /api/account/game-stats/overview?period=` (one request).

- Filters: period.
- «Режимы»: one card per mode, in the navigation's order, each a link to the
  mode page: Поля сражений (Solo; Duos as a second line when played) — games,
  average place, top-4 share, current rating and its change; Стандарт and
  Вольный — games, win rate, current rank (and best rank); Арена — runs,
  average wins, best run, game win rate. A mode without games in the period
  shows «Нет игр за период» and still links to its page.
- «Динамика»: the Battlegrounds rating line (`RatingTimeline` data shape) and
  the Standard/Wild rank line (`RankTimeline`), each only when it has at
  least two points; on phones they stack.
- «Последние игры»: the newest ten games of every mode, each a row linking to
  `/me/games/<id>/` (mode icon, class or hero, opponent, result or place, rank
  or rating after, date, «Повтор» when a web replay exists), and «Вся история»
  to `/me/games/`.

### Поля сражений `/me/battlegrounds/` (P2)

Data: `GET /api/account/game-stats?mode=battlegrounds&duos&mmr&period`.

- Filters: period, Solo/Duos, and the global bracket only while the answer
  carries the comparison (`global.availability: "available"`); the bracket
  changes nothing else.
- «Итоги»: games, average place, top-4 share (Duos: top 2), first places,
  current rating, its change and the best rating (each only when known), time
  played.
- «Распределение мест» (`PlacementBars` with the average marker) and «Рейтинг
  по играм» (`RatingTimeline`, at least two points) side by side from 1180 px.
- «Ваши герои»: a table of every hero of the answer — games, average place,
  top-4 (top-2) share, net rating, pick rate (only from games whose client
  reported the offered heroes); combat win rate by turn is on the hero page. Any
  number column sorts by a click on its header (`aria-sort`; the first click
  puts the best first, the next flips; a hero without the value stays last); the
  default is most games first. The whole row opens the hero page with the
  current period, Duos and bracket. A hero with fewer than three games is muted
  (`CABINET_LOW_SAMPLE`). With the comparison, average place and pick rate show
  their «в среднем по данным Hearthpulse» difference; without the subscription
  one note links to the account's access tab (`/?login#account-access`), a
  failing source says the comparisons are hidden. On narrow screens the table
  scrolls inside its own labelled region.
- «Последние игры»: the newest ten of `recentGames` as history rows
  (`CabinetGameRow`, linking to `/me/games/<id>/`), «Вся история» to
  `/me/games/?mode=battlegrounds&duos=0|1[&period=…]` (the history's bare
  address means both, so Solo is named).
- No games: «В этом режиме пока нет игр» when the account never played the
  mode, otherwise «За выбранный период игр нет» with «Сбросить фильтры».

Code: `ui/cabinet/CabinetBattlegroundsPage.tsx`,
`ui/cabinet/CabinetBattlegroundsParts.tsx` (numbers row, global note, heroes
table, combat columns), `model/cabinetBattlegrounds.ts` (sort, top-half share);
route boundary `apps/public-web/ui/PlayerCabinetBattlegroundsPages.tsx`.

### Hero `/me/battlegrounds/heroes/<heroCardId>/` (P2)

Data: `GET /api/account/game-stats/battlegrounds/heroes/<heroCardId>?duos&mmr&period`
(the mode answer limited to this hero plus `hero`); its games:
`GET /api/account/games?mode=battlegrounds&hero=<id>&duos&period` (first
page). A hero without games in the filters shows the empty state, not a 404.

- Header: the hero's name as the `h1` («Герой» until the answer names it) and
  «Все герои» back to `/me/battlegrounds/` with the same filters; filters as
  on the mode page.
- «Итоги»: the portrait, games, average place, top-4 (top-2) share, first
  places, net rating, «Выбор: N из M» with the pick rate; average place and
  pick rate compared when allowed.
- «Распределение мест»: `PlacementBars` with the global distribution beside
  each place when allowed (Solo only; Duos has none).
- «Победы в боях по ходам»: one column per tavern turn 1–15 on a 0–100% scale
  with the 50% rule, green at or above half, red below; a gold tick is the
  global value of the turn when allowed; a turn with fewer than three combats
  is pale.
- «Игры на герое»: the first 20 history rows of the chosen Solo or Duos; with
  more pages, «Все N игр» to
  `/me/games/?mode=battlegrounds&duos=0|1&hero=<id>[&period=…]`.

### Стандарт / Вольный `/me/<format>/` (P3)

Data: `GET /api/account/game-stats?mode=<format>&period` and, for the latest
games, `GET /api/account/games?mode=<format>&period` (page 1). One
implementation serves both formats (`CabinetConstructedPage`, composed by
`apps/public-web/ui/PlayerCabinetConstructedPages.tsx`). Filters: period.

- «Итоги»: win rate (wins–losses[–ties]), games (ranked ones when fewer),
  current rank with the best one, going first and with the coin (only when
  the tracker sent the turn order), average game and turns, time played.
- «Прогресс по рангу»: `RankTimeline` of `rankSeries`, from two points.
- «Мои колоды»: one row per deck (class icon, name, class · archetype, games,
  win rate with the record, last game; the deck's win rate line is on its
  own page), sortable by name, games, win rate and last game
  (buttons with `aria-pressed`; a second press turns the order; a deck without
  a win rate stays last). The row opens `/me/<format>/decks/<deck.id>/` with
  the period; a deck without `id` (an answer cached before the cabinet) has
  no link. A copy button takes `deckCode` when present. With the comparison
  available the record adds «в среднем N%» (the archetype's global win
  rate); with `subscription` one line says the Standard subscription opens it.
- «Матчапы»: the heat grid of the account statistics (`MatchupHeatmap` of
  `src/features/playerStats`, passed in by the page composition).
- «Архетипы соперников»: the answer's `opponentArchetypes`, every game of
  the period whose opponent archetype the tracker recognised, by class and
  archetype; hidden when there is none.
- «Последние игры»: the newest ten history rows (`CabinetGameRow`) and «Вся
  история» to `/me/games/?mode=<format>[&period]`.

Fewer than five games mutes a win rate (ⓘ with a hint), as in the account
views. On phones every row takes two lines; the deck rows' columns appear
from a 600 px wide list and the heat grid turns (opponents as rows) below
860 px (a container query: the side navigation takes part
of the row from 1024 px).

### Deck `/me/<format>/decks/<deckId>/` (P3)

Data: `GET /api/account/game-stats/<format>/decks/<deckId>?period` (the mode
answer limited to this deck plus `deck`); its games:
`GET /api/account/games?mode=<format>&deck=<deckId>&period` (page 1).
`CabinetDeckPage`; the header names the deck (name, else archetype, else
class), with «Скопировать код» and «Все колоды» back to the format page.

- «Итоги»: as the format page without the rank (it belongs to the account),
  plus «Архетип в среднем» when the comparison is available.
- «Винрейт колоды»: the deck's win rate in the period after each of its
  latest games (at most 50, from the deck's fifth game); earlier games enter
  as their total, so each point is the real period rate, not a rate of the
  window.
- «Против классов»: every opponent class with a bar from 50%; each row opens
  `/me/games/?mode=<format>&deck=<id>&opponentClass=<class>[&period]`.
- «Против архетипов»: as «Архетипы соперников», over every game of the deck
  in the period.
- «Игры колоды»: ten rows and «Все N игр» to the history with `deck`. The
  rows name the opponent («Против: Spell Mage», its class icon, ranked or
  casual), not the deck every row would repeat.

`deck: null` shows «Колода не найдена» for the whole history and «За
выбранный период игр нет» with a reset link otherwise.

### Арена `/me/arena/` (P4)

Data: `GET /api/account/game-stats?mode=arena&period` and the first page of
`GET /api/account/games?mode=arena&period` for the latest games. Filters:
period. No global comparison.

- «Итоги»: runs, average wins, best run, runs with 12 wins, game win rate
  (wins–losses) and time played; Arena and Underground together. Under them
  the line «Среднее побед после каждого забега» (runs oldest first, each
  point the average of all runs so far, so the last point is the summary's
  average; `model/cabinetGames.ts`), shown from two runs; its keyboard hint
  and label speak of runs («забег»), not games.
- «Забеги»: every run with its class, score, games and last day; Underground
  runs and unfinished ones carry a tag. «Последние» / «Лучшие» order, the
  first 10 and «Показать все забеги (N)».
- «Классы»: a table (runs, average wins, games, game win rate) in a labelled
  region that scrolls sideways on phones.
- «Последние игры»: up to 10 history rows and «Вся история» to
  `/me/games/?mode=arena[&period]`.
- An account without Arena games sees «В этом режиме пока нет игр» and no
  request is sent; a period without games shows the reset link.

### История игр `/me/games/` (P4)

Data: `GET /api/account/games` with every filter of the table above; 20 games
per page, «Назад/Вперёд» and page numbers (the first, the last and the
neighbours of the current one) written to `page` as links. The total and,
when the newest 5 000 games were reached, a note that older games are not
listed.

- Controls: period, mode (all, Поля сражений, Стандарт, Вольный, Арена); in
  Battlegrounds «Соло и дуо» / «Соло» / «Дуо» (no `duos`, `duos=0`, `duos=1`),
  otherwise «Мой класс» and «Класс соперника» selects. A hero (`hero`) or a deck
  (`deck`) comes from the hero and deck pages and from a game page («Все игры
  этим героем / этой колодой») and shows as a removable chip; the history has no
  list of them of its own.
- A value the mode cannot filter by (a class in Battlegrounds, a hero outside
  it, a deck in Arena) is dropped before the request instead of an API 400;
  a hero, Solo or Duos without `mode` means Battlegrounds.
- Empty: «За выбранный период игр нет» with «Сбросить фильтры» to the bare
  address; a page past the end links to the first page.

### Game `/me/games/<gameId>/` (P4)

Data: `GET /api/account/games/<gameId>`. A missing game, another account's
game and a malformed id answer HTTP 404 with the site's «Страница не
найдена» (see «Routes»); when that check could not run and the API answers
404 in the browser, the page shows «Игра не найдена».

- Header: the mode (Duos, Underground, ranked or casual) as the eyebrow and
  the result as the `h1` («Победа: Рыцарь смерти против Мага», «Гафф: 2-е
  место»).
- «Как прошла игра»: date, length, turns and per mode the place, rating
  before → after and its change, tavern tier (Battlegrounds); the rank
  before → after and who went first (Standard, Wild); the run score before
  the game (Arena). Then the two sides (class or hero portrait, deck name,
  opponent archetype), «Скопировать код колоды» when `deckCode` exists and
  links to the hero or deck page and to its games; Battlegrounds adds the
  final board (`MinionBoard`), the combats per turn and the other offered
  heroes. Shop offers and minion races are not shown.
- «Повтор игры» with `replayId`: the existing embed `/embed/replay/<id>/`
  in an iframe and «Открыть повтор» to `/replay/<id>/` (no new player).
- «Карты партии»: the starting hand (replaced cards dimmed and marked) and
  the hand after the mulligan as card images; the final deck and the
  opponent's cards as names with counts. Only the lists the API returned;
  the section is absent when they are all empty.

## Shared components and contracts

Exported from `src/modules/playerStats/public.ts`:

<!-- markdownlint-disable MD013 -->
| Export | Contract |
| --- | --- |
| `CabinetLayout` | `{ current, accountName, state, loginHref, onRetry, children }`: strip, navigation and the access states above; renders `children` only in the ready state with games. Mounted once by `app/me/layout.tsx` (`PlayerCabinetLayoutClient`); pages never render it |
| `CabinetProvider`, `useCabinet()` | the ready state's data for page bodies: `{ modes }`, the `/modes` event counts (use only as «played at all», not as game counts) |
| `CabinetGameRow` | `{ game: HistoryGame, names, opponentFirst? }`: one game row linking to `/me/games/<id>/`, «Повтор» when `replayId`; `opponentFirst` (one deck's games) names the opponent instead of the deck. Its columns follow the width of its list (`.player-cabinet-games` is a size container), not the window: from 760 px of list one line, below that two; under 480 px the name and opponent take the whole width and wrap, the result and rank go below |
| `CabinetSkeleton` | `{ blocks? }`: the loading body |
| `CabinetOverviewPage` | the Обзор page body |
| `CabinetPageHeader` | `{ eyebrow?, title, description?, actions? }`: the page `h1` block |
| `CabinetSection` | `{ id, icon, eyebrow, title, description?, actions?, children }`: one framed section with the three-part head |
| `CabinetFilters` | `{ period, onPeriod, duos?, onDuos?, mmr?, onMmr? }` |
| `CabinetSegmented` | `{ label, value, options, onChange }`: the pressed/unpressed button row of the filters, for a page's own switch |
| `CabinetPlaceholder` | `{ title, links }`: the «coming soon» body |
| `CabinetEmpty` | `{ title, text?, resetHref? }`: the no-data body |
| `CabinetError` | `{ message, onRetry }` |
| `useCabinetFilters()` | address filters, see above |
| `useCabinetQuery(url, parse)` | one GET with abort, retry counter and the keep-previous-answer rule of `useGameStats` |
| `useGameHistory`, `useGameDetail`, `useHeroStats`, `useDeckStats`, `useStatsOverview` | typed hooks over the cabinet API |
| `cabinetPath`, `cabinetHref`, `parseCabinetFilters`, `cabinetQuery` | the address model |
<!-- markdownlint-enable MD013 -->

Stories: «Profile/Player cabinet» (shell states, navigation on desktop and
phone, Обзор with fixtures); «Profile/Player cabinet/Battlegrounds» (mode and
hero pages with and without the comparison, empty filters, phone);
«Profile/Player cabinet/Arena and games» (Арена, История игр, an empty filter,
each game kind, «Игра не найдена», phone variants).

## Account page and site menu

- The account page keeps four tabs; «Моя статистика» becomes «Приложение»
  (`#app`): a link card «Моя статистика» to `/me/`, «Данные приложения»
  (`#account-tracker-data`) and «Реплеи на сайте» (`#account-replays`).
- The old anchors `#stats` and `#account-game-stats` replace the address with
  `/me/` (`location.replace`, so Back does not loop). The other old anchors
  keep opening their tab.
- The account hero gets «Моя статистика» next to «Мой профиль»; «Мои колоды»
  points to `/me/standard/` for played decks.
- The site menu: for a signed-in viewer, a «Моя статистика» link under the
  profile entry in the sidebar (an icon with a tooltip in the compact rail)
  and in the phone drawer. Signed out it is not shown.

## Verification

- Server: `tests/player-games-cabinet-routes.test.ts` (auth, 401/400/404,
  other accounts' events, filters, pagination, rate limit, cache drop).
- Client model: `tests/player-cabinet-model.test.ts` (address round trips,
  invalid values, payload guards).
- UI: `tests/player-cabinet-ui.test.tsx` (each shell state, navigation
  current item, Обзор with and without data);
  `tests/player-cabinet-battlegrounds.test.tsx` (hero sorting, top-half share,
  Battlegrounds and hero bodies with and without the comparison, empty states).
- Стандарт, Вольный and deck: `tests/player-cabinet-constructed-model.test.ts`
  (deck sort, the deck win rate line, opponent samples) and
  `tests/player-cabinet-constructed-ui.test.tsx` (sections, links, comparison
  and subscription); stories «Profile/Player cabinet/Constructed».
- Арена and История игр: `tests/player-cabinet-arena-games.test.tsx` (Арена,
  История игр with its filters including Solo, pages and empty states, the three
  game kinds and «Игра не найдена», the average-wins line and filter
  normalization).
- Account: `tests/account-dashboard-ui.test.tsx` (the renamed tab, the
  `#stats` redirect, the played-decks link).
- Next: `tests/nginx-html-routing.test.mjs`, `tests/public-web-gateway.test.mjs`,
  `tests/web-vitals-dimensions.test.ts`; `tests/player-cabinet-proxy.test.ts`
  (the 404 of malformed ids and of a game or deck the viewer does not have,
  the page without a session, for a script fetch and on a failure).
- Menu: `tests/navigation-place.test.ts` (`/me/` marks no menu item).
- Server: `tests/player-games-routes.test.ts` (opponent archetypes over every
  game, empty in the public copy) and `tests/player-games-cabinet-routes.test.ts`
  (the hero named without games).
- Browser review at 390 and 1440 px with seeded data
  (`scripts/dev-seed-player-games.ts`, which also gives opponent archetypes),
  on a production build for the status codes.
