import assert from 'node:assert/strict';
import { DatasetContractError, datasetContractErrorMessage } from '../shared/datasetEnvelope.js';
import {
  parseStandardMetaApiResponse,
  parseStandardMetaEnvelope,
} from '../shared/standardMetaContract.js';
import {
  assertStandardMetaContinuity,
  createStandardMetaEnvelope,
  readStandardMetaPublication,
  resolveStandardMetaPublication,
  selectStandardMetaCandidate,
} from '../server/standardMetaDataset.js';
import { readStandardMetaMatrixSource, readStandardMetaSourcePeriods } from '../server/standardMetaSourceFreshness.js';

const sourceUpdatedAt = '2026-07-21T05:05:30.230Z';
const now = Date.parse('2026-07-21T10:00:00.000Z');

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    publicationMode: 'stable',
    publishedAt: sourceUpdatedAt,
    format: 'standard',
    formatLabel: 'Стандарт',
    rank: 'legend',
    rankLabel: 'Легенда',
    period: 'past_day',
    availablePeriods: ['past_day', 'past_3_days', 'past_week', 'past_2_weeks', 'patch_36.0.3', 'violet_hold'],
    currentPatchPeriod: 'patch_36.0.3',
    source: 'hsguru',
    sourceId: 'hsguru_meta_standard_legend',
    sourceUrl: 'https://www.hsguru.com/meta',
    translationSource: 'database',
    updatedAt: sourceUpdatedAt,
    items: Array.from({ length: 5 }, (_, index) => ({
      id: `deck-${index}`,
      slug: `deck-${index}`,
      archetype: `Deck ${index}`,
      archetypeLabel: `Колода ${index}`,
      translated: true,
      classKey: index % 2 ? 'shaman' : 'warrior',
      winrate: 55 - index,
      popularity: 20 - index,
      games: 1_000 - index * 100,
      turns: 8 + index / 10,
      durationMinutes: 7 + index / 10,
      climbingSpeed: 0.5 - index / 10,
    })),
    ...overrides,
  };
}

function legacyPayload(dataOverrides: Record<string, unknown> = {}) {
  return {
    state: 'ok',
    fetched_at: sourceUpdatedAt,
    data: {
      source_id: 'hsguru_meta_standard_legend',
      tables: [{ rows: [] }],
      ...dataOverrides,
    },
    runtime: { app: 'app', build_id: null, git_commit: null },
  };
}

function publicationControl(
  sourceOverrides: Record<string, unknown> = {},
  additionalSources: unknown[] = [],
) {
  return {
    policy: { effectiveMode: 'early' },
    sections: {
      standard: {
        sources: [{
          source_id: 'hsguru_meta_standard_legend',
          supports_early: false,
          published_fetched_at: sourceUpdatedAt,
          publication_channel: 'stable',
          ...sourceOverrides,
        }, ...additionalSources],
      },
    },
  };
}

const envelope = createStandardMetaEnvelope(candidate(), now);
assert.equal(envelope.schemaVersion, 1);
assert.equal(envelope.dataset, 'standard-meta');
assert.equal(envelope.mode, 'stable');
assert.equal(envelope.freshness, 'fresh');
assert.equal(envelope.partial, false);
assert.equal(envelope.quality.status, 'pass');
assert.equal(envelope.quality.sampleSize, 4_000);
assert.match(envelope.datasetVersion, /^sm1-[a-f0-9]{20}$/);
assert.deepEqual(parseStandardMetaEnvelope(envelope, now), envelope);

