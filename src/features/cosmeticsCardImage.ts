const CARD_IMAGE_VERSION = 'cosmetics-20260726';

/**
 * The width a coin or a related card is drawn at in the cosmetics grids: half a phone's width (144–179 px at
 * 360–430), 150–170 px beside the menu, 200 px at 1920. With `cardImageSrcSet` a 1x screen takes the 180 px copy
 * instead of the 512 px card (~65 KB) a coin page printed a hundred times.
 */
export const COSMETICS_CARD_SIZES = '(max-width: 640px) calc(50vw - 36px), (max-width: 1700px) 170px, 200px';

export function cachedCardImage(cardId: string) {
  return `/api/card-image/${encodeURIComponent(cardId)}/full.webp?v=${CARD_IMAGE_VERSION}`;
}
