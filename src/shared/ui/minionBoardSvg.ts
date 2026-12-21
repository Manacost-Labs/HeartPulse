/**
 * Local vector artwork (in 88×120 token units) for layers without static wiki
 * crops: legendary dragon crest, frozen frost sheen, immune aura, silenced cross,
 * elusive shimmer, trigger lightning bolt and Windfury paths. No game client
 * textures or Joust sprites are used.
 */

export const LEGENDARY_CREST_PATHS = {
  /** Compact arched dragon crown resting along the upper rim of the 88×120 frame. */
  outer:
    'M20,25 L16,13 L26,17 L33,6 L38,13 L44,4 L50,13 L55,6 L62,17 L72,13 L68,25 '
    + 'C61,20 53,18 44,18 C35,18 27,20 20,25 Z',
  /** Inner ridge highlight for depth. */
  highlight:
    'M24,22 L22,15 L29,18 L34,10 L39,15 L44,8 L49,15 L54,10 L59,18 L66,15 L64,22 '
    + 'C58,19 51,17.5 44,17.5 C37,17.5 30,19 24,22 Z',
} as const;

export const TRIGGER_BOLT_PATH = 'M46.2,100.8 L39.8,108.2 L43.6,108.2 L41.8,113.8 L48.4,106.0 L44.5,106.0 Z';

export const SILENCED_CROSS_PATHS = [
  'M27,44 L61,78',
  'M61,44 L27,78',
] as const;

export const FROZEN_SHARDS_PATHS = [
  'M22,42 L31,34 L27,48 Z',
  'M66,42 L57,34 L61,48 Z',
  'M24,78 L34,86 L28,70 Z',
  'M64,78 L54,86 L60,70 Z',
] as const;

export function pctX(units: number): string {
  return `${((units / 88) * 100).toFixed(3)}%`;
}

export function pctY(units: number): string {
  return `${((units / 120) * 100).toFixed(3)}%`;
}
