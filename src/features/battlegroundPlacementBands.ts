/** Where an average place stands among the others it is shown with: lower is better. */
export type PlacementBand = 'strong' | 'good' | 'even' | 'weak';

/** An average place written as the sources write it (`3,72`, `3.72`); null for anything else. */
export function placementNumber(value: unknown): number | null {
  const parsed = Number.parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * The colour band of an average place by the quarter of its list it falls in. Solo (1–8), duos (1–4) and the builds
 * (a narrower 2.8–4.5) have different scales, so a fixed threshold would paint one list all green and another all
 * red; the quarter reads the same everywhere: the best quarter strong, the worst weak.
 */
export function placementBands(values: Iterable<unknown>): (value: unknown) => PlacementBand | null {
  const sorted = [...values].map(placementNumber).filter((value): value is number => value !== null).sort((a, b) => a - b);
  if (sorted.length < 4) return () => null;
  const at = (share: number) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
  const [first, second, third] = [at(0.25), at(0.5), at(0.75)];
  return value => {
    const place = placementNumber(value);
    if (place === null) return null;
    if (place < first) return 'strong';
    if (place < second) return 'good';
    if (place < third) return 'even';
    return 'weak';
  };
}

/** The share of the first four places from an eight-place distribution (`['16.2%', …]`), in percent; null without four. */
export function topFourShare(distribution: unknown[] | null | undefined): number | null {
  const places = (distribution ?? []).slice(0, 4).map(value => Number.parseFloat(String(value).replace(',', '.')));
  return places.length === 4 && places.every(Number.isFinite) ? places.reduce((sum, value) => sum + value, 0) : null;
}
