# Web replays

## Objective

In History, a signed-in player can share one game or confirm the matching
games in the current filter. The app skips imported, missing and already
uploaded replays. Stopping the queue leaves completed uploads available by
link. Any visitor with the link can watch the visible match in 3D or read
the timeline. The player can delete each replay from the app or the account
page. It expires after 180 days or when the account is deleted.

## Data

Table `replay_shares` (`server/modules/replayShares/repository.ts`), created
at start: `id` (10 base62 characters), `user_id` (FK `users`, `ON DELETE
CASCADE`), `kind` (`constructed` | `battlegrounds`), `created_at` (epoch ms),
`header_json` (the rebuilt header), `body_gzip` (the sanitized file),
`delete_token_hash` (sha256 of the delete token; the token itself is handed
out once), `game_id` (the game's tracker event id, or null; added at start to
an older table), and nullable `retry_hash` for a lost upload response. A
partial unique index on the owner and hash keeps old rows compatible. The
hash covers the request id, game association and sanitized body. The server
does not store the raw retry id, raw delete token, IP address, device or name.

Limits: 2000 replays per account (`REPLAY_MAX_PER_ACCOUNT`), kept 180 days
(`REPLAY_KEEP_DAYS`): the prune runs at each upload, a minute after start and
once a day (where `BACKGROUND_JOBS_ENABLED` is not `0`).

## What is stored

The app sends its Share copy without the post-game lines. The server does not
trust it and rebuilds the file (`sanitize.ts`):

- event lines must match the app's grammar of their kind (records, zones
  `PLAY|GRAVEYARD|HAND|SECRET`, tags and card types from fixed lists); card
  ids must look like card ids;
