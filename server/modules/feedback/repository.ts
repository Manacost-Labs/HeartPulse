import type { DatabaseSync } from 'node:sqlite';
import {
  FEEDBACK_KEEP_DAYS,
  FEEDBACK_MAX_ROWS,
  type FeedbackKind,
  type FeedbackSubmission,
} from './report.js';

/** One row per feedback submission (its random UUID v4): no IP, no account, nothing identifying the sender unless they typed contact. */
export const FEEDBACK_TABLES_SQL = `
  CREATE TABLE IF NOT EXISTS app_feedback (
    id TEXT PRIMARY KEY,
    received_at INTEGER NOT NULL,
    version TEXT NOT NULL,
    ui TEXT NOT NULL,
    kind TEXT NOT NULL,
    page TEXT,
    payload_json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_app_feedback_time ON app_feedback(received_at);
  CREATE INDEX IF NOT EXISTS idx_app_feedback_kind ON app_feedback(kind, received_at);
`;

export type FeedbackRow = {
  id: string;
  receivedAt: number;
  version: string;
  ui: string;
  kind: FeedbackKind;
  page: string | null;
  feedback: FeedbackSubmission;
};

export type FeedbackListOptions = {
  kind?: FeedbackKind;
  limit?: number;
};

export type FeedbackRepository = {
  /** Stores the submission, then drops the oldest past the ceiling; false when its id was already stored (a resend). */
  store: (feedback: FeedbackSubmission, now: number) => boolean;
  /** Deletes feedback rows older than FEEDBACK_KEEP_DAYS; returns how many. */
  prune: (now: number) => number;
  /** Lists stored feedback newest first, optionally filtered by kind. */
  list: (options?: FeedbackListOptions) => FeedbackRow[];
};

type RawFeedbackRow = {
  id: string;
  received_at: number;
  version: string;
  ui: string;
  kind: FeedbackKind;
  page: string | null;
  payload_json: string;
};

export function initializeFeedbackRepository(getDatabase: () => DatabaseSync): void {
  getDatabase().exec(FEEDBACK_TABLES_SQL);
}

export function createSqliteFeedbackRepository(
  getDatabase: () => DatabaseSync,
  maxRows = FEEDBACK_MAX_ROWS,
): FeedbackRepository {
  return {
    store(feedback, now) {
      const database = getDatabase();
      const stored = Number(
        database.prepare(
          `INSERT OR IGNORE INTO app_feedback (id, received_at, version, ui, kind, page, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          feedback.id,
          now,
          feedback.version,
          feedback.ui,
          feedback.kind,
          feedback.page,
          JSON.stringify(feedback),
        ).changes,
      ) > 0;
      if (stored) {
        // Past the ceiling the oldest rows go: a flood pushes out itself, not the feedback that comes after it.
        database.prepare(
          `DELETE FROM app_feedback WHERE rowid IN (
             SELECT rowid FROM app_feedback ORDER BY received_at, rowid
             LIMIT MAX((SELECT COUNT(*) FROM app_feedback) - ?, 0)
           )`,
        ).run(maxRows);
      }
      return stored;
    },
    prune(now) {
      return Number(
        getDatabase()
          .prepare('DELETE FROM app_feedback WHERE received_at < ?')
          .run(now - FEEDBACK_KEEP_DAYS * 86_400_000).changes,
      );
    },
    list(options = {}) {
      const limit = Math.min(Math.max(Math.trunc(options.limit ?? 50), 1), 200);
      const database = getDatabase();
      const rows = (options.kind
        ? database.prepare(
            `SELECT id, received_at, version, ui, kind, page, payload_json
             FROM app_feedback WHERE kind = ? ORDER BY received_at DESC, rowid DESC LIMIT ?`,
          ).all(options.kind, limit)
        : database.prepare(
            `SELECT id, received_at, version, ui, kind, page, payload_json
             FROM app_feedback ORDER BY received_at DESC, rowid DESC LIMIT ?`,
          ).all(limit)) as RawFeedbackRow[];
      return rows.map(row => ({
        id: row.id,
        receivedAt: Number(row.received_at),
        version: row.version,
        ui: row.ui,
        kind: row.kind,
        page: row.page,
        feedback: JSON.parse(row.payload_json) as FeedbackSubmission,
      }));
    },
  };
}
