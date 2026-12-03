const CARD_IMAGE_THUMB = /^((?:https?:\/\/[^/?#]+)?\/api\/card-image\/[^/?#]+\/)thumb\.webp(\?[^#]*)?$/;
/** The server's copies of a card picture (server/cardImageDerivedVariants.ts, server/cardImageCache.ts) by width. */
const CARD_IMAGE_WIDTHS = [['small', 180], ['medium', 300], ['thumb', 360]] as const;

/**
 * The `srcset` of a card picture `/api/card-image/<id>/thumb.webp` (relative, or on the site's or the CDN's
 * origin): its 180, 300 and 360 px copies, so a page that draws a card 80–220 CSS px wide gets the smallest one
 * sharp on the reader's screen instead of the 360 px one everywhere. Undefined for any other picture.
 */
export function cardImageSrcSet(src: string | null | undefined): string | undefined {
  const match = CARD_IMAGE_THUMB.exec(String(src ?? ''));
  if (!match) return undefined;
  return CARD_IMAGE_WIDTHS.map(([variant, width]) => `${match[1]}${variant}.webp${match[2] ?? ''} ${width}w`).join(', ');
}