const hour = 3_600_000;
const atAge = (hours: number) => Date.parse(sourceUpdatedAt) + hours * hour;
const daily = candidate({
  ...readStandardMetaMatrixSource({
    fetched_at: sourceUpdatedAt, expected_refresh_hours: 24, stale_after_hours: 28, stale: false,
  }),
});
const dailyEnvelope = createStandardMetaEnvelope(daily, atAge(25));
assert.equal(dailyEnvelope.freshness, 'fresh', 'a daily slice is not stale within the source margin');
assert.equal(dailyEnvelope.sourceUpdatedAt, sourceUpdatedAt);
assert.equal(dailyEnvelope.data.updatedAt, sourceUpdatedAt);
assert.equal(dailyEnvelope.datasetVersion, envelope.datasetVersion, 'freshness does not change the rows version');
assert.deepEqual(dailyEnvelope.data, envelope.data, 'upstream policy is not part of the projected data');

const slowShortSlice = candidate({
  rank: 'top_legend', rankLabel: 'Топ легенды', period: 'past_3_hours',
  availablePeriods: ['past_3_hours', 'past_day'], currentPatchPeriod: null, coin: 'on_coin', items: [],
  ...readStandardMetaMatrixSource({
    fetched_at: sourceUpdatedAt, expected_refresh_hours: 72, stale_after_hours: 76, stale: false,
  }),
});
assert.equal(createStandardMetaEnvelope(slowShortSlice, atAge(76)).freshness, 'fresh');
const overdue = createStandardMetaEnvelope(slowShortSlice, atAge(77));
assert.equal(overdue.freshness, 'stale', 'a cached upstream false does not outlive its own cutoff');
assert.equal(overdue.data.period, 'past_3_hours');
assert.equal(overdue.data.rank, 'top_legend');
assert.equal(overdue.data.coin, 'on_coin');
assert.deepEqual(overdue.data.items, [], 'an empty short rank/coin slice is still available');

for (const sourceFreshness of [
  undefined,
  { stale: 'true', expected_refresh_hours: '24', stale_after_hours: 28 },
  { expected_refresh_hours: 24 },
  { expected_refresh_hours: 72, stale_after_hours: 24 },
  { expected_refresh_hours: 12, stale_after_hours: 76 },
  { expected_refresh_hours: 12, stale_after_hours: Infinity },
]) {
  const legacy = candidate({ sourceFreshness });
  assert.equal(createStandardMetaEnvelope(legacy, atAge(7)).freshness, 'fresh');
  assert.equal(createStandardMetaEnvelope(legacy, atAge(8)).freshness, 'aging');
  assert.equal(createStandardMetaEnvelope(legacy, atAge(19)).freshness, 'aging');
  assert.equal(createStandardMetaEnvelope(legacy, atAge(20)).freshness, 'stale');
}
for (const fetched_at of [undefined, 'not a date', 2026]) {
  assert.throws(() => readStandardMetaMatrixSource({ fetched_at, stale: false }), /timestamp is invalid/);
}
assert.equal(createStandardMetaEnvelope(candidate({
  sourceFreshness: { expected_refresh_hours: 12, stale_after_hours: 16, stale: true },
}), atAge(1)).freshness, 'stale', 'an explicit stale flag cannot be cleared by local age');
assert.deepEqual(parseStandardMetaEnvelope(JSON.parse(JSON.stringify(envelope)), atAge(25)), envelope,
  'an older serialized v1 envelope remains readable as the snapshot it was');

