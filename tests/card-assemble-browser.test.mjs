import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { launchBrowser } from '../scripts/lib/browser-launch.mjs';
import { startStorybookStatic } from './helpers/storybookStatic.mjs';

const chromiumPath = [
  process.env.CHROMIUM_PATH,
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].find(candidate => candidate && existsSync(candidate));
if (!chromiumPath) throw new Error('Chromium/Chrome executable is required for the card Assemble browser test');

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

// «Сборка» on the page of an Assemble card: a block with the pool and the best base, and a
// link to the tool, which lives on hs-manacost.ru. Card art goes through the site's
// public-resource route; the stub answers it with a pixel.
const storybook = await startStorybookStatic();
let browser;
try {
  browser = await launchBrowser({ executablePath: chromiumPath, headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/public-resource/')) {
      void request.respond({ status: 200, contentType: 'image/gif', body: PIXEL });
      return;
    }
    void request.continue();
  });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  // The card page's block, found as a reader finds it: the link «Открыть инструмент сборки» and the line under the heading «Сборка».
  const teaserLink = () => page.evaluate(() => {
    const link = [...document.querySelectorAll('a')].find(node => node.textContent?.trim() === 'Открыть инструмент сборки');
    if (!link) return null;
    const box = link.getBoundingClientRect();
    return { href: link.getAttribute('href'), top: box.top, height: box.height };
  });
  const pageText = () => page.evaluate(() => document.body.innerText);
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.goto(storybook.storyUrl('card-detail-assemble-teaser--default'), { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => /Пул 38 существ · лучшая база — /.test(document.body.innerText));
  assert.equal((await teaserLink()).href, 'https://hs-manacost.ru/standard/assemble/?card=BE_044');
  assert.doesNotMatch(await pageText(), /Что выпало|Лучшие сборки|Мне предложили/, 'no full section on the card page');
  await page.goto(storybook.storyUrl('card-detail-assemble-teaser--wild'), { waitUntil: 'networkidle0' });
  assert.equal((await teaserLink()).href, 'https://hs-manacost.ru/standard/assemble/?format=wild&card=BE_044');
  // A failed or unknown card keeps the button without any message, and the line's place does not move the button.
  for (const story of ['failed', 'missing']) {
    await page.goto(storybook.storyUrl(`card-detail-assemble-teaser--${story}`), { waitUntil: 'networkidle0' });
    assert.ok(await teaserLink(), `${story} keeps the button`);
    assert.equal(await page.$('[role="alert"]'), null, `${story} shows no error`);
    assert.doesNotMatch(await pageText(), /Пул \d+/, `${story} shows no figures`);
  }
  await page.goto(storybook.storyUrl('card-detail-assemble-teaser--default'), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => [...document.querySelectorAll('a')].some(node => node.textContent?.trim() === 'Открыть инструмент сборки'));
  const buttonTop = (await teaserLink()).top;
  await page.waitForFunction(() => /Пул 38/.test(document.body.innerText));
  assert.equal((await teaserLink()).top, buttonTop, 'the figures arrive without moving the button');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await page.goto(storybook.storyUrl('card-detail-assemble-teaser--phone'), { waitUntil: 'networkidle0' });
  assert.ok(await overflow() <= 0, 'the block fits a phone');
  assert.ok((await teaserLink()).height >= 44, 'the button is a finger target');
  assert.deepEqual(runtimeErrors, []);
} finally {
  await browser?.close();
  await storybook.close();
}
