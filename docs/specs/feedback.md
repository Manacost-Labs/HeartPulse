# Desktop app feedback

## Objective

The Hearthpulse desktop app provides a «Обратная связь» button so a player can
quickly report a bug, data issue, or idea. Nothing is sent automatically; the
player submits a message voluntarily, with optional contact and optional
diagnostics.

## API

`POST /api/v1/feedback`, `Content-Type: application/json`, body at most 64 KB,
no sign-in and no cookie required. Rate limit: 10 requests per hour per client
address (`registerFeedbackRateLimit`), using the trusted client IP in memory
only. Every response sets `Cache-Control: private, no-store`.

Responses:

- `201` `{"data":{"id":"<id>"}}` when stored for the first time.
- `200` `{"data":{"id":"<id>"}}` when the same `id` was already stored
  (idempotent resend; no second row is written).
- `400` `{"error":{"code":"INVALID_FEEDBACK","message":"..."}}` when the
  payload does not match the contract.
- `413` `{"error":{"code":"TOO_LARGE","message":"..."}}` when the request body
  exceeds 64 KB.
- `429` `{"error":{"code":"RATE_LIMITED","message":"..."}}` when over 10
  requests per hour per IP.

Payload shape (`server/modules/feedback/report.ts`):

- `v`: `1`
- `app`: `"hearthpulse"`
- `id`: UUID v4 (reused on resend, stored lowercase)
- `version`: `^[0-9A-Za-z.+-]{1,32}$`
- `ui`: `"wpf"` | `"avalonia"`
- `os`: string, at most 120 chars, scrubbed with `scrubCrashText`
- `language`: `^[A-Za-z-]{0,16}$`
- `kind`: `"bug"` | `"data"` | `"idea"`
- `message`: string, 1..4000 chars after trim; ASCII control characters except
  `\n` and `\t` are removed
- `contact`: optional string (at most 200 chars, control characters stripped,
  kept as typed without scrubbing because the player chose to provide it) or
  `null`
- `page`: optional `^[A-Za-z0-9._-]{0,40}$` or `null`
- `diagnostics`: optional string (at most 48 KB UTF-8, scrubbed line by line
  with `scrubCrashText`; a line over 500 characters is stored as `<long line>`
  because the scrub rules slow down with the square of a line's length) or
  `null`
- `at`: valid UTC timestamp `YYYY-MM-DDTHH:MM:SSZ`

Unknown fields are dropped.

## Data

Table `app_feedback` (created automatically on startup by
`initializeFeedbackRepository`): `id`, `received_at`, `version`, `ui`, `kind`,
`page`, `payload_json`, indexed by `(received_at)` and `(kind, received_at)`.
No IP address, no account, and no device id are stored.

Rows are kept 90 days (`FEEDBACK_KEEP_DAYS`) and pruned one minute after
startup and once every 24 hours where background jobs run. Past
`FEEDBACK_MAX_ROWS` (20 000) stored rows, the oldest rows are evicted on insert
so a flood cannot push out newer submissions.

As with crash reports (`docs/specs/crash-reports.md`), there is no admin UI or
CLI yet; the owner reads `app_feedback` directly from SQLite (newest first,
filtering by `kind`), and `FeedbackRepository.list` exposes the same read-only
query for future tooling.

## Privacy

`src/modules/legalPages/content.json`, section 8 «Отчёты о сбоях и обратная
связь приложения Hearthpulse»: describes what the feedback form sends, that
diagnostics are scrubbed with the crash-report rules, that no account or IP is
stored in the database, and the 90-day retention.
