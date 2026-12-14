import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
  battlegroundImageTransformCacheKey,
  battlegroundImageTransformFromQuery,
  optimizeBattlegroundImage,
} from '../server/battlegroundImageOptimization.js';

const transform = battlegroundImageTransformFromQuery({
  width: '220',
  quality: '76',
  format: 'webp',
});
assert.deepEqual(transform, { width: 220, quality: 76, format: 'webp' });
assert.equal(battlegroundImageTransformCacheKey(transform!), 'webp:w220:q76');
assert.equal(battlegroundImageTransformFromQuery({}), null);
assert.deepEqual(
  battlegroundImageTransformFromQuery({ width: '9999', quality: '2' }),
  { width: 1024, quality: 55, format: 'webp' },
);

const source = await sharp({
  create: {
    width: 404,
    height: 558,
    channels: 4,
    background: { r: 92, g: 48, b: 120, alpha: 1 },
  },
}).png().toBuffer();
const optimized = await optimizeBattlegroundImage(source, transform!);
const metadata = await sharp(optimized.body).metadata();
assert.equal(optimized.contentType, 'image/webp');
assert.equal(metadata.format, 'webp');
assert.equal(metadata.width, 220);
assert.ok((metadata.height || 0) <= 304);
assert.ok(optimized.body.length < source.length);

// Card art originals are padded with white to a square; `trim=1` cuts the padding before resizing.
const trimTransform = battlegroundImageTransformFromQuery({ width: '512', trim: '1' });
assert.deepEqual(trimTransform, { width: 512, quality: 76, format: 'webp', trim: true });
assert.equal(battlegroundImageTransformCacheKey(trimTransform!), 'webp:w512:q76:trim');
assert.equal(battlegroundImageTransformFromQuery({ width: '512', trim: 'yes' })?.trim, undefined);
const paddedArt = await sharp({
  create: { width: 512, height: 512, channels: 3, background: { r: 255, g: 255, b: 255 } },
}).composite([{
  input: await sharp({ create: { width: 380, height: 500, channels: 3, background: { r: 120, g: 40, b: 60 } } }).png().toBuffer(),
  left: 66,
  top: 6,
}]).png().toBuffer();
const trimmed = await sharp((await optimizeBattlegroundImage(paddedArt, trimTransform!)).body).metadata();
assert.equal(trimmed.width, 380);
assert.equal(trimmed.height, 500);
const untrimmed = await sharp((await optimizeBattlegroundImage(paddedArt, { width: 512, quality: 76, format: 'webp' })).body).metadata();
assert.equal(untrimmed.width, 512);

console.log('battleground image optimization tests passed');
