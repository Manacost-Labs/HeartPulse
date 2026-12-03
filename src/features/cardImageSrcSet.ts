const CARD_IMAGE = /^((?:https?:\/\/[^/?#]+)?\/api\/card-image\/[^/?#]+\/)(thumb|full)\.webp(\?[^#]*)?$/;
/** The server's copies of a card picture (server/cardImageDerivedVariants.ts, server/cardImageCache.ts) by width. */
const CARD_IMAGE_WIDTHS = [['small', 180], ['medium', 300], ['thumb', 360], ['full', 512]] as const;

/**
 * The `srcset` of a card picture `/api/card-image/<id>/thumb.webp` or `full.webp` (relative, or on the site's or
 * the CDN's origin): its 180, 300 and 360 px copies, and the 512 px one for a `full` source, so a page that draws a
 * card 80–230 CSS px wide gets the smallest one sharp on the reader's screen and never one larger than it asked
 * for. Undefined for any other picture.
 */
export function cardImageSrcSet(src: string | null | undefined): string | undefined {
  const match = CARD_IMAGE.exec(String(src ?? ''));
  if (!match) return undefined;
  const [, base, largest, query = ''] = match;
  const widths = CARD_IMAGE_WIDTHS.slice(0, largest === 'full' ? 4 : 3);
  return widths.map(([variant, width]) => `${base}${variant}.webp${query} ${width}w`).join(', ');
}

/**
 * The width a card of the catalog grids is drawn at (the «Карты» gallery, the arena tier list: two columns on a
 * phone, four, five and six beside the 290 px menu, at most 230 px; measured 159, 170, 121, 150 and 218 px at 360,
 * 768, 1024, 1366 and 1920). A 1x screen at 1366 px takes the 180 px copy, not the 360 px one.
 */
export const CARD_GRID_IMAGE_SIZES = '(max-width: 640px) calc(50vw - 20px), (max-width: 900px) calc(25vw - 20px), '
  + '(max-width: 1240px) calc((100vw - 400px) / 5), (max-width: 1780px) calc((100vw - 400px) / 6), 230px';