- Constructed: the opponent's hand and secrets become card backs (`E <id> O
  HAND <pos> - -`), their `V` lines are dropped, `N`/`K` are dropped; face-up
  card tags include `SECRET_LOCKED`, `EXHAUSTED` and `LOCATION_ACTION_COOLDOWN`
  on `E` and `V` lines, and player `V L`/`V O` lines accept `FATIGUE` (same
  numeric value grammar, `-999 999 999`..`999 999 999` or `-`);
- Constructed, what the client draws beside the cards: the corpse counters
  (`V L CORPSES n`, `V O CORPSES n`, the same value grammar), a trigger
  (`t <id> KEYWORD`) and the rope (`r <elapsed> <limit>`, seconds
  `0`..`99 999`). A `t` of a card back is dropped with its `V` lines;
- Battlegrounds: Bob's offer leaves view when combat starts, the combat
  opponent by the next tavern. In Duos, HPR5 adds the partner's combat minions
  (`P PLAY`) until the last frame of the fight. `M PASS` and `M RECEIVE`
  are valid only in the tavern. A named card must leave or enter the local
  hand on the very next event. A dash records only the direction.
  The tavern's prices: `V L REFRESH_COST|UPGRADE_COST|FREEZE_COST n` and
  `V <id> COST n` (`-1`: no button or coin, otherwise `0`..`999 999 999`), and
  `COST=n` only as the last tag of an `E` line and never `-1`.
  The partner's hand, shop, hero power, trinkets and choices stay hidden
  (only the leaderboard hero card id `partnerHeroCardId` is kept in Duos
  headers).
  The header may include recorded board, bartender and finisher ids
  (`boardSkinId`, `bartenderDbfId`, `bartenderCardId`, `finisherId`,
  `1`..`9 999 999`), per-turn board skins and finishers (`boardSkins`,
  `finishers`: up to 200 entries, turns `1`..`999`, ids `1`..`9 999 999`; the
  last valid id for a turn wins), and supported flags for quests, sigils,
  sleeping minions, live card text and play details (`deitySigils`,
  `minionSleep`, `liveText`, `playDetails`, and `clientFields` for both kinds:
  the events carry the client's lines above), plus the Arena run score
  (`arena`: `winsBefore`/`winsAfter` `0`..`12`, `lossesBefore`/`lossesAfter`
  `0`..`5`, monotonic step `0` or `1`, for `mode: "Arena"`). Unobserved cards
  and their subsequent updates are omitted.
  The timeline, the final board and the previews do not read the client's
  lines; only the 3D player draws them;
- the header is rebuilt field by field: `mode`, `result`, `format`,
  `gameType`, classes and tribes from fixed lists, `startedAt` as the date
  only (`YYYY-MM-DDT00:00:00Z`), the deck code only when it is a deckstring,
  the opponent's archetype only when the site knows it; no ranks, ratings or
  names;
- the Battlegrounds `G` line keeps only the app's keys (rounds: turn, tier,
  health, boards, opponent hero, shop, result, damage; lobby: hero, place,
  local).

Limits: 512 KB gzip, 8 MB text, 100 000 lines, 512 characters a line.

## API

- `POST /api/v1/tracker/replays` — Bearer `tracker.write`; body `{"v":1,
  "hpr":"<base64 gzip>"}` → 201 `{ id, url, deleteToken, events }`. 401
  without a token, 403 without the scope, 400 not a replay or a refused line,
  413 too large, 409 the account keeps 2000, 429 more than 300 uploads an hour
  from one address. Optional `gameId`: the game's tracker event id (a UUID,
  otherwise 400), sent by the app only while the player sends games to the
  profile; it links the replay in the account's «Последние игры»
  ([player game statistics](player-game-stats.md)) and is never published.
  An optional `retryId` (UUID) makes a repeat of the same upload by the
  same account return the existing link with a fresh delete token. A batch
  sends one game at a time and respects the account limit of 60 calls a minute.
- `DELETE /api/v1/tracker/replays/:id` — `X-Delete-Token`, or the owner's
  Bearer → 204; otherwise 404. Not counted by the upload limit.
- `GET /api/v1/replays/:id` — public, `Cache-Control: private, no-store`,
  `X-Robots-Tag: noindex` → `{ id, kind, createdAt, header, text, cardNames,
  cardMeta }` (Russian names and card catalog base stats / printed mechanics by
  card id); 404 unknown, deleted or expired. 120 a minute
  from one address; the site's own page (loopback) is not limited. The server
  keeps the last 32 answers in memory; a delete or prune drops them.
- `GET /api/account/replays`, `DELETE /api/account/replays/:id` — the site
  session (CSRF rules of `/api/account`) lists and deletes replays. The
  account page requests `?limit=30` and follows `next` with `&before=<cursor>`.
  A cursor contains the creation time and id so deleting a boundary row
  never skips a game. Paged summaries include mode, game type, result and
  placement. The limit accepts 1–100. The original unpaged API still works.
- The account's data export (`GET /api/account/tracker-data/export`) carries
  `replays: [{ id, kind, createdAt, gameId, header, text }]` after `events`.

## Pages

- `/replay/<id>`: `noindex`; mode and result in Russian
  (`src/shared/text/replayLabels.ts`), the opponent's hero and archetype, the
  Battlegrounds final board rendered as a Mino-style oval minion lineup
  (`src/shared/ui/MinionBoardRow.tsx`, enriched from public `L PLAY` tags in
  the sanitized `.hpr` body and card metadata without exposing hidden zones),
  the timeline in `<details>`; a card only by its
  known name («неизвестная карта» otherwise). Unknown id → 404; the API busy
  or down → «Реплей временно недоступен».
- Link previews (2026-11, growth): the page sends `og:*` and
  `twitter:card=summary_large_image` with a title and description built only
  from the sanitized summary (`apps/public-web/lib/replayShare.ts`) and the
  image `/og/replay/<id>/` (1200 × 630 JPEG drawn by `next/og`: heroes, result,
  Mino-style Battlegrounds board row with live stats and keyword layers, the
  Hearthpulse brand). The image is kept in a
  64-entry memory cache of the Next process and sent with
  `Cache-Control: public, max-age=300`; a deleted replay answers 404 because
  the replay is read before the cache. Copies that chat apps already made are
  outside the site's control. It also links its oEmbed endpoint
  (`application/json+oembed`), see [embeds](embeds-and-oembed.md).
- «Сделано в Hearthpulse — скачать»: a one-line band under the timeline for a
  guest (hidden by CSS when `html[data-hp-viewer]` marks a remembered viewer),
  linking to `/download/`.
- Nginx: `/replay/<id>` and `/og/…` reach Next through their own locations of
  `deploy/nginx/arena-html-routing.conf` (they were missing at the first
  deploy, so the page answered the catch-all 404).
- Account, «Реплеи на сайте»: the list with links and «Удалить» (asks first);
  a failed load shows an error with «Повторить».

## 3D-плеер

`/replay/<id>` shows the game in the 3D web player of Prometeusz (the
one the desktop app embeds) above the 2D timeline, when the server has it.

- Two halves, neither in git nor in a release: the player build
  (`packages/player/dist`: `app.html`, hashed `assets/`, `ui/`) and the asset
  pack built from the Hearthstone client (about 1.1 GB, `current.json` plus
  `<build>/manifest.json` and files). They live in
  `/var/www/koloda/data/www/hs-arena.ru/shared/replay-3d/{replay-player,replay-assets}/`
  and get there only by `deploy/replay-3d-sync.sh`
  ([runbook](../runbooks/replay-3d.md)).
- Origin nginx (`hearthpulse-replay-3d.conf`) serves them at `/replay-player/`
  and `/replay-assets/` (`^~`, GET only, no listing, explicit types for
  `.webp .glb .bin .json .ogg .opus .fnt`). `app.html` and `current.json` are
  `no-cache`; hashed bundles and build folders (named
  `<build>-<sha256(manifest)[:8]>`) are `immutable` for a year; `gzip_static`
  serves the pack's `.gz` siblings. The edge (`hearthpulse-shadow-app.conf`)
  keeps copies in its own zone `hearthpulse_replay_3d` (2 GB) and asks the
  origin for gzip, so those `.gz` files are stored as they are; the pack's
  `.br` files are not used.
- The page (`app/replay/[id]/page.tsx`) asks `replay3dReady()`
  (`apps/public-web/lib/replay3dFiles.ts`): `app.html`, a valid `current.json`
  and its `manifest.json` exist; read at most once a minute. Otherwise there is
  no frame and the page is as before. `REPLAY_PLAYER_DIR` / `REPLAY_ASSETS_DIR`
  override the folders (then change nginx `root` too).
- The browser (`ui/Replay3DPlayer.tsx`) loads the frame
  `/replay-player/app.html?id=<id>&assets=%2Freplay-assets%2F&lang=ru` only
  with WebGL 2. The player reads `/api/v1/replays/<id>` and posts
  `{ type: 'hearthpulse-replay:state', state, error }` to its same-origin
  parent; on an error card other than `network` and `webgl-lost` (they offer
  «Повторить» themselves) the page removes the frame. The timeline stays
  visible even without JavaScript. The same iframe reports its panel height
  via `hearthpulse-replay:layout` so the Duo bar and the notice have their
  own space below the board. The page accepts 48–512 whole CSS pixels from
  this iframe only and caps the result for short screens.
  After `hp-replay-ready` from the player
  iframe, «Показать в 3D» jumps to its first step for the selected turn via
  `hp-replay-goto`. On Battlegrounds turns that carry a valid `combatStep`
  inside that turn, «Бой в 3D» jumps straight to combat, including a combat
  with no recorded result. Without an offset the page offers only the turn.
  In Constructed, the key includes the side, so the two
  moves on the same displayed turn lead to different frames. OG tags and
  oEmbed use the same sanitized summary, including the Underground Arena label.
- CSP: the site's report-only policy covers Next pages. `app.html` comes from
  nginx with its own enforced CSP: scripts and workers only from `self`
  (plus `blob:` workers), fetches and images from `self` and
  `https://cdn.hearthpulse.net` (card art), `frame-ancestors 'self'`.

## Privacy

`src/modules/legalPages/content.json`, section 7: explicit upload only, what
a replay holds (cards and moves as seen, heroes, result, date without time,
the player's deck code), what it does not (names, BattleTag, ranks, rating,
unseen opponent cards), public by link and not in search, 180 days, deleting.