assert.deepEqual(readStandardMetaPublication({
  fetched_at: sourceUpdatedAt,
  publication: {
    schema_version: 1,
    source_id: 'hsguru_meta_standard_legend',
    mode: 'early',
    published_at: sourceUpdatedAt,
  },
}, 'hsguru_meta_standard_legend'), { mode: 'early', publishedAt: sourceUpdatedAt });
assert.deepEqual(
  readStandardMetaPublication(legacyPayload(), 'hsguru_meta_standard_legend', publicationControl()),
  { mode: 'stable', publishedAt: sourceUpdatedAt },
  'the real N-1 payload uses its exact per-source publication row, not the global early policy',
);
assert.deepEqual(
  readStandardMetaPublication(
    legacyPayload(),
    'hsguru_meta_standard_legend',
    publicationControl({ publication_channel: 'stable_baseline' }),
  ),
  { mode: 'stable', publishedAt: sourceUpdatedAt },
);
assert.deepEqual(
  readStandardMetaPublication(
    legacyPayload({ structured: { provisional: true } }),
    'hsguru_meta_standard_legend',
    publicationControl({ publication_channel: 'early', supports_early: true }),
  ),
  { mode: 'early', publishedAt: sourceUpdatedAt },
);
assert.throws(
  () => readStandardMetaPublication(legacyPayload(), 'hsguru_meta_standard_legend'),
  /exactly one publication row/,
);
assert.throws(
  () => readStandardMetaPublication(
    legacyPayload(),
    'hsguru_meta_standard_legend',
    publicationControl({ published_fetched_at: '2026-07-21T04:00:00.000Z' }),
  ),
  /timestamp does not match/,
);
assert.throws(
  () => readStandardMetaPublication(
    legacyPayload({ source_id: 'hsguru_meta_wild_legend' }),
    'hsguru_meta_standard_legend',
    publicationControl(),
  ),
  /payload source identity does not match/,
  'matching control timestamps must not hide a misrouted public dataset',
);
assert.throws(
  () => readStandardMetaPublication(
    legacyPayload(),
    'hsguru_meta_standard_legend',
    publicationControl({}, [{
      source_id: 'hsguru_meta_standard_legend',
      supports_early: false,
      published_fetched_at: sourceUpdatedAt,
      publication_channel: 'stable',
    }]),
  ),
  /exactly one publication row/,
);
for (const publication_channel of ['unavailable', 'future-channel']) {
  assert.throws(
    () => readStandardMetaPublication(
      legacyPayload(),
      'hsguru_meta_standard_legend',
      publicationControl({ publication_channel }),
    ),
    /channel .* is incompatible/,
  );
}
assert.throws(
  () => readStandardMetaPublication(
    legacyPayload({ structured: { provisional: true } }),
    'hsguru_meta_standard_legend',
    publicationControl({ publication_channel: 'stable' }),
  ),
  /channel stable is incompatible/,
);
assert.throws(
  () => readStandardMetaPublication(
    legacyPayload({ structured: { provisional: true } }),
    'hsguru_meta_standard_legend',
    publicationControl({ publication_channel: 'early', supports_early: false }),
  ),
  /channel early is incompatible/,
);
assert.throws(
  () => readStandardMetaPublication({
    fetched_at: sourceUpdatedAt,
    publication: null,
    data: { source_id: 'hsguru_meta_standard_legend' },
  }, 'hsguru_meta_standard_legend'),
  /publication provenance is malformed/,
  'a present malformed publication field must fail closed instead of taking the N-1 branch',
);
assert.throws(
  () => readStandardMetaPublication({
    fetched_at: sourceUpdatedAt,
    publication: {
      schema_version: 1,
      source_id: 'another-source',
      mode: 'stable',
      published_at: sourceUpdatedAt,
    },
  }, 'hsguru_meta_standard_legend'),
  /does not match the source/,
);
let legacyControlReads = 0;
assert.deepEqual(await resolveStandardMetaPublication(
  legacyPayload(),
  'hsguru_meta_standard_legend',
  async () => {
    legacyControlReads += 1;
    return publicationControl();
  },
), { mode: 'stable', publishedAt: sourceUpdatedAt });
assert.equal(legacyControlReads, 1, 'legacy resolution must read parser-control exactly once');
let modernControlReads = 0;
assert.deepEqual(await resolveStandardMetaPublication({
  fetched_at: sourceUpdatedAt,
  publication: {
    schema_version: 1,
    source_id: 'hsguru_meta_standard_legend',
    mode: 'stable',
    published_at: sourceUpdatedAt,
  },
}, 'hsguru_meta_standard_legend', async () => {
  modernControlReads += 1;
  return publicationControl();
}), { mode: 'stable', publishedAt: sourceUpdatedAt });
assert.equal(modernControlReads, 0, 'modern provenance must not call the legacy control endpoint');
await assert.rejects(
  () => resolveStandardMetaPublication(
    legacyPayload(),
    'hsguru_meta_standard_legend',
    async () => { throw new Error('control unavailable'); },
  ),
  /control unavailable/,
  'an unavailable control plane must never make the server guess a publication mode',
);
assert.equal(createStandardMetaEnvelope(candidate(), now).datasetVersion, envelope.datasetVersion);
assert.notEqual(
  createStandardMetaEnvelope(candidate({
    items: (candidate().items as any[]).map((item, index) => index === 0
      ? { ...item, archetypeLabel: 'Другой перевод' }
      : item),
  }), now).datasetVersion,
  envelope.datasetVersion,
  'a translation change must produce a new deterministic dataset version',
);

