import assert from 'node:assert/strict';
import { cardImageSrcSet } from '../src/features/cardImageSrcSet.js';

// A card picture of the server gets its 180, 300 and 360 px copies, on whatever origin it is served from.
assert.equal(cardImageSrcSet('/api/card-image/BE_287/thumb.webp?v=card_img_v6_blizzard'),
  '/api/card-image/BE_287/small.webp?v=card_img_v6_blizzard 180w, /api/card-image/BE_287/medium.webp?v=card_img_v6_blizzard 300w, '
  + '/api/card-image/BE_287/thumb.webp?v=card_img_v6_blizzard 360w');
assert.equal(cardImageSrcSet('https://cdn.hearthpulse.net/api/card-image/BE_572/thumb.webp'),
  'https://cdn.hearthpulse.net/api/card-image/BE_572/small.webp 180w, https://cdn.hearthpulse.net/api/card-image/BE_572/medium.webp 300w, '
  + 'https://cdn.hearthpulse.net/api/card-image/BE_572/thumb.webp 360w');
// A full card (cosmetics, the arena tier list) offers its 512 px original last: never more than it asked for.
assert.equal(cardImageSrcSet('/api/card-image/DINO_COIN1/full.webp?v=cosmetics-20260726'),
  '/api/card-image/DINO_COIN1/small.webp?v=cosmetics-20260726 180w, /api/card-image/DINO_COIN1/medium.webp?v=cosmetics-20260726 300w, '
  + '/api/card-image/DINO_COIN1/thumb.webp?v=cosmetics-20260726 360w, /api/card-image/DINO_COIN1/full.webp?v=cosmetics-20260726 512w');
// Another variant or another picture has no copies.
assert.equal(cardImageSrcSet('/api/card-image/BE_287/row.webp'), undefined);
assert.equal(cardImageSrcSet('/api/public-resource/hsjson/v1/render/latest/enUS/256x/BE_287.png'), undefined);
assert.equal(cardImageSrcSet(null), undefined);

console.log('card image srcset: ok');
