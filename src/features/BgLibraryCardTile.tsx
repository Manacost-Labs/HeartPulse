import React, { useCallback, useState } from 'react';
import { TierBadge } from '../modules/arenaTierList/public';
import { publicResourceImageUrl } from '../publicResourceUrl';
import { visibleEnglishLibraryName } from './bgLibraryCatalogModel';
import { cardLibraryKind, cardPath, cardRuName, isTierLetter, libraryTierLabel, libraryTierValue, type LibraryCard } from './bgLibraryCards';
import { advanceImageFallback, fallbackBrokenHeroImage, fallbackCardImages, goldenCardImage, hideBrokenImage, primaryCardImage, uniqueStrings } from './bgLibraryCardImages';
import { markCardImageLoaded } from './cardImageSlot';
import './cardImageSlot.css';
import { isBaseLibraryKind, libraryKindLabel, type PoolMode } from './bgLibrarySections';

/** Two columns on a phone, at most 240 CSS px from the small tablet up (BgLibraryListPage grid). */
const LIBRARY_TILE_IMAGE_SIZES = '(min-width: 640px) 240px, 48vw';

/** One card of a library listing: its picture (the golden version on hover), names and badges, a link to its page. */
export const LibraryCardTile = React.memo(function LibraryCardTile({
  card,
  pool,
  navigatePath,
  tourId,
  priority = false,
}: {
  key?: React.Key;
  card: LibraryCard;
  pool: PoolMode;
  navigatePath: (path: string) => void;
  tourId?: string;
  /** One of the first tiles of the page: requested at once, ahead of the lazy rest. */
  priority?: boolean;
}) {
  const [showGolden, setShowGolden] = useState(false);
  const href = cardPath(card, pool);
  const originalImage = primaryCardImage(card) || '/arena-logo-icon.webp?v=arena-legacy-20260629';
  // Tiles are at most 240 CSS pixels wide: a 1x screen takes the 240 px copy, a 2x one the 480 px copy.
  const image = publicResourceImageUrl(originalImage, { width: 480 });
  const smallImage = publicResourceImageUrl(originalImage, { width: 240 });
  const srcSet = smallImage !== image ? `${smallImage} 240w, ${image} 480w` : undefined;
  const fallbacks = uniqueStrings([
    image !== originalImage ? originalImage : null,
    ...fallbackCardImages(card, originalImage, false),
  ]);
  const golden = goldenCardImage(card);
  const cardKind = cardLibraryKind(card);
  const englishName = visibleEnglishLibraryName(card, cardRuName(card));
  // A picture that settled before hydration fired its load or error event before React listened.
  const settleEarlyImage = useCallback((element: HTMLImageElement | null) => {
    if (!element?.complete) return;
    if (element.naturalWidth > 0) markCardImageLoaded(element);
    // A lazy picture not yet requested has no current source: it is waiting, not broken.
    else if (element.currentSrc) advanceImageFallback(element);
  }, []);
  return (
    <a
      href={href}
      onClick={(event) => { event.preventDefault(); navigatePath(href); }}
      data-library-card-tile
      onPointerEnter={event => { if (event.pointerType === 'mouse') setShowGolden(true); }}
      onFocus={() => setShowGolden(true)}
      data-tour-id={tourId}
      className="bg-library-card-tile group relative block overflow-visible rounded-md p-1 text-center transition-transform hover:-translate-y-1"
      style={{ textDecoration: 'none' }}
    >
      <div className="card-image-slot relative mx-auto aspect-[0.72] w-full max-w-[240px]" data-card-name={cardRuName(card)}>
        <img
          ref={settleEarlyImage}
          src={image}
          alt={cardRuName(card)}
          srcSet={srcSet}
          sizes={srcSet ? LIBRARY_TILE_IMAGE_SIZES : undefined}
          className="relative z-10 h-full w-full object-contain drop-shadow-[0_16px_20px_rgba(21,31,47,0.22)] transition duration-(--motion-base) group-hover:scale-[1.03] sm:group-hover:-translate-x-5"
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding="async"
          data-fallbacks={fallbacks.join('|') || undefined}
          onLoad={event => markCardImageLoaded(event.currentTarget)}
          onError={fallbackBrokenHeroImage}
        />
        {golden && showGolden && (
          <img
            // The golden picture is a 512 px PNG of ~500 KB: as a 480 px WebP (~70 KB) it arrives while the hover slides it in.
            src={publicResourceImageUrl(golden, { width: 480 })}
            alt={`${cardRuName(card)}, золотая версия`}
            className="bg-library-golden-image pointer-events-none absolute inset-0 z-20 h-full w-full translate-x-2 object-contain opacity-0 drop-shadow-[0_20px_26px_rgba(21,31,47,0.28)] transition duration-(--motion-base) group-hover:translate-x-8 group-hover:opacity-100 sm:group-hover:translate-x-12"
            loading="eager"
            decoding="async"
            onError={hideBrokenImage}
          />
        )}
      </div>
      <div className="bg-library-card-caption mx-auto mt-2 max-w-[220px] px-2 py-1">
        <p className="line-clamp-2 font-hs text-sm leading-tight text-[#26374f]">{cardRuName(card)}</p>
        {englishName && <p lang="en" className="mt-1 line-clamp-2 text-xs leading-tight text-[#657893]">{englishName}</p>}
        <div className="mt-1 flex flex-wrap justify-center gap-1">
          {cardKind === 'darkmoon_prize' && libraryTierValue(card) && (isTierLetter(libraryTierValue(card))
            ? <TierBadge tier={libraryTierValue(card)} small />
            : <span className="rounded bg-[#f3e8ff] px-1.5 py-0.5 text-[11px] font-bold text-[#6d28d9]">{libraryTierLabel(card)}</span>)}
          {card.tavern_tier && cardKind !== 'minion' && <span className="rounded bg-[#fff3c4] px-1.5 py-0.5 text-[11px] font-bold text-[#7c5b24]">Т{card.tavern_tier}</span>}
          {!isBaseLibraryKind(cardKind) && <span className="rounded bg-[#eef4fd] px-1.5 py-0.5 text-[11px] font-bold text-[#4f6685]">{libraryKindLabel(cardKind)}</span>}
          {card.group?.name_ru && <span className="max-w-full truncate rounded bg-[#f6ead0] px-1.5 py-0.5 text-[11px] font-bold text-[#7c5b24]">{card.group.name_ru}</span>}
        </div>
      </div>
      <span className="sr-only">Открыть страницу карты {cardRuName(card)}</span>
    </a>
  );
});