const legacy = parseStandardMetaApiResponse(envelope.data, now);
assert.equal(legacy.legacy, true);
assert.equal(legacy.envelope, null);
assert.equal(legacy.data.items.length, 5);
assert.equal(
  parseStandardMetaApiResponse(candidate({ rank: 'all', rankLabel: 'Все ранги', coin: 'any_player' }), now).data.coin,
  'any_player',
);
assert.equal(
  parseStandardMetaApiResponse(candidate({ rank: 'all', rankLabel: 'Все ранги' }), now).data.rankLabel,
  'Все ранги',
);
assert.equal(
  parseStandardMetaApiResponse(candidate({ rank: 'diamond', rankLabel: 'Алмаз 1–4' }), now).data.rank,
  'diamond',
);
assert.equal(
  parseStandardMetaApiResponse(candidate({ rank: 'diamond_legend', rankLabel: 'Алмаз — Легенда' }), now).data.rank,
  'diamond_legend',
);
assert.equal(
  parseStandardMetaApiResponse(candidate({ period: 'patch_36.0.3' }), now).data.period,
  'patch_36.0.3',
);
assert.equal(
  parseStandardMetaApiResponse(candidate({ period: 'violet_hold' }), now).data.period,
  'violet_hold',
);
const mostWanted = parseStandardMetaApiResponse(candidate({
  period: 'most_wanted',
  availablePeriods: [
    'past_day',
    'past_3_days',
    'past_week',
    'past_2_weeks',
    'patch_36.0.3',
    'violet_hold',
    'most_wanted',
  ],
  currentPeriod: 'most_wanted',
}), now).data;
assert.equal(mostWanted.period, 'most_wanted');
assert.equal(mostWanted.currentPeriod, 'most_wanted');
assert.deepEqual(parseStandardMetaApiResponse(candidate(), now).data.availablePeriods, [
  'past_day',
  'past_3_days',
  'past_week',
  'past_2_weeks',
  'patch_36.0.3',
  'violet_hold',
]);
assert.equal(parseStandardMetaApiResponse(candidate(), now).data.currentPatchPeriod, 'patch_36.0.3');
const blackEmpirePeriods = [
  'past_3_hours', 'past_6_hours', 'past_day', 'past_3_days', 'past_week', 'past_2_weeks', 'past_30_days',
  'patch_36.6.3', 'black_empire',
];
const blackEmpire = parseStandardMetaApiResponse(candidate({
  period: 'black_empire',
  availablePeriods: blackEmpirePeriods,
  currentPeriod: 'black_empire',
  currentPatchPeriod: 'patch_36.6.3',
}), now).data;
assert.equal(blackEmpire.period, 'black_empire');
assert.equal(blackEmpire.currentPeriod, 'black_empire');
assert.deepEqual(blackEmpire.availablePeriods, blackEmpirePeriods);
assert.throws(
  () => parseStandardMetaApiResponse(candidate({ period: 'past_year' }), now),
  /period is unsupported/,
);
assert.equal(parseStandardMetaApiResponse(candidate({ coin: 'on_coin' }), now).data.coin, 'on_coin');
assert.equal(parseStandardMetaApiResponse(candidate({ coin: 'going_first' }), now).data.coin, 'going_first');
assert.equal(parseStandardMetaApiResponse(candidate({
  period: 'black_empire_ban',
  availablePeriods: [...blackEmpirePeriods, 'black_empire_ban'],
  currentPeriod: 'black_empire',
  currentPatchPeriod: 'patch_36.6.3',
}), now).data.period, 'black_empire_ban');
// The source's answer of 2026-12-23: its new balance window has no name here yet.
const nerfWindow = readStandardMetaSourcePeriods({
  available_periods: ['past_day', 'patch_37.2.2', 'arcane_seal_nerf', 'black_empire_ban', 7],
  current_period: 'arcane_seal_nerf', current_patch_period: 'patch_37.2.2',
});
assert.deepEqual(nerfWindow, {
  availablePeriods: ['past_day', 'patch_37.2.2', 'black_empire_ban'],
  currentPeriod: 'patch_37.2.2', currentPatchPeriod: 'patch_37.2.2',
});
assert.equal(parseStandardMetaApiResponse(candidate(nerfWindow), now).data.items.length, 5,
  'an unknown source window must not take the meta down');
