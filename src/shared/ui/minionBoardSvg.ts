/**
 * Local vector artwork (in 88×120 token units) for layers without static wiki
 * crops: frozen frost sheen, immune aura, compact corner silence badge,
 * elusive shimmer, trigger lightning bolt and Windfury paths. No game client
 * textures or Joust sprites are used.
 */

export const TRIGGER_BOLT_PATH = 'M46.2,100.8 L39.8,108.2 L43.6,108.2 L41.8,113.8 L48.4,106.0 L44.5,106.0 Z';

/** Compact silence medallion near the upper-right rim so the minion portrait stays unobstructed. */
export const SILENCED_BADGE = {
  cx: 66,
  cy: 27,
  r: 7.4,
  cross: ['M62.6,23.6 L69.4,30.4', 'M69.4,23.6 L62.6,30.4'] as const,
} as const;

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
