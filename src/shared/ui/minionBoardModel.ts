/**
 * Shared Mino-style minion board model, geometry, stat formatting and
 * accessible labelling for replay pages, embeds, player cabinet and OG images.
 *
 * Geometry mirrors Hearthpulse Companion `TokenGeometry` (88×120 cell units);
 * stat shortening mirrors `StatNumber.Short` with Russian Cyrillic suffixes.
 */

export const MINION_KEYWORDS = [
  'TAUNT',
  'DIVINE_SHIELD',
  'REBORN',
  'WINDFURY',
  'MEGA_WINDFURY',
  'POISONOUS',
  'VENOMOUS',
  'STEALTH',
  'FROZEN',
  'IMMUNE',
  'SILENCED',
  'UNTARGETABLE',
  'DEATHRATTLE',
  'TRIGGER',
] as const;

export type MinionKeyword = typeof MINION_KEYWORDS[number];
export type MinionStatTone = 'plain' | 'buffed' | 'damaged';
export type MinionBottomBadge = 'poison' | 'deathrattle' | 'trigger';

export type BoardCardMeta = {
  baseAttack?: number;
  baseHealth?: number;
  goldenBaseAttack?: number;
  goldenBaseHealth?: number;
  legendary?: boolean;
  tier?: number;
  mechanics?: readonly MinionKeyword[];
};

export type BoardMinionCard = {
  cardId: string;
  name: string;
  attack: number;
  health: number;
  golden?: boolean;
  legendary?: boolean;
  baseAttack?: number | null;
  baseHealth?: number | null;
  damaged?: boolean;
  tier?: number | null;
  keywords?: readonly MinionKeyword[];
};

export type TokenRect = { x: number; y: number; width: number; height: number };

