/**
 * A card picture inside `.card-image-slot` (cardImageSlot.css): the slot draws a card-shaped stand-in until the
 * picture arrives, and the card's name in it when no address worked. A cold picture of the resource proxy takes
 * a few seconds to cut; without the stand-in the grid showed holes.
 */
export function markCardImageLoaded(image: HTMLImageElement): void {
  const slot = image.closest<HTMLElement>('.card-image-slot');
  if (slot && image.naturalWidth > 0) slot.dataset.loaded = 'true';
}

/** No address worked: the picture is hidden and the slot shows the card's name. */
export function markCardImageFailed(image: HTMLImageElement): boolean {
  const slot = image.closest<HTMLElement>('.card-image-slot');
  if (!slot) return false;
  slot.dataset.failed = 'true';
  image.style.display = 'none';
  return true;
}
