import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createDerivedCardImages, derivedCardImagePath } from '../server/cardImageDerivedVariants.js';
import type { CardImageResult } from '../server/cardImageRoutes.js';

// In a subdirectory: the edge sync copies every `*-<version>.webp` beside the thumbs, and the edge publication
// refuses a file there that is not a thumb or a full card (deploy/activate-arena-card-images.sh).
assert.equal(derivedCardImagePath('/cache/BE_287-thumb-blizzard-card_img_v6_blizzard.webp', 'small'),
  '/cache/derived/BE_287-small-blizzard-card_img_v6_blizzard.webp');
assert.equal(derivedCardImagePath('/cache/BE_287-full-blizzard-v6.webp', 'small'), null, 'only a thumb has copies');

const dir = mkdtempSync(join(tmpdir(), 'card-derived-'));
try {
  const thumbPath = join(dir, 'BE_287-thumb-blizzard-v6.webp');
  await sharp({ create: { width: 360, height: 497, channels: 3, background: '#7a4a2a' } }).webp().toFile(thumbPath);
  let thumb: CardImageResult = { path: thumbPath, source: 'blizzard' };
  let resizes = 0;
  const derived = createDerivedCardImages({
    ensureThumb: async () => thumb,
    resize: async (source, target, variant) => {
      resizes += 1;
      await sharp(source).resize({ width: variant === 'small' ? 180 : 300 }).webp().toFile(target);
    },
  });

  // Cut once from the thumb beside it, then served from the disk; two requests at once share one cut.
  const [small, again] = await Promise.all([derived('BE_287', 'small'), derived('BE_287', 'small')]);
  assert.deepEqual(small, { path: join(dir, 'derived', 'BE_287-small-blizzard-v6.webp'), source: 'blizzard' });
  assert.deepEqual(readdirSync(dir).filter(name => name.endsWith('-v6.webp')), ['BE_287-thumb-blizzard-v6.webp'],
    'nothing but the thumb beside the thumbs');
  assert.deepEqual(again, small);
  assert.equal((await sharp(small.path).metadata()).width, 180);
  assert.equal(resizes, 1);
  await derived('BE_287', 'small');
  assert.equal(resizes, 1, 'a fresh copy is not cut again');
  assert.equal((await sharp((await derived('BE_287', 'medium')).path).metadata()).width, 300);
  assert.equal(resizes, 2);
  assert.deepEqual(readdirSync(join(dir, 'derived')).filter(name => name.endsWith('.tmp')), [], 'no half-written file is left');

  // A repaired thumb is newer than its copy: the copy is cut again.
  const later = new Date(statSync(small.path).mtimeMs + 60_000);
  utimesSync(thumbPath, later, later);
  await derived('BE_287', 'small');
  assert.equal(resizes, 3);

  // A stand-in thumb is served as it is, with its short cache; so is the thumb when the cut fails.
  thumb = { path: join(dir, 'NEW_1-thumb-placeholder-v6.webp'), source: 'placeholder' };
  assert.deepEqual(await derived('NEW_1', 'small'), thumb);
  const brokenPath = join(dir, 'BROKEN-thumb-fallback-v6.webp');
  writeFileSync(brokenPath, 'not a picture');
  thumb = { path: brokenPath, source: 'fallback' };
  const failing = createDerivedCardImages({ ensureThumb: async () => thumb });
  assert.deepEqual(await failing('BROKEN', 'small'), thumb);
  assert.deepEqual(readdirSync(join(dir, 'derived')).filter(name => name.endsWith('.tmp')), [], 'a failed cut leaves nothing behind');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log('card image derived variants: ok');