export const TOKEN_GEOMETRY = {
  width: 88,
  height: 120,
  /** Frame slot aperture from Companion `TokenGeometry.Aperture` (frame pixels / 3). */
  aperture: { x: 46 / 3, y: 70 / 3, width: 172 / 3, height: 233 / 3 } as TokenRect,
  /** Aperture grown by 1 unit each side so portrait art reaches under the rim. */
  portraitBox: { x: 46 / 3 - 1, y: 70 / 3 - 1, width: 172 / 3 + 2, height: 233 / 3 + 2 } as TokenRect,
  attack: { x: 7.74, y: 73.88, width: 25.57, height: 27.19 } as TokenRect,
  health: { x: 56.35, y: 65.7, width: 22.28, height: 33.28 } as TokenRect,
  vial: { x: 37.75, y: 102.1, width: 12.5, height: 16.8 } as TokenRect,
  deathrattle: { x: 36, y: 101.12, width: 16, height: 11.75 } as TokenRect,
  trigger: { x: 37.5, y: 99.5, width: 13, height: 15 } as TokenRect,
  attackCenter: { x: 23.0, y: 89.6 },
  healthCenter: { x: 66.4, y: 89.2 },
  assetBase: '/bg-tokens-v1',
  statColors: {
    plain: '#ffffff',
    buffed: '#38f424',
    damaged: '#ff5a4c',
    outline: '#050508',
  },
  /** Windfury gusts from Companion `TokenGeometry.WindGust`. */
  windGust:
    'M26.7,105.2 L25.0,103.6 L23.6,102.0 L22.0,100.3 L20.7,98.6 L19.2,96.8 L18.0,94.8 L16.9,92.9 L15.7,90.9 L14.7,88.7 L13.8,86.4 L12.9,84.3 L12.1,81.9 L11.5,79.5 L10.9,77.1 L10.5,74.7 L10.1,72.2 L9.8,69.7 L9.7,67.2 L9.6,64.7 L9.6,62.2 L9.8,59.7 L10.0,57.3 L10.3,54.8 L10.7,52.7 L10.7,52.2 L10.9,51.5 L11.2,51.1 L11.7,50.6 L12.3,50.4 L13.1,50.3 L13.7,50.5 L14.3,51.0 L14.8,51.7 L15.0,52.5 L15.0,53.4 L14.6,54.3 L14.0,55.0 L13.1,55.3 L12.0,55.3 L11.0,54.6 L10.1,55.9 L11.2,57.1 L13.0,57.7 L14.9,57.6 L16.7,56.5 L17.9,55.0 L18.6,52.8 L18.6,50.5 L17.9,48.4 L16.6,46.4 L14.8,45.1 L12.7,44.4 L10.5,44.4 L8.3,45.2 L6.4,46.4 L4.8,48.4 L3.7,50.8 L3.4,53.8 L3.2,56.7 L3.1,59.5 L3.2,62.3 L3.3,65.1 L3.6,67.9 L4.0,70.6 L4.5,73.5 L5.1,76.1 L5.8,78.7 L6.7,81.3 L7.6,83.8 L8.6,86.3 L9.9,88.7 L11.1,91.0 L12.4,93.1 L13.9,95.2 L15.3,97.2 L17.0,99.0 L18.6,100.7 L20.4,102.3 L22.1,103.8 L24.1,105.1 L26.1,106.1 Z M61.3,18.8 L63.0,20.4 L64.4,22.0 L66.0,23.7 L67.3,25.4 L68.8,27.2 L70.0,29.2 L71.1,31.1 L72.3,33.1 L73.3,35.3 L74.2,37.6 L75.1,39.7 L75.9,42.1 L76.5,44.5 L77.1,46.9 L77.5,49.3 L77.9,51.8 L78.2,54.3 L78.3,56.8 L78.4,59.3 L78.4,61.8 L78.2,64.3 L78.0,66.7 L77.7,69.2 L77.3,71.3 L77.3,71.8 L77.1,72.5 L76.8,72.9 L76.3,73.4 L75.7,73.6 L74.9,73.7 L74.3,73.5 L73.7,73.0 L73.2,72.3 L73.0,71.5 L73.0,70.6 L73.4,69.7 L74.0,69.0 L74.9,68.7 L76.0,68.7 L77.0,69.4 L77.9,68.1 L76.8,66.9 L75.0,66.3 L73.1,66.4 L71.3,67.5 L70.1,69.0 L69.4,71.2 L69.4,73.5 L70.1,75.6 L71.4,77.6 L73.2,78.9 L75.4,79.6 L77.5,79.6 L79.7,78.8 L81.6,77.6 L83.2,75.6 L84.3,73.2 L84.6,70.2 L84.8,67.3 L84.9,64.5 L84.8,61.7 L84.7,58.9 L84.4,56.1 L84.0,53.4 L83.5,50.5 L82.9,47.9 L82.2,45.3 L81.3,42.7 L80.4,40.2 L79.4,37.7 L78.1,35.3 L76.9,33.0 L75.6,30.9 L74.1,28.8 L72.7,26.8 L71.0,25.0 L69.4,23.3 L67.6,21.7 L65.9,20.2 L63.9,18.9 L61.9,17.9 Z',
  /** Mega-Windfury outer streaks from Companion `TokenGeometry.WindStreak`. */
  windStreak:
    'M22.4,107.0 L20.7,105.2 L18.9,103.2 L17.3,101.2 L15.6,99.1 L14.2,96.9 L12.9,94.6 L11.5,92.1 L10.4,89.6 L9.2,87.0 L8.3,84.4 L7.5,81.7 L6.8,78.9 L6.2,76.1 L5.6,73.2 L5.3,70.3 L5.0,67.5 L4.9,64.5 L4.9,61.5 L5.1,58.6 L5.4,55.8 L5.7,52.9 L6.3,50.1 L6.1,47.0 L5.7,43.8 L5.1,43.6 L3.4,46.2 L1.9,49.1 L1.4,52.1 L1.1,55.3 L1.0,58.4 L1.0,61.5 L1.1,64.6 L1.3,67.8 L1.7,70.9 L2.2,73.9 L2.9,76.9 L3.7,79.8 L4.6,82.8 L5.6,85.6 L6.8,88.4 L8.0,91.0 L9.5,93.5 L11.0,96.0 L12.5,98.2 L14.3,100.4 L16.1,102.4 L18.0,104.4 L20.0,106.1 L22.0,107.5 Z M65.6,17.0 L67.3,18.8 L69.1,20.8 L70.7,22.8 L72.4,24.9 L73.8,27.1 L75.1,29.4 L76.5,31.9 L77.6,34.4 L78.8,37.0 L79.7,39.6 L80.5,42.3 L81.2,45.1 L81.8,47.9 L82.4,50.8 L82.7,53.7 L83.0,56.5 L83.1,59.5 L83.1,62.5 L82.9,65.4 L82.6,68.2 L82.3,71.1 L81.7,73.9 L81.9,77.0 L82.3,80.2 L82.9,80.4 L84.6,77.8 L86.1,74.9 L86.6,71.9 L86.9,68.7 L87.0,65.6 L87.0,62.5 L86.9,59.4 L86.7,56.2 L86.3,53.1 L85.8,50.1 L85.1,47.1 L84.3,44.2 L83.4,41.2 L82.4,38.4 L81.2,35.6 L80.0,33.0 L78.5,30.5 L77.0,28.0 L75.5,25.8 L73.7,23.6 L71.9,21.6 L70.0,19.6 L68.0,17.9 L66.0,16.5 Z',
} as const;

