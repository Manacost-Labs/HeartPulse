import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import {
  FEEDBACK_DIAGNOSTICS_LINE_MAX_CHARS,
  FEEDBACK_DIAGNOSTICS_MAX_BYTES,
  FEEDBACK_KEEP_DAYS,
  FEEDBACK_MAX_BYTES,
  createFeedbackRouter,
  createSqliteFeedbackRepository,
  initializeFeedbackRepository,
  readFeedback,
} from '../server/modules/feedback/public.js';
import { registerFeedbackRateLimit } from '../server/app/registerFeedback.js';

const feedback = (patch: Record<string, unknown> = {}) => ({
  v: 1,
  app: 'hearthpulse',
  id: randomUUID(),
  version: '0.18.0',
  ui: 'avalonia',
  os: 'Microsoft Windows 10.0.26200 X64',
  language: 'ru-RU',
  kind: 'bug',
  message: 'Не обновляется оверлей после начала матча на Полях сражений.',
  contact: '@player_tg',
  page: 'overlay.bg',
  diagnostics: 'Log: C:\\Users\\zulut\\AppData\\Local\\Hearthpulse\\app.log\nUser Zulut#2187 zulut@example.com',
  at: '2026-12-21T12:00:00Z',
  ...patch,
});

// ---- shape validation, limits and scrubbing -------------------------------------------------------------------------

const valid = readFeedback(feedback());
assert.ok(valid);
assert.equal(valid.kind, 'bug');
assert.equal(valid.contact, '@player_tg');
assert.equal(valid.page, 'overlay.bg');
assert.equal(valid.diagnostics, 'Log: <path>\nUser <name> <email>');

for (const kind of ['bug', 'data', 'idea']) {
  assert.equal(readFeedback(feedback({ kind }))?.kind, kind);
}
for (const ui of ['wpf', 'avalonia']) {
  assert.equal(readFeedback(feedback({ ui }))?.ui, ui);
}

// Nullable fields may be null or omitted.
const minimal = readFeedback(feedback({ contact: null, page: null, diagnostics: null }));
assert.ok(minimal);
assert.equal(minimal.contact, null);
assert.equal(minimal.page, null);
assert.equal(minimal.diagnostics, null);

const omitted = feedback();
delete (omitted as Record<string, unknown>).contact;
delete (omitted as Record<string, unknown>).page;
delete (omitted as Record<string, unknown>).diagnostics;
const parsedOmitted = readFeedback(omitted);
assert.ok(parsedOmitted);
assert.equal(parsedOmitted.contact, null);
assert.equal(parsedOmitted.page, null);
assert.equal(parsedOmitted.diagnostics, null);

// Invalid scalar fields and non-v4 UUIDs are rejected.
for (const [field, value] of Object.entries({
  v: 2,
  app: 'other',
  id: '00000000-0000-1000-8000-000000000000', // UUID v1, not v4
  version: 'v 1',
  ui: 'web',
  os: 'x'.repeat(121),
  language: 'ru_RU',
  kind: 'question',
  message: '   \u0000\u0007\n\t  ',
  contact: 'c'.repeat(201),
  page: '../secret',
  at: '2026-02-30T12:00:00Z',
})) {
  assert.equal(readFeedback(feedback({ [field]: value })), null, `${field} must fail validation`);
}

assert.equal(readFeedback(null), null);
assert.equal(readFeedback([]), null);
assert.equal(readFeedback(feedback({ id: 'not-a-uuid' })), null);
assert.equal(readFeedback(feedback({ message: 'a'.repeat(4001) })), null);
assert.equal(readFeedback(feedback({ contact: 123 })), null);
assert.equal(readFeedback(feedback({ page: 123 })), null);
assert.equal(readFeedback(feedback({ page: 'p'.repeat(41) })), null);
assert.equal(readFeedback(feedback({ diagnostics: 123 })), null);
assert.equal(readFeedback(feedback({ diagnostics: 'д'.repeat(FEEDBACK_DIAGNOSTICS_MAX_BYTES / 2 + 1) })), null);

// Boundary lengths succeed.
assert.ok(readFeedback(feedback({ os: 'o'.repeat(120) })));
assert.ok(readFeedback(feedback({ message: `  ${'m'.repeat(4000)}  ` })));
assert.ok(readFeedback(feedback({ contact: 'c'.repeat(200) })));
assert.ok(readFeedback(feedback({ page: 'a'.repeat(40) })));
assert.ok(readFeedback(feedback({ diagnostics: 'd'.repeat(FEEDBACK_DIAGNOSTICS_MAX_BYTES) })));