assert.deepEqual(readStandardMetaSourcePeriods({
  available_periods: ['black_empire', 'black_empire_ban'], current_period: 'black_empire', current_patch_period: 'patch_37.2.2',
}), { availablePeriods: ['black_empire', 'black_empire_ban'], currentPeriod: 'black_empire', currentPatchPeriod: null });
assert.equal(readStandardMetaSourcePeriods({ available_periods: ['past_day', 'arcane_seal_nerf'], current_period: 'arcane_seal_nerf' })
  .currentPeriod, null);
assert.equal(readStandardMetaSourcePeriods(null).availablePeriods.length, 7);
assert.throws(
  () => parseStandardMetaApiResponse(candidate({ coin: 'second' }), now),
  /coin is unsupported/,
);
assert.throws(
  () => parseStandardMetaApiResponse(candidate({
    items: (candidate().items as any[]).map(item => ({ ...item, winrate: 97 })),
  }), now),
  /widespread extreme winrates/,
  'legacy compatibility must keep the same plausibility gate',
);
assert.throws(
  () => parseStandardMetaApiResponse({
    ...envelope,
    data: candidate({
      items: (candidate().items as any[]).map(item => ({ ...item, winrate: 97 })),
    }),
  }, now),
  /widespread extreme winrates/,
  'versioned envelopes must not bypass the plausibility gate',
);
assert.throws(
  () => parseStandardMetaEnvelope({ ...envelope, partial: true }, now),
  /quality assessment does not match/,
  'versioned envelope quality must be derived from its payload',
);

const unsupported = { ...envelope, schemaVersion: 2 };
assert.throws(
  () => parseStandardMetaApiResponse(unsupported, now),
  (error: unknown) => error instanceof DatasetContractError && error.code === 'UNSUPPORTED_SCHEMA_VERSION',
  'a present schemaVersion must never fall back to the legacy parser',
);
assert.match(datasetContractErrorMessage(new DatasetContractError('UNSUPPORTED_SCHEMA_VERSION', 'test')), /Обновите страницу/);

assert.throws(
  () => createStandardMetaEnvelope(candidate({ publicationMode: undefined }), now),
  /authoritative publicationMode/,
  'publication provenance must fail closed',
);
assert.throws(
  () => createStandardMetaEnvelope(candidate({
    items: (candidate().items as any[]).map((item, index) => index === 1
      ? { ...item, id: 'deck-0' }
      : item),
  }), now),
  /duplicate item id/,
);
assert.throws(
  () => createStandardMetaEnvelope(candidate({
    items: (candidate().items as any[]).map(item => ({ ...item, winrate: 100 })),
  }), now),
  /implausible exact winrate/,
);
assert.throws(
  () => createStandardMetaEnvelope(candidate({
    items: (candidate().items as any[]).map(item => ({ ...item, winrate: 97 })),
  }), now),
  /widespread extreme winrates/,
  'the historic 97% corruption pattern must be rejected',
);
assert.throws(
  () => createStandardMetaEnvelope(candidate({
    items: (candidate().items as any[]).map((item, index) => index === 0
      ? { ...item, popularity: 101 }
      : item),
  }), now),
  /outside 0\.\.100/,
);
assert.throws(
  () => createStandardMetaEnvelope(candidate({
    items: (candidate().items as any[]).map((item, index) => index === 0
      ? { ...item, games: -1 }
      : item),
  }), now),
  /non-negative integer/,
);