const KEYWORD_SET = new Set<string>(MINION_KEYWORDS);
const KEYWORD_ALIASES: Record<string, MinionKeyword> = {
  ELUSIVE: 'UNTARGETABLE',
  CANT_BE_TARGETED_BY_SPELLS: 'UNTARGETABLE',
  TRIGGER_VISUAL: 'TRIGGER',
};

const KEYWORD_LABELS: Record<MinionKeyword, string> = {
  TAUNT: 'провокация',
  DIVINE_SHIELD: 'божественный щит',
  REBORN: 'перерождение',
  WINDFURY: 'неистовство ветра',
  MEGA_WINDFURY: 'меганеистовство ветра',
  POISONOUS: 'яд',
  VENOMOUS: 'токсичность',
  STEALTH: 'маскировка',
  FROZEN: 'заморозка',
  IMMUNE: 'неуязвимость',
  SILENCED: 'немота',
  UNTARGETABLE: 'неуловимость',
  DEATHRATTLE: 'предсмертный хрип',
  TRIGGER: 'срабатывающий эффект',
};

const STAT_UNITS = [
  { unit: 1_000, suffix: 'к' },
  { unit: 1_000_000, suffix: 'М' },
  { unit: 1_000_000_000, suffix: 'Б' },
] as const;

/** Rounds half away from zero at `decimals` places, matching Companion `StatNumber.Short`. */
function roundHalfUp(value: number, decimals: number): number {
  const factor = decimals === 1 ? 10 : 1;
  return Math.floor(value * factor + 0.5 + 1e-12) / factor;
}

/**
 * Short stat string for a token badge: whole up to 999, then Russian `к`/`М`/`Б`
 * with one decimal comma while single-digit (`1,4к`, `2к`, `1,2М`). Exact values
 * remain in the accessible label.
 */
export function formatMinionStat(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.trunc(value);
  if (rounded < 0) return `−${formatMinionStat(-rounded)}`;
  if (rounded < 1_000) return String(rounded);

  let step = 0;
  for (let i = STAT_UNITS.length - 1; i >= 0; i -= 1) {
    if (rounded >= STAT_UNITS[i].unit) {
      step = i;
      break;
    }
  }
  while (true) {
    const { unit, suffix } = STAT_UNITS[step];
    const exact = rounded / unit;
    const decimals = exact < 10 ? 1 : 0;
    const shown = roundHalfUp(exact, decimals);
    if (shown >= 1_000 && step < STAT_UNITS.length - 1) {
      step += 1;
      continue;
    }
    const formatted = decimals === 1 && shown < 10
      ? shown.toFixed(1).replace(/\.0$/, '').replace('.', ',')
      : String(Math.round(shown));
    return `${formatted}${suffix}`;
  }
}

/** Font size in 88×120 token units, shrinking as the badge text gets longer. */
export function minionStatFontSize(text: string): number {
  if (text.length <= 1) return 15;
  if (text.length === 2) return 14;
  if (text.length === 3) return 11.5;
  return 9.5;
}