// A line past the limit is stored as <long line> without being scrubbed: the rules backtrack, and one long line took
// seconds to scrub. Lines up to the limit are scrubbed as usual.
const longLineStarted = performance.now();
const longLine = readFeedback(
  feedback({ diagnostics: `first line\n${'d'.repeat(FEEDBACK_DIAGNOSTICS_MAX_BYTES - 11)}` }),
);
assert.ok(performance.now() - longLineStarted < 1_000);
assert.equal(longLine?.diagnostics, 'first line\n<long line>');
const lineAtLimit = `${'d'.repeat(FEEDBACK_DIAGNOSTICS_LINE_MAX_CHARS - 18)} zulut@example.com`;
assert.equal(
  readFeedback(feedback({ diagnostics: lineAtLimit }))?.diagnostics,
  `${'d'.repeat(FEEDBACK_DIAGNOSTICS_LINE_MAX_CHARS - 18)} <email>`,
);
assert.equal(readFeedback(feedback({ diagnostics: `${lineAtLimit}d` }))?.diagnostics, '<long line>');

// Message removes control chars except \n and \t, trims ends, and preserves player prose & emoji as typed.
const cleanedMessage = readFeedback(feedback({
  message: '  \u0000Строка 1\r\n\tСтрока 2\u0007 с Zulut#2187, "Бранн" и 🎮  ',
}));
assert.equal(cleanedMessage?.message, 'Строка 1\n\tСтрока 2 с Zulut#2187, "Бранн" и 🎮');

// Contact is kept as typed (not scrubbed for email, BattleTag, or long numbers).
const withContact = readFeedback(feedback({
  contact: 'alice@example.com / Zulut#2187 / +79991234567',
}));
assert.equal(withContact?.contact, 'alice@example.com / Zulut#2187 / +79991234567');

// Unknown fields are dropped; os and multi-line diagnostics are scrubbed with crash-report rules.
const scrubbed = readFeedback(feedback({
  extra: 'Zulut#2187',
  os: 'Windows C:\\Users\\zulut\\os.txt 10.0.0.1',
  diagnostics: [
    'The given key \'Иван Петров\' was not present',
    'Could not open D:\\Иван Петров\\Logs\\Power.log',
    'Entity=Ivan ip=10.0.0.1 id=123456789',
    'Bad file %USERPROFILE%\\OneDrive - Компания\\x.hpr',
  ].join('\r\n'),
}));
assert.ok(scrubbed);
assert.equal('extra' in scrubbed, false);
assert.equal(scrubbed.os, 'Windows <path>');
assert.equal(
  scrubbed.diagnostics,
  [
    "The given key '<value>' was not present",
    'Could not open <path>',
    'Entity=<value> ip=<value> id=<value>',
    'Bad file <path>',
  ].join('\n'),
);
assert.ok(!JSON.stringify(scrubbed).includes('zulut'));

// ---- HTTP route, idempotency, limits, retention and row cap ---------------------------------------------------------

