type JsonRecord = Record<string, unknown>;

export type ConstructedCardFormat = 'standard' | 'wild';
export type ConstructedCardPeriod = '1d' | '3d' | '7d' | '14d' | 'patch';
export type ConstructedCardRank = 'legend' | 'diamond_4_1' | 'diamond' | 'platinum';

export type ConstructedCardPeriodDescriptor = {
  id: ConstructedCardPeriod;
  label: string;
  timeRange: string | null;
  patch: string | null;
};

export type ConstructedCardRankDescriptor = {
  id: ConstructedCardRank;
  label: string;
  rankRange: string;
};

export type ConstructedCardHistoryPoint = {
  recordedAt: string;
  deckPopularity: number | null;
  deckWinrate: number | null;
  averageCopies: number | null;
  timesPlayed: number | null;
  winrateWhenPlayed: number | null;
  winrateWhenDrawn: number | null;
  keepPercentage: number | null;
  openingHandWinrate: number | null;
  averageTurnsInHand: number | null;
  averageTurnPlayed: number | null;
};

/** Play-weighted average of sampled cards at one snapshot. */
export type ConstructedCardHistoryAveragePoint = {
  recordedAt: string;
  deckWinrate: number | null;
  winrateWhenPlayed: number | null;
};

/** Comparison line of the card history: its class, or the whole format for neutral cards. */
export type ConstructedCardHistoryReference = {
  scope: 'class' | 'format';
  label: string;
  points: ConstructedCardHistoryAveragePoint[];
};

export type ConstructedCardHistoryContext = {
  /** First snapshot of the card in the slice, whatever range was requested. */
  trackedSince: string | null;
  references: ConstructedCardHistoryReference[];
};

export type ConstructedCardCollection = {
  cards: JsonRecord[];
  updatedAt: string | null;
  sourceUrl: string;
  warning?: string | null;
  cacheSource: 'fresh' | 'LKG';
  dataStatus: 'fresh' | 'stale';
  partial: false;
  datasetVersion: string;
  catalogVerifiedAt: string;
  catalogPublishedAt: string;
  period?: ConstructedCardPeriodDescriptor;
  rank?: ConstructedCardRankDescriptor;
};

export type ConstructedCardDetailResult = {
  card: JsonRecord;
  cacheSource: 'fresh' | 'LKG';
  dataStatus: 'fresh' | 'stale';
  partial: boolean;
  warning: string | null;
  datasetVersion: string;
  period?: ConstructedCardPeriodDescriptor;
  rank?: ConstructedCardRankDescriptor;
};

export type ConstructedCardCatalogHealth = {
  format: ConstructedCardFormat;
  state: 'fresh' | 'stale' | 'expired' | 'missing';
  dataStatus: 'fresh' | 'stale' | 'unavailable';
  cacheSource: 'fresh' | 'LKG' | null;
  verifiedAt: string | null;
  publishedAt: string | null;
  records: number;
  datasetVersion: string | null;
  warning: string | null;
};

export type ConstructedCardDataService = {
  /** Anonymous catalog identity and descriptors, without statistics reads or history writes. */
  loadPublicCards?: (
    format: ConstructedCardFormat,
    period?: ConstructedCardPeriod,
    rank?: ConstructedCardRank,
  ) => Promise<ConstructedCardCollection>;
  /** Public identity already in memory or on disk, without any source read; null when there is none. */
  peekPublicCards?: (format: ConstructedCardFormat) => ConstructedCardCollection | null;
  loadCards: (
    format: ConstructedCardFormat,
    period?: ConstructedCardPeriod,
    rank?: ConstructedCardRank,
  ) => Promise<ConstructedCardCollection>;
  loadCardDetail: (
    format: ConstructedCardFormat,
    cardId: string,
    period?: ConstructedCardPeriod,
    statsFormat?: ConstructedCardFormat,
    rank?: ConstructedCardRank,
  ) => Promise<ConstructedCardDetailResult | null>;
  loadCardHistory: (
    format: ConstructedCardFormat,
    cardId: string,
    period?: ConstructedCardPeriod,
    rank?: ConstructedCardRank,
    days?: number,
  ) => Promise<ConstructedCardHistoryPoint[]>;
  /** Paid: history start and class/format averages at the snapshots of `points`. */
  loadCardHistoryContext?: (
    format: ConstructedCardFormat,
    cardId: string,
    period: ConstructedCardPeriod,
    rank: ConstructedCardRank,
    days: number,
    points: ConstructedCardHistoryPoint[],
  ) => Promise<ConstructedCardHistoryContext>;
  getCatalogHealth: (format: ConstructedCardFormat) => ConstructedCardCatalogHealth;
  invalidate?: () => void;
};

export type ConstructedCardDeck = {
  id: string;
  title: string;
  archetype: string | null;
  archetypeLabel: string;
  /** Slug of the archetype page when the archetype catalog of the format lists it. */
  archetypeSlug?: string | null;
  className: string | null;
  deckCode: string;
  source: string | null;
  sourceUrl: string | null;
  winrate: number | null;
  score: string | null;
  updatedAt: string | null;
};

export class ConstructedCardUpstreamError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ConstructedCardUpstreamError';
    this.status = Number.isInteger(status) ? status : null;
  }
}

export class ConstructedCardCatalogUnavailableError extends Error {
  readonly retryAfterSeconds = 60;

  constructor(message = 'Constructed card catalog is unavailable', options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ConstructedCardCatalogUnavailableError';
  }
}

export class ConstructedCardDetailUnavailableError extends Error {
  readonly retryAfterSeconds = 60;

  constructor(message = 'Constructed card detail could not be authoritatively resolved', options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ConstructedCardDetailUnavailableError';
  }
}