const early = createStandardMetaEnvelope(candidate({
  publicationMode: 'early',
  items: [(candidate().items as any[])[0]],
}), now);
assert.equal(early.mode, 'early');
assert.equal(early.partial, true);
assert.equal(early.quality.status, 'warning');
assert.match(early.quality.warnings[0], /Ранняя мета/);

const emptyStable = createStandardMetaEnvelope(candidate({ items: [] }), now);
assert.equal(emptyStable.partial, false);
assert.equal(emptyStable.quality.status, 'warning');
assert.match(emptyStable.quality.warnings[0], /Нет архетипов/);

const largeStable = createStandardMetaEnvelope(candidate({
  items: Array.from({ length: 12 }, (_, index) => ({
    ...(candidate().items as any[])[index % 5],
    id: `large-${index}`,
    slug: `large-deck-${index}`,
    archetype: `Large Deck ${index}`,
    archetypeLabel: `Большая колода ${index}`,
  })),
}), now);
assert.throws(
  () => assertStandardMetaContinuity(envelope, largeStable),
  /stable collection shrank unexpectedly \(12 -> 5\)/,
);
assert.doesNotThrow(() => assertStandardMetaContinuity(early, largeStable));

const corruptCandidate = candidate({
  items: (candidate().items as any[]).map(item => ({ ...item, winrate: 97 })),
});
const previousCandidate = candidate();
const selectedFallback = selectStandardMetaCandidate(corruptCandidate, previousCandidate, now);
assert.equal(selectedFallback.data, previousCandidate);
assert.notEqual(selectedFallback.rejectedError, null);
assert.equal(selectedFallback.envelope.datasetVersion, envelope.datasetVersion);
assert.throws(
  () => selectStandardMetaCandidate(corruptCandidate, null, now),
  /widespread extreme winrates/,
  'an invalid first candidate must fail closed when no last known good version exists',
);

assert.throws(
  () => createStandardMetaEnvelope(candidate({ publicationMode: 'early', items: [] }), now),
  /early snapshot has only 0 items/,
);
assert.throws(
  () => createStandardMetaEnvelope(candidate({
    items: Array.from({ length: 501 }, (_, index) => ({
      ...(candidate().items as any[])[index % 5],
      id: `oversized-${index}`,
      slug: `oversized-deck-${index}`,
      archetype: `Oversized Deck ${index}`,
      archetypeLabel: `Слишком большая колода ${index}`,
    })),
  }), now),
  /500-record safety limit/,
);
assert.throws(
  () => parseStandardMetaEnvelope({ ...early, partial: false }, now),
  /early mode requires partial data/,
);

// The public teaser may carry the games of the whole slice: a count, or nothing.
const sampleOf = (totalGames: unknown) => parseStandardMetaApiResponse({ ...candidate(), totalGames }).data.totalGames;
assert.equal(sampleOf(4_500), 4_500);
assert.equal(sampleOf(0), 0);
assert.equal(sampleOf(undefined), undefined);
assert.equal('totalGames' in parseStandardMetaApiResponse(candidate()).data, false);
for (const bad of [-1, 4_500.5, '4500', Number.MAX_SAFE_INTEGER + 1]) {
  assert.throws(() => sampleOf(bad), /totalGames must be a non-negative integer/, `total ${String(bad)}`);
}

console.log('standard meta versioned runtime contract tests passed');
