import assert from 'node:assert/strict';
import { publicResourceImageUrl, publicResourceUrl } from '../src/publicResourceUrl.js';

assert.equal(
  publicResourceUrl('https://db.kolodahs.ru/uploads/cards/TEST.png?v=2'),
  '/api/public-resource/db/uploads/cards/TEST.png?v=2',
);
assert.equal(
  publicResourceUrl('https://hearthstone.wiki.gg/images/thumb/a/ab/Card.jpg/800px-Card.jpg'),
  '/api/public-resource/wiki/images/thumb/a/ab/Card.jpg/800px-Card.jpg',
);
assert.equal(
  publicResourceUrl('https://hearthstone.wiki.gg/wiki/Special:Redirect/file/Pet_EndScreen.png'),
  '/api/public-resource/wiki/wiki/Special:Redirect/file/Pet_EndScreen.png',
  'wiki file redirects must use same-origin delivery before reaching the image',
);
assert.equal(
  publicResourceUrl('https://hearthstone.wiki.gg/wiki/Card'),
  'https://hearthstone.wiki.gg/wiki/Card',
  'ordinary external navigation links must not be converted into media requests',
);
assert.equal(
  publicResourceUrl('https://api.decks.hs-manacost.ru/static/generated/render-cache/aa/deck.preview-v1.webp'),
  '/api/public-resource/deckview/static/generated/render-cache/aa/deck.preview-v1.webp',
  'Deckview images must be delivered through Arena for users who cannot reach the render host',
);
assert.equal(
  publicResourceUrl('https://bg.kolodahearthstone.ru/api/card-art?id=BG32_MagicItem_205&locale=ruRU&size=512x'),
  '/api/public-resource/bg/api/card-art?id=BG32_MagicItem_205&locale=ruRU&size=512x',
  'localized battleground card renders must stay behind the same-origin delivery proxy',
);
assert.equal(
  publicResourceUrl('https://d15f34w2p8l1cc.cloudfront.net/hearthstone/ed170ca986b973bde189bf7c229587c956761e6f87594604d7bbc158ef407ca1.png'),
  '/api/public-resource/blizzard/hearthstone/ed170ca986b973bde189bf7c229587c956761e6f87594604d7bbc158ef407ca1.png',
  'Blizzard card renders (a new hero\'s portrait in the hero library) are delivered through Arena',
);
assert.equal(
  publicResourceUrl('https://d15f34w2p8l1cc.cloudfront.net/other/file.png'),
  'https://d15f34w2p8l1cc.cloudfront.net/other/file.png',
  'only the card renders of the Blizzard CDN are proxied',
);
assert.equal(
  publicResourceUrl('https://evil.example/image.png'),
  'https://evil.example/image.png',
  'unknown origins must not be routed through the proxy',
);
assert.equal(publicResourceUrl('/uploads/local.png'), '/uploads/local.png');
assert.equal(
  publicResourceUrl('/api/public-resource/hsjson/v1/tiles/TEST.webp'),
  '/api/public-resource/hsjson/v1/tiles/TEST.webp',
);
assert.equal(
  publicResourceImageUrl('https://db.kolodahs.ru/uploads/cards/TEST.png?v=2', { width: 384 }),
  '/api/public-resource/db/uploads/cards/TEST.png?v=2&width=384&quality=82&format=webp',
);
// Server-rendered pages get absolute proxied URLs: they are resized too and keep their origin.
assert.equal(
  publicResourceImageUrl('https://hearthpulse.net/api/public-resource/hsjson/v1/bgs/latest/ruRU/512x/BG37_HERO_300p.png', { width: 200 }),
  'https://hearthpulse.net/api/public-resource/hsjson/v1/bgs/latest/ruRU/512x/BG37_HERO_300p.png?width=200&quality=82&format=webp',
);
assert.equal(
  publicResourceImageUrl('/api/public-resource/db/uploads/cards/TEST.png?width=999&quality=60', { width: 96 }),
  '/api/public-resource/db/uploads/cards/TEST.png?width=96&quality=82&format=webp',
  'a second resize replaces the first',
);
// Anything else is not the proxy's to resize.
assert.equal(publicResourceImageUrl('/class_icon/ui/MAGE-64.webp', { width: 96 }), '/class_icon/ui/MAGE-64.webp');
assert.equal(publicResourceImageUrl('https://evil.example/x.png', { width: 96 }), 'https://evil.example/x.png');
assert.equal(publicResourceImageUrl('', { width: 96 }), '');

console.log('public resource URL tests passed');