/** Deduplicates keywords and applies game exclusions (Mega-Windfury > Windfury, Poisonous > Venomous). */
export function normalizeMinionKeywords(raw?: readonly string[]): MinionKeyword[] {
  if (!raw?.length) return [];
  const found = new Set<MinionKeyword>();
  for (const item of raw) {
    const normalized = KEYWORD_ALIASES[item] ?? (KEYWORD_SET.has(item) ? (item as MinionKeyword) : null);
    if (normalized) found.add(normalized);
  }
  if (found.has('MEGA_WINDFURY')) found.delete('WINDFURY');
  if (found.has('POISONOUS')) found.delete('VENOMOUS');
  return MINION_KEYWORDS.filter(keyword => found.has(keyword));
}

/** The single lower-rim icon: poison vial takes precedence over Deathrattle and Trigger. */
export function minionBottomBadge(keywords: readonly MinionKeyword[]): MinionBottomBadge | null {
  if (keywords.includes('POISONOUS') || keywords.includes('VENOMOUS')) return 'poison';
  if (keywords.includes('DEATHRATTLE')) return 'deathrattle';
  if (keywords.includes('TRIGGER')) return 'trigger';
  return null;
}

export function minionAttackTone(attack: number, baseAttack?: number | null): MinionStatTone {
  return typeof baseAttack === 'number' && baseAttack >= 0 && attack > baseAttack ? 'buffed' : 'plain';
}

export function minionHealthTone(health: number, baseHealth?: number | null, damaged = false): MinionStatTone {
  if (damaged) return 'damaged';
  return typeof baseHealth === 'number' && baseHealth >= 0 && health > baseHealth ? 'buffed' : 'plain';
}

/** Combines live minion data with optional card-catalog base stats and printed icons. */
export function enrichBoardMinion(minion: BoardMinionCard, meta?: BoardCardMeta | null): BoardMinionCard {
  const golden = minion.golden === true;
  const keywords = normalizeMinionKeywords(minion.keywords);
  const silenced = keywords.includes('SILENCED');
  const merged = new Set<MinionKeyword>(keywords);
  if (!silenced && meta?.mechanics?.length) {
    for (const mechanic of meta.mechanics) {
      if (mechanic === 'DEATHRATTLE' || mechanic === 'TRIGGER') merged.add(mechanic);
    }
  }
  const baseAttack = minion.baseAttack ?? (meta ? (golden ? (meta.goldenBaseAttack ?? (meta.baseAttack !== undefined ? meta.baseAttack * 2 : null)) : (meta.baseAttack ?? null)) : null);
  const baseHealth = minion.baseHealth ?? (meta ? (golden ? (meta.goldenBaseHealth ?? (meta.baseHealth !== undefined ? meta.baseHealth * 2 : null)) : (meta.baseHealth ?? null)) : null);
  return {
    ...minion,
    golden,
    legendary: minion.legendary ?? (meta?.legendary === true),
    baseAttack,
    baseHealth,
    tier: minion.tier ?? meta?.tier ?? null,
    keywords: normalizeMinionKeywords([...merged]),
  };
}

/** Screen-reader label with exact stats, golden/legendary flags and active keywords. */
export function minionAriaLabel(minion: BoardMinionCard): string {
  const parts: string[] = [minion.name];
  if (minion.golden) parts.push('золотой');
  if (minion.legendary) parts.push('легендарный');
  parts.push(`атака ${minion.attack}`);
  parts.push(minion.damaged ? `здоровье ${minion.health} (ранен)` : `здоровье ${minion.health}`);
  for (const keyword of normalizeMinionKeywords(minion.keywords)) {
    parts.push(KEYWORD_LABELS[keyword]);
  }
  return parts.join(', ');
}

export function minionPortraitUrl(cardId: string): string {
  return `/api/card-image/${encodeURIComponent(cardId)}/portrait.webp`;
}

export function minionFullCardUrl(cardId: string): string {
  return `/api/card-image/${encodeURIComponent(cardId)}/full.webp`;
}

export function minionThumbUrl(cardId: string): string {
  return `/api/card-image/${encodeURIComponent(cardId)}/thumb.webp`;
}
