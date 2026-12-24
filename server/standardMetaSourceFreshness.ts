import { DatasetContractError, deriveDatasetFreshness } from '../shared/datasetEnvelope.js';
import { STANDARD_META_ROLLING_PERIODS, isStandardMetaPeriod, type StandardMetaPeriod } from '../shared/standardMetaPeriods.js';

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

/**
 * The windows the source offers, without the ones this site has no name for.
 * HSGuru adds a window for each balance update (`arcane_seal_nerf`); a new one
 * must not fail the whole meta. A current window that is not offered reads as null.
 */
export function readStandardMetaSourcePeriods(value: unknown) {
  const meta = sourceRecord(value);
  const listed = Array.isArray(meta?.available_periods) ? meta.available_periods : STANDARD_META_ROLLING_PERIODS;
  const availablePeriods = listed.filter(isStandardMetaPeriod);
  const offered = (period: unknown): StandardMetaPeriod | null =>
    availablePeriods.find(candidate => candidate === period) ?? null;
  const patch = offered(meta?.current_patch_period);
  const currentPatchPeriod = patch?.startsWith('patch_') ? patch : null;
  return { availablePeriods, currentPeriod: offered(meta?.current_period) ?? currentPatchPeriod, currentPatchPeriod };
}

/** Reassess capture age at read time, including on a last-known-good cache hit. */
export function standardMetaFreshness(source: unknown, updatedAt: string, now: number) {
  const meta = sourceRecord(source);
  if (meta?.stale === true) return 'stale';
  const cadence = meta?.expected_refresh_hours;
  const cutoff = meta?.stale_after_hours;
  if ((cadence === 12 || cadence === 24 || cadence === 72)
    && cutoff === cadence + 4) {
    // The provider includes its operational margin in the freshness window.
    return now - Date.parse(updatedAt) > cutoff * HOUR_MS ? 'stale' : 'fresh';
  }
  return deriveDatasetFreshness(updatedAt, now, LEGACY_FRESHNESS_POLICY);
}
