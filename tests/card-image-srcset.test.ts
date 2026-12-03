import assert from 'node:assert/strict';
import { cardImageSrcSet } from '../src/features/cardImageSrcSet.js';

// A card picture of the server gets its 180, 300 and 360 px copies, on whatever origin it is served from.
assert.equal(cardImageSrcSet('/api/card-image/BE_287/thumb.webp?v=card_img_v6_blizzard'),
  '/api/card-image/BE_287/small.webp?v=card_img_v6_blizzard 180w, /api/card-image/BE_287/medium.webp?v=card_img_v6_blizzard 300w, '
  + '/api/card-image/BE_287/thumb.webp?v=card_img_v6_blizzard 360w');
assert.equal(cardImageSrcSet('https://cdn.hearthpulse.net/api/card-image/BE_572/thumb.webp'),
  'https://cdn.hearthpulse.net/api/card-image/BE_572/small.webp 180w, https://cdn.hearthpulse.net/api/card-image/BE_572/medium.webp 300w, '
  + 'https://cdn.hearthpulse.net/api/card-image/BE_572/thumb.webp 360w');
// The full card, another variant or another picture has no copies.
assert.equal(cardImageSrcSet('/api/card-image/BE_287/full.webp?v=1'), undefined);
assert.equal(cardImageSrcSet('/api/card-image/BE_287/row.webp'), undefined);
assert.equal(cardImageSrcSet('/api/public-resource/hsjson/v1/render/latest/enUS/256x/BE_287.png'), undefined);
assert.equal(cardImageSrcSet(null), undefined);

console.log('card image srcset: ok');
