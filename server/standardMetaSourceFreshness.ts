import { DatasetContractError, deriveDatasetFreshness } from '../shared/datasetEnvelope.js';

const HOUR_MS = 60 * 60 * 1000;
const LEGACY_FRESHNESS_POLICY = { freshForMs: 7 * HOUR_MS, agingForMs: 19 * HOUR_MS };

function sourceRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

/** Read the capture time and keep freshness inputs on the candidate, not its public data. */
export function readStandardMetaMatrixSource(value: unknown) {
  const meta = sourceRecord(value);
  const updatedAt = meta?.fetched_at;
  if (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))) {
    throw new DatasetContractError('INVALID_DATA', 'HSGuru matrix timestamp is invalid');
  }
  return {
    updatedAt,
    sourceFreshness: {
      expected_refresh_hours: meta.expected_refresh_hours,
      stale_after_hours: meta.stale_after_hours,
      stale: meta.stale,
    },
  };
}

/** Reassess capture age at read time, including on a last-known-good cache hit. */
export function standardMetaFreshness(source: unknown, updatedAt: string, now: number) {
  const meta = sourceRecord(source);
  if (meta?.stale === true) return 'stale';
  const cadence = meta?.expected_refresh_hours;
  const cutoff = meta?.stale_after_hours;
  if ((cadence === 12 || cadence === 24 || cadence === 72)
    && typeof cutoff === 'number' && cutoff >= cadence && cutoff <= Number.MAX_SAFE_INTEGER / HOUR_MS) {
    // The provider includes its operational margin in the freshness window.
    return now - Date.parse(updatedAt) > cutoff * HOUR_MS ? 'stale' : 'fresh';
  }
  return deriveDatasetFreshness(updatedAt, now, LEGACY_FRESHNESS_POLICY);
}
