import assert from 'node:assert/strict';
import { advanceImageFallback } from '../src/features/bgLibraryCardImages.js';
import { markCardImageLoaded } from '../src/features/cardImageSlot.js';

type FakeSlot = { dataset: Record<string, string> };

function fakeImage(fallbacks: string, slot: FakeSlot | null, naturalWidth = 0) {
  const attributes: Record<string, string> = { srcset: 'a-240 240w, a-480 480w', sizes: '240px' };
  return {
    src: 'a-480',
    naturalWidth,
    dataset: { fallbacks } as Record<string, string>,
    style: {} as Record<string, string>,
    attributes,
    removeAttribute(name: string) { delete attributes[name]; },
    closest: () => slot,
  };
}

const asImage = (image: ReturnType<typeof fakeImage>) => image as unknown as HTMLImageElement;

// A broken picture with a srcset: the fallback address is requested only once the srcset is gone.
{
  const image = fakeImage('original.png|framed.png', { dataset: {} });
  advanceImageFallback(asImage(image));
  assert.equal(image.src, 'original.png');
  assert.equal(image.dataset.fallbackIndex, '1');
  assert.deepEqual(image.attributes, {});
}

// Every address of a card in a slot failed: the slot shows the card's name, the site logo is not tried.
{
  const slot: FakeSlot = { dataset: {} };
  const image = fakeImage('', slot);
  advanceImageFallback(asImage(image));
  assert.equal(slot.dataset.failed, 'true');
  assert.equal(image.style.display, 'none');
  assert.equal(image.src, 'a-480');
}

// Outside a slot (a hero portrait) the last step stays the site logo.
{
  const image = fakeImage('', null);
  advanceImageFallback(asImage(image));
  assert.match(image.src, /arena-logo-icon/);
}

// A picture that arrived hides the stand-in; one with no pixels does not.
{
  const slot: FakeSlot = { dataset: {} };
  markCardImageLoaded(asImage(fakeImage('', slot, 0)));
  assert.equal(slot.dataset.loaded, undefined);
  markCardImageLoaded(asImage(fakeImage('', slot, 480)));
  assert.equal(slot.dataset.loaded, 'true');
}
