/**
 * Local vector artwork (in 88×120 token units) for layers without static wiki
 * crops: legendary dragon crest, frozen frost sheen, immune aura, silenced cross,
 * elusive shimmer, trigger lightning bolt and Windfury paths. No game client
 * textures or Joust sprites are used.
 */

export const LEGENDARY_CREST_PATHS = {
  /** Outer arched dragon silhouette crowning the upper rim of the 88×120 frame. */
  outer:
    'M16,44 C15,24 27,10 44,9 C61,10 73,24 72,44 L67,41 C67,25 57,15 44,14 C31,15 21,25 21,41 Z '
    + 'M24,18 L18,9 L28,13 L35,5 L39,11 L44,4 L49,11 L53,5 L60,13 L70,9 L64,18 '
    + 'C58,14 51,12 44,12 C37,12 30,14 24,18 Z',
  /** Inner ridge highlight for depth. */
  highlight:
    'M26,17 L34,9 L40,13 L44,8 L48,13 L54,9 L62,17 C56,14 50,13 44,13 C38,13 32,14 26,17 Z',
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