const database = new DatabaseSync(':memory:');
initializeFeedbackRepository(() => database);
const repository = createSqliteFeedbackRepository(() => database);
let clock = Date.UTC(2026, 11, 21, 12);
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api', createFeedbackRouter({
  repository,
  setPrivateNoStore: response => response.set('Cache-Control', 'private, no-store'),
  now: () => clock,
}));
const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});
const address = server.address();
assert.ok(address && typeof address === 'object');
const post = (body: unknown) => fetch(`http://127.0.0.1:${address.port}/api/v1/feedback`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const rowCount = () => Number((database.prepare('SELECT COUNT(*) AS n FROM app_feedback').get() as { n: number }).n);

try {
  // 201 on first submit, 200 with the same body on resend (idempotent).
  const first = feedback();
  const firstRes = await post(first);
  assert.equal(firstRes.status, 201);
  assert.equal(firstRes.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await firstRes.json(), { data: { id: first.id } });

  const resendRes = await post(first);
  assert.equal(resendRes.status, 200);
  assert.equal(resendRes.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await resendRes.json(), { data: { id: first.id } });
  assert.equal(rowCount(), 1);

  // Uppercase UUID v4 is normalized and deduplicated against the same id.
  const upperRes = await post({ ...first, id: first.id.toUpperCase() });
  assert.equal(upperRes.status, 200);
  assert.deepEqual(await upperRes.json(), { data: { id: first.id } });
  assert.equal(rowCount(), 1);

  // Non-JSON Content-Type is rejected with 400 INVALID_FEEDBACK.
  const plainRes = await fetch(`http://127.0.0.1:${address.port}/api/v1/feedback`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify(feedback()),
  });
  assert.equal(plainRes.status, 400);
  assert.equal((await plainRes.json() as { error: { code: string } }).error.code, 'INVALID_FEEDBACK');

  // 400 INVALID_FEEDBACK through apiError helper.
  const invalidRes = await post(feedback({ kind: 'unknown' }));
  assert.equal(invalidRes.status, 400);
  assert.equal(invalidRes.headers.get('cache-control'), 'private, no-store');
  const invalidBody = await invalidRes.json() as { error: { code: string; message: string } };
  assert.equal(invalidBody.error.code, 'INVALID_FEEDBACK');
  assert.ok(invalidBody.error.message.length > 0);

  // 413 TOO_LARGE above 64 KB.
  const hugeRes = await post(feedback({ diagnostics: 'x'.repeat(FEEDBACK_MAX_BYTES) }));
  assert.equal(hugeRes.status, 413);
  assert.equal(hugeRes.headers.get('cache-control'), 'private, no-store');
  const hugeBody = await hugeRes.json() as { error: { code: string; message: string } };
  assert.equal(hugeBody.error.code, 'TOO_LARGE');

  // No IP or account columns in app_feedback.
  const columns = (database.prepare('PRAGMA table_info(app_feedback)').all() as Array<{ name: string }>)
    .map(column => column.name);
  assert.deepEqual(columns, ['id', 'received_at', 'version', 'ui', 'kind', 'page', 'payload_json']);

  // Read-only list: newest first and filterable by kind.
  const idea = feedback({ kind: 'idea', message: 'Добавить фильтр по классу' });
  clock += 1_000;
  assert.equal((await post(idea)).status, 201);
  const allRows = repository.list();
  assert.deepEqual(allRows.map(row => row.id), [idea.id, first.id]);
  const bugRows = repository.list({ kind: 'bug' });
  assert.deepEqual(bugRows.map(row => row.id), [first.id]);
  const ideaRows = repository.list({ kind: 'idea' });
  assert.deepEqual(ideaRows.map(row => row.id), [idea.id]);

  // Kept 90 days, then pruned.
  clock += (FEEDBACK_KEEP_DAYS + 1) * 86_400_000;
  assert.equal(repository.prune(clock), 2);
  assert.equal(rowCount(), 0);

  // Past the row ceiling the oldest go first, keeping the newest rows.
  const small = createSqliteFeedbackRepository(() => database, 3);
  for (let i = 0; i < 5; i++) {
    assert.equal(small.store(readFeedback(feedback())!, clock + i), true);
  }
  assert.equal(rowCount(), 3);
  assert.equal(
    Number((database.prepare('SELECT MIN(received_at) AS t FROM app_feedback').get() as { t: number }).t),
    clock + 2,
  );
} finally {
  server.close();
}

// ---- rate limit: 10 requests per hour per IP ------------------------------------------------------------------------

const limited = express();
registerFeedbackRateLimit(limited);
limited.post('/api/v1/feedback', (_request, response) => {
  response.status(201).json({ data: { id: 'ok' } });
});
const limitServer = limited.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  limitServer.once('listening', resolve);
  limitServer.once('error', reject);
});
try {
  const limitAddress = limitServer.address();
  assert.ok(limitAddress && typeof limitAddress === 'object');
  const statuses: number[] = [];
  let lastBody: unknown = null;
  for (let i = 0; i < 11; i++) {
    const response = await fetch(`http://127.0.0.1:${limitAddress.port}/api/v1/feedback`, { method: 'POST' });
    statuses.push(response.status);
    if (i === 10) lastBody = await response.json();
  }
  assert.deepEqual(statuses, [...Array(10).fill(201), 429]);
  assert.equal((lastBody as { error?: { code?: string } })?.error?.code, 'RATE_LIMITED');
} finally {
  limitServer.close();
}

console.log('feedback routes: ok');
