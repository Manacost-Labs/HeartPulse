import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test, { after, before } from 'node:test';
import { launchBrowser } from '../scripts/lib/browser-launch.mjs';
import { openStory, startStorybookStatic } from './helpers/storybookStatic.mjs';

const chromiumPath = [
  process.env.CHROMIUM_PATH,
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].find(candidate => candidate && existsSync(candidate));
if (!chromiumPath) throw new Error('Chromium/Chrome executable is required for the lightbox close test');

// Closing a lightbox flickered on desktop: the page scroll lock hid the classic
// scrollbar, so the page reflowed 15 px wider under the dialog and jumped back
// on the frame it closed, and the sticky search header, carried away with the
// fixed body, popped back in. Every frame from the press to well after the
// close is sampled here; Chrome is launched with real (not hidden) scrollbars.
let storybook;
let browser;

before(async () => {
  storybook = await startStorybookStatic();
  browser = await launchBrowser({
    executablePath: chromiumPath,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
    ignoreDefaultArgs: ['--hide-scrollbars'],
  });
});

after(async () => {
  await browser?.close();
  await storybook?.close();
});

/** Records one sample per animation frame until `window.__stopFrames()` resolves with them. */
function recordFrames() {
  const frames = [];
  let running = true;
  const sample = () => {
    const header = document.querySelector('.global-utility-header');
    const thumb = document.querySelector('[aria-label="Открыть картинку"]');
    const backdrop = document.querySelector('.lightbox-zoom-story .modal-surface__backdrop');
    frames.push({
      bodyWidth: document.body.getBoundingClientRect().width,
      headerTop: header?.getBoundingClientRect().top ?? null,
      thumbTop: thumb?.getBoundingClientRect().top ?? null,
      thumbLeft: thumb?.getBoundingClientRect().left ?? null,
      open: Boolean(document.querySelector('.lightbox-zoom-story')),
      backdropOpacity: backdrop ? Number(getComputedStyle(backdrop).opacity) : null,
    });
    if (running) requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
  window.__stopFrames = () => new Promise(resolve => requestAnimationFrame(() => { running = false; resolve(frames); }));
}

async function closeOnScrolledPage(viewport) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport(viewport);
  await openStory(page, storybook.storyUrl('components-lightbox-zoom--on-a-scrolled-page'));
  await page.waitForSelector('[aria-label="Открыть картинку"]');
  await page.evaluate(() => window.scrollTo(0, 900));
  const baseline = await page.evaluate(() => ({
    scrollY: window.scrollY,
    viewportWidth: document.documentElement.clientWidth,
    bodyWidth: document.body.getBoundingClientRect().width,
    headerTop: document.querySelector('.global-utility-header').getBoundingClientRect().top,
    thumbTop: document.querySelector('[aria-label="Открыть картинку"]').getBoundingClientRect().top,
    thumbLeft: document.querySelector('[aria-label="Открыть картинку"]').getBoundingClientRect().left,
  }));
  await page.evaluate(recordFrames);
  await page.click('[aria-label="Открыть картинку"]');
  await page.waitForSelector('.lightbox-zoom-story');
  await page.waitForFunction(() => !document.querySelector('.lightbox-flight'));
  const openFrames = await page.evaluate(() => window.__stopFrames().then(frames => frames.length));
  await page.evaluate(recordFrames);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.lightbox-zoom-story'));
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 150)));
  const frames = await page.evaluate(() => window.__stopFrames());
  const afterClose = await page.evaluate(() => ({ scrollY: window.scrollY, viewportWidth: document.documentElement.clientWidth }));
  await page.close();
  return { baseline, openFrames, frames, afterClose, errors };
}

for (const [name, viewport] of [
  ['desktop', { width: 1440, height: 900, deviceScaleFactor: 1 }],
  ['phone', { width: 412, height: 915, deviceScaleFactor: 1, isMobile: true, hasTouch: true }],
]) {
  test(`closing a lightbox on a scrolled page moves nothing on the ${name} page`, async () => {
    const { baseline, openFrames, frames, afterClose, errors } = await closeOnScrolledPage(viewport);
    assert.deepEqual(errors, []);
    if (name === 'desktop') {
      assert.ok(baseline.viewportWidth < viewport.width, 'the desktop page must show a classic scrollbar for this check');
      assert.equal(baseline.headerTop, 0, 'the sticky search header starts in view');
    }
    assert.ok(openFrames > 0 && frames.length > 3, `too few frames sampled: ${openFrames}, ${frames.length}`);
    for (const [index, frame] of frames.entries()) {
      const at = `close frame ${index}: ${JSON.stringify(frame)}`;
      assert.equal(frame.bodyWidth, baseline.bodyWidth, `the page reflowed; ${at}`);
      assert.equal(frame.headerTop, baseline.headerTop, `the header moved; ${at}`);
      assert.ok(Math.abs(frame.thumbTop - baseline.thumbTop) < 1 && Math.abs(frame.thumbLeft - baseline.thumbLeft) < 1,
        `the page content jumped; ${at}`);
    }
    const fading = frames.filter(frame => frame.open).map(frame => frame.backdropOpacity);
    assert.ok(fading.every((opacity, index) => index === 0 || opacity <= fading[index - 1] + 0.001),
      `the backdrop fade must only fall: ${fading.join(', ')}`);
    const closedAt = frames.findIndex(frame => !frame.open);
    assert.ok(closedAt > 0 && frames.slice(closedAt).every(frame => !frame.open), 'the lightbox must not come back');
    assert.equal(afterClose.scrollY, baseline.scrollY, 'the reading position is kept');
    assert.equal(afterClose.viewportWidth, baseline.viewportWidth);
  });
}
