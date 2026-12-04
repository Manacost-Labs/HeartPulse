import { publicResourceImageUrl } from '../publicResourceUrl';

/**
 * A round portrait cut out of a card render: the render is drawn larger than the circle and shifted so only its
 * art shows, without the frame, the name plate and the gems around it (BattlegroundHeroRows.css `.bg-art-crop`).
 * `kind` names the render's layout: a hero card (330×429, the wiki's and Blizzard's) or a minion card (240×364).
 * A picture that is not a proxied render (the site's fallback icon) is shown whole.
 */
export function BattlegroundArtCrop({ image, kind, size, className }: {
  image: string; kind: 'hero' | 'minion'; size: number; className: string;
}) {
  const render = image.startsWith('/api/public-resource/');
  // The render is drawn about 2.2 times the circle: one copy per screen density.
  const drawn = Math.round(size * 2.2);
  const url = (width: number) => publicResourceImageUrl(image, { width });
  return <span className={render ? `${className} bg-art-crop bg-art-crop--${kind}` : className} aria-hidden="true">
    {image && <img src={url(drawn)} srcSet={render ? `${url(drawn)} 1x, ${url(drawn * 2)} 2x` : undefined} alt=""
      width={render ? drawn : size} height={render ? Math.round(drawn * (kind === 'hero' ? 429 / 330 : 364 / 240)) : size}
      loading="lazy" decoding="async" />}
  </span>;
}
