/**
 * Player feedback from the Hearthpulse desktop app (docs/specs/feedback.md). The player chose to send a bug,
 * data issue, or idea from the app's «Обратная связь» button. The server accepts only the app's shape, keeps
 * `message` (cleaned of control characters other than newline/tab) and optional `contact` as typed, and scrubs
 * `os` and optional `diagnostics` again with the crash-report rules. No IP or account is stored.
 */

import { scrubCrashText } from '../crashReports/public.js';

export const FEEDBACK_MAX_BYTES = 64 * 1024;
export const FEEDBACK_DIAGNOSTICS_MAX_BYTES = 48 * 1024;
export const FEEDBACK_MESSAGE_MAX_CHARS = 4_000;
export const FEEDBACK_CONTACT_MAX_CHARS = 200;
export const FEEDBACK_OS_MAX_CHARS = 120;
/**
 * A diagnostics line longer than this is stored as LONG_LINE instead: the scrub rules backtrack, so their cost grows
 * with the square of a line's length and one long line would hold the server for seconds.
 */
export const FEEDBACK_DIAGNOSTICS_LINE_MAX_CHARS = 500;
const LONG_LINE = '<long line>';
/** Feedback rows are kept this long, then deleted. */
export const FEEDBACK_KEEP_DAYS = 90;
/** At most this many feedback rows are kept at once; past it the oldest go, so a flood cannot shut real feedback out. */
export const FEEDBACK_MAX_ROWS = 20_000;

export type FeedbackUi = 'wpf' | 'avalonia';
export type FeedbackKind = 'bug' | 'data' | 'idea';

export type FeedbackSubmission = {
  v: 1;
  app: 'hearthpulse';
  id: string;
  version: string;
  ui: FeedbackUi;
  os: string;
  language: string;
  kind: FeedbackKind;
  message: string;
  contact: string | null;
  page: string | null;
  diagnostics: string | null;
  at: string;
};

const UI = new Set<FeedbackUi>(['wpf', 'avalonia']);
const KIND = new Set<FeedbackKind>(['bug', 'data', 'idea']);
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERSION = /^[0-9A-Za-z.+-]{1,32}$/;
const LANGUAGE = /^[A-Za-z-]{0,16}$/;
const PAGE = /^[A-Za-z0-9._-]{0,40}$/;
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

function isValidIsoSeconds(value: unknown): value is string {
  if (typeof value !== 'string' || !AT.test(value)) return false;
  const parsed = Date.parse(value);
  return !Number.isNaN(parsed) && `${new Date(parsed).toISOString().slice(0, 19)}Z` === value;
}

function stripControlChars(value: string, keepNewlineAndTab: boolean): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0x7f || (code < 0x20 && !(keepNewlineAndTab && (code === 0x09 || code === 0x0a)))) {
      continue;
    }
    out += value[i];
  }
  return out;
}

function readMessage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = stripControlChars(value, true).trim();
  if (cleaned.length < 1 || cleaned.length > FEEDBACK_MESSAGE_MAX_CHARS) return null;
  return cleaned;
}

function readContact(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > FEEDBACK_CONTACT_MAX_CHARS) return undefined;
  const cleaned = stripControlChars(value, false).trim();
  return cleaned.length > 0 ? cleaned : null;
}

function readPage(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !PAGE.test(value)) return undefined;
  return value.length > 0 ? value : null;
}

function readDiagnostics(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > FEEDBACK_DIAGNOSTICS_MAX_BYTES) {
    return undefined;
  }
  if (value.length === 0) return null;
  // Scrub line by line so newlines stay intact and a path on one line cannot swallow following lines.
  return value
    .split(/\r?\n/)
    .map(line =>
      line.length > FEEDBACK_DIAGNOSTICS_LINE_MAX_CHARS ? LONG_LINE : (scrubCrashText(line, line.length) ?? ''),
    )
    .join('\n');
}

/** Parses and sanitizes a desktop feedback payload; returns null when it does not match the contract. */
export function readFeedback(body: unknown): FeedbackSubmission | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  if (input.v !== 1 || input.app !== 'hearthpulse') return null;
  if (typeof input.id !== 'string' || !UUID_V4.test(input.id)) return null;
  if (typeof input.version !== 'string' || !VERSION.test(input.version)) return null;
  if (typeof input.ui !== 'string' || !UI.has(input.ui as FeedbackUi)) return null;
  if (typeof input.language !== 'string' || !LANGUAGE.test(input.language)) return null;
  if (typeof input.kind !== 'string' || !KIND.has(input.kind as FeedbackKind)) return null;
  if (!isValidIsoSeconds(input.at)) return null;
  if (typeof input.os !== 'string' || input.os.length > FEEDBACK_OS_MAX_CHARS) return null;
  const os = scrubCrashText(input.os, FEEDBACK_OS_MAX_CHARS);
  const message = readMessage(input.message);
  const contact = readContact(input.contact);
  const page = readPage(input.page);
  const diagnostics = readDiagnostics(input.diagnostics);
  if (os === null || message === null || contact === undefined || page === undefined || diagnostics === undefined) {
    return null;
  }

  return {
    v: 1,
    app: 'hearthpulse',
    id: input.id.toLowerCase(),
    version: input.version,
    ui: input.ui as FeedbackUi,
    os,
    language: input.language,
    kind: input.kind as FeedbackKind,
    message,
    contact,
    page,
    diagnostics,
    at: input.at,
  };
}
