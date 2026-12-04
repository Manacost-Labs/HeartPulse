import puppeteer, { ElementHandle, TimeoutError } from 'puppeteer';

/**
 * The phone's bottom bar (src/app/shell/MobileTabBar.tsx) is fixed over the last 60 px of the screen. A reader
 * scrolls a control out from under it before tapping; a test's click or tap does the same, or it lands on the bar's
 * link instead (a tap meant for a deck-builder card opened «Колода»). Nothing changes where no bar is shown.
 */
async function revealAboveTabBar(handle) {
  await handle.evaluate(element => {
    const bar = document.querySelector('.arena-mobile-tabbar');
    if (!bar || bar.contains(element) || getComputedStyle(bar).display === 'none') return;
    const rect = element.getBoundingClientRect();
    if (rect.bottom > bar.getBoundingClientRect().top && rect.top < innerHeight) {
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
  }).catch(() => undefined);
}
for (const name of ['click', 'tap']) {
  const original = ElementHandle.prototype[name];
  ElementHandle.prototype[name] = async function revealThenAct(...args) {
    await revealAboveTabBar(this);
    return original.apply(this, args);
  };
}

// A busy GitHub-hosted runner sometimes needs more than Puppeteer's default
// 30 s before Chrome prints its DevTools endpoint; a second start succeeds.
const LAUNCH_TIMEOUT_MS = 60_000;

/**
 * `puppeteer.launch` for browser tests and QA scripts. A start that timed out
 * waiting for the DevTools endpoint is tried once more; every other launch
 * error, and a second timeout, is thrown as is.
 */
export async function launchBrowser(options = {}) {
  const launchOptions = { timeout: LAUNCH_TIMEOUT_MS, ...options };
  try {
    return await puppeteer.launch(launchOptions);
  } catch (error) {
    if (!(error instanceof TimeoutError) || !/WS endpoint/.test(error.message)) throw error;
    console.warn(`[browser] ${error.message}; starting the browser once more`);
    return puppeteer.launch(launchOptions);
  }
}

/** Path of the Chrome that Puppeteer downloaded, for tests that look for a browser before launching one. */
export function downloadedBrowserPath() {
  return puppeteer.executablePath();
}
