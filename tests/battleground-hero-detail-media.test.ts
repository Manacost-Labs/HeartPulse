import assert from 'node:assert/strict';
import { bgHeroBackdropUrl } from '../src/features/battlegroundHeroDetailMedia.js';
import { wikiThumbnailUrl } from '../src/publicResourceUrl.js';

// A hero's full art on the wiki is a JPEG of up to 9600×5600 px (6 MB): a tile asks the wiki for its thumbnail.
const full = 'https://hearthstone.wiki.gg/images/C%27Thun%2C_the_Shattered_full.jpg?9d6f08';
assert.equal(wikiThumbnailUrl(full, 640),
  'https://hearthstone.wiki.gg/images/thumb/C%27Thun%2C_the_Shattered_full.jpg/640px-C%27Thun%2C_the_Shattered_full.jpg?9d6f08');
// The same picture already routed through the resource proxy, relative or as a server-rendered page has it.
assert.equal(wikiThumbnailUrl('/api/public-resource/wiki/images/Thorim%2C_Stormlord_full.jpg', 640),
  '/api/public-resource/wiki/images/thumb/Thorim%2C_Stormlord_full.jpg/640px-Thorim%2C_Stormlord_full.jpg');
assert.equal(wikiThumbnailUrl('https://hearthpulse.net/api/public-resource/wiki/images/BG27_HERO_801.png?88c1ee', 640),
  'https://hearthpulse.net/api/public-resource/wiki/images/thumb/BG27_HERO_801.png/640px-BG27_HERO_801.png?88c1ee');
// Already a thumbnail, another source or nothing: no thumbnail of it.
assert.equal(wikiThumbnailUrl('https://hearthstone.wiki.gg/images/thumb/A.png/235px-A.png', 640), '');
assert.equal(wikiThumbnailUrl('https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/BG37_HERO_300p.png', 640), '');
assert.equal(wikiThumbnailUrl('https://evil.example/images/A.png', 640), '');
assert.equal(wikiThumbnailUrl(null, 640), '');

// The header's 10 %-opacity backdrop: the wiki's 1024 px copy of the full art, as a WebP through the proxy.
assert.equal(bgHeroBackdropUrl('https://hearthpulse.net/api/public-resource/wiki/images/Cap%27n_Hoggarr_full.jpg?8e37e2'),
  'https://hearthpulse.net/api/public-resource/wiki/images/thumb/Cap%27n_Hoggarr_full.jpg/1024px-Cap%27n_Hoggarr_full.jpg?8e37e2=&width=1024&quality=70&format=webp');
// A full art that is not the wiki's (a Blizzard portrait of a new hero) is resized as it is.
assert.equal(bgHeroBackdropUrl('https://hearthpulse.net/api/public-resource/blizzard/hearthstone/e7b3.png'),
  'https://hearthpulse.net/api/public-resource/blizzard/hearthstone/e7b3.png?width=1024&quality=70&format=webp');
assert.equal(bgHeroBackdropUrl(''), '');

console.log('battleground hero detail media: ok');
