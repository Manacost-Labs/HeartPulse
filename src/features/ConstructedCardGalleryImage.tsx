import { useEffect, useRef } from 'react';
import { observeCardGalleryImages, CARD_GALLERY_EAGER_COUNT, CARD_GALLERY_IMAGE_PLACEHOLDER } from '../modules/constructedCards/public/index';
import { fallbackCardImageElementToOrigin } from '../config/publicAssetDelivery';
import { cardImageSrcSet } from './cardImageSrcSet';

/**
 * The width a gallery card is drawn at, by the columns of `.constructed-cards__gallery` (CatalogPresentation.css):
 * two on a phone, four, five and six beside the 290 px menu, at most 230 px (measured 159, 170, 121, 150 and
 * 218 px at 360, 768, 1024, 1366 and 1920). A 1x screen at 1366 px takes the 180 px copy, not the 360 px one.
 */
const GALLERY_IMAGE_SIZES = '(max-width: 640px) calc(50vw - 20px), (max-width: 900px) calc(25vw - 20px), '
  + '(max-width: 1240px) calc((100vw - 400px) / 5), (max-width: 1780px) calc((100vw - 400px) / 6), 230px';
export function useCardGalleryImageLoading(cards: readonly unknown[]) {
  const galleryRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (galleryRef.current) return observeCardGalleryImages(galleryRef.current);
    return undefined;
  }, [cards]);
  return { galleryRef, immediateImageCount: CARD_GALLERY_EAGER_COUNT };
}

type GalleryImageProps = { src: string; alt: string; immediate: boolean; highPriority: boolean; minWidth?: number };

function retryGalleryImage(image: HTMLImageElement) {
  if (!fallbackCardImageElementToOrigin(image)) return;
  if (image.dataset.cardImageSrc) image.dataset.cardImageSrc = image.src;
  delete image.dataset.cardImageSrcset;
  // A selected picture source overrides img.src, including an origin retry.
  image.parentElement?.querySelectorAll('source').forEach(source => { source.srcset = image.src; });
}

export default function ConstructedCardGalleryImage({ src, alt, immediate, highPriority, minWidth }: GalleryImageProps) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    const image = imageRef.current;
    // Preloads can fail before hydration attaches an error listener.
    if (image?.complete && image.naturalWidth === 0) retryGalleryImage(image);
  }, [src]);
  const srcSet = cardImageSrcSet(src);
  const image = <img
    ref={imageRef}
    className="constructed-cards__gallery-image"
    src={immediate ? src : CARD_GALLERY_IMAGE_PLACEHOLDER}
    data-card-image-src={immediate ? undefined : src}
    srcSet={immediate ? srcSet : undefined}
    data-card-image-srcset={immediate ? undefined : srcSet}
    sizes={srcSet ? GALLERY_IMAGE_SIZES : undefined}
    alt={alt}
    width={360}
    height={497}
    loading={immediate || minWidth !== undefined ? 'eager' : 'lazy'}
    decoding="async"
    fetchPriority={highPriority ? 'high' : immediate || minWidth !== undefined ? undefined : 'low'}
    onError={event => retryGalleryImage(event.currentTarget)}
  />;
  return minWidth === undefined ? image : <picture className="constructed-cards__gallery-picture">
    <source media={`(min-width: ${minWidth}px)`} srcSet={src} width={360} height={497} />
    {image}
  </picture>;
}
