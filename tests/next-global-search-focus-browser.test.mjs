import assert from 'node:assert/strict';
import test from 'node:test';
import { launchBrowser } from '../scripts/lib/browser-launch.mjs';
import { startPublicCardPilot } from './helpers/publicCardPilot.mjs';

// A keyboard reader leaves the site search with Tab: the list closes behind them instead of covering
// the buttons Tab reaches next.
test('the site search list closes when focus leaves the search', { timeout: 180000 }, async () => {
  const pilot = await startPublicCardPilot({ pagesEnabled: true });
  let browser;
  try {
    browser = await launchBrowser({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    await page.goto(`${pilot.origin}/leaderboards/`, { waitUntil: 'networkidle2' });
    const expanded = () => page.$eval('#global-site-search', input => input.getAttribute('aria-expanded'));
    // Focus opens the list once the header is hydrated.
    for (let attempt = 0; attempt < 40 && await expanded() !== 'true'; attempt += 1) {
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
      await page.focus('#global-site-search');
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    assert.equal(await expanded(), 'true', 'focus opens the search list');
    const inSearch = () => page.evaluate(() => Boolean(document.activeElement?.closest('.global-search')));
    for (let step = 0; step < 40 && await inSearch(); step += 1) await page.keyboard.press('Tab');
    assert.equal(await inSearch(), false, 'Tab leaves the search');
    assert.equal(await expanded(), 'false', 'the list closes once focus is outside the search');
  } finally {
    if (browser) await browser.close();
    await pilot.close();
  }
});
