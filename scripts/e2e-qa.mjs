// Deterministic browser QA for the high-risk authenticated/mobile flows.
// API responses are intercepted so mutable production data and a real paid
// account are not required. Screenshots are written outside the repository.
//
// Usage:
//   npm run qa:ci                                   builds, starts the Next.js runtime and runs this suite
//   npm run qa:e2e -- --url=http://127.0.0.1:3000   against an already running site
import { launchBrowser } from './lib/browser-launch.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { replaceControlledInputValue } from './controlled-input.mjs';
import { inspectHorizontalLayoutFault } from './mobile-layout-diagnostics.mjs';
import { adminFixtures, qaArchetypeItems, qaDeckCards, subscriber } from './qa/fixtures.mjs';
import { createQaApiHandler, qaSessionCookie } from './qa/mockApi.mjs';

// Below 768px tokens.css paints the parchment from an inline AVIF instead of the WebP file.
const PHONE_PARCHMENT_PREFIX = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')
  .match(/--arena-parchment-texture-phone: url\('(data:image\/avif;base64,[A-Za-z0-9+/]{48})/)[1];
const hasParchmentTexture = background => background.includes('arena-parchment-v2.webp')
  || background.includes(PHONE_PARCHMENT_PREFIX);
import responsiveInventory from '../config/responsive-route-fixtures.json' with { type: 'json' };

const require = createRequire(import.meta.url);
const AXE_PATH = require.resolve('axe-core/axe.min.js');
const CHROMIUM_PATH = [
  process.env.CHROMIUM_PATH,
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].find(candidate => candidate && existsSync(candidate));
if (!CHROMIUM_PATH) throw new Error('Chromium/Chrome executable is required for browser QA');

const BASE = (process.argv.find(arg => arg.startsWith('--url=')) || '--url=https://hearthpulse.net')
  .slice(6)
  .replace(/\/$/, '');
const BASE_ORIGIN = new URL(BASE).origin;
// Without an explicit directory each run gets a private temporary one.
const OUT = process.env.QA_SCREENSHOT_DIR || mkdtempSync(join(tmpdir(), 'hs-arena-qa-'));
const responsiveScope = (process.env.QA_RESPONSIVE_SCOPE || 'representative').trim();
const qaPart = (process.env.QA_PART || 'all').trim();
if (!['all', 'routes', 'interactions'].includes(qaPart)) {
  throw new Error(`QA_PART must be all, routes or interactions; received ${qaPart}`);
}
const enforceResponsiveTargets = process.env.QA_RESPONSIVE_ENFORCE_TARGETS === '1';
if (!['off', 'representative', 'all-p0'].includes(responsiveScope)) {
  throw new Error(`QA_RESPONSIVE_SCOPE must be off, representative or all-p0; received ${responsiveScope}`);
}
const responsiveProfilesById = new Map(responsiveInventory.profiles.map(profile => [profile.id, profile]));
const defaultResponsiveProfiles = responsiveInventory.defaultProfiles.map(profileId => {
  const profile = responsiveProfilesById.get(profileId);
  if (!profile) throw new Error(`Responsive profile ${profileId} is missing`);
  return profile;
});
const responsiveViewportInput = (process.env.QA_RESPONSIVE_VIEWPORTS || '').trim();
const responsiveViewportTokens = responsiveViewportInput === ''
  ? []
  : responsiveViewportInput.split(',').map(value => value.trim());
if (responsiveViewportTokens.some(value => value.length === 0 || !/^\d+$/.test(value))) {
  throw new Error('QA_RESPONSIVE_VIEWPORTS must be a comma-separated list of non-empty integer widths');
}
const requestedResponsiveWidths = responsiveViewportTokens.map(Number);
if (new Set(requestedResponsiveWidths).size !== requestedResponsiveWidths.length) {
  throw new Error('QA_RESPONSIVE_VIEWPORTS must not contain duplicate widths');
}
const responsiveProfiles = requestedResponsiveWidths.length
  ? defaultResponsiveProfiles.filter(profile => requestedResponsiveWidths.includes(profile.width))
  : defaultResponsiveProfiles;
if (requestedResponsiveWidths.some(width => !defaultResponsiveProfiles.some(profile => profile.width === width))) {
  throw new Error(`QA_RESPONSIVE_VIEWPORTS contains an unknown width; expected ${defaultResponsiveProfiles.map(profile => profile.width).join(',')}`);
}
const responsiveTouchTargetRatchet = responsiveInventory.touchTargetRatchets?.[responsiveScope] ?? null;
if (responsiveTouchTargetRatchet) {
  if (!Number.isInteger(responsiveTouchTargetRatchet.total) || responsiveTouchTargetRatchet.total < 0) {
    throw new Error(`Responsive ${responsiveScope} touch-target total ratchet must be a non-negative integer`);
  }
  for (const profile of defaultResponsiveProfiles) {
    const maximum = responsiveTouchTargetRatchet.profiles?.[profile.id];
    if (!Number.isInteger(maximum) || maximum < 0) {
      throw new Error(`Responsive ${responsiveScope} touch-target ratchet is missing ${profile.id}`);
    }
  }
}
const scopedResponsiveFixtures = responsiveScope === 'off'
  ? []
  : responsiveInventory.fixtures.filter(fixture => responsiveScope === 'all-p0' || fixture.representative);
const responsiveFixtures = scopedResponsiveFixtures;
const failures = [];
mkdirSync(OUT, { recursive: true });
for (const entry of readdirSync(OUT)) {
  if (entry === 'responsive-manifest.json' || entry.startsWith('responsive-manifest.json.tmp-') || entry.startsWith('responsive-')) {
    unlinkSync(`${OUT}/${entry}`);
  }
}

// Next.js names chunks by content hash, so the local build is searched for the
// one chunk that renders a class name only its component uses.
function nextChunkPath(marker) {
  const directory = new URL('../apps/public-web/.next/static/chunks/', import.meta.url);
  const owners = readdirSync(directory, { recursive: true })
    .filter(name => name.endsWith('.js') && readFileSync(new URL(name, directory), 'utf8').includes(marker));
  if (owners.length !== 1) throw new Error(`Expected one Next.js chunk to render ${marker}, found ${owners.length}`);
  return `/_next/static/chunks/${owners[0]}`;
}

let homeArticlesChunk;
function isHomeArticlesChunk(pathname) {
  homeArticlesChunk ??= nextChunkPath('home-latest-articles__board');
  return pathname === homeArticlesChunk;
}

async function mockApplicationApi(page, {
  authenticated,
  admin = false,
  adminState = {},
  strictApi = false,
}) {
  const handleQaApiRequest = createQaApiHandler({
    authenticated, admin, adminState, strictApi, origin: BASE_ORIGIN,
  });
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (adminState.homeArticlesChunkFailure && isHomeArticlesChunk(url.pathname)) {
      request.abort('failed');
      return;
    }
    // Every code chunk requested after the flag is raised fails, like a dropped connection mid-session.
    if (adminState.adminChunkFailure && url.pathname.startsWith('/_next/static/chunks/')) {
      request.abort('failed');
      return;
    }
    if (handleQaApiRequest({ url, method: request.method(), postData: request.postData() },
      response => request.respond(response))) return;
    if (authenticated && url.origin === BASE_ORIGIN) {
      // Server rendering reads the account from the session cookie. The header
      // is set per request so the account never leaks into other QA pages.
      request.continue({ headers: { ...request.headers(), cookie: qaSessionCookie({ admin }) } });
      return;
    }
    request.continue();
  });
}

// Application API calls, public `/assets/` files and Next.js `/_next/static/` chunks.
function isApplicationRequest(pathname) {
  return pathname.startsWith('/api/') || pathname.startsWith('/assets/') || pathname.startsWith('/_next/static/');
}

function collectRuntimeErrors(page, { sameOriginNetwork = false } = {}) {
  const errors = [];
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Third-party image CDNs are not application runtime failures.
    if (/Failed to load resource|ERR_BLOCKED_BY_CLIENT/i.test(text)) return;
    errors.push(`console: ${text}`);
  });
  if (sameOriginNetwork) {
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.origin !== BASE_ORIGIN) return;
      if (!isApplicationRequest(url.pathname)) return;
      if (response.status() >= 400) {
        errors.push(`http ${response.status()}: ${url.pathname}`);
        return;
      }
      const contentType = response.headers()['content-type'] || '';
      const isCardImageResponse = /^\/api\/(?:card-image\/[A-Za-z0-9_]+\/(?:thumb|full|small|medium)\.webp|public-resource\/[\w./-]+\.png)$/.test(url.pathname);
      if (isCardImageResponse && !/^image\/(?:avif|gif|jpe?g|png|svg\+xml|webp)(?:;|$)/i.test(contentType)) {
        errors.push(`unexpected card image content-type ${contentType || 'missing'}: ${url.pathname}`);
      } else if (url.pathname.startsWith('/api/')
        && response.status() !== 204
        && !isCardImageResponse
        && !/application\/(?:[^;]+\+)?json/i.test(contentType)) {
        errors.push(`unexpected API content-type ${contentType || 'missing'}: ${url.pathname}`);
      }
    });
    page.on('requestfailed', request => {
      const url = new URL(request.url());
      if (url.origin !== BASE_ORIGIN) return;
      if (!isApplicationRequest(url.pathname)) return;
      const failure = request.failure()?.errorText || 'unknown';
      // sendBeacon/fetch telemetry is intentionally best-effort. Chromium can
      // abort it while a QA page is being replaced or closed; product/API
      // requests must still fail the scenario.
      if (url.pathname === '/api/telemetry/web-vitals' && failure === 'net::ERR_ABORTED') return;
      errors.push(`requestfailed: ${url.pathname} (${failure})`);
    });
  }
  return errors;
}

async function waitForMeaningfulPage(page, expectedText) {
  await page.waitForFunction(
    text => document.body?.innerText.includes(text),
    { timeout: 45_000 },
    expectedText,
  );
  await page.waitForFunction(
    () => !document.body.innerText.includes('Загрузка данных'),
    { timeout: 15_000 },
  ).catch(() => {});
}

async function waitForAuthenticatedShell(page) {
  await page.waitForSelector(
    '.arena-sidebar-profile[aria-label="Открыть профиль"]',
    { timeout: 20_000 },
  );
  await page.waitForFunction(() => {
    // Pending feedback may precede the skip link, which stays first in keyboard order.
    const root = document.querySelector('#root');
    const shell = root?.firstElementChild?.matches('.arena-app-shell') ? root.firstElementChild : root;
    const skipLink = shell?.querySelector(':scope > .arena-skip-link');
    return Boolean(skipLink?.isConnected && shell.querySelector(
      'a[href], button, input, select, textarea, [tabindex="0"]',
    ) === skipLink);
  }, { timeout: 5_000 });
}

async function chooseConstructedCardFilter(page, tourId, optionLabel) {
  const rootSelector = `[data-tour-id="${tourId}"]`;
  if (await page.$(`.constructed-cards__secondary-controls ${rootSelector}`)
    && await page.$('.constructed-cards__advanced-toggle[aria-expanded="false"]')) await page.click('.constructed-cards__advanced-toggle');
  await page.click(`${rootSelector} .constructed-cards__filter-trigger`);
  await page.waitForSelector(`${rootSelector} [role="listbox"]`, { visible: true, timeout: 5_000 });
  const selected = await page.$$eval(`${rootSelector} [role="option"]`, (options, label) => {
    const option = options.find(element => element.textContent?.replace(/\s+/g, ' ').trim() === label);
    if (!(option instanceof HTMLElement) || option.getAttribute('aria-disabled') === 'true') return false;
    option.click();
    return true;
  }, optionLabel);
  if (!selected) throw new Error(`Constructed-card filter option is unavailable: ${optionLabel}`);
  await page.waitForFunction((selector, label) => (
    document.querySelector(`${selector} .constructed-cards__filter-value`)?.textContent?.replace(/\s+/g, ' ').trim() === label
  ), { timeout: 5_000 }, rootSelector, optionLabel);
}

const CARD_STATISTICS_LABELS = [
  'Популярность', 'Винрейт колод с картой', 'Винрейт, если сыграна', 'Винрейт, если взята', 'Оставляют в муллигане',
  'Винрейт из стартовой руки', 'Обычно разыгрывают на ходу', 'Копий в колоде', 'Партий в выборке',
];

// Geometry and text of the card page's statistics block, read the way a visitor meets it.
async function inspectCardStatistics(page) {
  return page.evaluate(() => {
    const block = document.querySelector('.constructed-card-detail__statistics');
    const bounds = block.getBoundingClientRect();
    const rect = element => element.getBoundingClientRect();
    const rows = [...block.querySelectorAll('.constructed-cards__stats > div')];
    const value = block.querySelector('.constructed-cards__stat-value');
    const controls = [block.querySelector('.constructed-card-detail__statistics-format'),
      ...block.querySelectorAll('.constructed-cards__filter-trigger')];
    return {
      blockWidth: Math.round(bounds.width),
      blockOverflow: block.scrollWidth - block.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      pokingOut: [...block.querySelectorAll('*')].filter(element => rect(element).width > 0 && rect(element).right > bounds.right + 1).length,
      controlHeights: controls.map(element => Math.round(rect(element).height * 10) / 10),
      controlWidths: controls.map(element => Math.round(rect(element).width)),
      controlTops: controls.map(element => Math.round(rect(element).top)),
      labels: rows.map(row => row.querySelector('dt')?.textContent?.trim()),
      hints: [...block.querySelectorAll('.constructed-card-detail__stats-about dd')].map(hint => hint.textContent?.trim() ?? ''),
      lastValue: rows.at(-1)?.querySelector('.constructed-cards__stat-value')?.textContent ?? '',
      valueFont: value ? getComputedStyle(value).fontFamily : '',
      valueNumerals: value ? getComputedStyle(value).fontVariantNumeric : '',
      narrowSpaces: (block.textContent ?? '').includes(' '),
    };
  });
}

function cardStatisticsProblems(state, device) {
  const problems = [];
  if (state.blockOverflow > 0 || state.pageOverflow > 0 || state.pokingOut > 0) {
    problems.push(`overflow (block ${state.blockOverflow}, page ${state.pageOverflow}, ${state.pokingOut} elements past the right edge)`);
  }
  if (state.controlHeights.length !== 3) problems.push(`expected the format switch and two selects, found ${state.controlHeights.length}`);
  if (device === 'mobile') {
    const [first, ...rest] = state.controlWidths;
    if (rest.some(width => Math.abs(width - first) > 1) || first < state.blockWidth - 60
      || state.controlTops.some((top, index) => index > 0 && top <= state.controlTops[index - 1])) {
      problems.push(`controls are not stacked at full width (${JSON.stringify({ widths: state.controlWidths, tops: state.controlTops })})`);
    }
  } else if (device === 'desktop' && (Math.max(...state.controlHeights) - Math.min(...state.controlHeights) > 0.5
    || Math.max(...state.controlTops) - Math.min(...state.controlTops) > 1)) {
    problems.push(`switch and selects differ in height or row (${JSON.stringify({ heights: state.controlHeights, tops: state.controlTops })})`);
  }
  if (state.labels.join('|') !== CARD_STATISTICS_LABELS.join('|')) problems.push(`metric names changed (${state.labels.join('|')})`);
  if (state.hints.length !== 9 || state.hints.some(hint => hint === '') || new Set(state.hints).size !== 9) problems.push('a metric lacks its explanation in «Что значат цифры»');
  if (state.lastValue !== '12 400' || state.narrowSpaces) problems.push(`sample size is not set with a no-break space (${JSON.stringify(state.lastValue)})`);
  if (!state.valueFont.includes('Inter') || !state.valueNumerals.includes('tabular-nums')) {
    problems.push(`values are not set in the body face with tabular numerals (${state.valueFont}; ${state.valueNumerals})`);
  }
  return problems;
}

async function chooseCardStatisticsOption(page, fieldLabel) {
  const root = '.constructed-card-detail__statistics-controls';
  const index = await page.$$eval(`${root} .constructed-cards__filter`, (fields, label) => fields
    .findIndex(field => field.querySelector(':scope > span')?.textContent?.trim() === label), fieldLabel);
  if (index < 0) throw new Error(`Card statistics field is missing: ${fieldLabel}`);
  await (await page.$$(`${root} .constructed-cards__filter-trigger`))[index].click();
  await page.waitForSelector(`${root} [role="listbox"]`, { visible: true, timeout: 5_000 });
  const chosen = await page.$$eval(`${root} [role="option"]`, options => {
    const option = options.find(element => element.getAttribute('aria-selected') !== 'true' && element.getAttribute('aria-disabled') !== 'true');
    const label = option?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    if (option instanceof HTMLElement) option.click();
    return label;
  });
  if (!chosen) throw new Error(`No other option in ${fieldLabel}`);
  await page.waitForFunction((position, label) => document.querySelectorAll('.constructed-card-detail__statistics-controls .constructed-cards__filter-value')[position]
    ?.textContent?.replace(/\s+/g, ' ').trim() === label, { timeout: 5_000 }, index, chosen);
  return chosen;
}

// Catalog rows skip layout away from the viewport (content-visibility), so each
// row's open control is measured while that row is on screen.
async function smallestArchetypeOpenTarget(page) {
  return page.evaluate(async () => {
    const heights = [];
    for (const row of document.querySelectorAll('.archetype-row')) {
      row.scrollIntoView({ block: 'center', behavior: 'instant' });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      heights.push(row.querySelector('.archetype-row__open')?.getBoundingClientRect().height ?? 0);
    }
    scrollTo(0, 0);
    return Math.min(...heights);
  });
}

// Axe cannot check colours in rows whose rendering is skipped, so the audit
// renders every row and restores the production behaviour afterwards.
async function auditArchetypeCatalog(page, label) {
  const style = await page.addStyleTag({ content: '.archetype-row { content-visibility: visible; }' });
  try {
    return await auditAccessibility(page, label, '.archetypes-page');
  } finally {
    await style.evaluate(node => node.remove());
  }
}

async function tapFirstArchetypeRow(page) {
  await page.$eval('.archetype-row', row => row.scrollIntoView({ block: 'center' }));
  // Aim only once the control is rendered and has kept its place for a frame.
  await page.waitForFunction(() => {
    const open = document.querySelector('.archetype-row__open');
    const rect = open.getBoundingClientRect();
    const key = `${Math.round(rect.top)}:${Math.round(rect.height)}`;
    const settled = window.__archetypeOpenRect === key && rect.height > 0
      && open.checkVisibility({ contentVisibilityAuto: true });
    window.__archetypeOpenRect = key;
    return settled;
  }, { polling: 'raf', timeout: 10_000 });
  await page.click('.archetype-row__open');
}

async function auditAccessibility(page, label, context = 'document') {
  // Colour contrast mid-transition (a view sliding in at partial opacity) is not the page's contrast:
  // let finite animations settle first; endless ones (loading pulses) are left running.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime))
    .map(animation => animation.finished.catch(() => {}))));
  await page.addScriptTag({ path: AXE_PATH });
  const results = await page.evaluate(async auditContext => {
    const target = auditContext === 'document' ? document : document.querySelector(auditContext);
    if (!target) throw new Error(`Accessibility audit target is missing: ${auditContext}`);
    return window.axe.run(target, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
      },
      resultTypes: ['violations'],
    });
  }, context);
  for (const violation of results.violations) {
    const selectors = violation.nodes.slice(0, 3).flatMap(node => node.target).join(' | ');
    const summary = violation.nodes[0]?.failureSummary?.replace(/\s+/g, ' ').trim() || '';
    failures.push(`${label} [a11y ${violation.impact || 'unknown'}] ${violation.id}: ${violation.help}; ${selectors}; ${summary}`);
  }
  return results.violations.length;
}

async function auditPageTour(page, { label, expectedSteps = null, minSteps = 2, mobile }) {
  await page.evaluate(() => {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith('manacost:page-tour:')) window.localStorage.removeItem(key);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  });

  await page.click('.global-faq-button');
  await page.waitForSelector('.global-help-menu', { visible: true, timeout: 10_000 });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.global-help-menu', { hidden: true, timeout: 10_000 });
  const helpFocusRestored = await page.$eval('.global-faq-button', button => document.activeElement === button);
  if (!helpFocusRestored) failures.push(`${label}: Escape did not restore focus to the Help trigger`);

  await page.click('.global-faq-button');
  await page.waitForSelector('.global-help-menu__item.is-tour', { visible: true, timeout: 10_000 });
  await page.click('.global-help-menu__item.is-tour');
  await page.waitForSelector('.page-tour__dialog', { visible: true, timeout: 10_000 });
  await page.waitForFunction(() => Boolean(
    document.querySelector('.page-tour__dialog .ui-tour__progress-text')
    && document.querySelector('.ui-tour__spotlight'),
  ), { timeout: 10_000 });
  await page.waitForFunction(() => document.querySelector('.page-tour__dialog')?.contains(document.activeElement), { timeout: 10_000 });
  await page.keyboard.down('Shift');
  try {
    await page.keyboard.press('Tab');
  } finally {
    await page.keyboard.up('Shift');
  }
  const reverseTabTrapped = await page.$eval('.page-tour__dialog', dialog => (
    dialog.contains(document.activeElement) && document.activeElement !== dialog
  ));
  if (!reverseTabTrapped) failures.push(`${label}: Shift+Tab escaped the guided-tour dialog from its initial focus`);

  const detectedSteps = await page.$eval('.page-tour__dialog .ui-tour__progress-text', element => {
    const match = (element.textContent || '').match(/из\s+(\d+)/i);
    return match ? Number(match[1]) : 0;
  });
  const totalSteps = detectedSteps;
  if ((expectedSteps !== null && detectedSteps !== expectedSteps) || detectedSteps < minSteps) {
    failures.push(`${label}: unexpected guided-tour step count (${detectedSteps}; expected ${expectedSteps ?? `at least ${minSteps}`})`);
  }

  const violationCount = await auditAccessibility(page, `${label} guided tour`, '.page-tour__dialog');

  for (let index = 0; index < totalSteps; index += 1) {
    await page.waitForFunction(expectedIndex => {
      const labelText = document.querySelector('.page-tour__dialog .ui-tour__progress-text')?.textContent || '';
      return labelText.startsWith(`Шаг ${expectedIndex} из `);
    }, { timeout: 10_000 }, index + 1);
    // Smooth scrolling to the target and the card's entrance settle well within this pause.
    await new Promise(resolve => setTimeout(resolve, 750));

    const state = await page.evaluate(isMobile => {
      const dialog = document.querySelector('.page-tour__dialog');
      const spotlight = document.querySelector('.ui-tour__spotlight');
      const root = document.querySelector('#root');
      const dialogRect = dialog?.getBoundingClientRect();
      const spotlightRect = spotlight?.getBoundingClientRect();
      const intersectionWidth = dialogRect && spotlightRect
        ? Math.max(0, Math.min(dialogRect.right, spotlightRect.right) - Math.max(dialogRect.left, spotlightRect.left))
        : 0;
      const intersectionHeight = dialogRect && spotlightRect
        ? Math.max(0, Math.min(dialogRect.bottom, spotlightRect.bottom) - Math.max(dialogRect.top, spotlightRect.top))
        : 0;
      return {
        progress: document.querySelector('.page-tour__dialog .ui-tour__progress-text')?.textContent || '',
        ariaModal: dialog?.getAttribute('aria-modal') || '',
        placement: dialog?.getAttribute('data-placement') || '',
        rootInert: Boolean(root?.inert && root.hasAttribute('inert')),
        focusInside: Boolean(dialog?.contains(document.activeElement)),
        dialogInsideViewport: Boolean(dialogRect
          && dialogRect.left >= -1 && dialogRect.top >= -1
          && dialogRect.right <= innerWidth + 1 && dialogRect.bottom <= innerHeight + 1),
        spotlightInsideViewport: Boolean(spotlightRect
          && spotlightRect.left >= -1 && spotlightRect.top >= -1
          && spotlightRect.right <= innerWidth + 1 && spotlightRect.bottom <= innerHeight + 1),
        overlapArea: intersectionWidth * intersectionHeight,
        documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        mobilePlacementCorrect: !isMobile || dialog?.getAttribute('data-placement') === 'bottom-sheet',
      };
    }, mobile);

    if (!state.progress.includes(`из ${totalSteps}`) || state.ariaModal !== 'true'
      || !state.rootInert || !state.focusInside || !state.dialogInsideViewport
      || !state.spotlightInsideViewport || state.overlapArea > 1 || state.documentOverflow
      || !state.mobilePlacementCorrect) {
      failures.push(`${label}: step ${index + 1}/${totalSteps} geometry or accessibility regressed (${JSON.stringify(state)})`);
    }

    await page.click('.page-tour__dialog .ui-tour__actions .ui-button[data-variant="primary"]');
  }

  await page.waitForSelector('.page-tour__dialog', { hidden: true, timeout: 10_000 });
  await page.waitForFunction(() => document.activeElement?.classList.contains('global-faq-button'), { timeout: 10_000 });
  const completionState = await page.evaluate(() => {
    const progressEntry = Object.entries(window.localStorage)
      .find(([key]) => key.startsWith('manacost:page-tour:'));
    let progress = null;
    try { progress = progressEntry ? JSON.parse(progressEntry[1]) : null; } catch { progress = null; }
    const root = document.querySelector('#root');
    window.scrollTo({ top: 0, behavior: 'auto' });
    return {
      focusRestored: document.activeElement?.classList.contains('global-faq-button') || false,
      rootInert: Boolean(root?.inert || root?.hasAttribute('inert')),
      status: progress?.status || '',
    };
  });
  if (!completionState.focusRestored || completionState.rootInert || completionState.status !== 'completed') {
    failures.push(`${label}: completion did not restore the page or persist progress (${JSON.stringify(completionState)})`);
  }
  return violationCount;
}

async function auditDelayedPageTourResume(page, label) {
  const prepared = await page.evaluate(() => {
    const target = document.querySelector('[data-tour-id="bg-library-search"]');
    const storageKey = Object.keys(window.localStorage)
      .find(key => key.startsWith('manacost:page-tour:battlegrounds-library:'));
    if (!(target instanceof HTMLElement) || !storageKey) return false;
    target.hidden = true;
    window.localStorage.setItem(storageKey, JSON.stringify({ status: 'dismissed', stepId: 'search' }));
    return true;
  });
  if (!prepared) {
    failures.push(`${label}: could not prepare delayed-target resume check`);
    return;
  }

  await page.click('.global-faq-button');
  await page.waitForSelector('.global-help-menu__item.is-tour', { visible: true, timeout: 10_000 });
  await page.click('.global-help-menu__item.is-tour');
  await page.waitForFunction(() => document.querySelector('.page-tour__state')?.textContent?.includes('Готовим подсказку'), { timeout: 10_000 });
  const pendingStep = await page.evaluate(() => {
    const entry = Object.entries(window.localStorage)
      .find(([key]) => key.startsWith('manacost:page-tour:battlegrounds-library:'));
    try { return entry ? JSON.parse(entry[1]).stepId : ''; } catch { return ''; }
  });
  if (pendingStep !== 'search') failures.push(`${label}: delayed target overwrote the saved step before it appeared`);

  await page.$eval('[data-tour-id="bg-library-search"]', target => { target.hidden = false; });
  await page.waitForFunction(() => (
    document.querySelector('.page-tour__dialog .ui-tour__progress-text')?.textContent || ''
  ).startsWith('Шаг 2 из '), { timeout: 10_000 });
  const restoredStep = await page.evaluate(() => {
    const entry = Object.entries(window.localStorage)
      .find(([key]) => key.startsWith('manacost:page-tour:battlegrounds-library:'));
    try { return entry ? JSON.parse(entry[1]).stepId : ''; } catch { return ''; }
  });
  if (restoredStep !== 'search') failures.push(`${label}: delayed target did not resume at the saved step`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.page-tour__dialog', { hidden: true, timeout: 10_000 });
}

// Next.js hashes CSS file names, so a source stylesheet is proven loaded by a
// selector that only that file declares.
const CSS_OWNER_MARKERS = {
  routeParchment: '.arena-paywall__preview', // src/route-parchment.css
  deferredRoutes: '.card-stats-tooltip-header', // src/features/DeferredRoutes.css
  loginPanel: '.login-card__emblem', // src/modules/identity/ui/LoginPanel.css
  homeArena: '.arena-app-home .home-arena-directory__links', // HomeArenaDirectory.css
  homeBattlegrounds: '.arena-app-home .home-bg-directory__links', // HomeBattlegrounds.css
  homeArticles: '.arena-app-home .home-latest-articles__board', // HomeLatestArticles.css
  faq: '.faq-section__list', // src/components/FAQSection.css
  supportPrompt: '.support-prompt__trigger', // src/components/SupportPrompt.css
  siteFooter: '.arena-footer__columns', // src/components/SiteFooter.css
};

async function loadedCssOwners(page, requiredOwners = []) {
  const deadline = Date.now() + 10_000;
  let state;
  do {
    state = await page.evaluate(markers => {
      const selectors = new Set();
      const collect = rules => {
        for (const rule of rules) {
          // Minifiers may merge rules, so each selector of a list counts.
          for (const selector of rule.selectorText?.split(',') ?? []) selectors.add(selector.trim());
          if (rule.cssRules) collect(rule.cssRules);
        }
      };
      for (const sheet of document.styleSheets) {
        try { collect(sheet.cssRules); } catch { /* A cross-origin sheet cannot own application CSS. */ }
      }
      return Object.fromEntries(Object.entries(markers).map(([owner, selector]) => [owner, selectors.has(selector)]));
    }, CSS_OWNER_MARKERS);
    if (requiredOwners.every(owner => state[owner])) return state;
    await new Promise(resolve => setTimeout(resolve, 100));
  } while (Date.now() < deadline);
  return state;
}

async function inspectLayout(page, { mobile }) {
  const layout = await page.evaluate(isMobile => {
    const root = document.documentElement;
    const shell = document.querySelector('.arena-app-shell');
    const banner = document.querySelector('.section-banner-modern');
    const shellStyle = shell ? getComputedStyle(shell) : null;
    const routeParchmentExpected = Boolean(shell && (
      shell.classList.contains('arena-app-editorial')
      || shell.classList.contains('arena-app-game-data')
      || shell.classList.contains('arena-app-battlegrounds')
    ));
    const content = document.querySelector('.arena-content-open');
    const contentStyle = content ? getComputedStyle(content) : null;
    const workspace = document.querySelector('.arena-workspace');
    const workspaceRect = workspace?.getBoundingClientRect();
    const bannerStyle = banner ? getComputedStyle(banner) : null;
    const suspiciousOverlays = [...document.querySelectorAll('body *')]
      .map(element => ({ element, style: getComputedStyle(element), rect: element.getBoundingClientRect() }))
      .filter(({ element, style, rect }) => (
        ['fixed', 'absolute'].includes(style.position)
        && rect.width >= innerWidth * 0.8
        && rect.height >= innerHeight * 0.8
        && Number(style.opacity || 1) > 0.05
        && style.visibility !== 'hidden'
        && style.display !== 'none'
        && !element.classList.contains('arena-mobile-drawer-backdrop')
      ))
      .filter(({ style }) => {
        const rgb = style.backgroundColor.match(/[\d.]+/g)?.map(Number) || [];
        const isDark = rgb.length >= 3 && rgb[0] < 70 && rgb[1] < 70 && rgb[2] < 70;
        const alpha = rgb.length >= 4 ? rgb[3] : 1;
        return isDark && alpha > 0.08;
      })
      .map(({ element }) => element.className || element.tagName)
      .slice(0, 5);

    return {
      title: document.title,
      textLength: document.body?.innerText.length || 0,
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
      wideWorkspace: content?.classList.contains('arena-content-wide') || false,
      workspaceRight: workspaceRect?.right || 0,
      contentMinWidth: contentStyle?.minWidth || '',
      shellOpacity: shellStyle?.opacity || null,
      shellFilter: shellStyle?.filter || null,
      routeParchmentExpected,
      editorialTools: Boolean(shell?.classList.contains('arena-app-editorial') && document.querySelector('.arena-workspace-with-tools')),
      battlegroundsSurface: shell?.classList.contains('arena-app-battlegrounds') || false,
      battlegroundsBackground: shellStyle?.backgroundImage || '',
      battlegroundsSign: content ? getComputedStyle(content, '::before').backgroundImage : '',
      contentPadding: contentStyle?.padding || '',
      contentBorder: contentStyle?.borderTopWidth || '',
      contentRadius: contentStyle?.borderRadius || '',
      contentBackgroundColor: contentStyle?.backgroundColor || '',
      contentBackgroundImage: contentStyle?.backgroundImage || '',
      contentShadow: contentStyle?.boxShadow || '',
      contentFilter: contentStyle?.filter || '',
      contentBackdrop: contentStyle?.backdropFilter || '',
      bannerPosition: bannerStyle?.position || null,
      bannerOverflow: bannerStyle?.overflow || null,
      bannerHeight: banner?.getBoundingClientRect().height || 0,
      bannerCompact: Boolean(banner?.classList.contains('page-banner--compact')),
      suspiciousOverlays,
      mobile: isMobile,
    };
  }, mobile);
  const diagnostic = await page.evaluate(inspectHorizontalLayoutFault);
  const { routeParchment: routeParchmentLoaded } = await loadedCssOwners(page);
  return { ...layout, ...diagnostic, routeParchmentLoaded };
}

function assertLayout(path, layout) {
  if (!layout.title || layout.textLength < 100) failures.push(`${path}: blank or unidentified page`);
  if (layout.scrollWidth > layout.clientWidth + 1) {
    failures.push(`${path}: horizontal overflow at ${layout.viewport.width}x${layout.viewport.height} `
      + `${layout.scrollWidth} > ${layout.clientWidth}; first fault: ${JSON.stringify(layout.firstLayoutFault)}`);
  }
  if (!layout.mobile && layout.wideWorkspace && (
    Math.abs(layout.workspaceRight - layout.clientWidth) > 0.5
    || layout.contentMinWidth !== '0px'
  )) {
    failures.push(`${path}: desktop full-width canvas escaped the workspace (${JSON.stringify({
      workspaceRight: layout.workspaceRight,
      viewportRight: layout.clientWidth,
      contentMinWidth: layout.contentMinWidth,
    })})`);
  }
  if (layout.shellOpacity !== '1') failures.push(`${path}: app shell opacity is ${layout.shellOpacity}`);
  if (layout.shellFilter && layout.shellFilter !== 'none') failures.push(`${path}: app shell filter is ${layout.shellFilter}`);
  if (layout.routeParchmentExpected && !layout.routeParchmentLoaded) failures.push(`${path}: route-owned parchment CSS was not loaded`);
  if (layout.routeParchmentExpected && (
    layout.contentBorder !== '0px'
    || layout.contentRadius !== '0px'
    || layout.contentShadow !== 'none'
    || layout.contentFilter !== 'none'
  )) {
    failures.push(`${path}: public content canvas fell back to the legacy dashboard frame (${JSON.stringify({
      border: layout.contentBorder,
      radius: layout.contentRadius,
      shadow: layout.contentShadow,
      filter: layout.contentFilter,
    })})`);
  }
  if (layout.routeParchmentExpected && !layout.battlegroundsSurface && (
    layout.contentBackgroundColor !== 'rgba(0, 0, 0, 0)'
    || layout.contentBackgroundImage !== 'none'
    || layout.contentBackdrop !== 'none'
  )) {
    failures.push(`${path}: editorial/game-data canvas inherited the legacy blue surface (${JSON.stringify({
      backgroundColor: layout.contentBackgroundColor,
      backgroundImage: layout.contentBackgroundImage,
      backdrop: layout.contentBackdrop,
    })})`);
  }
  if (layout.routeParchmentExpected && !layout.battlegroundsSurface) {
    const expectedPadding = layout.mobile
      ? '16px 12.8px 40px'
      : `${layout.editorialTools ? 0 : 24}px 24px 56px`;
    if (layout.contentPadding !== expectedPadding) {
      failures.push(`${path}: route content padding changed (${layout.contentPadding}; expected ${expectedPadding})`);
    }
  }
  if (layout.battlegroundsSurface && !hasParchmentTexture(layout.battlegroundsBackground)) {
    failures.push(`${path}: route-owned Battlegrounds parchment CSS was not loaded`);
  }
  if (layout.battlegroundsSurface && layout.battlegroundsSign !== 'none') {
    failures.push(`${path}: retired Battlegrounds section plaque returned (${layout.battlegroundsSign})`);
  }
  if (layout.bannerPosition && layout.bannerPosition !== 'relative') {
    failures.push(`${path}: banner is not a containing block (${layout.bannerPosition})`);
  }
  if (layout.bannerOverflow && layout.bannerOverflow !== 'hidden') {
    failures.push(`${path}: banner decoration is not contained (${layout.bannerOverflow})`);
  }
  if (layout.bannerHeight) {
    const routePath = path.split(' ')[0].replace(/\/$/, '');
    // /legendaries keeps a short banner on a phone (min-height 96px in LegendariesOpenLayer.css, ~98px with
    // its title) so the name, composition and winrate of the first group fit a 390×844 first screen.
    // /tierlist and /classes do the same (TierListPage.css and ClassesPage.css, #410): the open data is the first screen.
    // Other phone banners are at least 14.5rem (232px, tokens.css) and grow with a longer title or summary
    // (docs/specs/public-page-headers.md); the cap keeps the page data on a 390×844 first screen.
    // A data page's compact banner (.page-banner--compact: heroes, tier list, strategy builder, library, the
    // Battlegrounds hub) keeps to its title line, with a link or a lead line at most.
    const expectedHeight = layout.bannerCompact ? (layout.mobile ? [60, 150] : [80, 170])
      : routePath === '/faq' ? (layout.mobile ? [180, 200] : 210)
      : (routePath === '/legendaries' || routePath === '/tierlist') && layout.mobile ? 98
        : routePath === '/classes' && layout.mobile ? 96 : (layout.mobile ? [232, 300] : 320);
    const [low, high] = Array.isArray(expectedHeight) ? expectedHeight : [expectedHeight, expectedHeight];
    if (layout.bannerHeight < low - 1 || layout.bannerHeight > high + 1) {
      const expected = low === high ? `${low}px` : `${low}–${high}px`;
      failures.push(`${path}: shared banner height changed (${layout.bannerHeight}px; expected ${expected})`);
    }
  }

  if (layout.suspiciousOverlays.length) {
    failures.push(`${path}: dark viewport overlay detected (${layout.suspiciousOverlays.join(', ')})`);
  }
}

async function settleResponsiveSnapshot(page, { waitForFooter }) {
  if (waitForFooter) {
    await page.waitForSelector('.arena-footer', { visible: true, timeout: 10_000 });
  }
  await page.waitForNetworkIdle({ idleTime: 250, timeout: 10_000 });
  await page.evaluate(async () => {
    await document.fonts?.ready;
    const images = [...document.querySelectorAll('img')].filter(image => {
      const rect = image.getBoundingClientRect();
      const style = getComputedStyle(image);
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    });
    await Promise.all(images.map(image => Promise.race([
      image.decode().catch(() => {}),
      new Promise(resolve => setTimeout(resolve, 2_000)),
    ])));
    window.scrollTo({ top: 0, behavior: 'auto' });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function auditTouchTargets(page) {
  return page.evaluate(minimum => {
    const describe = element => {
      const id = element.id ? `#${element.id}` : '';
      const classes = [...element.classList].slice(0, 3).map(name => `.${name}`).join('');
      return `${element.tagName.toLowerCase()}${id}${classes}`;
    };
    const visible = element => {
      if (!(element instanceof HTMLElement)) return false;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0
        && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity || 1) > 0 && style.pointerEvents !== 'none'
        && !element.closest('[inert], [aria-hidden="true"]');
    };
    const effectiveTarget = element => {
      if (!(element instanceof HTMLInputElement) || !['checkbox', 'radio'].includes(element.type)) return element;
      const wrappingLabel = element.closest('label');
      if (wrappingLabel) return wrappingLabel;
      if (!element.id) return element;
      return document.querySelector(`label[for="${CSS.escape(element.id)}"]`) || element;
    };
    const undersized = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [role="button"]')]
      .filter((element, index, elements) => elements.indexOf(element) === index)
      .filter(element => visible(element))
      .filter(element => !(element instanceof HTMLButtonElement && element.disabled))
      .filter(element => !(element instanceof HTMLInputElement && (element.disabled || element.type === 'hidden')))
      .filter(element => !(element instanceof HTMLSelectElement && element.disabled))
      .filter(element => !(element instanceof HTMLTextAreaElement && element.disabled))
      .filter(element => {
        if (!(element instanceof HTMLAnchorElement)) return true;
        const style = getComputedStyle(element);
        return style.display !== 'inline';
      })
      .map(element => {
        const target = effectiveTarget(element);
        const rect = target.getBoundingClientRect();
        return {
          element: describe(element),
          target: target === element ? null : describe(target),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        };
      })
      .filter(target => target.width < minimum || target.height < minimum);
    return { total: undersized.length, samples: undersized.slice(0, 8) };
  }, 44);
}

async function inspectSharedMobileChrome(page) {
  return page.evaluate(() => {
    const bounds = element => {
      const rect = element?.getBoundingClientRect();
      return rect ? { width: rect.width, height: rect.height } : null;
    };
    const footer = document.querySelector('.arena-footer');
    const footerColumns = document.querySelector('.arena-footer__columns');
    const footerLinks = [...document.querySelectorAll('.arena-footer__link')];
    return {
      viewportWidth: innerWidth,
      pageOverflows: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      header: bounds(document.querySelector('.global-utility-header')),
      searchInput: bounds(document.querySelector('.global-search__input')),
      faqButton: bounds(document.querySelector('.global-faq-button')),
      footer: bounds(footer),
      footerOverflows: Boolean(footer && footer.scrollWidth > footer.clientWidth + 1),
      footerColumnCount: footerColumns
        ? getComputedStyle(footerColumns).gridTemplateColumns.split(/\s+/).filter(Boolean).length
        : 0,
      footerLinks: footerLinks.map(bounds),
    };
  });
}

function assertSharedMobileChrome(label, profileId, chrome) {
  // Four footer sections: the mode hubs (#596), the site sections, the
  // community and the developer resources. On phones the sections stack into
  // one column; the medium profile (tablet) shows two. Keep the height caps
  // close to the measured geometry (2026-11-20: 1093/1028/503 px) including the
  // two legal links so future content growth still has an explicit review point.
  const footerHeightMaximum = { 'compact-min': 1110, 'phone-baseline': 1045, medium: 520 }[profileId];
  const expectedFooterColumns = profileId === 'medium' ? 2 : 1;
  const targetIsLargeEnough = target => target && target.width >= 44 && target.height >= 44;
  const valid = chrome.header?.height >= 40 && chrome.header.height <= 50
    && targetIsLargeEnough(chrome.searchInput)
    && targetIsLargeEnough(chrome.faqButton)
    && chrome.footerColumnCount === expectedFooterColumns
    && chrome.footerLinks.length === 16
    && chrome.footerLinks.every(targetIsLargeEnough)
    && chrome.footer?.height <= footerHeightMaximum
    && !chrome.pageOverflows
    && !chrome.footerOverflows;
  if (!valid) failures.push(`${label}: shared mobile chrome contract regressed (${JSON.stringify(chrome)})`);
}

async function assertResponsiveFixtureState(page, fixture, label) {
  const state = await page.evaluate(readySelector => {
    const visible = element => {
      if (!(element instanceof HTMLElement)) return false;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
    };
    const paywall = document.querySelector('.arena-paywall');
    const inlinePaywall = document.querySelector('.arena-inline-paywall');
    const ready = document.querySelector(readySelector);
    return {
      readyVisible: visible(ready),
      readyText: ready?.textContent?.replace(/\s+/g, ' ').trim() || '',
      paywallVisible: visible(paywall),
      paywallPreviewInert: Boolean(paywall?.querySelector('.arena-paywall__preview')?.hasAttribute('inert')),
      inlinePaywallVisible: visible(inlinePaywall),
      deniedText: document.querySelector('.admin-access-state, .admin-access-card')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      notFoundText: document.querySelector('.not-found-page')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    };
  }, fixture.ready.selector);

  if (!state.readyVisible) failures.push(`${label}: readiness selector is not visible (${fixture.ready.selector})`);
  if (fixture.ready.text && !state.readyText.includes(fixture.ready.text)) {
    failures.push(`${label}: readiness text is missing (${fixture.ready.text})`);
  }
  if (fixture.state === 'paywall' && !((state.paywallVisible && state.paywallPreviewInert) || state.inlinePaywallVisible)) {
    failures.push(`${label}: locked state is not an inert visible paywall (${JSON.stringify(state)})`);
  }
  if (fixture.state === 'content' && (state.paywallVisible || state.inlinePaywallVisible)) {
    failures.push(`${label}: entitled/public content is still covered by a paywall`);
  }
  if (fixture.state === 'denied' && !state.deniedText.toLocaleLowerCase('ru').includes('недоступ')) {
    failures.push(`${label}: admin denial copy is missing (${JSON.stringify(state)})`);
  }
  if (fixture.state === 'not-found' && !state.notFoundText.includes('Страница не найдена')) {
    failures.push(`${label}: not-found copy is missing (${JSON.stringify(state)})`);
  }
}

const browserLaunchOptions = {
  headless: 'new',
  executablePath: CHROMIUM_PATH,
  // Headless hosts may have no physical pointer; mobile pages still opt into touch below.
  // Prerendering is off: a document prerendered on hover loads outside the
  // per-page `/api` interception, and activating it swaps the page's target
  // under Puppeteer. tests/next-page-transitions-browser.test.mjs covers it.
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-features=Prerender2', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4'],
  dumpio: true,
};

console.log(`[browser-qa] Chromium executable: ${CHROMIUM_PATH}`);
const browser = await launchBrowser(browserLaunchOptions);

async function createQaPage() {
  const page = await browser.newPage();
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  return page;
}

const shellViewportMatrix = [
  ['compact portrait', { width: 320, height: 568, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ['mobile portrait', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ['medium portrait', { width: 768, height: 1024, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
  ['compact desktop', { width: 1024, height: 768, deviceScaleFactor: 1 }],
  ['desktop', { width: 1440, height: 900, deviceScaleFactor: 1 }],
  ['mobile landscape', { width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
];

async function inspectStickyShell(page) {
  return page.evaluate(() => {
    const topbar = document.querySelector('.arena-mobile-topbar');
    const brand = document.querySelector('.arena-mobile-brand');
    const menu = document.querySelector('.arena-mobile-nav-toggle');
    const utility = document.querySelector('.global-utility-header');
    const root = document.documentElement;
    const isVisible = element => {
      if (!(element instanceof HTMLElement)) return false;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity || 1) > 0 && rect.width > 0 && rect.height > 0;
    };
    const describe = element => {
      if (!(element instanceof Element)) return null;
      const names = [];
      for (let current = element; current && current !== document.body; current = current.parentElement) {
        const id = current.id ? `#${current.id}` : '';
        const classes = [...current.classList].slice(0, 2).map(name => `.${name}`).join('');
        names.unshift(`${current.tagName.toLowerCase()}${id}${classes}`);
        if (names.length === 4) break;
      }
      return names.join(' > ');
    };
    const hasIntentionalHorizontalScroller = element => {
      for (let ancestor = element.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
        const overflow = getComputedStyle(ancestor).overflowX;
        if (['auto', 'scroll'].includes(overflow) && ancestor.scrollWidth > ancestor.clientWidth + 1) return true;
      }
      return false;
    };
    const visibleElements = [...document.body.querySelectorAll('*')].filter(isVisible);
    const firstPageOverflowElement = visibleElements.find(element => {
      const rect = element.getBoundingClientRect();
      return (rect.left < -1 || rect.right > innerWidth + 1) && !hasIntentionalHorizontalScroller(element);
    });
    const firstClippedShellElement = [
      ...document.querySelectorAll('.arena-mobile-topbar *, .global-utility-header *'),
    ].find(element => {
      if (!isVisible(element) || element instanceof HTMLInputElement || element instanceof SVGElement) return false;
      const style = getComputedStyle(element);
      const bounds = element.getBoundingClientRect();
      const intentionallyVisuallyHidden = bounds.width <= 1.5 && bounds.height <= 1.5
        && style.clipPath.includes('50%');
      if (intentionallyVisuallyHidden) return false;
      return ['hidden', 'clip'].includes(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
    });
    const rect = element => {
      const bounds = element?.getBoundingClientRect();
      return bounds ? {
        top: bounds.top,
        right: bounds.right,
        bottom: bounds.bottom,
        left: bounds.left,
        width: bounds.width,
        height: bounds.height,
      } : null;
    };
    const topbarRect = rect(topbar);
    const utilityRect = rect(utility);
    const topbarVisible = isVisible(topbar);
    const utilityVisible = isVisible(utility);
    const headerOverlap = topbarVisible && utilityVisible && topbarRect && utilityRect
      ? Math.max(0, Math.min(topbarRect.right, utilityRect.right) - Math.max(topbarRect.left, utilityRect.left))
        * Math.max(0, Math.min(topbarRect.bottom, utilityRect.bottom) - Math.max(topbarRect.top, utilityRect.top))
      : 0;
    return {
      scrollY,
      viewport: { width: innerWidth, height: innerHeight },
      page: { clientWidth: root.clientWidth, scrollWidth: root.scrollWidth },
      topbar: {
        visible: topbarVisible,
        position: topbar ? getComputedStyle(topbar).position : '',
        rect: topbarRect,
      },
      utility: {
        visible: utilityVisible,
        position: utility ? getComputedStyle(utility).position : '',
        rect: utilityRect,
      },
      targets: {
        brand: rect(brand),
        menu: rect(menu),
      },
      headerOverlap,
      firstLayoutFault: firstPageOverflowElement
        ? { kind: 'page-overflow', element: describe(firstPageOverflowElement), rect: rect(firstPageOverflowElement) }
        : firstClippedShellElement
          ? { kind: 'shell-clipping', element: describe(firstClippedShellElement), rect: rect(firstClippedShellElement) }
          : null,
    };
  });
}

function assertStickyShellState(label, state, { afterScroll }) {
  const compact = state.viewport.width < 1024;
  const pageOverflows = state.page.scrollWidth > state.page.clientWidth + 1;
  const scrollIncorrect = afterScroll && Math.abs(state.scrollY - 500) > 1;
  const compactContractBroken = compact && (
    !state.topbar.visible
    || state.topbar.position !== 'sticky'
    || Math.abs(state.topbar.rect?.top || 0) > 1
    || state.utility.position === 'sticky'
    || (afterScroll && (state.utility.rect?.bottom || 0) > 1)
    || (state.targets.brand?.height || 0) < 48
    || (state.targets.menu?.width || 0) < 44
    || (state.targets.menu?.height || 0) < 44
  );
  const desktopContractBroken = !compact && (
    state.topbar.visible
    || !state.utility.visible
    || state.utility.position !== 'sticky'
    || Math.abs(state.utility.rect?.top || 0) > 1
  );
  if (pageOverflows || state.headerOverlap > 1 || state.firstLayoutFault
    || scrollIncorrect || compactContractBroken || desktopContractBroken) {
    failures.push(`shell viewport [${label}]${afterScroll ? ' after scrollY=500' : ''}: sticky/overflow contract regressed (${JSON.stringify(state)})`);
  }
}

const authenticatedRouteFilter = (process.env.QA_AUTH_ROUTE_FILTER || '')
  .split(',')
  .map(path => path.trim())
  .filter(Boolean);
const authenticatedRoutes = [
  { path: '/articles', expected: 'Первая статья', selector: '.article-image-shell img' },
  { path: '/faq', expected: 'Частые вопросы', selector: '.faq-page__questions details' },
  { path: '/classes', expected: 'Паладин', selector: '.arena-app-winrates', tour: { expectedSteps: 2 } },
  { path: '/tierlist', expected: 'Тир-лист', selector: '.hs-tier-card', tour: { expectedSteps: 5 } },
  { path: '/legendaries', expected: 'Медив Освященный', selector: '.legendary-group-card', tour: { expectedSteps: 3 } },
  { path: '/guides-archive', expected: 'Контрольный гайд Арены', selector: '.guide-archive-card' },
  { path: '/battlegrounds/tier-list?list=spells', expected: 'Тир-лист заклинаний', selector: '.bg-tier-list-page', tour: { minSteps: 2 } },
  { path: '/heroes', expected: 'Контрольный герой', selector: '.bg-hero-row', tour: { expectedSteps: 3 } },
  { path: '/heroes/9001', expected: 'Контрольный герой', selector: '.bg-hero-detail-page', tour: { minSteps: 5 } },
  { path: '/library', expected: 'Библиотека Полей сражений', selector: '.bg-library-page', tour: { expectedSteps: 4 } },
  { path: '/library/minions/kontrolnoe-sushchestvo-9101', expected: 'Контрольное существо', selector: '.bg-library-detail-page', tour: { expectedSteps: 4 } },
  { path: '/battlegrounds/strategies', expected: 'Готовые сборки', selector: '[data-tour-id="bg-strategy-builder-presets"]', tour: { expectedSteps: 7 } },
  { path: '/battlegrounds/tier-builder', expected: 'Поиск по картам', selector: '[data-tour-id="bg-tier-builder-board"]', tour: { expectedSteps: 7 } },
].filter(route => authenticatedRouteFilter.length === 0 || authenticatedRouteFilter.includes(route.path));

async function assertArenaDataRoutePresentation(page, path, device) {
  const state = await page.evaluate(routePath => {
    const style = (selector, pseudo) => {
      const element = document.querySelector(selector);
      return element ? getComputedStyle(element, pseudo) : null;
    };
    const snapshot = computed => computed ? {
      color: computed.color,
      backgroundColor: computed.backgroundColor,
      backgroundImage: computed.backgroundImage,
      borderImageSource: computed.borderImageSource,
      borderRadius: computed.borderRadius,
      boxShadow: computed.boxShadow,
      textShadow: computed.textShadow,
      display: computed.display,
    } : null;

    if (routePath === '/classes') {
      return {
        kind: 'classes',
        winner: snapshot(style(".arena-class-row[data-rank='1']")),
        title: snapshot(style(".arena-class-row[data-rank='1'] .font-hs")),
        games: snapshot(style(".arena-class-row[data-rank='1'] > div:last-child span")),
      };
    }
    if (routePath === '/tierlist') {
      const grid = document.querySelector('.tierlist-card-grid');
      const firstCard = document.querySelector('.hs-tier-card');
      const firstFrame = firstCard?.querySelector('.hs-tier-card-inner');
      const firstImage = firstCard?.querySelector('.hs-tier-card-inner > img');
      const firstFrameStyle = firstFrame ? getComputedStyle(firstFrame) : null;
      const frameRect = firstFrame?.getBoundingClientRect();
      const imageRect = firstImage?.getBoundingClientRect();
      const firstImageStyle = firstImage ? getComputedStyle(firstImage) : null;
      return {
        kind: 'tierlist',
        sourceShell: snapshot(style('.tierlist-source-toggle')),
        activeSource: snapshot(style(".tierlist-source-toggle .source-toggle-button[data-active='true']")),
        classTabs: snapshot(style('.arena-tier-controls')),
        activeFilter: snapshot(style(".arena-tier-select select")),
        heading: snapshot(style('.tierlist-group-heading h3')),
        gridColumns: grid ? getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length : 0,
        gridGap: grid ? getComputedStyle(grid).gap : '',
        gridPaddingInline: grid ? getComputedStyle(grid).paddingInline : '',
        firstCardRarity: firstCard?.getAttribute('data-rarity') || '',
        firstCardMaxWidth: firstCard ? getComputedStyle(firstCard).maxWidth : '',
        firstFrameMaxWidth: firstFrameStyle?.maxWidth || '',
        firstFrameAspectRatio: firstFrameStyle?.aspectRatio || '',
        imageFillsFrame: Boolean(frameRect && imageRect && frameRect.width > 0 && frameRect.height > 0
          && Math.abs(frameRect.width - imageRect.width) < 1 && Math.abs(frameRect.height - imageRect.height) < 1),
        firstImageObjectFit: firstImageStyle?.objectFit || '',
      };
    }
    if (routePath === '/legendaries') {
      return {
        kind: 'legendaries',
        sourceShell: snapshot(style('.legendary-source-toggle')),
        activeSource: snapshot(style(".legendary-source-toggle .source-toggle-button[data-active='true']")),
        classTabs: snapshot(style('.legendary-class-tabs')),
        selectedClass: snapshot(style(".legendary-class-tabs button[aria-pressed='true'] > div")),
        count: snapshot(style('.legendary-count-pill')),
        firstCard: snapshot(style(".legendary-group-card[data-rank='1']")),
        firstCardAfter: snapshot(style(".legendary-group-card[data-rank='1']", '::after')),
      };
    }
    if (routePath === '/articles') {
      const image = document.querySelector('.article-image-shell img');
      const shell = image?.closest('.article-image-shell');
      const imageStyle = image ? getComputedStyle(image) : null;
      const shellRect = shell?.getBoundingClientRect();
      return {
        kind: 'articles',
        objectFit: imageStyle?.objectFit || '',
        shellRatio: shellRect?.height ? shellRect.width / shellRect.height : 0,
        imageRatio: image?.naturalHeight ? image.naturalWidth / image.naturalHeight : 0,
      };
    }
    if (routePath === '/heroes') {
      return {
        kind: 'heroes',
        rows: document.querySelectorAll('.bg-hero-row').length,
        cardOverflow: style('.battleground-hero-card')?.overflow || '',
      };
    }
    return { kind: 'other' };
  }, path);

  const prefix = `${path} [${device}] route materials`;
  if (state.kind === 'articles') {
    if (state.objectFit !== 'contain' || Math.abs(state.shellRatio - state.imageRatio) > 0.03) {
      failures.push(`${prefix}: article cover is cropped (${JSON.stringify(state)})`);
    }
    return;
  }
  if (state.kind === 'classes') {
    if (!state.winner?.backgroundImage.includes('arena-rail-red.jpg') || !state.winner?.borderImageSource.includes('main-page-rail-border.png')) {
      failures.push(`${prefix}: winner row lost its red timber material`);
    }
    if (state.title?.color !== 'rgb(255, 240, 197)' || state.title?.textShadow === 'none') {
      failures.push(`${prefix}: winner title color changed (${state.title?.color || 'missing'})`);
    }
    if (state.games?.color !== 'rgb(225, 195, 139)') failures.push(`${prefix}: winner games color changed (${state.games?.color || 'missing'})`);
    return;
  }
  if (state.kind === 'heroes') {
    // The list of rows is the default view; the cards (checked for clipping on hover below) are a view of their own.
    if (!state.rows) failures.push(`${prefix}: the hero list has no rows`);
    if (state.cardOverflow && state.cardOverflow !== 'visible') failures.push(`${prefix}: hero hover cards are clipped (${state.cardOverflow})`);
    return;
  }
  if (state.kind === 'tierlist' || state.kind === 'legendaries') {
    if (state.kind === 'legendaries' && (!hasParchmentTexture(state.sourceShell?.backgroundImage ?? '') || state.sourceShell?.borderRadius !== '2px')) {
      failures.push(`${prefix}: source switcher lost its parchment frame`);
    }
    if (state.activeSource?.backgroundColor !== 'rgb(109, 17, 23)' || state.activeSource?.color !== 'rgb(255, 240, 196)') {
      failures.push(`${prefix}: active source material changed (${JSON.stringify(state.activeSource)})`);
    }
    if (!state.classTabs?.borderImageSource.includes(state.kind === 'tierlist' ? 'main-page-rail-border.png' : 'linear-gradient')) failures.push(`${prefix}: class controls lost their frame`);
  }
  if (state.kind === 'tierlist') {
    if (state.sourceShell?.backgroundColor !== 'rgba(255, 244, 216, 0.55)' || state.sourceShell?.borderRadius !== '6px') failures.push(`${prefix}: compact source switcher material changed`);
    if (state.activeFilter?.backgroundColor !== 'rgb(255, 244, 217)' || state.activeFilter?.color !== 'rgb(61, 41, 29)') {
      failures.push(`${prefix}: active filter material changed (${JSON.stringify(state.activeFilter)})`);
    }
    if (state.heading?.color !== 'rgb(61, 41, 29)') failures.push(`${prefix}: tier heading color changed (${state.heading?.color || 'missing'})`);
    const expectedColumns = device === 'desktop' ? 6 : 2;
    if (state.gridColumns !== expectedColumns || state.firstCardRarity !== 'legendary') {
      failures.push(`${prefix}: responsive card grid or rarity metadata changed (${JSON.stringify({ columns: state.gridColumns, rarity: state.firstCardRarity })})`);
    }
    const expectedFrameMaxWidth = device === 'desktop' ? '230px' : '190px';
    const expectedGap = device === 'desktop' ? '17.28px' : '7.2px';
    const expectedPaddingInline = device === 'desktop' ? '4.8px' : '0px';
    if (state.firstCardMaxWidth !== '230px'
      || state.firstFrameMaxWidth !== expectedFrameMaxWidth
      || state.firstFrameAspectRatio !== '512 / 776'
      || !state.imageFillsFrame
      || state.firstImageObjectFit !== 'contain'
      || state.gridGap !== expectedGap
      || state.gridPaddingInline !== expectedPaddingInline) {
      failures.push(`${prefix}: tier cards no longer match the constructed-card scale (${JSON.stringify(state)})`);
    }
  }
  if (state.kind === 'legendaries') {
    if (state.count?.backgroundColor !== 'rgb(77, 11, 16)' || state.count?.color !== 'rgb(224, 195, 141)') {
      failures.push(`${prefix}: group count material changed (${JSON.stringify(state.count)})`);
    }
    if (!state.firstCard?.backgroundImage.includes('arena-rail-red.jpg') || !state.firstCard?.borderImageSource.includes('main-page-rail-border.png')) {
      failures.push(`${prefix}: first legendary group lost its red timber material`);
    }
    if (state.firstCardAfter?.display !== 'none') failures.push(`${prefix}: retired legendary overlay became visible`);
    if (!state.selectedClass?.boxShadow.includes('rgb(239, 197, 104)')) failures.push(`${prefix}: selected class ring changed (${state.selectedClass?.boxShadow || 'missing'})`);
  }
}

// CI runs two parts of about equal length in parallel jobs: `routes` is this
// route, shell and responsive pass, `interactions` everything after it. The
// default `all` runs both in one browser.
if (qaPart !== 'interactions') {
  for (const route of authenticatedRoutes) {
    for (const [device, viewport] of [
      ['desktop', { width: 1440, height: 900 }],
      ['mobile', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
    ]) {
      const page = await createQaPage();
      const runtimeErrors = collectRuntimeErrors(page);
      await page.setViewport(viewport);
      await mockApplicationApi(page, { authenticated: true });
      try {
        console.log(`→ ${route.path} [${device}]`);
        await page.goto(BASE + route.path, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await waitForMeaningfulPage(page, route.expected);
        await page.waitForSelector(route.selector, { timeout: 20_000 });
        await assertArenaDataRoutePresentation(page, route.path, device);
        if (route.path === '/battlegrounds/strategies' && device === 'desktop') {
          await page.waitForFunction(() => [...document.querySelectorAll('#builder-source-filters button')]
            .some(button => button.textContent?.trim() === 'Герои'), { timeout: 10_000 });
          await page.evaluate(() => {
            const heroesButton = [...document.querySelectorAll('#builder-source-filters button')]
              .find(button => button.textContent?.trim() === 'Герои');
            if (!(heroesButton instanceof HTMLElement)) throw new Error('Фильтр героев не найден');
            heroesButton.click();
          });
          await page.type('#builder-search', 'Ксавий');
          await page.waitForFunction(() => {
            const cards = [...document.querySelectorAll('#builder-library .builder-card')];
            return cards.length === 1
              && cards[0].classList.contains('is-hero')
              && cards[0].getAttribute('title')?.includes('Ксавий');
          }, { timeout: 10_000 });
          await page.waitForSelector('.builder-card.is-hero[title*="Ксавий"]', { visible: true, timeout: 10_000 });
          await page.$eval('.builder-card.is-hero[title*="Ксавий"]', card => card.scrollIntoView({ block: 'center' }));
          await page.waitForFunction(() => {
            const image = document.querySelector('.builder-card.is-hero[title*="Ксавий"] img');
            return Boolean(image?.complete && image.naturalWidth >= 300 && image.naturalHeight >= 400);
          }, { timeout: 10_000 });
          const liveHeroState = await page.$eval('.builder-card.is-hero[title*="Ксавий"]', card => {
            const image = card.querySelector('img');
            return {
              title: card.getAttribute('title') || '',
              decoded: Boolean(image?.complete && image.naturalWidth >= 300 && image.naturalHeight >= 400),
            };
          });
          if (!liveHeroState.title.includes('Повелитель кошмаров Ксавий') || !liveHeroState.decoded) {
            failures.push(`/battlegrounds/strategies [desktop]: current hero did not render at full fixture quality (${JSON.stringify(liveHeroState)})`);
          }
          await page.click('.builder-card.is-hero[title*="Ксавий"]');
          await page.waitForFunction(() => document.querySelector('#builder-counter')?.textContent?.startsWith('1 '));
          await page.waitForFunction(() => {
            const image = document.querySelector('.placed-card-art');
            return Boolean(image?.complete && image.naturalWidth >= 300 && image.naturalHeight >= 400);
          }, { timeout: 10_000 });
          await page.screenshot({ path: `${OUT}/battlegrounds-strategies-live-hero-desktop.png`, fullPage: false });
          await page.click('#builder-clear');
          await page.$eval('#builder-search', input => {
            input.value = '';
            input.dispatchEvent(new Event('input', { bubbles: true }));
          });
          await page.evaluate(() => {
            const allButton = [...document.querySelectorAll('#builder-source-filters button')]
              .find(button => button.textContent?.trim() === 'Все карты');
            if (!(allButton instanceof HTMLElement)) throw new Error('Общий фильтр не найден');
            allButton.click();
          });
        }
        if (route.path === '/battlegrounds/tier-builder' && device === 'desktop') {
          const sources = '[data-tour-id="bg-tier-builder-source"] button';
          const poolHero = '.ui-tier-list__row[data-pool] [data-tier-item][title*="Ксавий"]';
          const sTierHero = '.ui-tier-list__row:first-child [data-tier-item][title*="Ксавий"]';
          await page.waitForFunction(selector => [...document.querySelectorAll(selector)]
            .some(button => button.textContent?.trim() === 'Герои'), { timeout: 10_000 }, sources);
          await page.click('#tier-builder-unassigned').catch(() => {});
          await page.evaluate(selector => {
            const heroesButton = [...document.querySelectorAll(selector)].find(button => button.textContent?.trim() === 'Герои');
            if (!(heroesButton instanceof HTMLElement)) throw new Error('Фильтр героев не найден');
            heroesButton.click();
          }, sources);
          await page.type('#tier-builder-search', 'Ксавий');
          await page.waitForFunction(() => {
            const cards = [...document.querySelectorAll('.ui-tier-list__row[data-pool] [data-tier-item]')];
            return cards.length === 1 && cards[0].getAttribute('title')?.includes('Ксавий');
          }, { timeout: 10_000 });
          await page.waitForSelector(poolHero, { visible: true, timeout: 10_000 });
          const liveHeroState = await page.$eval(poolHero, async card => {
            const image = card.querySelector('img');
            await image?.decode().catch(() => {});
            return {
              title: card.getAttribute('title') || '',
              decoded: Boolean(image?.complete && image.naturalWidth >= 300 && image.naturalHeight >= 400),
            };
          });
          if (!liveHeroState.title.includes('Повелитель кошмаров Ксавий') || !liveHeroState.decoded) {
            failures.push(`/battlegrounds/tier-builder [desktop]: current hero did not render at full fixture quality (${JSON.stringify(liveHeroState)})`);
          }
          // VaryloUI tier list keyboard move: Space picks the card up, ArrowUp climbs from the pool to S, Space drops it.
          await page.focus(poolHero);
          await page.keyboard.press('Space');
          for (let step = 0; step < 5; step += 1) await page.keyboard.press('ArrowUp');
          await page.keyboard.press('Space');
          await page.waitForSelector(sTierHero, { visible: true, timeout: 10_000 });
          await page.waitForFunction(async selector => {
            const image = document.querySelector(`${selector} img`);
            await image?.decode().catch(() => {});
            return Boolean(image?.complete && image.naturalWidth >= 300 && image.naturalHeight >= 400);
          }, { timeout: 10_000 }, sTierHero);
          await page.waitForFunction(selector => (
            !document.querySelector(selector)
            && document.querySelector('#tier-builder-counter')?.textContent?.startsWith('1 ')
          ), { timeout: 10_000 }, poolHero);
          await page.screenshot({ path: `${OUT}/battlegrounds-tier-builder-live-hero-desktop.png`, fullPage: false });
          await page.click('#tier-builder-unassigned');
          await page.click('#tier-builder-reset');
          await page.waitForFunction(selector => (
            document.querySelector('#tier-builder-counter')?.textContent?.startsWith('0 ')
            && document.querySelector('#tier-builder-search')?.value === ''
            && [...document.querySelectorAll(selector)].find(button => button.getAttribute('aria-pressed') === 'true')
              ?.textContent?.trim() === 'Все карты'
          ), { timeout: 10_000 }, sources);
        }
        if (route.path === '/heroes' && device === 'desktop') {
          if (!await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
            throw new Error('Desktop hero hover QA requires a fine pointer');
          }
          const hoverHeroSelector = '.battleground-hero-card[data-has-related="true"]';
          await page.click('button[aria-label="Показать карточками"]');
          await page.waitForSelector(hoverHeroSelector, { visible: true, timeout: 10_000 });
          const cardOverflow = await page.$eval('.battleground-hero-card', card => getComputedStyle(card).overflow);
          if (cardOverflow !== 'visible') failures.push(`/heroes [desktop]: hero hover cards are clipped (${cardOverflow})`);
          await page.hover(hoverHeroSelector);
          await page.waitForFunction((selector) => {
            const related = document.querySelector(selector)?.querySelector('.battleground-hero-related-card');
            return related && Number.parseFloat(getComputedStyle(related).opacity) > 0.9;
          }, { timeout: 10_000 }, hoverHeroSelector);
          const hoverContainment = await page.evaluate((selector) => {
            const clippedBy = (element) => {
              const rect = element.getBoundingClientRect();
              const ancestors = [];
              for (let ancestor = element.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
                const style = getComputedStyle(ancestor);
                const clipsX = style.overflowX === 'hidden' || style.overflowX === 'clip';
                const clipsY = style.overflowY === 'hidden' || style.overflowY === 'clip';
                const ancestorRect = ancestor.getBoundingClientRect();
                if ((clipsX && (rect.left < ancestorRect.left - 1 || rect.right > ancestorRect.right + 1))
                  || (clipsY && (rect.top < ancestorRect.top - 1 || rect.bottom > ancestorRect.bottom + 1))) {
                  ancestors.push(ancestor.className || ancestor.tagName);
                }
              }
              return ancestors;
            };
            const hoveredCard = document.querySelector(selector);
            const main = hoveredCard?.querySelector('.battleground-hero-main');
            const related = hoveredCard?.querySelector('.battleground-hero-related-card');
            return {
              main: main ? clippedBy(main) : ['missing-main-card'],
              related: related ? clippedBy(related) : ['missing-related-card'],
            };
          }, hoverHeroSelector);
          if (hoverContainment.main.length || hoverContainment.related.length) {
            failures.push(`/heroes [desktop]: hover cards are clipped (${JSON.stringify(hoverContainment)})`);
          }
          await page.screenshot({ path: `${OUT}/heroes-hover-desktop.png`, fullPage: false });
          await page.mouse.move(1, 1);
        }
        if (route.path === '/tierlist' && device === 'desktop') {
          await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
          await page.hover('.hs-tier-card');
          await page.waitForFunction(() => {
            const transform = getComputedStyle(document.querySelector('.hs-tier-card .hs-tier-card-inner')).transform;
            if (transform === 'none') return false;
            const matrix = new DOMMatrixReadOnly(transform);
            return matrix.m22 > 1.001 || matrix.m42 < -0.1;
          });
          const rarityHoverState = await page.$eval('.hs-tier-card', card => ({
            cardFilter: getComputedStyle(card.querySelector('.hs-tier-card-inner')).filter,
            cardTransform: getComputedStyle(card.querySelector('.hs-tier-card-inner')).transform,
            transitionProperty: getComputedStyle(card.querySelector('.hs-tier-card-inner')).transitionProperty,
            transitionDuration: getComputedStyle(card.querySelector('.hs-tier-card-inner')).transitionDuration,
            transitionTiming: getComputedStyle(card.querySelector('.hs-tier-card-inner')).transitionTimingFunction,
          }));
          if (rarityHoverState.cardFilter !== 'none'
            || rarityHoverState.cardTransform === 'none'
            || rarityHoverState.transitionProperty !== 'transform'
            || rarityHoverState.transitionDuration !== '0.28s'
            || !rarityHoverState.transitionTiming.includes('cubic-bezier')) {
            failures.push(`/tierlist [desktop]: smooth hover motion regressed (${JSON.stringify(rarityHoverState)})`);
          }
          await page.mouse.move(1, 1);
          await page.waitForSelector('.card-stats-tooltip--parchment', { hidden: true, timeout: 5_000 });
          await page.focus('.hs-tier-card');
          await page.keyboard.press('Enter');
          await page.waitForSelector('.card-modal-lightbox', { visible: true });
          await page.keyboard.press('Escape');
          await page.waitForSelector('.card-modal-lightbox', { hidden: true });
        }
        if (route.path === '/tierlist' && device === 'mobile') {
          await page.type('.arena-tier-search input', 'Медив');
          await page.waitForSelector('[aria-label="Очистить поиск"]');
          const searchTargets = await page.evaluate(() => {
            const bounds = selector => document.querySelector(selector)?.getBoundingClientRect();
            const input = bounds('.arena-tier-search input');
            const clear = bounds('[aria-label="Очистить поиск"]');
            return { input: input ? [input.width, input.height] : null, clear: clear ? [clear.width, clear.height] : null };
          });
          if (!searchTargets.input || searchTargets.input[1] < 44
            || !searchTargets.clear || searchTargets.clear[0] < 44 || searchTargets.clear[1] < 44) {
            failures.push(`/tierlist [mobile]: search targets are smaller than 44px (${JSON.stringify(searchTargets)})`);
          }
          await page.click('[aria-label="Очистить поиск"]');
          await page.waitForFunction(() => document.querySelector('.arena-tier-search input')?.value === '');
          await page.click('.arena-tier-view button:last-child');
          await page.waitForSelector('.hsrdv-table-card');
          const tableCardHeight = await page.$eval('.hsrdv-table-card', element => element.getBoundingClientRect().height);
          if (tableCardHeight < 44) failures.push(`/tierlist [mobile]: table card target is ${tableCardHeight}px high`);
          await page.click('.arena-tier-view button:first-child');
          await page.waitForSelector('.hs-tier-card');
        }
        if (route.path === '/legendaries' && device === 'desktop') {
          await page.focus('.legendary-card-button');
          await page.keyboard.press('Enter');
          await page.waitForSelector('.card-modal-lightbox', { visible: true });
          await page.keyboard.press('Escape');
          await page.waitForSelector('.card-modal-lightbox', { hidden: true });
        }
        if (route.path === '/tierlist') {
          const firstTier = await page.$('.tierlist-group');
          await firstTier?.screenshot({ path: `${OUT}/tierlist-cards-${device}.png` });
        }
        if (route.path === '/faq') {
          await page.click('.global-faq-button');
          await page.waitForSelector('.global-help-menu', { visible: true, timeout: 10_000 });
          const faqPageState = await page.evaluate(() => ({
            sections: document.querySelectorAll('.faq-page__section').length,
            questions: document.querySelectorAll('.faq-page__questions details').length,
            search: Boolean(document.querySelector('#faq-search[type=search]')),
            topics: document.querySelectorAll('#faq-topic option').length,
            authLinks: document.querySelectorAll('a[href="/?login"]').length,
            activeHeaderLink: document.querySelector('.global-help-menu a[href="/faq/"]')?.getAttribute('aria-current') || '',
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          }));
          if (faqPageState.sections !== 8 || faqPageState.questions !== 52 || !faqPageState.search || faqPageState.topics !== 9
            || faqPageState.authLinks < 1 || faqPageState.activeHeaderLink !== 'page' || faqPageState.overflow) {
            failures.push(`/faq [${device}]: standalone help content regressed (${JSON.stringify(faqPageState)})`);
          }
          await page.keyboard.press('Escape');
        }
        if (route.path === '/articles') {
          const searchInput = await page.waitForSelector('.global-search input', { visible: true, timeout: 10_000 });
          await searchInput.type('контроль');
          await page.waitForSelector('.global-search-result', { visible: true, timeout: 10_000 });
          const utilityState = await page.evaluate(() => {
            const header = document.querySelector('.global-utility-header');
            const searchPanel = document.querySelector('.global-search-panel');
            const search = document.querySelector('.global-search');
            const main = document.querySelector('.arena-main');
            const headerRect = header?.getBoundingClientRect();
            return {
              height: headerRect?.height || 0,
              searchVisible: Boolean(searchPanel && getComputedStyle(searchPanel).display !== 'none'),
              resultText: searchPanel?.textContent || '',
              woodenSearchFrame: getComputedStyle(search).borderImageSource.includes('main-page-rail-border'),
              contentGap: Number.parseFloat(getComputedStyle(main).paddingTop || '0'),
              helpElement: document.querySelector('.global-faq-button')?.tagName || '',
              helpLabel: document.querySelector('.global-faq-button')?.textContent?.trim() || '',
              sidebarFaqLinks: document.querySelectorAll('.arena-sidebar a[href="/faq"], .arena-sidebar a[href="/faq/"]').length,
              overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            };
          });
          if (utilityState.height > 50 || utilityState.height < 40 || !utilityState.searchVisible
            || !utilityState.resultText.includes('Контрольный мета-отчет')
            || !utilityState.resultText.includes('Контрольная карта') || !utilityState.woodenSearchFrame
            || utilityState.contentGap < 10 || utilityState.helpElement !== 'BUTTON'
            || !utilityState.helpLabel.includes('Помощь') || utilityState.sidebarFaqLinks !== 0 || utilityState.overflow) {
            failures.push(`/articles [${device}]: global utility header regressed (${JSON.stringify(utilityState)})`);
          }
          await page.click('.global-faq-button');
          await page.waitForSelector('.global-help-menu a[href="/faq/"]', { visible: true, timeout: 10_000 });
          await page.keyboard.press('Escape');
        }
        const tourViolationCount = route.tour
          ? await auditPageTour(page, { label: `${route.path} [${device}]`, mobile: device === 'mobile', ...route.tour })
          : 0;
        if (route.path === '/library' && device === 'desktop') {
          await auditDelayedPageTourResume(page, '/library [desktop]');
        }
        const violationCount = await auditAccessibility(page, `${route.path} [${device}]`);
        const paywallVisible = await page.$eval('.arena-paywall', element => getComputedStyle(element).display !== 'none').catch(() => false);
        if (paywallVisible) failures.push(`${route.path} [${device}]: subscriber still sees paywall`);
        const layout = await inspectLayout(page, { mobile: device === 'mobile' });
        assertLayout(`${route.path} [${device}]`, layout);
        const screenshotName = route.path.replace(/^\//, '').replace(/[^a-z0-9-]+/gi, '-');
        await page.screenshot({ path: `${OUT}/${screenshotName}-${device}.png`, fullPage: false });
        if (runtimeErrors.length) failures.push(`${route.path} [${device}]: ${runtimeErrors.join(' | ')}`);
        console.log(`✓ ${route.path} [${device}] subscriber layout + axe (${violationCount + tourViolationCount} violations)`);
      } catch (error) {
        const diagnostic = await page.evaluate(() => document.body?.innerText.slice(0, 240).replace(/\s+/g, ' ') || 'empty body').catch(() => 'unavailable body');
        failures.push(`${route.path} [${device}]: ${error.message}; page: ${diagnostic}`);
      } finally {
        await page.close();
      }
    }
  }

  // The shell breakpoints are a product contract, not screenshots sampled from
  // one desktop and one phone. Verify portrait, landscape and breakpoint edges;
  // include a post-scroll pass so nested overflow cannot silently disable sticky.
  for (const [label, viewport] of shellViewportMatrix) {
    const page = await createQaPage();
    const runtimeErrors = collectRuntimeErrors(page);
    await page.setViewport(viewport);
    await mockApplicationApi(page, { authenticated: true });
    try {
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await waitForAuthenticatedShell(page);
      await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight >= 500, { timeout: 20_000 });
      const initial = await inspectStickyShell(page);
      assertStickyShellState(label, initial, { afterScroll: false });
      await page.evaluate(() => window.scrollTo({ top: 500, behavior: 'auto' }));
      await page.waitForFunction(() => Math.abs(window.scrollY - 500) <= 1, { timeout: 5_000 });
      const scrolled = await inspectStickyShell(page);
      assertStickyShellState(label, scrolled, { afterScroll: true });
      if (runtimeErrors.length) failures.push(`shell viewport [${label}]: ${runtimeErrors.join(' | ')}`);
      console.log(`✓ shell viewport [${label}] initial + scrollY=500`);
    } catch (error) {
      const diagnostic = await page.evaluate(() => ({
        scrollY: window.scrollY,
        scrollHeight: document.documentElement.scrollHeight,
        viewport: { width: innerWidth, height: innerHeight },
        text: document.body?.innerText.slice(0, 180).replace(/\s+/g, ' ') || 'empty body',
      })).catch(() => ({ unavailable: true }));
      failures.push(`shell viewport [${label}]: ${error.message}; diagnostic=${JSON.stringify(diagnostic)}`);
    } finally {
      await page.close();
    }
  }

  if (authenticatedRouteFilter.length > 0) {
    await browser.close();
    if (failures.length) {
      console.error('\nFocused authenticated-route QA failures:');
      failures.forEach(failure => console.error(`  ✗ ${failure}`));
      process.exit(1);
    }
    console.log(`\nFocused authenticated-route QA passed. Screenshots: ${OUT}`);
    process.exit(0);
  }

  const responsiveScreenshotManifest = [];
  if (responsiveFixtures.length) {
    console.log(`\nResponsive screenshot matrix: ${responsiveScope} (${responsiveFixtures.length} fixtures × ${responsiveProfiles.length} profiles)`);
  }
  for (const fixture of responsiveFixtures) {
    for (const profile of responsiveProfiles) {
      const page = await createQaPage();
      const runtimeErrors = collectRuntimeErrors(page, { sameOriginNetwork: true });
      const scenarioFailureStart = failures.length;
      const label = `responsive ${fixture.id} [${profile.width}x${profile.height}]`;
      const screenshotPath = `${OUT}/responsive-${fixture.id}-${profile.id}.png`;
      // Recorded in the manifest: `nginx-html` fixtures are documents whose HTTP status matters.
      const transport = fixture.transport === 'nginx-html' ? 'status-preserving' : 'page';
      let httpStatus = null;
      await page.setViewport({
        width: profile.width,
        height: profile.height,
        deviceScaleFactor: profile.deviceScaleFactor,
        isMobile: profile.isMobile,
        hasTouch: profile.hasTouch,
      });
      await mockApplicationApi(page, {
        authenticated: fixture.access !== 'anonymous',
        admin: fixture.access === 'admin',
        strictApi: true,
      });
      try {
        const navigationResponse = await page.goto(`${BASE}${fixture.path}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        httpStatus = navigationResponse?.status() ?? null;
        if (fixture.transport === 'nginx-html' && httpStatus !== 404) {
          failures.push(`${label}: expected status-preserving HTTP 404, received ${httpStatus ?? 'no response'}`);
        }
        if (fixture.access === 'subscriber') await waitForAuthenticatedShell(page);
        await page.waitForSelector(fixture.ready.selector, { visible: true, timeout: 20_000 });
        await settleResponsiveSnapshot(page, { waitForFooter: !fixture.path.startsWith('/admin') });
        await assertResponsiveFixtureState(page, fixture, label);
        if (fixture.id === 'home') {
          assertSharedMobileChrome(label, profile.id, await inspectSharedMobileChrome(page));
        }
        let touchTargets = { total: 0, samples: [] };

        if (fixture.checks.includes('overflow')) {
          const layout = await inspectLayout(page, { mobile: true });
          if (layout.scrollWidth > layout.clientWidth + 1) {
            failures.push(`${label}: horizontal overflow ${layout.scrollWidth} > ${layout.clientWidth}; first fault: ${JSON.stringify(layout.firstLayoutFault)}`);
          }
        }
        if (fixture.checks.includes('axe')) await auditAccessibility(page, label);
        if (fixture.checks.includes('targets')) {
          touchTargets = await auditTouchTargets(page);
          if (enforceResponsiveTargets && touchTargets.total) {
            failures.push(`${label}: touch targets below 44px (${JSON.stringify(touchTargets.samples)})`);
          }
        }
        if (fixture.checks.includes('runtime-errors') && runtimeErrors.length) {
          failures.push(`${label}: ${runtimeErrors.join(' | ')}`);
        }

        await page.screenshot({ path: screenshotPath, fullPage: false });
        const screenshotSha256 = createHash('sha256').update(readFileSync(screenshotPath)).digest('hex');
        if (fixture.id === 'not-found' && profile.id === 'compact-min') {
          await page.click('.not-found-page a[href="/"]');
          await page.waitForFunction(() => window.location.pathname === '/');
          await page.waitForSelector('.home-modern', { visible: true });
          await page.evaluate(() => {
            window.__qaSawHomeMutationWhileReturningTo404 = false;
            const observer = new MutationObserver(() => {
              if (window.location.pathname !== '/' && document.querySelector('.home-modern')) {
                window.__qaSawHomeMutationWhileReturningTo404 = true;
              }
            });
            observer.observe(document.getElementById('root'), { childList: true, subtree: true });
            window.__qa404ReturnObserver = observer;
            window.history.back();
          });
          await page.waitForFunction(path => window.location.pathname === path, {}, fixture.path);
          await page.waitForSelector('.not-found-page', { visible: true });
          const returned404State = await page.evaluate(() => {
            window.__qa404ReturnObserver?.disconnect();
            return {
              sawHomeMutation: Boolean(window.__qaSawHomeMutationWhileReturningTo404),
              staleMarker: document.getElementById('root')?.hasAttribute('data-route-status') ?? false,
            };
          });
          if (returned404State.sawHomeMutation || returned404State.staleMarker) {
            failures.push(`${label}: 404 → Home → Back recovery regressed (${JSON.stringify(returned404State)})`);
          }
        }
        const scenarioFailures = failures.slice(scenarioFailureStart);
        responsiveScreenshotManifest.push({
          fixture: fixture.id,
          routeId: fixture.routeId,
          profile: profile.id,
          viewport: { width: profile.width, height: profile.height },
          access: fixture.access,
          state: fixture.state,
          transport,
          httpStatus,
          screenshot: screenshotPath.split('/').at(-1),
          screenshotSha256,
          captureStatus: 'captured',
          qaStatus: scenarioFailures.length ? 'failed' : 'passed',
          failures: scenarioFailures,
          findings: { touchTargetsBelow44px: touchTargets.total, touchTargetSamples: touchTargets.samples },
        });
        console.log(`${scenarioFailures.length ? '✗' : '✓'} ${label}${touchTargets.total ? ` · ${touchTargets.total} touch findings` : ''}`);
      } catch (error) {
        const failure = `${label}: ${error.message}`;
        failures.push(failure);
        responsiveScreenshotManifest.push({
          fixture: fixture.id,
          routeId: fixture.routeId,
          profile: profile.id,
          viewport: { width: profile.width, height: profile.height },
          access: fixture.access,
          state: fixture.state,
          transport,
          httpStatus,
          screenshot: null,
          captureStatus: 'failed',
          qaStatus: 'failed',
          failures: failures.slice(scenarioFailureStart),
        });
      } finally {
        await page.close();
      }
    }
  }
  if (responsiveScope !== 'off') {
    const responsiveManifestPath = `${OUT}/responsive-manifest.json`;
    const responsiveManifestTemporaryPath = `${responsiveManifestPath}.tmp-${process.pid}`;
    const responsiveSummary = responsiveScreenshotManifest.reduce((summary, entry) => {
      if (entry.captureStatus === 'captured') summary.captured += 1;
      if (entry.qaStatus === 'passed') summary.passed += 1;
      if (entry.qaStatus === 'failed') summary.failed += 1;
      summary.touchTargetsBelow44px += entry.findings?.touchTargetsBelow44px || 0;
      return summary;
    }, { captured: 0, passed: 0, failed: 0, deferred: 0, touchTargetsBelow44px: 0 });
    const touchTargetsByProfile = Object.fromEntries(responsiveProfiles.map(profile => [
      profile.id,
      responsiveScreenshotManifest
        .filter(entry => entry.profile === profile.id)
        .reduce((total, entry) => total + (entry.findings?.touchTargetsBelow44px || 0), 0),
    ]));
    if (responsiveTouchTargetRatchet) {
      if (responsiveSummary.touchTargetsBelow44px > responsiveTouchTargetRatchet.total) {
        failures.push(`responsive ${responsiveScope}: touch targets grew to ${responsiveSummary.touchTargetsBelow44px}; maximum ${responsiveTouchTargetRatchet.total}`);
      }
      for (const profile of responsiveProfiles) {
        const observed = touchTargetsByProfile[profile.id];
        const maximum = responsiveTouchTargetRatchet.profiles[profile.id];
        if (observed > maximum) failures.push(`responsive ${responsiveScope} [${profile.id}]: touch targets grew to ${observed}; maximum ${maximum}`);
      }
    }
    writeFileSync(responsiveManifestTemporaryPath, `${JSON.stringify({
      schemaVersion: 2,
      scope: responsiveScope,
      touchTargetPolicy: enforceResponsiveTargets ? 'enforce' : responsiveTouchTargetRatchet ? 'ratchet' : 'report',
      profiles: responsiveProfiles.map(profile => profile.id),
      summary: responsiveSummary,
      touchTargetRatchet: responsiveTouchTargetRatchet ? {
        limits: responsiveTouchTargetRatchet,
        observed: { total: responsiveSummary.touchTargetsBelow44px, profiles: touchTargetsByProfile },
        passed: responsiveSummary.touchTargetsBelow44px <= responsiveTouchTargetRatchet.total
          && responsiveProfiles.every(profile => touchTargetsByProfile[profile.id] <= responsiveTouchTargetRatchet.profiles[profile.id]),
      } : null,
      screenshots: responsiveScreenshotManifest,
    }, null, 2)}\n`);
    renameSync(responsiveManifestTemporaryPath, responsiveManifestPath);
  }
}

if (qaPart === 'routes') {
  await browser.close();
  if (failures.length) {
    console.error('\nE2E QA FAILURES (routes part):');
    failures.forEach(failure => console.error(`  ✗ ${failure}`));
    process.exit(1);
  }
  console.log(`\nRoute and responsive E2E checks passed. Screenshots: ${OUT}`);
  process.exit(0);
}

// Full-admin dashboard: deterministic KPI rendering, empty state, quick
// navigation, responsive layout and accessibility after component extraction.
for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['mobile', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
]) {
  const page = await createQaPage();
  const runtimeErrors = collectRuntimeErrors(page);
  const adminState = {
    galleryEmpty: false,
    boostyFailure: false,
    telegramFailure: false,
    contestReadFailure: false,
    articles: structuredClone(adminFixtures['/api/articles'].articles),
    contests: structuredClone(adminFixtures['/api/admin/contests'].contests),
    users: structuredClone(adminFixtures['/api/admin/users'].users),
    translations: structuredClone(adminFixtures['/api/admin/archetype-translations'].items),
    mechanics: structuredClone(adminFixtures['/api/admin/mechanic-translations'].items),
    mailingCampaigns: structuredClone(adminFixtures['/api/admin/mailings/overview'].campaigns),
  };
  await page.setViewport(viewport);
  await mockApplicationApi(page, {
    authenticated: true,
    admin: true,
    adminState,
    strictApi: true,
  });
  try {
    await page.goto(`${BASE}/admin?section=dashboard`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.admin-overview-kpis', { timeout: 20_000 });
    const state = await page.evaluate(() => {
      const root = document.documentElement;
      const text = element => element?.textContent?.replace(/\s+/g, ' ').trim() || '';
      return {
        alerts: [...document.querySelectorAll('.admin-overview-alerts > li')].map(element => ({
          severity: element.className, title: text(element.querySelector('strong')), action: text(element.querySelector('button')),
        })),
        kpis: [...document.querySelectorAll('.admin-overview-kpis > li')].map(element => ({
          label: text(element.querySelector('span')), value: text(element.querySelector('strong')),
        })),
        historyCharts: document.querySelectorAll('.admin-overview-charts .analytics-chart').length,
        activity: [...document.querySelectorAll('.admin-overview-feed > li')].map(element => text(element.querySelector('div'))),
        quickActions: [...document.querySelectorAll('.admin-overview-actions button')].map(element => text(element)),
        commandBarHeight: document.querySelector('.admin-console .ui-app-shell__header')?.getBoundingClientRect().height ?? 0,
        sectionSearch: Boolean(document.querySelector('.admin-console-search[aria-keyshortcuts]')),
        hasRedundantAccessStatus: Boolean(document.querySelector('.admin-system-pulse')),
        overviewColumns: getComputedStyle(document.querySelector('.admin-overview-grid')).gridTemplateColumns.split(/\s+/).length,
        scrollWidth: root.scrollWidth,
        clientWidth: root.clientWidth,
      };
    });
    const expectedAlerts = [
      { severity: 'is-critical', title: 'Срочно: Бот не видит VIP-группу Telegram -5077378176', action: 'Открыть Telegram' },
      { severity: 'is-warning', title: 'Внимание: 1 ручной доступ истекает в ближайшие 7 дней', action: 'Показать' },
    ];
    if (JSON.stringify(state.alerts) !== JSON.stringify(expectedAlerts)) {
      failures.push(`admin overview [${device}]: alerts mismatch ${JSON.stringify(state.alerts)}`);
    }
    const expectedKpis = [
      { label: 'С доступом сейчас', value: '1' },
      { label: 'Новые за 30 дней', value: '2' },
      { label: 'Потеряли доступ', value: '0' },
      { label: 'Истекает за 7 дней', value: '1' },
    ];
    if (JSON.stringify(state.kpis) !== JSON.stringify(expectedKpis)) {
      failures.push(`admin overview [${device}]: KPI mismatch ${JSON.stringify(state.kpis)}`);
    }
    if (state.historyCharts !== 2) failures.push(`admin overview [${device}]: expected 2 history charts, got ${state.historyCharts}`);
    if (state.activity.length !== 2 || !state.activity[0].includes('Новый пользователь')) {
      failures.push(`admin overview [${device}]: activity feed mismatch ${JSON.stringify(state.activity)}`);
    }
    if (state.quickActions.length !== 6) failures.push(`admin overview [${device}]: expected 6 quick actions, got ${state.quickActions.length}`);
    if (state.commandBarHeight !== 56 || !state.sectionSearch || state.hasRedundantAccessStatus) {
      failures.push(`admin overview [${device}]: console top bar regressed (${JSON.stringify(state)})`);
    }
    if (state.overviewColumns !== (device === 'desktop' ? 2 : 1)) failures.push(`admin overview [${device}]: expected ${device === 'desktop' ? 'two' : 'single'}-column layout, got ${state.overviewColumns}`);
    if (state.scrollWidth > state.clientWidth + 1) failures.push(`admin overview [${device}]: horizontal overflow ${state.scrollWidth} > ${state.clientWidth}`);
    const violationCount = await auditAccessibility(page, `admin overview [${device}]`, '.admin-workspace-content');
    // An alert action opens the people list already filtered to the right segment.
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.admin-overview-alerts button')].find(element => element.textContent?.trim() === 'Показать');
      if (!(button instanceof HTMLButtonElement)) throw new Error('Expiring-access alert action is missing');
      button.click();
    });
    await page.waitForFunction(() => document.querySelector('#admin-section-title')?.textContent?.trim() === 'Пользователи');
    await page.waitForFunction(() => document.querySelector('.admin-crm-segment[aria-pressed="true"]')?.textContent?.includes('Истекает'));
    await page.goto(`${BASE}/admin?section=dashboard`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.admin-overview-actions button', { timeout: 20_000 });
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.admin-overview-actions button')]
        .find(element => element.querySelector('strong')?.textContent?.trim() === 'Статьи');
      if (!(button instanceof HTMLButtonElement)) throw new Error('Articles quick navigation is missing');
      button.click();
    });
    await page.waitForFunction(() => document.querySelector('#admin-section-title')?.textContent?.trim() === 'Статьи');
    if (!new URL(page.url()).searchParams.has('section') || !page.url().includes('section=articles')) {
      failures.push(`admin overview [${device}]: quick navigation did not update URL`);
    }
    const listState = root => {
      const text = element => element?.textContent?.replace(/\s+/g, ' ').trim() || '';
      const scope = document.querySelector(root);
      return {
        rows: scope?.querySelectorAll('.admin-people-row').length ?? 0,
        headers: [...(scope?.querySelectorAll('.admin-people-table thead th') ?? [])].map(text),
        chips: [...(scope?.querySelectorAll('.admin-crm-segment-row:first-child .admin-crm-segment span') ?? [])].map(text),
        pills: [...(scope?.querySelectorAll('.admin-people-row') ?? [])].map(row => [...row.querySelectorAll('.admin-crm-pill')].map(text)),
        status: text(scope?.querySelector('.admin-people-status strong')),
        summary: text(scope?.querySelector('.admin-people-summary')),
        searchHeight: scope?.querySelector('.admin-people-search')?.getBoundingClientRect().height ?? 0,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    };
    const clickChip = (root, label) => page.evaluate((scopeSelector, chipLabel) => {
      const chip = [...document.querySelectorAll(`${scopeSelector} .admin-crm-segment`)].find(element => element.textContent?.trim().startsWith(chipLabel));
      if (!(chip instanceof HTMLButtonElement)) throw new Error(`Missing filter chip: ${chipLabel}`);
      chip.click();
    }, root, label);
    const waitForSheet = title => page.waitForFunction(
      expected => document.querySelector('.admin-crm-sheet[role="dialog"] h2')?.textContent?.trim() === expected, {}, title,
    );
    const toastIncludes = text => page.waitForFunction(expected => document.querySelector('.admin-toast')?.textContent?.includes(expected), {}, text);
    await page.waitForFunction(() => document.querySelectorAll('.admin-articles .admin-content-row').length === 2);
    const articlesState = await page.evaluate(listState, '.admin-articles');
    if (articlesState.chips.join(',') !== '2,1,1' || !articlesState.summary.includes('Всего 2') || !articlesState.summary.includes('последняя публикация 11.07.2026')) {
      failures.push(`admin articles [${device}]: deterministic filters or summary did not render (${JSON.stringify(articlesState)})`);
    }
    if (JSON.stringify(articlesState.headers) !== JSON.stringify(['Статья', 'Раздел', 'Доступ', 'Дата', 'Читали', 'Действия'])) {
      failures.push(`admin articles [${device}]: table columns changed (${JSON.stringify(articlesState.headers)})`);
    }
    if (articlesState.searchHeight < 44) failures.push(`admin articles [${device}]: search field is below the 44px target (${articlesState.searchHeight})`);
    // Reads: the summary totals, the per-article cell and the «most read first» order.
    await page.waitForFunction(() => document.querySelector('.admin-articles .admin-people-summary')?.textContent?.includes('открытий за 30 дней: 3 (2 человека)'));
    const articleReadCells = () => [...document.querySelectorAll('.admin-articles .admin-content-row')].map(row => ({
      title: row.querySelector('.admin-crm-open')?.textContent?.trim() || '',
      read: row.querySelector('td[data-label="Читали"]')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    }));
    const readsByDate = await page.evaluate(articleReadCells);
    if (readsByDate[0]?.title !== 'Первая статья' || readsByDate[0].read !== 'не открывали'
      || !readsByDate[1]?.read.startsWith('3 открытия · 2 человека') || !readsByDate[1].read.includes('всего 5 открытий')) {
      failures.push(`admin articles [${device}]: read statistics did not render (${JSON.stringify(readsByDate)})`);
    }
    await clickChip('.admin-articles', 'Сначала читаемые');
    await page.waitForFunction(() => document.querySelector('.admin-articles .admin-content-row .admin-crm-open')?.textContent?.trim() === 'Вторая статья');
    await clickChip('.admin-articles', 'Сначала новые');
    await page.waitForFunction(() => document.querySelector('.admin-articles .admin-content-row .admin-crm-open')?.textContent?.trim() === 'Первая статья');
    // The title opens the editor in a side sheet with the stored values.
    await page.click('.admin-articles .admin-content-row .admin-crm-open');
    await waitForSheet('Редактирование статьи');
    const editedArticleTitle = await page.$eval('.admin-content-form input[required]', element => element.value);
    if (editedArticleTitle !== 'Первая статья') failures.push(`admin articles [${device}]: edit did not populate the form`);
    await replaceControlledInputValue(page, '.admin-content-form input[required]', 'Первая статья — обновлена');
    const articleImageUrlInput = '.admin-content-form input[aria-label="Картинка статьи: URL"]';
    await replaceControlledInputValue(page, articleImageUrlInput, 'https://images.example.test/cover.png');
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.admin-content-form .admin-image-uploader-actions button')]
        .find(element => element.textContent?.trim() === 'Загрузить по ссылке');
      if (!(button instanceof HTMLButtonElement)) throw new Error('Remote image import action is missing');
      button.click();
    });
    await page.waitForFunction(selector => (
      document.querySelector(selector)?.value === '/uploads/admin/qa-article-cover.webp'
    ), {}, articleImageUrlInput);
    const articleAccessOptions = await page.$$eval('.admin-content-form select option', options => options.map(option => ({
      value: option.value,
      text: option.textContent?.trim() || '',
    })));
    if (!articleAccessOptions.some(option => option.value === 'standard' && option.text.includes('Алмаз'))
      || !articleAccessOptions.some(option => option.value === 'wild' && option.text.includes('Алмаз'))) {
      failures.push(`admin articles [${device}]: Standard/Wild Diamond access options are missing`);
    }
    const articlePreview = await page.$eval('.admin-content-preview', element => element.textContent?.replace(/\s+/g, ' ').trim() || '');
    if (!articlePreview.includes('Первая статья — обновлена') || !articlePreview.includes('11.07.2026')) {
      failures.push(`admin articles [${device}]: reader preview does not follow the draft (${articlePreview})`);
    }
    const articleEditorViolationCount = await auditAccessibility(page, `admin article editor [${device}]`, '.admin-crm-sheet');
    await page.click('.admin-content-form button[type="submit"]');
    await toastIncludes('Статья обновлена.');
    await page.waitForFunction(() => !document.querySelector('.admin-crm-sheet'));
    await page.waitForFunction(() => [...document.querySelectorAll('.admin-articles .admin-content-row .admin-crm-open')]
      .some(element => element.textContent?.trim() === 'Первая статья — обновлена'));

    // A new article: an empty title is refused in the sheet, a filled one is saved and listed first.
    // On a phone the success toast lies over the toolbar, so it is dismissed the way a person would.
    await page.click('.admin-toast button');
    await page.waitForFunction(() => !document.querySelector('.admin-toast'));
    await page.click('.admin-articles .admin-content-create');
    await waitForSheet('Новая статья');
    await page.click('.admin-content-form button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('.admin-content-form [role="alert"]')?.textContent?.includes('Укажите название статьи'));
    await page.type('.admin-content-form input[required]', 'Новая QA статья');
    await page.select('.admin-content-form select', 'standard');
    await page.click('.admin-content-form button[type="submit"]');
    await toastIncludes('Статья добавлена.');
    await page.waitForFunction(() => document.querySelectorAll('.admin-articles .admin-content-row').length === 3);
    const createdArticleRow = await page.$eval('.admin-articles .admin-content-row:first-child', element => element.textContent?.replace(/\s+/g, ' ').trim() || '');
    if (!createdArticleRow.includes('Новая QA статья') || !createdArticleRow.includes('Стандарт')) failures.push(`admin articles [${device}]: saved Standard mode is not labelled`);
    await page.evaluate(() => { window.confirm = () => true; });
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.admin-articles .admin-content-row')]
        .find(element => element.querySelector('.admin-crm-open')?.textContent?.trim() === 'Новая QA статья');
      const button = row?.querySelector('.admin-content-actions .is-danger');
      if (!(button instanceof HTMLButtonElement)) throw new Error('Created article delete action is missing');
      button.click();
    });
    await toastIncludes('Статья удалена.');
    await page.waitForFunction(() => document.querySelectorAll('.admin-articles .admin-content-row').length === 2);

    await clickChip('.admin-articles', 'Арена');
    await page.waitForFunction(() => document.querySelectorAll('.admin-articles .admin-content-row').length === 1);
    await page.type('.admin-articles .admin-people-search input', 'несуществующий материал');
    await page.waitForFunction(() => document.querySelectorAll('.admin-articles .admin-content-row').length === 0);
    const articleEmptyState = await page.$eval('.admin-articles .admin-people-empty', element => element.textContent?.trim() || '');
    if (!articleEmptyState.includes('не найдены')) failures.push(`admin articles [${device}]: filtered empty state is missing`);
    const articleLayout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    if (articleLayout.scrollWidth > articleLayout.clientWidth + 1) {
      failures.push(`admin articles [${device}]: horizontal overflow ${articleLayout.scrollWidth} > ${articleLayout.clientWidth}`);
    }
    const articlesViolationCount = articleEditorViolationCount + await auditAccessibility(page, `admin articles [${device}]`, '.admin-workspace-content');

    await page.goto(`${BASE}/admin?section=translations`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-translation-table tbody tr').length === 2);
    await page.waitForFunction(() => document.querySelectorAll('.admin-untranslated-list li').length === 10);
    await page.screenshot({ path: `${OUT}/admin-translations-${device}.png`, fullPage: false });
    const translationEditorLayout = await page.evaluate(() => {
      const editor = document.querySelector('.admin-translation-editor');
      const coverage = document.querySelector('.admin-translation-coverage');
      const editorRect = editor?.getBoundingClientRect();
      const coverageRect = coverage?.getBoundingClientRect();
      return {
        editorBeforeCoverage: (editorRect?.top ?? 0) < (coverageRect?.top ?? 0),
        editorPosition: editor ? getComputedStyle(editor).position : '',
        fields: getComputedStyle(document.querySelector('.admin-translation-editor-fields')).gridTemplateColumns.split(/\s+/).length,
      };
    });
    if (!translationEditorLayout.editorBeforeCoverage
      || translationEditorLayout.editorPosition !== (device === 'desktop' ? 'sticky' : 'static')
      || translationEditorLayout.fields !== (device === 'desktop' ? 2 : 1)) {
      failures.push(`admin translations [${device}]: stable editor layout regressed (${JSON.stringify(translationEditorLayout)})`);
    }
    const missingName = await page.$eval('.admin-untranslated-list strong', element => element.textContent?.trim() || '');
    if (missingName !== 'Void Soul DH') failures.push(`admin translations [${device}]: current missing archetype was not detected`);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async value => { window.__qaTranslationDeckCode = value; } },
      });
      document.querySelector('.admin-copy-deck-code')?.scrollIntoView({ block: 'center' });
    });
    await new Promise(resolve => setTimeout(resolve, 50));
    const translationScrollBeforeCopy = await page.evaluate(() => window.scrollY);
    await page.click('.admin-copy-deck-code');
    await page.waitForFunction(() => document.querySelector('.admin-copy-deck-code')?.textContent?.includes('Скопировано'));
    const copiedTranslationDeck = await page.evaluate(() => ({
      value: window.__qaTranslationDeckCode || '',
      scrollY: window.scrollY,
    }));
    if (!copiedTranslationDeck.value.startsWith('AAECAea5')
      || Math.abs(copiedTranslationDeck.scrollY - translationScrollBeforeCopy) > 2) {
      failures.push(`admin translations [${device}]: exact deck code copy failed or shifted the page (${JSON.stringify(copiedTranslationDeck)})`);
    }
    await page.screenshot({ path: `${OUT}/admin-translations-deck-code-${device}.png`, fullPage: false });
    await page.click('.admin-untranslated-list .contest-primary-button');
    const translationInputs = await page.$$('.admin-translation-form input');
    if (translationInputs.length !== 2) throw new Error('Translation editor fields are missing');
    const queuedEnglishName = await page.$eval('#admin-translation-name-en', element => element.value);
    if (queuedEnglishName !== 'Void Soul DH') failures.push(`admin translations [${device}]: missing archetype did not prefill the editor`);
    await translationInputs[1].type('Душа Бездны Охотник на демонов');
    const translationPositionBeforeSave = await page.evaluate(() => ({
      scrollY: window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      editorTop: document.querySelector('.admin-translation-editor')?.getBoundingClientRect().top ?? 0,
    }));
    await page.evaluate(() => {
      window.__qaTranslationStableNodes = {
        workspace: document.querySelector('.admin-translation-workspace'),
        coverageList: document.querySelector('.admin-untranslated-list'),
      };
    });
    const translationSaveStartedAt = Date.now();
    adminState.delayNextTranslationMutation = true;
    await page.click('.admin-translation-form button[type="submit"]');
    const translationSearchDuringSave = await page.$('.admin-translation-toolbar input');
    if (!translationSearchDuringSave) throw new Error('Translation search field is missing');
    await translationSearchDuringSave.type('Rainbow');
    await page.waitForFunction(() => document.querySelector('.admin-translation-coverage button')?.textContent?.includes('Проверяем'));
    const translationPendingState = await page.evaluate(() => ({
      sameWorkspace: window.__qaTranslationStableNodes?.workspace === document.querySelector('.admin-translation-workspace'),
      sameCoverageList: window.__qaTranslationStableNodes?.coverageList === document.querySelector('.admin-untranslated-list'),
      coverageBusy: document.querySelector('.admin-translation-coverage')?.getAttribute('aria-busy'),
      coverageRows: document.querySelectorAll('.admin-untranslated-list li').length,
      tableRows: document.querySelectorAll('.admin-translation-table tbody tr').length,
      routeFallback: Boolean(document.querySelector('.route-fallback')),
      scrollHeight: document.documentElement.scrollHeight,
    }));
    if (!translationPendingState.sameWorkspace
      || !translationPendingState.sameCoverageList
      || translationPendingState.coverageBusy !== 'true'
      || translationPendingState.coverageRows !== 10
      || translationPendingState.tableRows !== 1
      || translationPendingState.routeFallback) {
      failures.push(`admin translations [${device}]: background refresh replaced or collapsed visible content (${JSON.stringify(translationPendingState)})`);
    }
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Перевод добавлен'));
    const translationFeedbackMs = Date.now() - translationSaveStartedAt;
    if (translationFeedbackMs >= 700) failures.push(`admin translations [${device}]: save feedback waited ${translationFeedbackMs}ms for background refresh`);
    else console.log(`✓ admin translations [${device}] stable background refresh + ${translationFeedbackMs}ms save feedback`);
    await page.waitForFunction(() => document.querySelectorAll('.admin-translation-table tbody tr').length === 1
      && document.querySelector('.admin-translation-table tbody tr')?.textContent?.includes('Rainbow Mage'));
    await page.waitForFunction(() => document.querySelectorAll('.admin-untranslated-list li').length === 9);
    const translationPositionAfterSave = await page.evaluate(() => ({
      scrollY: window.scrollY,
      editorTop: document.querySelector('.admin-translation-editor')?.getBoundingClientRect().top ?? 0,
      activeField: document.activeElement?.id || '',
      englishValue: document.querySelector('#admin-translation-name-en')?.value || '',
      russianValue: document.querySelector('#admin-translation-name-ru')?.value || '',
    }));
    if (translationPositionAfterSave.activeField !== 'admin-translation-search'
      || translationPositionAfterSave.englishValue || translationPositionAfterSave.russianValue) {
      failures.push(`admin translations [${device}]: save overrode active search or left stale editor values (${JSON.stringify(translationPositionAfterSave)})`);
    }
    await page.screenshot({ path: `${OUT}/admin-translations-after-add-${device}.png`, fullPage: false });
    await page.click('.admin-toast button[aria-label="Закрыть уведомление"]');
    await page.click('.admin-translation-search-control button[aria-label="Очистить поиск"]');
    await page.waitForFunction(() => document.querySelectorAll('.admin-translation-table tbody tr').length === 3);
    await page.click('.admin-translation-table tbody tr:first-child button');
    await page.waitForFunction(() => document.querySelector('.admin-translation-form h2')?.textContent?.includes('Редактирование'));
    const editInputs = await page.$$('.admin-translation-form input');
    await replaceControlledInputValue(page, editInputs[1], 'Контрольный Воин');
    const translationPositionBeforeEdit = await page.evaluate(() => ({
      scrollY: window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      editorTop: document.querySelector('.admin-translation-editor')?.getBoundingClientRect().top ?? 0,
    }));
    await page.evaluate(() => {
      window.__qaTranslationStableNodes = {
        workspace: document.querySelector('.admin-translation-workspace'),
        coverageList: document.querySelector('.admin-untranslated-list'),
      };
    });
    const translationEditStartedAt = Date.now();
    await page.click('.admin-translation-form button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('.admin-translation-coverage button')?.textContent?.includes('Проверяем'));
    const translationEditPendingState = await page.evaluate(() => ({
      sameWorkspace: window.__qaTranslationStableNodes?.workspace === document.querySelector('.admin-translation-workspace'),
      sameCoverageList: window.__qaTranslationStableNodes?.coverageList === document.querySelector('.admin-untranslated-list'),
      coverageBusy: document.querySelector('.admin-translation-coverage')?.getAttribute('aria-busy'),
      coverageRows: document.querySelectorAll('.admin-untranslated-list li').length,
      tableRows: document.querySelectorAll('.admin-translation-table tbody tr').length,
      routeFallback: Boolean(document.querySelector('.route-fallback')),
      scrollHeight: document.documentElement.scrollHeight,
    }));
    if (!translationEditPendingState.sameWorkspace
      || !translationEditPendingState.sameCoverageList
      || translationEditPendingState.coverageBusy !== 'true'
      || translationEditPendingState.coverageRows !== 9
      || translationEditPendingState.tableRows !== 3
      || translationEditPendingState.routeFallback
      || translationEditPendingState.scrollHeight < translationPositionBeforeEdit.scrollHeight - 2) {
      failures.push(`admin translations [${device}]: edit refresh replaced or collapsed visible content (${JSON.stringify(translationEditPendingState)})`);
    }
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Перевод обновлён'));
    const translationEditFeedbackMs = Date.now() - translationEditStartedAt;
    if (translationEditFeedbackMs >= 700) failures.push(`admin translations [${device}]: edit feedback waited ${translationEditFeedbackMs}ms for background refresh`);
    await page.waitForFunction(() => document.querySelector('.admin-translation-coverage button')?.textContent?.includes('Проверить ещё раз'));
    const translationPositionAfterEdit = await page.evaluate(() => ({
      scrollY: window.scrollY,
      editorTop: document.querySelector('.admin-translation-editor')?.getBoundingClientRect().top ?? 0,
      activeField: document.activeElement?.id || '',
    }));
    if (Math.abs(translationPositionAfterEdit.scrollY - translationPositionBeforeEdit.scrollY) > 2
      || Math.abs(translationPositionAfterEdit.editorTop - translationPositionBeforeEdit.editorTop) > 2
      || translationPositionAfterEdit.activeField !== 'admin-translation-name-en') {
      failures.push(`admin translations [${device}]: edit shifted the workspace or lost focus (${JSON.stringify({ before: translationPositionBeforeEdit, after: translationPositionAfterEdit })})`);
    }
    const translationSearch = await page.$('.admin-translation-toolbar input');
    if (!translationSearch) throw new Error('Translation search field is missing');
    await translationSearch.type('несуществующий архетип');
    await page.waitForFunction(() => document.querySelectorAll('.admin-translation-table tbody tr').length === 0);
    const translationEmpty = await page.$eval('.admin-translation-empty', element => element.textContent?.trim() || '');
    if (!translationEmpty.includes('не найдены')) failures.push(`admin translations [${device}]: filtered empty state is missing`);
    await page.click('.admin-translation-search-control button[aria-label="Очистить поиск"]');
    await page.waitForFunction(() => document.querySelectorAll('.admin-translation-table tbody tr').length === 3);
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.admin-translation-source-filter button')]
        .find(element => element.textContent?.trim() === 'BlizzCore');
      if (!(button instanceof HTMLButtonElement)) throw new Error('BlizzCore source filter is missing');
      button.click();
    });
    await page.waitForFunction(() => document.querySelectorAll('.admin-translation-table tbody tr').length === 0);
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.admin-translation-source-filter button')]
        .find(element => element.textContent?.trim() === 'Все');
      if (!(button instanceof HTMLButtonElement)) throw new Error('All translations source filter is missing');
      button.click();
    });
    await page.waitForFunction(() => document.querySelectorAll('.admin-translation-table tbody tr').length === 3);
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.admin-operations-actions button')]
        .find(element => element.textContent?.includes('Синхронизировать с API'));
      if (!(button instanceof HTMLButtonElement)) throw new Error('Translations API sync action is missing');
      button.click();
    });
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Справочник синхронизирован с API'));
    const translationLayout = await page.evaluate(() => ({
      rows: document.querySelectorAll('.admin-translation-table tbody tr').length,
      columns: getComputedStyle(document.querySelector('.admin-translation-layout')).gridTemplateColumns.split(/\s+/).length,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    if (translationLayout.rows !== 3) failures.push(`admin translations [${device}]: create/edit/sync fixture did not persist`);
    if (translationLayout.columns !== 1) failures.push(`admin translations [${device}]: responsive layout has ${translationLayout.columns} columns`);
    if (translationLayout.scrollWidth > translationLayout.clientWidth + 1) {
      failures.push(`admin translations [${device}]: horizontal overflow ${translationLayout.scrollWidth} > ${translationLayout.clientWidth}`);
    }
    const translationsViolationCount = await auditAccessibility(page, `admin translations [${device}]`, '.admin-workspace-content');

    await page.goto(`${BASE}/admin?section=mechanics`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-mechanic-table tbody tr').length === 2);
    const mechanicInitialState = await page.evaluate(() => ({
      navLabel: document.querySelector('#admin-section-title')?.textContent?.trim() || '',
      rows: document.querySelectorAll('.admin-mechanic-table tbody tr').length,
      examples: document.querySelectorAll('.admin-mechanic-example img').length,
      inputs: document.querySelectorAll('.admin-mechanic-table input').length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    if (mechanicInitialState.navLabel !== 'Механики и теги' || mechanicInitialState.rows !== 2 || mechanicInitialState.examples !== 2
      || mechanicInitialState.inputs !== 2 || mechanicInitialState.overflow) {
      failures.push(`admin mechanic translations [${device}]: list, examples or containment regressed (${JSON.stringify(mechanicInitialState)})`);
    }
    const missingMechanicInput = await page.$('#mechanic-NEW_MECHANIC');
    if (!missingMechanicInput) throw new Error('Missing mechanic translation input was not rendered');
    await missingMechanicInput.type('Новая механика');
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.admin-mechanic-table tbody tr')]
        .find(element => element.textContent?.includes('New Mechanic'));
      const button = row?.querySelector('button');
      if (!(button instanceof HTMLButtonElement)) throw new Error('Mechanic save action is missing');
      button.click();
    });
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('New Mechanic'));
    await page.waitForFunction(() => [...document.querySelectorAll('.admin-mechanic-table tbody tr')]
      .some(element => element.textContent?.includes('New Mechanic') && element.textContent?.includes('Ручной')));
    const mechanicTranslationsViolationCount = await auditAccessibility(page, `admin mechanic translations [${device}]`, '.admin-workspace-content');
    await page.screenshot({ path: `${OUT}/admin-mechanic-translations-${device}.png`, fullPage: false });

    await page.goto(`${BASE}/admin?section=standard-data`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-standard-operations__routes a').length === 4);
    await page.waitForSelector('.admin-parser-schedule', { timeout: 20_000 });
    await page.click('.admin-parser-run-link');
    await page.waitForSelector('.admin-parser-run-drawer[open]');
    const standardOperationsState = await page.evaluate(() => {
      const scheduleCard = document.querySelector('#parser-schedules-title')?.closest('.admin-parser-card');
      return {
        title: document.querySelector('#admin-section-title')?.textContent?.trim() || '',
        parserMode: document.querySelector('.admin-parser-mode-badge')?.textContent?.replace(/\s+/g, ' ').trim() || '',
        parserSections: document.querySelectorAll('.admin-parser-section').length,
        parserSchedules: scheduleCard?.querySelectorAll('.admin-parser-schedule').length ?? 0,
        parserScheduleCopy: scheduleCard?.querySelector('.contest-muted')?.textContent?.replace(/\s+/g, ' ').trim() || '',
        parserScheduleVersion: scheduleCard?.querySelector('.admin-parser-schedule-updated')?.textContent?.replace(/\s+/g, ' ').trim() || '',
        parserScheduleState: scheduleCard?.querySelector('.admin-parser-schedule__state')?.textContent?.trim() || '',
        parserScheduleRules: scheduleCard?.querySelector('.admin-parser-schedule__rules summary')?.textContent?.trim() || '',
        parserScheduleTimer: scheduleCard?.querySelector('.admin-parser-schedule dl code')?.textContent?.trim() || '',
        parserRunResults: document.querySelectorAll('.admin-parser-run-results li').length,
        parserDeduplicated: document.querySelectorAll('.admin-parser-run__deduplicated').length,
        stats: document.querySelectorAll('.admin-standard-operations .admin-stat-grid > div').length,
        sources: document.querySelectorAll('.admin-standard-operations__sources > div').length,
        actions: document.querySelectorAll('.admin-standard-operations__actions button').length,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    });
    if (standardOperationsState.title !== 'Данные и парсеры' || standardOperationsState.parserMode !== 'Стабильная мета'
      || standardOperationsState.parserSections !== 2 || standardOperationsState.parserSchedules !== 1
      || !standardOperationsState.parserScheduleCopy.includes('Фактическое состояние systemd проверено')
      || !standardOperationsState.parserScheduleVersion.includes('версия 2026-07-21.2')
      || standardOperationsState.parserScheduleState !== 'Активен'
      || standardOperationsState.parserScheduleRules !== 'Правила systemd: 2'
      || standardOperationsState.parserScheduleTimer !== 'hs-data-api-docker-refresh-post-patch-tierlists.timer'
      || standardOperationsState.parserRunResults !== 1 || standardOperationsState.parserDeduplicated !== 1
      || standardOperationsState.stats !== 4
      || standardOperationsState.sources !== 4 || standardOperationsState.actions !== 4 || standardOperationsState.overflow) {
      failures.push(`admin Standard operations [${device}]: status workspace regressed (${JSON.stringify(standardOperationsState)})`);
    }
    await page.click('button[aria-label="Закрыть детали запуска"]');
    await page.waitForSelector('.admin-parser-run-drawer', { hidden: true });
    await page.evaluate(() => {
      const button = document.querySelector('.admin-standard-operations__actions button:nth-child(3)');
      if (!(button instanceof HTMLButtonElement)) throw new Error('DeckView preview cache reset action is missing');
      button.click();
    });
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Кеш очищен'));
    const standardOpsViolationCount = await auditAccessibility(page, `admin Standard operations [${device}]`, '.admin-workspace-content');
    await page.click('.admin-parser-schedule__rules summary');
    const scheduleRuleCount = await page.$$eval('.admin-parser-schedule__rules li', elements => elements.length);
    if (scheduleRuleCount !== 2) failures.push(`admin Standard operations [${device}]: schedule rules did not expand (${scheduleRuleCount})`);

    await page.goto(`${BASE}/admin?section=gallery`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-gallery-page .admin-content-row').length === 1);
    const galleryState = await page.evaluate(listState, '.admin-gallery-page');
    const galleryDownloadHref = await page.$eval('.admin-gallery-page .admin-content-actions a', element => element.getAttribute('href') || '');
    if (JSON.stringify(galleryState.headers) !== JSON.stringify(['Арт', 'Раздел', 'Файл', 'Добавлен', 'Действия'])
      || !galleryState.summary.includes('Всего 1') || galleryDownloadHref !== '/favicon-192.png') {
      failures.push(`admin gallery [${device}]: list fixture did not render correctly (${JSON.stringify({ ...galleryState, galleryDownloadHref })})`);
    }
    await page.click('.admin-gallery-page .admin-content-create');
    await waitForSheet('Новый арт');
    await page.click('.admin-content-form button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('.admin-content-form [role="alert"]')?.textContent?.includes('Укажите название арта'));
    await page.type('.admin-content-form input[required]', 'Новый контрольный арт');
    const galleryFileInput = await page.$('.admin-content-form input[type="file"]');
    if (!galleryFileInput) throw new Error('Gallery file input is missing');
    await galleryFileInput.uploadFile(`${process.cwd()}/public/favicon-192.png`);
    await page.waitForFunction(() => document.querySelector('.admin-content-file')?.textContent?.includes('favicon-192.png'));
    const galleryUploadViolationCount = await auditAccessibility(page, `admin gallery upload [${device}]`, '.admin-crm-sheet');
    await page.click('.admin-content-form button[type="submit"]');
    await toastIncludes('Арт добавлен в галерею.');
    await page.waitForFunction(() => !document.querySelector('.admin-crm-sheet'));
    const galleryLayout = await page.evaluate(() => ({
      rows: document.querySelectorAll('.admin-gallery-page .admin-content-row').length,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    if (galleryLayout.rows !== 1) failures.push(`admin gallery [${device}]: list did not reload after the upload (${galleryLayout.rows})`);
    if (galleryLayout.scrollWidth > galleryLayout.clientWidth + 1) {
      failures.push(`admin gallery [${device}]: horizontal overflow ${galleryLayout.scrollWidth} > ${galleryLayout.clientWidth}`);
    }
    adminState.galleryEmpty = true;
    await page.click('.admin-toast button');
    await page.waitForFunction(() => !document.querySelector('.admin-toast'));
    await page.click('.admin-gallery-page .admin-people-reload');
    await page.waitForFunction(() => document.querySelectorAll('.admin-gallery-page .admin-content-row').length === 0);
    const galleryEmptyState = await page.$eval('.admin-gallery-page .admin-people-empty', element => element.textContent?.trim() || '');
    if (!galleryEmptyState.includes('пока нет артов')) failures.push(`admin gallery [${device}]: empty state is missing`);
    const galleryViolationCount = galleryUploadViolationCount + await auditAccessibility(page, `admin gallery [${device}]`, '.admin-workspace-content');

    await page.goto(`${BASE}/admin?section=boosty`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-boosty-row').length === 2
      && !document.querySelector('.admin-boosty .admin-people-reload')?.disabled);
    const boostyState = await page.evaluate(listState, '.admin-boosty');
    if (boostyState.rows !== 2 || boostyState.chips.join(',') !== '2,1,1,1,1' || !boostyState.status.includes('работает') || !boostyState.summary.includes('Всего 2')) {
      failures.push(`admin Boosty [${device}]: deterministic status, filters or subscriber table did not render (${JSON.stringify(boostyState)})`);
    }
    if (JSON.stringify(boostyState.headers) !== JSON.stringify(['Подписчик', 'Уровень', 'Подписка', 'Доступ на сайте', 'В Telegram-канале', 'Подписан'])
      || JSON.stringify(boostyState.pills) !== JSON.stringify([['Активна', 'Открывает сайт', 'В канале'], ['Не активна', 'Не открывает сайт', 'Нет связки с сайтом']])) {
      failures.push(`admin Boosty [${device}]: table columns or statuses changed (${JSON.stringify(boostyState)})`);
    }
    if (boostyState.searchHeight < 44) failures.push(`admin Boosty [${device}]: search field is below the 44px target (${boostyState.searchHeight})`);
    if (boostyState.scrollWidth > boostyState.clientWidth + 1) {
      failures.push(`admin Boosty [${device}]: horizontal overflow ${boostyState.scrollWidth} > ${boostyState.clientWidth}`);
    }
    await clickChip('.admin-boosty', 'Не активны');
    await page.waitForFunction(() => document.querySelectorAll('.admin-boosty-row').length === 1);
    await page.type('.admin-boosty .admin-people-search input', 'нет такого подписчика');
    await page.waitForFunction(() => document.querySelectorAll('.admin-boosty-row').length === 0);
    const boostyEmptyState = await page.$eval('.admin-boosty .admin-people-empty', element => element.textContent?.trim() || '');
    if (!boostyEmptyState.includes('не найдены')) failures.push(`admin Boosty [${device}]: filtered empty state is missing`);
    const boostyViolationCount = await auditAccessibility(page, `admin Boosty [${device}]`, '.admin-workspace-content');
    adminState.boostyFailure = true;
    await page.click('.admin-boosty .admin-people-reload');
    await page.waitForFunction(() => {
      const text = document.querySelector('.admin-workspace-content')?.textContent || '';
      return text.includes('Boosty API: ошибка') && text.includes('Не удалось загрузить подписчиков Boosty');
    });
    const boostyFailureState = await page.$eval('.admin-workspace-content', element => ({
      text: element.textContent?.replace(/\s+/g, ' ').trim() || '',
      rows: element.querySelectorAll('.admin-boosty-row').length,
      alerts: element.querySelectorAll('[role="alert"]').length,
    }));
    if (boostyFailureState.rows !== 0
      || boostyFailureState.alerts < 1
      || /private|127\.0\.0\.1|token/i.test(boostyFailureState.text)) {
      failures.push(`admin Boosty [${device}]: upstream failure fallback is unsafe or incomplete (${JSON.stringify(boostyFailureState)})`);
    }
    adminState.boostyFailure = false;

    await page.goto(`${BASE}/admin?section=telegram`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-telegram-row').length === 2);
    const telegramState = await page.evaluate(listState, '.admin-telegram');
    if (telegramState.rows !== 2 || telegramState.chips.join(',') !== '2,1,0,1,1,0' || !telegramState.status.includes('настроен') || !telegramState.summary.includes('Всего 2')) {
      failures.push(`admin Telegram [${device}]: deterministic status, filters or account table did not render (${JSON.stringify(telegramState)})`);
    }
    if (JSON.stringify(telegramState.headers) !== JSON.stringify(['Человек', 'Telegram', 'Доступ к сайту', 'VIP-группы'])
      || JSON.stringify(telegramState.pills) !== JSON.stringify([['Доступ подтверждён', 'Есть доступ к сайту'], ['Telegram не привязан', 'Нет доступа к сайту']])) {
      failures.push(`admin Telegram [${device}]: table columns or statuses changed (${JSON.stringify(telegramState)})`);
    }
    if (telegramState.scrollWidth > telegramState.clientWidth + 1) {
      failures.push(`admin Telegram [${device}]: horizontal overflow ${telegramState.scrollWidth} > ${telegramState.clientWidth}`);
    }
    // A Telegram account is a site user: the name opens the same client card as the people list.
    await page.click('.admin-telegram-row .admin-crm-open');
    await page.waitForFunction(() => document.querySelector('.admin-crm-sheet[role="dialog"] h2')?.textContent?.trim() === 'Участник VIP');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.admin-crm-sheet'));
    await clickChip('.admin-telegram', 'Не привязан');
    await page.waitForFunction(() => document.querySelectorAll('.admin-telegram-row').length === 1);
    await page.type('.admin-telegram .admin-people-search input', 'нет такого аккаунта');
    await page.waitForFunction(() => document.querySelectorAll('.admin-telegram-row').length === 0);
    const telegramEmptyState = await page.$eval('.admin-telegram .admin-people-empty', element => element.textContent?.trim() || '');
    if (!telegramEmptyState.includes('не найдены')) failures.push(`admin Telegram [${device}]: filtered empty state is missing`);
    const telegramViolationCount = await auditAccessibility(page, `admin Telegram [${device}]`, '.admin-workspace-content');
    adminState.telegramFailure = true;
    const telegramReloadPoint = await page.$eval('.admin-telegram .admin-people-reload', async element => {
      element.scrollIntoView({ block: 'center', inline: 'center' });
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      const rect = element.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    const telegramReloadHit = await page.evaluate(point => {
      const button = document.querySelector('.admin-telegram .admin-people-reload');
      const target = document.elementFromPoint(point.x, point.y);
      return Boolean(button && target && (button === target || button.contains(target)));
    }, telegramReloadPoint);
    if (!telegramReloadHit) failures.push(`admin Telegram [${device}]: reload button is obscured after filtering`);
    if (device === 'mobile') await page.touchscreen.tap(telegramReloadPoint.x, telegramReloadPoint.y);
    else await page.mouse.click(telegramReloadPoint.x, telegramReloadPoint.y);
    await page.waitForFunction(() => {
      const text = document.querySelector('.admin-workspace-content')?.textContent || '';
      return text.includes('Не удалось получить данные Telegram') && text.includes('Не удалось загрузить Telegram-аккаунты');
    });
    const telegramFailureState = await page.$eval('.admin-workspace-content', element => ({
      text: element.textContent?.replace(/\s+/g, ' ').trim() || '',
      rows: element.querySelectorAll('.admin-telegram-row').length,
      alerts: element.querySelectorAll('[role="alert"]').length,
    }));
    if (telegramFailureState.rows !== 0
      || telegramFailureState.alerts < 1
      || /private|sqlite|token/i.test(telegramFailureState.text)) {
      failures.push(`admin Telegram [${device}]: storage failure fallback is unsafe or incomplete (${JSON.stringify(telegramFailureState)})`);
    }
    adminState.telegramFailure = false;

    await page.goto(`${BASE}/admin?section=mailing`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-mailing-template-grid button').length === 1);
    await page.waitForFunction(() => document.querySelector('.admin-mailing-preview-stage iframe'));
    await page.screenshot({ path: `${OUT}/admin-mailing-${device}.png`, fullPage: false });
    const mailingInitial = await page.evaluate(() => ({
      stats: [...document.querySelectorAll('.admin-operations-metric-value')].map(element => element.textContent?.trim() || ''),
      campaigns: document.querySelectorAll('.admin-mailing-history > div').length,
      contacts: document.querySelectorAll('.admin-mailing-contacts > div').length,
      previewCount: document.querySelector('.admin-mailing-preview-meta strong')?.textContent?.trim() || '',
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    if (mailingInitial.stats.join(',') !== '3,2,1,1' || mailingInitial.campaigns !== 1 || mailingInitial.contacts !== 1 || mailingInitial.previewCount !== '3') {
      failures.push(`admin mailing [${device}]: KPI, preview, history or contacts fixture did not render`);
    }
    if (mailingInitial.scrollWidth > mailingInitial.clientWidth + 1) {
      failures.push(`admin mailing [${device}]: horizontal overflow ${mailingInitial.scrollWidth} > ${mailingInitial.clientWidth}`);
    }
    await page.click('.admin-mailing-template-grid button');
    await page.waitForFunction(() => document.querySelector('.admin-mailing-field input')?.value === 'Новая статья Manacost');
    await page.click('.admin-mailing-preview-toolbar fieldset button:last-child');
    const mobilePreviewSelected = await page.$eval('.admin-mailing-preview-stage', element => element.classList.contains('is-mobile'));
    if (!mobilePreviewSelected) failures.push(`admin mailing [${device}]: mobile preview mode did not activate`);
    await page.evaluate(() => { window.confirm = () => true; });
    await page.click('.admin-mailing-actions button:nth-child(2)');
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Тестовое письмо принято'));
    await page.click('.admin-mailing-actions button:nth-child(3)');
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Рассылка поставлена в очередь'));
    await page.waitForFunction(() => document.querySelectorAll('.admin-mailing-history > div').length === 2);
    const mailingViolationCount = await auditAccessibility(page, `admin mailing [${device}]`, '.admin-workspace-content');

    await page.goto(`${BASE}/admin?section=contests`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.contest-entry-row').length === 2);
    await page.screenshot({ path: `${OUT}/admin-contests-${device}.png`, fullPage: false });
    const contestsState = await page.evaluate(() => ({
      summaryButtons: document.querySelectorAll('.admin-contest-summary-grid button').length,
      selectedTitle: document.querySelector('.admin-selected-contest h3')?.textContent?.trim() || '',
      entries: document.querySelectorAll('.contest-entry-row').length,
      disabledEntries: document.querySelectorAll('.contest-entry-row input:disabled').length,
      dangerButton: (() => {
        const element = document.querySelector('.admin-contest-detail .admin-danger-button');
        if (!(element instanceof HTMLButtonElement)) return null;
        const style = getComputedStyle(element);
        return {
          borderColor: style.borderColor,
          color: style.color,
          backgroundColor: style.backgroundColor,
        };
      })(),
      viewSwitch: (() => {
        const element = document.querySelector('.admin-view-switch');
        if (!(element instanceof HTMLElement)) return null;
        const style = getComputedStyle(element);
        return {
          display: style.display,
          width: element.getBoundingClientRect().width,
          buttons: element.querySelectorAll('button').length,
        };
      })(),
      operationsHeaderWidth: document.querySelector('.admin-operations-header')?.getBoundingClientRect().width || 0,
      workspaceWidth: document.querySelector('.admin-workspace-content')?.getBoundingClientRect().width || 0,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    if (contestsState.summaryButtons !== 6 || contestsState.selectedTitle !== 'Контрольный конкурс' || contestsState.entries !== 2 || contestsState.disabledEntries !== 1) {
      failures.push(`admin contests [${device}]: summary, selection or entries fixture did not render`);
    }
    if (contestsState.scrollWidth > contestsState.clientWidth + 1) {
      failures.push(`admin contests [${device}]: horizontal overflow ${contestsState.scrollWidth} > ${contestsState.clientWidth}`);
    }
    if (contestsState.operationsHeaderWidth < contestsState.workspaceWidth * 0.92) {
      failures.push(`admin contests [${device}]: operations header does not span the workspace (${contestsState.operationsHeaderWidth} < ${contestsState.workspaceWidth})`);
    }
    if (!contestsState.dangerButton
      || contestsState.dangerButton.borderColor !== 'rgb(226, 168, 168)'
      || contestsState.dangerButton.color !== 'rgb(179, 45, 46)'
      || contestsState.dangerButton.backgroundColor !== 'rgb(255, 247, 247)') {
      failures.push(`admin contests [${device}]: danger action lost its owned visual state (${JSON.stringify(contestsState.dangerButton)})`);
    }
    if (!contestsState.viewSwitch
      || contestsState.viewSwitch.display !== 'flex'
      || contestsState.viewSwitch.buttons !== 2
      || contestsState.viewSwitch.width > 360) {
      failures.push(`admin contests [${device}]: view switch lost its compact owned layout (${JSON.stringify(contestsState.viewSwitch)})`);
    }
    await page.click('.contest-entry-row:not(.is-disabled) input[type="checkbox"]');
    await page.waitForFunction(() => document.querySelector('.admin-winner-publish button')?.disabled === false);
    await page.evaluate(() => { window.confirm = () => true; });
    await page.click('.admin-winner-publish button');
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Победители опубликованы.'));
    await page.waitForFunction(() => document.querySelector('.admin-selected-contest .admin-status-badge')?.textContent?.includes('Завершен'));

    await page.click('.admin-form-actions .contest-secondary-button');
    await page.waitForFunction(() => document.querySelector('.admin-contest-form h2')?.textContent?.includes('Редактирование'));
    const contestEditorState = await page.evaluate(() => ({
      title: document.querySelector('.admin-contest-form input:not([type="datetime-local"]):not([type="file"])')?.value || '',
      previewTitle: document.querySelector('.admin-contest-preview-card h3')?.textContent?.trim() || '',
    }));
    if (contestEditorState.title !== 'Контрольный конкурс' || contestEditorState.previewTitle !== 'Контрольный конкурс') {
      failures.push(`admin contests [${device}]: edit action did not populate form and preview`);
    }
    await replaceControlledInputValue(page, '.admin-contest-section:first-of-type input', 'Контрольный конкурс — обновлён');
    await page.click('.admin-contest-submit-row button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Конкурс сохранен.'));
    await page.goto(`${BASE}/admin?section=contests`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.admin-contest-manage-card', { timeout: 20_000 });
    await page.waitForFunction(() => [...document.querySelectorAll('.admin-contest-list button strong')]
      .some(element => element.textContent?.trim() === 'Контрольный конкурс — обновлён'));

    await page.click('.admin-operations-actions .admin-view-switch button:last-child');
    await page.waitForFunction(() => document.querySelector('.admin-contest-form h2')?.textContent?.trim() === 'Новый конкурс');
    const contestMainInputs = await page.$$('.admin-contest-section:first-of-type input');
    if (contestMainInputs.length < 2) throw new Error('Contest title and prize inputs are missing');
    await contestMainInputs[0].type('Новый QA конкурс');
    await contestMainInputs[1].type('QA приз');
    await page.click('.admin-contest-submit-row button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Конкурс сохранен.'));
    await page.goto(`${BASE}/admin?section=contests`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.admin-contest-manage-card', { timeout: 20_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-contest-list > div').length === 2);
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('.admin-contest-list button')]
        .find(element => element.querySelector('strong')?.textContent?.trim() === 'Новый QA конкурс');
      if (!(button instanceof HTMLButtonElement)) throw new Error('Created contest is missing from manager');
      button.click();
    });
    await page.waitForFunction(() => document.querySelector('.admin-selected-contest h3')?.textContent?.trim() === 'Новый QA конкурс');
    await page.evaluate(() => { window.confirm = () => true; });
    await page.click('.admin-contest-detail .admin-danger-button');
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Конкурс удален.'));
    await page.waitForFunction(() => document.querySelectorAll('.admin-contest-list > div').length === 1);

    await page.click('.admin-contest-summary-grid button:nth-child(6)');
    await page.waitForFunction(() => document.querySelectorAll('.admin-contest-list button').length === 0);
    const contestEmptyState = await page.$eval('.admin-contest-list [role="status"]', element => element.textContent?.trim() || '');
    if (!contestEmptyState.includes('нет')) failures.push(`admin contests [${device}]: filtered empty state is missing`);
    const contestsViolationCount = await auditAccessibility(page, `admin contests [${device}]`, '.admin-workspace-content');
    adminState.contestReadFailure = true;
    await page.goto(`${BASE}/admin?section=contests`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelector('.admin-toast')?.textContent?.includes('Не удалось загрузить конкурсы'));
    const contestReadFailureState = await page.$eval('.admin-workspace-content', element => ({
      text: element.textContent?.replace(/\s+/g, ' ').trim() || '',
      contests: element.querySelectorAll('.admin-contest-list > div').length,
    }));
    if (contestReadFailureState.contests !== 0 || /private|sqlite|token/i.test(contestReadFailureState.text)) {
      failures.push(`admin contests [${device}]: storage failure fallback is unsafe or incomplete (${JSON.stringify(contestReadFailureState)})`);
    }
    adminState.contestReadFailure = false;

    await page.goto(`${BASE}/admin?section=users`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-people-row').length === 2);
    await page.screenshot({ path: `${OUT}/admin-users-${device}.png`, fullPage: false });
    const usersState = await page.evaluate(() => {
      const text = element => element?.textContent?.replace(/\s+/g, ' ').trim() || '';
      const rows = [...document.querySelectorAll('.admin-people-row')];
      const contacts = rows[0]?.querySelector('.admin-people-contacts');
      const pill = rows[0]?.querySelector('.admin-crm-pill');
      const menuWrap = rows[0]?.querySelector('.contest-user-action-menu-wrap');
      return {
        rows: rows.length,
        summary: text(document.querySelector('.admin-people-summary')),
        headers: [...document.querySelectorAll('.admin-people-table thead th')].map(text),
        access: rows.map(row => text(row.querySelector('.admin-crm-pill'))),
        pillBackground: pill ? getComputedStyle(pill).backgroundColor : '',
        searchHeight: document.querySelector('.admin-people-search')?.getBoundingClientRect().height ?? 0,
        segmentPressed: text(document.querySelector('.admin-crm-segment[aria-pressed="true"]')),
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        contactsText: text(contacts),
        contactsRight: contacts?.getBoundingClientRect().right ?? 0,
        tableRight: document.querySelector('.admin-people-table')?.getBoundingClientRect().right ?? 0,
        menuWrapPosition: menuWrap ? getComputedStyle(menuWrap).position : '',
      };
    });
    if (usersState.rows !== 2 || !usersState.summary.includes('Всего 2') || !usersState.segmentPressed.startsWith('Все')) {
      failures.push(`admin users [${device}]: deterministic people list did not render (${JSON.stringify(usersState)})`);
    }
    if (JSON.stringify(usersState.headers.slice(0, 5)) !== JSON.stringify(['Человек', 'Доступ', 'Контакты', 'Активность', 'Теги'])) {
      failures.push(`admin users [${device}]: table columns changed (${JSON.stringify(usersState.headers)})`);
    }
    if (JSON.stringify(usersState.access) !== JSON.stringify(['Подписка', 'Заблокирован']) || ['', 'rgba(0, 0, 0, 0)'].includes(usersState.pillBackground)) {
      failures.push(`admin users [${device}]: access status is missing or unstyled (${JSON.stringify(usersState)})`);
    }
    if (usersState.searchHeight < 44) failures.push(`admin users [${device}]: search field is below the 44px target (${usersState.searchHeight})`);
    if (usersState.scrollWidth > usersState.clientWidth + 1) {
      failures.push(`admin users [${device}]: horizontal overflow ${usersState.scrollWidth} > ${usersState.clientWidth}`);
    }
    if (!usersState.contactsText.includes('hearthpulse.community.manager.with.a.long.address@example.test') || usersState.contactsRight > usersState.tableRight + 1) {
      failures.push(`admin users [${device}]: long contact details are hidden or overflow the table (${JSON.stringify(usersState)})`);
    }
    if (usersState.menuWrapPosition !== 'relative') failures.push(`admin users [${device}]: action menu lost its anchor (${usersState.menuWrapPosition})`);

    // The person's name opens the client card as a modal sheet and returns focus when it closes.
    await page.click('.admin-people-row .admin-crm-open');
    await page.waitForFunction(() => document.querySelector('.admin-crm-sheet[role="dialog"] h2')?.textContent?.trim() === 'Первый пользователь');
    await page.waitForSelector('.admin-crm-timeline li', { timeout: 20_000 });
    const cardState = await page.evaluate(() => ({
      focused: document.activeElement?.getAttribute('aria-label') || '',
      sections: [...document.querySelectorAll('.admin-crm-sheet .admin-crm-section h3')].map(element => element.textContent?.trim() || ''),
      referral: [...document.querySelectorAll('.admin-crm-sheet dd')].some(element => element.textContent?.includes('QA campaign')),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    if (cardState.focused !== 'Закрыть карточку' || cardState.overflow || !cardState.referral
      || JSON.stringify(cardState.sections) !== JSON.stringify(['Доступ', 'Теги', 'Заметки', 'Аккаунты и контакты', 'История'])) {
      failures.push(`admin users [${device}]: client card did not open correctly (${JSON.stringify(cardState)})`);
    }
    const cardViolationCount = await auditAccessibility(page, `admin client card [${device}]`, '.admin-crm-sheet');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.admin-crm-sheet'));
    const cardFocusRestored = await page.evaluate(() => document.activeElement?.classList.contains('admin-crm-open') === true);
    if (!cardFocusRestored) failures.push(`admin users [${device}]: closing the client card did not restore focus to the name`);
    console.log(`✓ admin client card [${device}] open + axe (${cardViolationCount} violations) + focus restore`);

    await page.click('.contest-user-menu-trigger');
    await page.waitForSelector('.contest-user-menu[role="menu"]', { visible: true });
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitem');
    const menuVisualState = await page.evaluate(() => {
      const firstLabel = document.querySelector('.contest-user-menu button > span');
      const firstHint = firstLabel?.querySelector('small');
      const divider = document.querySelector('.contest-user-menu-divider');
      const labelStyle = firstLabel ? getComputedStyle(firstLabel) : null;
      const hintStyle = firstHint ? getComputedStyle(firstHint) : null;
      const dividerStyle = divider ? getComputedStyle(divider) : null;
      return {
        labelDisplay: labelStyle?.display || '',
        labelColor: labelStyle?.color || '',
        hintDisplay: hintStyle?.display || '',
        hintColor: hintStyle?.color || '',
        dividerDisplay: dividerStyle?.display || '',
        dividerHeight: divider?.getBoundingClientRect().height || 0,
        dividerBackground: dividerStyle?.backgroundColor || '',
        dividerPadding: dividerStyle?.padding || '',
      };
    });
    if (menuVisualState.labelDisplay !== 'block'
      || menuVisualState.labelColor !== 'rgb(36, 56, 74)'
      || menuVisualState.hintDisplay !== 'block'
      || menuVisualState.hintColor !== 'rgb(82, 96, 109)'
      || menuVisualState.dividerDisplay !== 'block'
      || menuVisualState.dividerHeight !== 1
      || menuVisualState.dividerBackground !== 'rgb(227, 233, 239)'
      || menuVisualState.dividerPadding !== '0px') {
      failures.push(`admin users [${device}]: menu visual ownership changed (${JSON.stringify(menuVisualState)})`);
    }
    const obscuredTriggerState = await page.$$eval('.contest-user-menu-trigger[aria-expanded="false"]', triggers => (
      triggers.map(trigger => getComputedStyle(trigger).visibility)
    ));
    if (obscuredTriggerState.some(visibility => visibility !== 'hidden')) {
      failures.push(`admin users [${device}]: background menu triggers remain exposed below the open popover`);
    }
    await page.keyboard.press('ArrowDown');
    const focusedMenuItem = await page.evaluate(() => document.activeElement?.textContent?.replace(/\s+/g, ' ').trim() || '');
    if (!focusedMenuItem.includes('Сделать администратором')) {
      failures.push(`admin users [${device}]: ArrowDown did not move focus to the next menu action`);
    }
    const usersViolationCount = await auditAccessibility(page, `admin users menu [${device}]`, '.admin-workspace-content');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.contest-user-menu'));
    const focusRestored = await page.evaluate(() => document.activeElement?.classList.contains('contest-user-menu-trigger') === true);
    if (!focusRestored) failures.push(`admin users [${device}]: Escape did not restore focus to the action trigger`);
    await page.evaluate(() => { window.confirm = () => true; });
    for (const actionText of ['Дать полный доступ', 'Сделать администратором', 'Заблокировать']) {
      console.log(`→ admin users [${device}] ${actionText}`);
      await page.click('.admin-people-row:first-child .contest-user-menu-trigger');
      await page.waitForSelector('.contest-user-menu[role="menu"]', { visible: true });
      await page.evaluate(text => {
        const button = [...document.querySelectorAll('.contest-user-menu button[role="menuitem"]')]
          .find(element => element.textContent?.includes(text));
        if (!(button instanceof HTMLButtonElement)) throw new Error(`Missing user action: ${text}`);
        button.click();
      }, actionText);
      if (actionText === 'Дать полный доступ') {
        await page.waitForSelector('.admin-access-dialog[role="dialog"]', { visible: true });
        await page.select('.admin-access-dialog select', '30');
        await page.click('.admin-access-dialog button[type="submit"]');
      }
      await page.waitForFunction(text => {
        const row = document.querySelector('.admin-people-row:first-child');
        if (!row) return false;
        if (text === 'Дать полный доступ') return row.textContent?.includes('выдан вручную');
        if (text === 'Сделать администратором') return row.textContent?.includes('администратор');
        return row.querySelector('.admin-crm-pill')?.textContent?.includes('Заблокирован');
      }, {}, actionText);
      await page.waitForFunction(() => !document.querySelector('.contest-user-menu'));
      await page.waitForFunction(() => !document.querySelector('.contest-user-menu-trigger')?.hasAttribute('disabled'));
      console.log(`✓ admin users [${device}] ${actionText}`);
    }
    console.log(`→ admin users [${device}] persistence reload`);
    await page.goto(`${BASE}/admin?section=users`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => document.querySelectorAll('.admin-people-row').length === 2);
    const persistedUser = await page.$eval('.admin-people-row:first-child', element => element.textContent?.replace(/\s+/g, ' ').trim() || '');
    if (!persistedUser.includes('администратор') || !persistedUser.includes('Заблокирован') || !persistedUser.includes('ручной доступ сохранён')) {
      failures.push(`admin users [${device}]: role/block/manual-access mutations did not persist after navigation`);
    }
    console.log(`✓ admin users [${device}] persistence reload`);

    const previouslyUncoveredSections = [
      ['fun-decks', 'Фановые колоды', '.admin-standard-operations', '.admin-fun-decks__stats strong', '0'],
      ['api-keys', 'Public API', '.admin-api-keys', '.admin-api-key-empty', 'Ключей пока нет'],
      ['referrals', 'Реферальная ссылка', '.admin-referral-layout', '.admin-referral-row strong', 'QA campaign'],
    ];
    let previouslyUncoveredViolationCount = 0;
    for (const [section, heading, selector, loadedSelector, loadedText] of previouslyUncoveredSections) {
      console.log(`→ admin ${section} [${device}]`);
      await page.goto(`${BASE}/admin?section=${section}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.waitForFunction(expectedHeading => (
        document.querySelector('#admin-section-title')?.textContent?.trim() === expectedHeading
      ), {}, heading);
      await page.waitForSelector(selector, { timeout: 20_000 });
      await page.waitForFunction((readySelector, expectedText) => {
        const workspace = document.querySelector('.admin-workspace-content');
        const ready = document.querySelector(readySelector);
        return ready?.textContent?.includes(expectedText)
          && !workspace?.querySelector('[aria-busy="true"]');
      }, { timeout: 20_000 }, loadedSelector, loadedText);
      if (section === 'referrals') await page.screenshot({ path: `${OUT}/admin-referrals-${device}.png`, fullPage: false });
      const sectionState = await page.evaluate(expectedSection => ({
        section: new URL(window.location.href).searchParams.get('section'),
        content: document.querySelector('.admin-workspace-content')?.textContent?.trim() || '',
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        // `next dev` always mounts its portal for the indicator; only an open error dialog counts.
        overlay: Boolean(document.querySelector('nextjs-portal')?.shadowRoot?.querySelector('[data-nextjs-dialog-overlay]')),
        error: document.querySelector('.admin-workspace-content [role="alert"]')?.textContent?.trim() || '',
        busy: Boolean(document.querySelector('.admin-workspace-content [aria-busy="true"]')),
      }), section);
      if (sectionState.section !== section || !sectionState.content || sectionState.overflow
        || sectionState.overlay || sectionState.error || sectionState.busy) {
        failures.push(`admin ${section} [${device}]: section did not mount safely (${JSON.stringify(sectionState)})`);
      }
      previouslyUncoveredViolationCount += await auditAccessibility(
        page,
        `admin ${section} [${device}]`,
        '.admin-workspace-content',
      );
      console.log(`✓ admin ${section} [${device}]`);
    }

    for (const removedSection of ['analytics', 'arena-synergies']) {
      await page.goto(`${BASE}/admin?section=${removedSection}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.waitForFunction(() => document.querySelector('#admin-section-title')?.textContent?.trim() === 'Центр управления');
      const removedSectionState = await page.evaluate(section => ({
        section: new URL(window.location.href).searchParams.get('section'),
        staleNavigation: Boolean(document.querySelector(`[data-section="${section}"]`)),
      }), removedSection);
      if (removedSectionState.section !== 'dashboard' || removedSectionState.staleNavigation) {
        failures.push(`admin removed section ${removedSection} [${device}]: did not fall back to dashboard (${JSON.stringify(removedSectionState)})`);
      }
    }

    await page.goto(`${BASE}/?login`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.account-dashboard .account-plan--active .account-access__tile', { timeout: 20_000 });
    const profileState = await page.evaluate(() => {
      const arenaMainStyle = getComputedStyle(document.querySelector('.arena-main'));
      const arenaContent = document.querySelector('.arena-content.arena-content-open');
      const arenaContentStyle = getComputedStyle(arenaContent);
      const profilePlaqueStyle = getComputedStyle(arenaContent, '::before');
      const header = document.querySelector('.account-hero');
      const controls = [...document.querySelectorAll('.account-dashboard :is(a, button, input, select, summary)')]
        .filter(control => control.getClientRects().length > 0 && control.getAttribute('type') !== 'checkbox');
      return {
        title: document.title,
        headings: [...document.querySelectorAll('h1')].map(heading => heading.id),
        headerBackground: header ? getComputedStyle(header).backgroundColor : '',
        openSections: document.querySelectorAll('a.account-access__tile').length,
        // «Мой профиль» and «Поделиться» are one plaque; the sign-out is its own tag in the plate's corner.
        publicProfileActions: [...document.querySelectorAll('.account-hero__plaque > :is(a, button)')]
          .map(action => action.textContent.trim()),
        signOut: [...document.querySelectorAll('.account-hero .account-logout')].map(action => action.textContent.trim()),
        contactsVisible: Boolean(document.querySelector('#account-settings input#account-telegram')?.getClientRects().length),
        smallControls: controls.filter(control => control.getBoundingClientRect().height < 40)
          .map(control => (control.textContent || control.getAttribute('aria-label') || control.tagName).trim().slice(0, 40)),
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        routeShell: {
          mainPadding: arenaMainStyle.padding,
          contentMaxWidth: arenaContentStyle.maxWidth,
          contentPadding: arenaContentStyle.padding,
          plaqueContent: profilePlaqueStyle.content,
          plaqueBackground: profilePlaqueStyle.backgroundImage,
        },
      };
    });
    if (profileState.title !== 'Личный кабинет — HearthPulse'
      || profileState.headings.join() !== 'account-title'
      || profileState.headerBackground !== 'rgb(58, 6, 16)'
      || profileState.openSections < 1
      || profileState.publicProfileActions.join('|') !== 'Мой профиль|Поделиться'
      || profileState.signOut.join('|') !== 'Выйти'
      || profileState.contactsVisible !== true
      || profileState.smallControls.length > 0
      || profileState.scrollWidth > profileState.clientWidth + 1) {
      failures.push(`profile [${device}]: account layout, access or targets regressed (${JSON.stringify(profileState)})`);
    }
    if (device === 'mobile' && (profileState.routeShell.mainPadding !== '12px 0px 0px'
      || profileState.routeShell.contentMaxWidth !== '100%'
      || profileState.routeShell.contentPadding !== '0px 16px 32px')) {
      failures.push(`profile [${device}]: responsive route shell changed (${JSON.stringify(profileState.routeShell)})`);
    }
    if (profileState.routeShell.plaqueContent !== 'none' || profileState.routeShell.plaqueBackground !== 'none') {
      failures.push(`profile [${device}]: retired profile plaque returned (${JSON.stringify(profileState.routeShell)})`);
    }
    const profileTourViolationCount = await auditPageTour(page, {
      label: `profile [${device}]`,
      minSteps: 5,
      mobile: device === 'mobile',
    });
    await page.click('#account-settings button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('.account-message--ok')?.textContent?.includes('Профиль обновлен.'));
    const accountMessage = selector => page.$eval(selector, element => {
      const rect = element.getBoundingClientRect();
      return {
        role: element.getAttribute('role'),
        color: getComputedStyle(element).color,
        inViewport: rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth,
        onTop: element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
      };
    });
    const successMessage = await accountMessage('.account-message--ok');
    if (successMessage.role !== 'status' || successMessage.color !== 'rgb(35, 90, 47)' || !successMessage.inViewport || !successMessage.onTop) {
      failures.push(`profile [${device}]: save confirmation is not a visible status (${JSON.stringify(successMessage)})`);
    }
    adminState.profileSaveFailure = true;
    await page.click('#account-settings button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('.account-message--err')?.textContent?.includes('Контрольная ошибка сохранения'));
    const errorMessage = await accountMessage('.account-message--err');
    if (errorMessage.role !== 'alert' || errorMessage.color !== 'rgb(122, 20, 20)' || !errorMessage.inViewport || !errorMessage.onTop) {
      failures.push(`profile [${device}]: save error is not a visible alert (${JSON.stringify(errorMessage)})`);
    }
    adminState.profileSaveFailure = false;
    // The error stays until closed, so the floating message is audited too.
    const profileViolationCount = await auditAccessibility(page, `profile [${device}]`, '.account-dashboard')
      + await auditAccessibility(page, `profile message [${device}]`, '.account-message');
    await page.screenshot({ path: `${OUT}/profile-${device}.png`, fullPage: false });

    await page.goto(`${BASE}/standard/archetypes`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => window.location.pathname.replace(/\/+$/, '') === '/standard/archetypes');
    await page.waitForSelector('.archetype-row', { timeout: 20_000 });
    // Each format has its own page with its own server summary (#543): the switch is two links and
    // neither page needs a browser read. A catalog without a server summary recovers in place
    // (tests/next-archetypes-catalog-rendering-browser.test.mjs).
    await page.click('.archetypes-format-switch a:nth-child(2)');
    await page.waitForFunction(() => window.location.pathname === '/standard/archetypes/wild/'
      && document.querySelector('.archetype-row__open')?.getAttribute('href')?.includes('/wild/'), { timeout: 20_000 });
    await page.click('.archetypes-format-switch a:first-child');
    await page.waitForFunction(() => window.location.pathname === '/standard/archetypes/'
      && document.querySelector('.archetype-row__open')?.getAttribute('href')?.includes('/standard/'), { timeout: 20_000 });
    const archetypeCatalogLayout = await page.evaluate(() => {
      const root = document.querySelector('.archetypes-page');
      const hero = document.querySelector('.traditional-mode-banner');
      const search = document.querySelector('.archetypes-search input');
      const formatButtons = [...document.querySelectorAll('.archetypes-format-switch a')];
      return {
        heading: root?.querySelector('h1')?.textContent?.trim() || '',
        rows: document.querySelectorAll('.archetype-row').length,
        formats: formatButtons.length,
        summaryItems: document.querySelectorAll('.traditional-mode-banner__summary div').length,
        heroHeight: hero?.getBoundingClientRect().height ?? 0,
        searchFontSize: search ? parseFloat(getComputedStyle(search).fontSize) : 0,
        smallestFormatTarget: Math.min(...formatButtons.map(button => button.getBoundingClientRect().height)),
        rootOverflow: (root?.scrollWidth ?? 0) > (root?.clientWidth ?? 0) + 1,
        documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    });
    const archetypeCatalogState = { ...archetypeCatalogLayout, smallestOpenTarget: await smallestArchetypeOpenTarget(page) };
    if (!archetypeCatalogState.heading.includes('Архетипы') || archetypeCatalogState.rows !== qaArchetypeItems.length
      || archetypeCatalogState.formats !== 2 || archetypeCatalogState.summaryItems !== 2
      || archetypeCatalogState.heroHeight < 120 || archetypeCatalogState.heroHeight > 620
      || (device === 'mobile' && archetypeCatalogState.searchFontSize < 16)
      || archetypeCatalogState.smallestFormatTarget < 44 || archetypeCatalogState.smallestOpenTarget < 42
      || archetypeCatalogState.rootOverflow || archetypeCatalogState.documentOverflow) {
      failures.push(`archetype catalog [${device}]: layout, content or controls regressed (${JSON.stringify(archetypeCatalogState)})`);
    }
    const archetypeTourViolationCount = await auditPageTour(page, {
      label: `archetype catalog [${device}]`,
      expectedSteps: 5,
      mobile: device === 'mobile',
    });
    const archetypeViolationCount = await auditArchetypeCatalog(page, `archetype catalog [${device}]`);
    await page.screenshot({ path: `${OUT}/archetype-catalog-${device}.png`, fullPage: false });

    // The build checks cover the «Картинки» deck view (Deckview pictures); the default tiles are checked in browser tests.
    await page.evaluate(() => { try { localStorage.setItem('hp:deck-layout', 'images'); } catch { /* storage is optional */ } });
    await tapFirstArchetypeRow(page);
    await page.waitForSelector('.archetype-detail-page .archetype-history .analytics-chart', { timeout: 20_000 });
    await page.waitForSelector('.archetype-builds', { timeout: 20_000 });
    await page.$eval('.archetype-builds', node => node.scrollIntoView({ block: 'start' }));
    await page.waitForSelector('.archetype-deck-card .deck-render-preview[data-render-state="ready"]', { timeout: 20_000 });
    const archetypeDetailState = await page.evaluate(() => {
      const root = document.querySelector('.archetype-detail-page');
      const copyButton = document.querySelector('.archetype-builds .archetype-deck-card:first-child .archetype-deck-card__copy');
      return {
        title: root?.querySelector('h1')?.textContent?.trim() || '',
        charts: root?.querySelectorAll('.archetype-history .analytics-chart').length ?? 0,
        builds: root?.querySelectorAll('.archetype-deck-card').length ?? 0,
        deckCards: root?.querySelectorAll('.archetype-deck-card .deck-tile').length ?? 0,
        renderSurfaces: root?.querySelectorAll('.archetype-deck-card .deck-render-preview').length ?? 0,
        previews: root?.querySelectorAll('.archetype-deck-card .deck-render-preview[data-render-state="ready"]').length ?? 0,
        previewButtons: root?.querySelectorAll('.archetype-deck-card .deck-render-preview__open').length ?? 0,
        copyButtons: root?.querySelectorAll('.archetype-deck-card__copy').length ?? 0,
        copyHeight: copyButton?.getBoundingClientRect().height ?? 0,
        documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    });
    if (!archetypeDetailState.title.includes('Чётный') || archetypeDetailState.charts !== 3
      || archetypeDetailState.builds !== 8 || archetypeDetailState.deckCards !== 40
      || archetypeDetailState.renderSurfaces !== 8 || archetypeDetailState.previews < 1
      || archetypeDetailState.previewButtons < 1 || archetypeDetailState.copyButtons !== 8
      || archetypeDetailState.copyHeight < 42 || archetypeDetailState.documentOverflow) {
      failures.push(`archetype detail [${device}]: charts, builds, code or containment regressed (${JSON.stringify(archetypeDetailState)})`);
    }
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async value => { window.__qaCopiedDeckCode = value; } },
      });
    });
    await page.click('.archetype-builds .archetype-deck-card:first-child .archetype-deck-card__copy');
    await page.waitForFunction(() => document.querySelector('.archetype-builds .archetype-deck-card:first-child .archetype-deck-card__copy')
      ?.getAttribute('aria-label')?.startsWith('Код скопирован'));
    const archetypeCopyState = await page.evaluate(() => ({
      label: document.querySelector('.archetype-builds .archetype-deck-card:first-child .archetype-deck-card__copy')?.getAttribute('aria-label') || '',
      value: window.__qaCopiedDeckCode || '',
    }));
    if (!archetypeCopyState.label.startsWith('Код скопирован') || !archetypeCopyState.value.startsWith('AA')) {
      failures.push(`archetype detail [${device}]: deck code copy did not expose success (${JSON.stringify(archetypeCopyState)})`);
    }
    await page.click('.archetype-builds__more');
    await page.waitForFunction(() => document.querySelectorAll('.archetype-deck-card').length === 14);
    await auditAccessibility(page, `archetype detail [${device}]`, '.archetype-detail-page');
    await page.screenshot({ path: `${OUT}/archetype-detail-${device}.png`, fullPage: false });
    await page.evaluate(() => { try { localStorage.removeItem('hp:deck-layout'); } catch { /* storage is optional */ } });
    await page.click('.archetype-breadcrumb a');
    await page.waitForSelector('.archetype-row', { timeout: 20_000 });

    adminState.standardMetaReadFailureOnce = true;
    await page.goto(`${BASE}/standard/meta`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => window.location.pathname.replace(/\/+$/, '') === '/standard/meta');
    await page.waitForSelector('.standard-meta', { timeout: 20_000 });
    await page.waitForSelector('.standard-meta [data-recovery-state="error"]', { timeout: 20_000 });
    await page.evaluate(() => { window.__qaStandardMetaDocumentMarker = 'preserve-on-retry'; });
    const metaErrorState = await page.evaluate(() => {
      const state = document.querySelector('.standard-meta [data-recovery-state="error"]');
      const retry = state?.querySelector('button');
      return {
        role: state?.getAttribute('role') || '',
        text: state?.textContent?.replace(/\s+/g, ' ').trim() || '',
        retryHeight: retry?.getBoundingClientRect().height ?? 0,
        shellVisible: Boolean(document.querySelector('.arena-sidebar') && document.querySelector('.global-utility-header')),
      };
    });
    if (metaErrorState.role !== 'alert' || !metaErrorState.text.includes('Контрольная ошибка загрузки меты')
      || metaErrorState.retryHeight < 44 || !metaErrorState.shellVisible || adminState.standardMetaReadFailures !== 1) {
      failures.push(`standard meta recovery [${device}]: API error did not stay local or actionable (${JSON.stringify(metaErrorState)})`);
    }
    await page.click('.standard-meta [data-recovery-state="error"] button');
    await page.waitForSelector('[data-meta-view="cards"]', { timeout: 20_000 });
    const metaRetryState = await page.evaluate(() => ({
      marker: window.__qaStandardMetaDocumentMarker || '',
      errorPresent: Boolean(document.querySelector('.standard-meta [data-recovery-state="error"]')),
      shellRecoveryPresent: Boolean(document.querySelector('[data-app-error]')),
    }));
    if (metaRetryState.marker !== 'preserve-on-retry' || metaRetryState.errorPresent || metaRetryState.shellRecoveryPresent) {
      failures.push(`standard meta recovery [${device}]: Retry reloaded the document or opened shell recovery (${JSON.stringify(metaRetryState)})`);
    }
    adminState.standardMetaContractFailureOnce = true;
    await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('.standard-meta__rank-tabs button')];
      const diamond = buttons.find(button => button.textContent?.trim() === 'Алмаз 1–4');
      if (diamond instanceof HTMLElement) diamond.click();
    });
    await page.waitForSelector('.standard-meta [data-recovery-state="error"]', { timeout: 20_000 });
    const contractErrorState = await page.evaluate(() => {
      const state = document.querySelector('.standard-meta [data-recovery-state="error"]');
      return {
        text: state?.textContent?.replace(/\s+/g, ' ').trim() || '',
        shellVisible: Boolean(document.querySelector('.arena-sidebar') && document.querySelector('.global-utility-header')),
        shellRecoveryPresent: Boolean(document.querySelector('[data-app-error]')),
      };
    });
    if (!contractErrorState.text.includes('Формат данных обновился')
      || !contractErrorState.shellVisible || contractErrorState.shellRecoveryPresent) {
      failures.push(`standard meta contract [${device}]: incompatible schema was not controlled (${JSON.stringify(contractErrorState)})`);
    }
    await page.click('.standard-meta [data-recovery-state="error"] button');
    await page.waitForSelector('[data-meta-view="cards"]', { timeout: 20_000 });
    await page.evaluate(() => {
      const buttons = [...document.querySelectorAll('.standard-meta__rank-tabs button')];
      const legend = buttons.find(button => button.textContent?.trim() === 'Легенда');
      if (legend instanceof HTMLElement) legend.click();
    });
    await page.waitForFunction(() => document.querySelector('.standard-meta-chart__heading p')?.textContent?.includes('Легенда'));
    const standardMetaState = await page.evaluate(() => {
      const pageRoot = document.querySelector('.standard-meta');
      const masthead = document.querySelector('.traditional-mode-banner');
      const stats = document.querySelector('.traditional-mode-banner__summary');
      const controls = document.querySelector('.standard-meta__controls');
      const cardsView = document.querySelector('[data-meta-view="cards"]');
      const tableView = document.querySelector('[data-meta-view="table"]');
      const searchInput = document.querySelector('.standard-meta__search input');
      const title = document.querySelector('.traditional-mode-banner h1');
      const firstCard = document.querySelector('.standard-meta-card');
      const ornament = document.querySelector('.standard-meta__hero-ornament');
      const rankButtons = [...document.querySelectorAll('.standard-meta__rank-tabs button')];
      const formatButtons = [...document.querySelectorAll('.standard-meta__segmented a')];
      const periodSelect = document.querySelector('.standard-meta__secondary-filters select');
      const rankSelect = document.querySelector('.standard-meta__rank-select');
      const mastheadRect = masthead?.getBoundingClientRect();
      const statsStyle = stats ? getComputedStyle(stats) : null;
      const controlsStyle = controls ? getComputedStyle(controls) : null;
      const firstCardStyle = firstCard ? getComputedStyle(firstCard) : null;
      return {
        mastheadHeight: mastheadRect?.height ?? 0,
        titleSize: title ? parseFloat(getComputedStyle(title).fontSize) : 0,
        statsColumns: statsStyle?.gridTemplateColumns || '',
        statsCount: stats?.children.length ?? 0,
        controlsVisible: Boolean(controls && controls.getBoundingClientRect().height > 0),
        viewControlsPresent: Boolean(cardsView && tableView),
        rankLabels: rankButtons.map(button => button.textContent?.trim() || ''),
        formatCount: formatButtons.length,
        periodLabels: periodSelect ? [...periodSelect.options].map(option => option.textContent?.trim() || '') : [],
        rankSelectVisible: Boolean(rankSelect && rankSelect.getBoundingClientRect().height >= 44),
        searchFontSize: searchInput ? parseFloat(getComputedStyle(searchInput).fontSize) : 0,
        viewTargetHeight: tableView?.getBoundingClientRect().height ?? 0,
        legacyOrnamentPresent: Boolean(ornament),
        controlsFrame: controlsStyle?.borderImageSource || '',
        cardContentVisibility: firstCardStyle?.contentVisibility || '',
        scrollWidth: pageRoot?.scrollWidth ?? 0,
        clientWidth: pageRoot?.clientWidth ?? 0,
      };
    });
    if (standardMetaState.mastheadHeight < 150 || standardMetaState.mastheadHeight > 540
      || standardMetaState.titleSize > 112 || standardMetaState.statsCount !== 2
      || !standardMetaState.controlsVisible
      || !standardMetaState.viewControlsPresent
      || JSON.stringify(standardMetaState.rankLabels) !== JSON.stringify([
        'Алмаз 1–4',
        'Алмаз — Легенда',
        'Легенда',
        'Топ-5000',
        'Топ-1000',
      ])
      || standardMetaState.formatCount !== 2
      || !standardMetaState.periodLabels.includes('Патч 36.0.3')
      || !standardMetaState.periodLabels.includes('Тёмная империя')
      || !standardMetaState.periodLabels.includes('3 часа')
      || !standardMetaState.periodLabels.includes('30 дней')
      || (device === 'mobile' && !standardMetaState.rankSelectVisible)
      || (device !== 'mobile' && standardMetaState.rankSelectVisible)
      || standardMetaState.legacyOrnamentPresent || !standardMetaState.controlsFrame.includes('main-page-rail-border.png')
      || standardMetaState.cardContentVisibility !== 'auto'
      || (device === 'mobile' && (standardMetaState.searchFontSize < 16 || standardMetaState.viewTargetHeight < 44))
      || standardMetaState.scrollWidth > standardMetaState.clientWidth + 1) {
      failures.push(`standard meta [${device}]: redesigned header or panels regressed (${JSON.stringify(standardMetaState)})`);
    }
    await page.click('.standard-meta-chart__header-actions button');
    await page.waitForSelector('.standard-meta-map .ui-scatter-chart__point');
    const standardMetaChartState = await page.evaluate(() => {
      const chart = document.querySelector('.standard-meta-chart');
      const map = document.querySelector('.standard-meta-map');
      const svg = map?.querySelector('.ui-scatter-chart svg');
      const points = [...(map?.querySelectorAll('.ui-scatter-chart__point') ?? [])];
      return {
        points: points.length,
        classes: map?.querySelectorAll('.ui-scatter-chart__series').length ?? 0,
        subtitle: document.querySelector('.standard-meta-chart__heading p')?.textContent || '',
        mapSubtitle: map?.querySelector('.standard-meta-map__header p')?.textContent || '',
        reference: map?.querySelector('.ui-scatter-chart__reference text')?.textContent || '',
        axisTitles: [...(map?.querySelectorAll('.ui-scatter-chart__axis-title') ?? [])].map(title => title.textContent),
        focusable: svg?.getAttribute('tabindex') === '0',
        dataTableRows: map?.querySelectorAll('.ui-scatter-chart table tbody tr, .ui-chart table tbody tr').length ?? 0,
        plotContained: Boolean(map && svg && svg.getBoundingClientRect().width <= map.clientWidth + 1),
        pageOverflow: (document.querySelector('.standard-meta')?.scrollWidth ?? 0) > (document.querySelector('.standard-meta')?.clientWidth ?? 0) + 1,
        chartVisible: Boolean(chart && chart.getBoundingClientRect().height > 0),
      };
    });
    // The largest bubble is Evenlock (most games); hovering it names the archetype.
    const evenlockPoint = await page.evaluate(() => {
      document.querySelector('.standard-meta-map .ui-scatter-chart svg')?.scrollIntoView({ block: 'center', behavior: 'instant' });
      const circles = [...document.querySelectorAll('.standard-meta-map .ui-scatter-chart__point')];
      const largest = circles.reduce((best, circle) => (Number(circle.getAttribute('r')) > Number(best?.getAttribute('r') ?? 0) ? circle : best), null);
      const box = largest?.getBoundingClientRect();
      return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
    });
    if (evenlockPoint && device !== 'mobile') {
      await page.mouse.move(evenlockPoint.x - 40, evenlockPoint.y + 40);
      await page.mouse.move(evenlockPoint.x, evenlockPoint.y, { steps: 6 });
    }
    const tooltipText = device !== 'mobile'
      ? await page.waitForSelector('.standard-meta-map .ui-chart-tooltip', { timeout: 5_000 }).then(tooltip => tooltip.evaluate(element => element.textContent || ''), () => '')
      : 'Чётный Чернокнижник';
    if (standardMetaChartState.points !== 5 || standardMetaChartState.classes !== 4
      || !standardMetaChartState.subtitle.includes('Стандарт') || !standardMetaChartState.subtitle.includes('Легенда')
      || !standardMetaChartState.mapSubtitle.includes('5 архетипов') || standardMetaChartState.reference !== '50%'
      || standardMetaChartState.axisTitles.join('|') !== 'Винрейт|Популярность' || !standardMetaChartState.focusable
      || standardMetaChartState.dataTableRows !== 5 || !tooltipText.includes('Чётный Чернокнижник')
      || !standardMetaChartState.chartVisible || standardMetaChartState.pageOverflow
      || !standardMetaChartState.plotContained) {
      failures.push(`standard meta chart [${device}]: data, interaction or responsive containment regressed (${JSON.stringify({ ...standardMetaChartState, tooltipText })})`);
    }
    await page.evaluate(() => [...document.querySelectorAll('.standard-meta-map [role="radio"]')].find(option => option.textContent?.includes('Доли'))?.click());
    await page.waitForSelector('.standard-meta-map .ui-treemap');
    const standardMetaSharesState = await page.evaluate(() => ({
      heading: document.querySelector('.standard-meta-map__header h3')?.textContent || '',
      tiles: document.querySelectorAll('.standard-meta-map .ui-treemap svg [role="button"], .standard-meta-map .ui-treemap svg g[tabindex], .standard-meta-map .ui-treemap__tile').length,
      tableRows: document.querySelectorAll('.standard-meta-map .ui-treemap table tbody tr').length,
      listRows: document.querySelectorAll('.standard-meta-shares__list li').length,
      pageOverflow: (document.querySelector('.standard-meta')?.scrollWidth ?? 0) > (document.querySelector('.standard-meta')?.clientWidth ?? 0) + 1,
    }));
    // The list beside the treemap narrows to one class; the fixture's warlocks are two of five.
    await page.click('.standard-meta-shares__classes button[aria-label="Чернокнижник"]');
    standardMetaSharesState.warlockRows = await page.$$eval('.standard-meta-shares__list li', rows => rows.length);
    await page.click('.standard-meta-shares__classes button:first-child');
    if (standardMetaSharesState.heading !== 'Доля игр' || standardMetaSharesState.tableRows < 3 || standardMetaSharesState.pageOverflow
      || standardMetaSharesState.listRows !== 5 || standardMetaSharesState.warlockRows !== 2) {
      failures.push(`standard meta shares [${device}]: class treemap regressed (${JSON.stringify(standardMetaSharesState)})`);
    }
    // The hover above scrolled the plot to the middle; bring the toggle clear of the sticky top bar.
    await page.$eval('.standard-meta-chart__header-actions button', button => button.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.click('.standard-meta-chart__header-actions button');
    if (await page.$('.standard-meta-chart__content')) {
      failures.push(`standard meta chart [${device}]: collapse control did not hide chart content`);
    }
    await page.click('.standard-meta-chart__header-actions button');
    await page.waitForSelector('.standard-meta-chart__content');
    const standardMetaTourViolationCount = await auditPageTour(page, {
      label: `standard meta [${device}]`,
      expectedSteps: 5,
      mobile: device === 'mobile',
    });
    const standardMetaViolationCount = await auditAccessibility(page, `standard meta [${device}]`, '.standard-meta');
    await page.screenshot({ path: `${OUT}/standard-meta-${device}.png`, fullPage: false });
    await page.click('[data-meta-view="table"]');
    await page.waitForSelector('.standard-meta-table tbody tr');
    await page.waitForSelector('.standard-meta-table .ui-sparkline');
    const standardMetaTableState = await page.evaluate(() => {
      const table = document.querySelector('.standard-meta-table');
      const rows = [...(table?.querySelectorAll('tbody tr') ?? [])];
      const firstLink = rows[0]?.querySelector('.standard-meta-table__link');
      const firstRect = rows[0]?.getBoundingClientRect();
      const linkCover = firstLink ? getComputedStyle(firstLink, '::after') : null;
      return {
        rows: rows.length,
        columns: table?.querySelectorAll('thead th').length ?? 0,
        sortControls: table?.querySelectorAll('[data-sort-key]').length ?? 0,
        rowHeight: Math.round(firstRect?.height ?? 0),
        rowLinkCovers: linkCover?.position === 'absolute' && getComputedStyle(rows[0]).position === 'relative',
        archetypeHref: firstLink?.getAttribute('href') || '',
        english: rows[0]?.querySelector('.standard-meta-table__name small')?.textContent || '',
        intervals: table?.querySelectorAll('.standard-meta-table__winrate-interval').length ?? 0,
        deltas: table?.querySelectorAll('.standard-meta-table__change').length ?? 0,
        sparklines: table?.querySelectorAll('.ui-sparkline').length ?? 0,
        lowSample: table?.querySelectorAll('tbody tr[data-low-sample]').length ?? 0,
        actionButtons: table?.querySelectorAll('.standard-meta__deck-action').length ?? 0,
        pageOverflow: (document.querySelector('.standard-meta')?.scrollWidth ?? 0) > (document.querySelector('.standard-meta')?.clientWidth ?? 0) + 1,
      };
    });
    // Desktop rows stay dense; on a phone each row is a card and nothing scrolls sideways.
    if (standardMetaTableState.rows !== 5 || standardMetaTableState.columns !== 9 || standardMetaTableState.sortControls !== 7
      || !standardMetaTableState.rowLinkCovers || standardMetaTableState.actionButtons !== 0
      || standardMetaTableState.archetypeHref !== '/standard/archetypes/standard/qa-evenlock/'
      || standardMetaTableState.english !== 'Evenlock' || standardMetaTableState.intervals !== 5
      || standardMetaTableState.deltas < 4 || standardMetaTableState.sparklines !== 4 || standardMetaTableState.lowSample !== 2
      || (device !== 'mobile' && standardMetaTableState.rowHeight > 60)
      || standardMetaTableState.pageOverflow) {
      failures.push(`standard meta table [${device}]: structure or responsive containment regressed (${JSON.stringify(standardMetaTableState)})`);
    }
    await page.$eval('[data-sort-key="popularity"]', button => button.click());
    await page.waitForFunction(() => ['ascending', 'descending'].includes(
      document.querySelector('[data-sort-key="popularity"]')?.closest('th')?.getAttribute('aria-sort') || '',
    ));
    if (await page.$eval('[data-sort-key="popularity"]', button => button.closest('th')?.getAttribute('aria-sort')) !== 'descending') {
      await page.$eval('[data-sort-key="popularity"]', button => button.click());
      await page.waitForFunction(() => document.querySelector('[data-sort-key="popularity"]')?.closest('th')?.getAttribute('aria-sort') === 'descending');
    }
    const popularityDescendingState = await page.evaluate(() => ({
      first: document.querySelector('.standard-meta-table tbody tr')?.getAttribute('data-meta-archetype') || '',
      label: document.querySelector('[data-sort-key="popularity"]')?.getAttribute('aria-label') || '',
    }));
    await page.$eval('[data-sort-key="popularity"]', button => button.click());
    await page.waitForFunction(() => document.querySelector('[data-sort-key="popularity"]')?.closest('th')?.getAttribute('aria-sort') === 'ascending');
    const popularityAscendingState = await page.evaluate(() => ({
      first: document.querySelector('.standard-meta-table tbody tr')?.getAttribute('data-meta-archetype') || '',
      label: document.querySelector('[data-sort-key="popularity"]')?.getAttribute('aria-label') || '',
    }));
    if (popularityDescendingState.first !== 'qa-evenlock' || popularityAscendingState.first !== 'qa-handbuff-warrior'
      || !popularityDescendingState.label.includes('по убыванию') || !popularityAscendingState.label.includes('по возрастанию')) {
      failures.push(`standard meta table [${device}]: sorting direction or order regressed (${JSON.stringify({ popularityDescendingState, popularityAscendingState })})`);
    }
    await auditAccessibility(page, `standard meta table [${device}]`, '.standard-meta');
    await page.screenshot({ path: `${OUT}/standard-meta-table-${device}.png`, fullPage: false });
    await page.click('[data-meta-view="tiers"]');
    await page.waitForSelector('.standard-meta-tier-groups__chip');
    const standardMetaTiersState = await page.evaluate(() => {
      const section = document.querySelector('.standard-meta-tier-groups');
      const tiers = [...(section?.querySelectorAll('.standard-meta-tier-groups__tier') ?? [])];
      return {
        tiers: tiers.map(tier => `${tier.getAttribute('data-tier')}:${tier.querySelectorAll('.standard-meta-tier-groups__chip').length}`).join(' '),
        badges: section?.querySelectorAll('.arena-tier-badge').length ?? 0,
        firstChip: tiers[0]?.querySelector('.standard-meta-tier-groups__chip-name')?.textContent || '',
        firstHref: tiers[0]?.querySelector('.standard-meta-tier-groups__chip')?.getAttribute('href') || '',
        lowSample: section?.querySelectorAll('.standard-meta-tier-groups__chip[data-low-sample]').length ?? 0,
        method: section?.querySelector('.standard-meta-tier-groups__method')?.textContent || '',
        pageOverflow: (document.querySelector('.standard-meta')?.scrollWidth ?? 0) > (document.querySelector('.standard-meta')?.clientWidth ?? 0) + 1,
      };
    });
    // Evenlock (61.1% on 6476 games) leads S; Handbuff Warrior (136 games) is a low sample.
    if (standardMetaTiersState.badges !== 5 || !standardMetaTiersState.tiers.startsWith('S:')
      || standardMetaTiersState.firstChip !== 'Чётный Чернокнижник'
      || standardMetaTiersState.firstHref !== '/standard/archetypes/standard/qa-evenlock/'
      || standardMetaTiersState.lowSample !== 2 || !standardMetaTiersState.method.includes('нижней границе 90%')
      || standardMetaTiersState.pageOverflow) {
      failures.push(`standard meta tiers [${device}]: tier groups or containment regressed (${JSON.stringify(standardMetaTiersState)})`);
    }
    await auditAccessibility(page, `standard meta tiers [${device}]`, '.standard-meta');
    await page.screenshot({ path: `${OUT}/standard-meta-tiers-${device}.png`, fullPage: false });
    await page.click('[data-meta-view="cards"]');
    await page.waitForSelector('.standard-meta-card__deck-button');
    const metaArchetypeLinkState = await page.evaluate(() => {
      const link = document.querySelector('.standard-meta-card__deck-button');
      return {
        tag: link?.tagName || '',
        href: link?.getAttribute('href') || '',
        label: link?.getAttribute('aria-label') || '',
        height: link?.getBoundingClientRect().height ?? 0,
        modalPresent: Boolean(document.querySelector('.standard-meta-modal')),
      };
    });
    if (metaArchetypeLinkState.tag !== 'A'
      || metaArchetypeLinkState.href !== '/standard/archetypes/standard/qa-evenlock/'
      || !metaArchetypeLinkState.label.includes('Открыть страницу архетипа')
      || metaArchetypeLinkState.height < 44 || metaArchetypeLinkState.modalPresent) {
      failures.push(`standard meta archetype link [${device}]: action did not become a direct accessible route (${JSON.stringify(metaArchetypeLinkState)})`);
    }
    await page.click('.standard-meta-card__deck-button');
    await page.waitForFunction(() => window.location.pathname.replace(/(.)\/$/, '$1') === '/standard/archetypes/standard/qa-evenlock');
    await page.waitForSelector('.archetype-detail-page', { timeout: 20_000 });
    if (adminState.standardMetaRecommendationRequests || adminState.standardMetaPreviewRequests) {
      failures.push(`standard meta archetype link [${device}]: direct navigation still requested the legacy modal (${JSON.stringify({ recommendations: adminState.standardMetaRecommendationRequests, previews: adminState.standardMetaPreviewRequests })})`);
    }
    if (process.env.QA_VALIDATE_LEGACY_META_MODAL === '1') {
    await page.click('.standard-meta-card__deck-button');
    await page.waitForSelector('.standard-meta-modal__image-stage');
    await page.waitForFunction(() => document.querySelector('.standard-meta-modal__composition-pane .deck-list-view .deck-tile')
      || document.querySelector('.standard-meta-modal__composition-pane .deck-list-view__empty'));
    await page.waitForSelector('.standard-meta-modal__image-stage img');
    const immediateDeckState = await page.evaluate(() => ({
      tiles: document.querySelectorAll('.standard-meta-modal__composition-pane .deck-tile').length,
      artTiles: [...document.querySelectorAll('.standard-meta-modal__composition-pane .deck-tile__art')]
        .filter(art => getComputedStyle(art).backgroundImage !== 'none').length,
      columns: getComputedStyle(document.querySelector('.standard-meta-modal__composition-pane .deck-list-view__list')).gridTemplateColumns.split(' ').length,
      panelWidth: document.querySelector('.standard-meta-modal__panel')?.getBoundingClientRect().width || 0,
      panelHeight: document.querySelector('.standard-meta-modal__panel')?.getBoundingClientRect().height || 0,
      stageHorizontalOverflow: (document.querySelector('.standard-meta-modal__image-stage')?.scrollWidth || 0)
        > (document.querySelector('.standard-meta-modal__image-stage')?.clientWidth || 0) + 1,
      tileHeight: document.querySelector('.standard-meta-modal__composition-pane .deck-tile')?.getBoundingClientRect().height || 0,
      builderHeader: document.querySelector('.standard-meta-modal__composition-pane .deck-list-view__head')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      imagePresent: Boolean(document.querySelector('.standard-meta-modal__image-stage img')),
      tabsPresent: Boolean(document.querySelector('.standard-meta-modal__presentation')),
    }));
    if (immediateDeckState.tiles !== qaDeckCards.length || immediateDeckState.artTiles !== qaDeckCards.length
      || immediateDeckState.columns !== 1
      || (device === 'desktop' && (immediateDeckState.panelWidth < 1300 || immediateDeckState.panelWidth > 1410
        || immediateDeckState.panelHeight < 820))
      || immediateDeckState.stageHorizontalOverflow || immediateDeckState.tileHeight > 38
      || !immediateDeckState.builderHeader.includes('Состав из конструктора колод')
      || !immediateDeckState.imagePresent || immediateDeckState.tabsPresent
      || adminState.standardMetaPreviewRequests !== 1) {
      failures.push(`standard meta modal [${device}]: simultaneous split layout or enlarged panel regressed (${JSON.stringify(immediateDeckState)})`);
    }
    if (device === 'desktop') {
      await page.hover('.standard-meta-modal__composition-pane .deck-tile');
      await page.waitForSelector('.card-preview-tooltip img');
      await page.waitForFunction(() => {
        const image = document.querySelector('.card-preview-tooltip img');
        return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
      });
      const fullCardTooltipState = await page.evaluate(() => ({
        cardId: document.querySelector('.card-preview-tooltip')?.getAttribute('data-card-preview-id') || '',
        alt: document.querySelector('.card-preview-tooltip img')?.getAttribute('alt') || '',
      }));
      if (fullCardTooltipState.cardId !== qaDeckCards[0].id || fullCardTooltipState.alt !== qaDeckCards[0].name) {
        failures.push(`standard meta full-card tooltip [${device}]: wrong card preview (${JSON.stringify(fullCardTooltipState)})`);
      }
      await page.mouse.move(1, 1);
      await page.waitForSelector('.card-preview-tooltip', { hidden: true });
    }
    const metaModalState = await page.evaluate(() => {
      const modal = document.querySelector('.standard-meta-modal');
      const panel = document.querySelector('.standard-meta-modal__panel');
      const image = document.querySelector('.standard-meta-modal__image-stage img');
      const imageStage = document.querySelector('.standard-meta-modal__image-stage');
      const composition = document.querySelector('.standard-meta-modal__composition-pane');
      const visualPane = document.querySelector('.standard-meta-modal__visual-pane');
      const classImage = document.querySelector('.standard-meta-modal__header img');
      const copyButton = document.querySelector('.standard-meta-modal__copy-button');
      const panelRect = panel?.getBoundingClientRect();
      const imageRect = image?.getBoundingClientRect();
      const imageStageRect = imageStage?.getBoundingClientRect();
      const compositionRect = composition?.getBoundingClientRect();
      const visualPaneRect = visualPane?.getBoundingClientRect();
      const copyButtonRect = copyButton?.getBoundingClientRect();
      return {
        panelTop: panelRect?.top ?? -1,
        panelBottom: panelRect?.bottom ?? -1,
        panelWidth: panelRect?.width ?? 0,
        panelHeight: panelRect?.height ?? 0,
        viewportWidth: window.innerWidth,
        imageWidth: imageRect?.width ?? 0,
        imageHeight: imageRect?.height ?? 0,
        imageStageHeight: imageStageRect?.height ?? 0,
        viewportHeight: window.innerHeight,
        rawCodeVisible: Boolean(document.querySelector('.standard-meta-modal__code-block, .standard-meta-modal code')),
        classImage: classImage?.getAttribute('src') || '',
        copyText: copyButton?.textContent?.trim() || '',
        copyIconPresent: Boolean(copyButton?.querySelector('svg')),
        copyButtonHeight: copyButtonRect?.height ?? 0,
        copyButtonLabel: copyButton?.getAttribute('aria-label') || '',
        copyBelowStage: Boolean(copyButtonRect && imageStageRect && copyButtonRect.top >= imageStageRect.bottom - 1),
        copyCentered: Boolean(copyButtonRect && visualPaneRect
          && Math.abs((copyButtonRect.left + copyButtonRect.width / 2) - (visualPaneRect.left + visualPaneRect.width / 2)) < 3),
        imageCentered: Boolean(imageRect && imageStageRect
          && Math.abs((imageRect.left + imageRect.width / 2) - (imageStageRect.left + imageStageRect.width / 2)) < 3),
        compositionRightOfImage: Boolean(compositionRect && imageStageRect
          && compositionRect.left >= imageStageRect.right - 1),
        compositionBelowImage: Boolean(compositionRect && visualPaneRect
          && compositionRect.top >= visualPaneRect.bottom - 1),
        compositionWidth: compositionRect?.width ?? 0,
        compositionHeight: compositionRect?.height ?? 0,
        bodyLocked: getComputedStyle(document.body).position === 'fixed',
        portalIsBodyChild: modal?.parentElement === document.body,
      };
    });
    const minimumDeckImageWidth = device === 'desktop' ? 700 : 250;
    const minimumDeckImageHeight = device === 'desktop' ? 300 : 170;
    if (metaModalState.panelTop < 0 || metaModalState.panelBottom > metaModalState.viewportHeight + 1
      || (device === 'desktop' && (metaModalState.panelWidth < 1300 || metaModalState.panelWidth > 1410
        || metaModalState.panelHeight < metaModalState.viewportHeight * 0.9
        || metaModalState.panelHeight > metaModalState.viewportHeight))
      || (device === 'mobile' && metaModalState.panelHeight > metaModalState.viewportHeight)
      || metaModalState.imageWidth < minimumDeckImageWidth || metaModalState.imageHeight < minimumDeckImageHeight
      || (device === 'mobile' && (metaModalState.imageStageHeight < metaModalState.viewportHeight * 0.34
        || metaModalState.imageStageHeight > metaModalState.viewportHeight * 0.58))
      || metaModalState.rawCodeVisible || !metaModalState.classImage.includes('warlock-64.webp')
      || metaModalState.copyText !== 'Скопировать код' || !metaModalState.copyIconPresent
      || metaModalState.copyButtonHeight < 44 || metaModalState.copyButtonLabel !== 'Скопировать код колоды'
      || !metaModalState.copyBelowStage || !metaModalState.copyCentered || !metaModalState.imageCentered
      || metaModalState.compositionWidth < (device === 'desktop' ? 360 : 250)
      || metaModalState.compositionHeight < 200
      || (device === 'desktop' ? !metaModalState.compositionRightOfImage : !metaModalState.compositionBelowImage)
      || !metaModalState.bodyLocked || !metaModalState.portalIsBodyChild) {
      failures.push(`standard meta modal [${device}]: simultaneous image/composition geometry, hidden code or copy placement regressed (${JSON.stringify(metaModalState)})`);
    }
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async value => { window.__qaCopiedDeckCode = value; } },
      });
    });
    await page.click('.standard-meta-modal__copy-button');
    const copyState = await page.evaluate(() => ({
      label: document.querySelector('.standard-meta-modal__copy-button')?.getAttribute('aria-label') || '',
      value: window.__qaCopiedDeckCode || '',
    }));
    if (copyState.label !== 'Код колоды скопирован' || !copyState.value.startsWith('AA')) {
      failures.push(`standard meta modal [${device}]: graphical copy control did not expose success state (${JSON.stringify(copyState)})`);
    }
    await auditAccessibility(page, `standard meta modal [${device}]`, '.standard-meta-modal__panel');
    await page.screenshot({ path: `${OUT}/standard-meta-modal-${device}.png`, fullPage: false });
    await page.click('.standard-meta-modal__close');
    if (device === 'mobile') {
      await page.setViewport({ width: 320, height: 700, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    }
    await page.click('.standard-meta-card__deck-button');
    await page.waitForSelector('.standard-meta-modal__image-stage');
    await page.waitForSelector('.standard-meta-modal__composition-pane .deck-list-view .deck-tile', { timeout: 10_000 });
    const sharedBuilderState = await page.evaluate(expectedCards => {
      const stage = document.querySelector('.standard-meta-modal__composition-pane');
      return {
        cards: stage?.querySelectorAll('.deck-list-view .deck-tile').length ?? 0,
        expectedCards,
        sharedBuilderPresent: Boolean(stage?.querySelector('.deck-list-view')),
        rawCodeVisible: Boolean(document.querySelector('.standard-meta-modal__code-block, .standard-meta-modal code')),
        copyAvailable: Boolean(document.querySelector('.standard-meta-modal__copy-button')),
        shellRecoveryPresent: Boolean(document.querySelector('[data-app-error]')),
        pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        stageOverflow: (stage?.scrollWidth ?? 0) > (stage?.clientWidth ?? 0) + 1,
      };
    }, qaDeckCards.length);
    if (sharedBuilderState.cards !== sharedBuilderState.expectedCards || !sharedBuilderState.sharedBuilderPresent
      || sharedBuilderState.rawCodeVisible || !sharedBuilderState.copyAvailable || sharedBuilderState.shellRecoveryPresent
      || sharedBuilderState.pageOverflow || sharedBuilderState.stageOverflow) {
      failures.push(`shared deck-builder composition [${device}]: content, hidden code or containment regressed (${JSON.stringify(sharedBuilderState)})`);
    }
    if ((adminState.standardMetaRecommendationRequests || 0) !== 1 || adminState.standardMetaPreviewRequests !== 1
      || adminState.standardMetaRecommendationRank !== 'legend' || adminState.standardMetaPreviewRank !== 'legend') {
      failures.push(`standard meta modal [${device}]: reopening repeated API work or rank context was lost (${JSON.stringify({ recommendations: adminState.standardMetaRecommendationRequests, previews: adminState.standardMetaPreviewRequests, recommendationRank: adminState.standardMetaRecommendationRank, previewRank: adminState.standardMetaPreviewRank })})`);
    }
    await page.click('.standard-meta-modal__close');
    }
    if (device === 'mobile') await page.setViewport(viewport);
    await page.goto(`${BASE}/standard/matchups`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('[data-tour-id="matchups-matrix"]', { timeout: 20_000 });
    const standardMatchupsTourViolationCount = await auditPageTour(page, {
      label: `standard matchups [${device}]`,
      expectedSteps: 4,
      mobile: device === 'mobile',
    });
    // The matrix is the default view; the archetype overview is one click away.
    await page.waitForSelector('#matchups-matrix .ui-matchup-matrix', { timeout: 20_000 });
    await page.click('.standard-matchups__view-switcher button[aria-pressed="false"]');
    await page.waitForFunction(() => (
      document.querySelector('.standard-matchups__ledger-heading h2')?.textContent?.includes('Стандарт')
      && document.querySelector('#matchups-archetype')?.value === 'Контроль Воин'
    ), { timeout: 10_000 });
    await page.click('.standard-matchups__filter-chips button:nth-child(2)');
    await page.waitForFunction(() => (
      document.querySelector('.standard-matchups__filter-chips button:nth-child(2)')?.getAttribute('aria-pressed') === 'true'
    ));
    // One list of 50%-bars: a group filter leaves one full-width row, never a nested scroll.
    const focusedMatchupsState = await page.evaluate(() => {
      const list = document.querySelector('.standard-matchups-overview__rows');
      const row = list?.querySelector('.standard-matchups-overview__row');
      return {
        groups: document.querySelectorAll('.standard-matchups-overview__group').length,
        rows: document.querySelectorAll('.standard-matchups-overview__row').length,
        icon: Boolean(row?.querySelector('img.standard-matchups-class-icon')),
        bar: row?.querySelector('.standard-matchups-bar')?.getAttribute('data-side') || '',
        listWidth: list?.getBoundingClientRect().width ?? 0,
        rowWidth: row?.getBoundingClientRect().width ?? 0,
        innerScroll: [...document.querySelectorAll('.standard-matchups-overview *')]
          .some(node => ['auto', 'scroll'].includes(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight + 1),
        pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    });
    if (focusedMatchupsState.groups !== 1 || focusedMatchupsState.rows !== 1 || !focusedMatchupsState.icon
      || focusedMatchupsState.bar !== 'up' || focusedMatchupsState.rowWidth < focusedMatchupsState.listWidth - 2
      || focusedMatchupsState.innerScroll || focusedMatchupsState.pageOverflow) {
      failures.push(`standard matchups overview list [${device}]: grouped bar list regressed (${JSON.stringify(focusedMatchupsState)})`);
    }
    await page.screenshot({ path: `${OUT}/standard-matchups-focused-${device}.png`, fullPage: false });
    await page.click('button[aria-label="Показать матчапы: Вольный"]');
    await page.waitForFunction(() => (
      document.querySelector('button[aria-label="Показать матчапы: Вольный"]')?.getAttribute('aria-pressed') === 'true'
      && document.querySelector('.standard-matchups__ledger-heading h2')?.textContent?.includes('Вольный')
      && document.querySelector('#matchups-archetype')?.value === 'Вольный Контроль Разбойник'
    ), { timeout: 10_000 });
    const wildMatchupsState = await page.evaluate(() => ({
      heading: document.querySelector('.standard-matchups__ledger-heading h2')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      selectedFormat: document.querySelector('button[aria-label="Показать матчапы: Вольный"]')?.getAttribute('aria-pressed') || '',
      selectedArchetype: document.querySelector('#matchups-archetype')?.value || '',
      overviewCards: document.querySelectorAll('.standard-matchups-overview__row').length,
      matrixDeferred: !document.querySelector('#matchups-matrix'),
      pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    if (!wildMatchupsState.heading.includes('Вольный')
      || wildMatchupsState.selectedFormat !== 'true'
      || wildMatchupsState.selectedArchetype !== 'Вольный Контроль Разбойник'
      || wildMatchupsState.overviewCards !== 2
      || !wildMatchupsState.matrixDeferred
      || wildMatchupsState.pageOverflow
      || !adminState.matchupFormats?.includes('wild')) {
      failures.push(`standard matchups format switch [${device}]: Wild data or responsive overview did not replace Standard (${JSON.stringify(wildMatchupsState)})`);
    }
    await page.screenshot({ path: `${OUT}/standard-matchups-wild-overview-${device}.png`, fullPage: false });
    await page.click('.standard-matchups__view-switcher button[aria-pressed="false"]');
    await page.waitForSelector('#matchups-matrix .ui-matchup-matrix');
    const matrixState = await page.evaluate(() => {
      const matrix = document.querySelector('#matchups-matrix');
      const grid = matrix?.querySelector('.ui-matchup-matrix__grid');
      return {
        gridShown: Boolean(grid && grid.getBoundingClientRect().width > 0),
        rowCount: grid?.querySelectorAll('tbody tr').length ?? 0,
        columnCount: grid?.querySelectorAll('thead th').length ?? 0,
        cells: grid?.querySelectorAll('[role="gridcell"]').length ?? 0,
        firstRow: grid?.querySelector('tbody th')?.textContent?.replace(/\s+/g, ' ').trim() || '',
        picked: matrix?.querySelector('.ui-matchup-matrix__me-name')?.textContent || '',
        listItems: matrix?.querySelectorAll('.ui-matchup-matrix__item').length ?? 0,
        listShown: Boolean(matrix?.querySelector('.ui-matchup-matrix__narrow')?.getBoundingClientRect().height),
        otherAggregateVisible: /Other\s+(?:DK|Priest|Rogue|Druid|Hunter|Mage|Paladin|Shaman|Warlock|Warrior)/i
          .test(matrix?.textContent || ''),
        pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    });
    // Three archetypes after Other is removed: corner, three opponents and the field column; on a phone the
    // grid gives way to the picked archetype's two matchups.
    if (matrixState.rowCount !== 3 || matrixState.columnCount !== 5 || matrixState.cells !== 12
      || !matrixState.firstRow.includes('Вольный Контроль Разбойник')
      || !matrixState.picked.includes('Вольный Контроль Разбойник') || matrixState.listItems !== 2
      || matrixState.gridShown !== (device === 'desktop') || matrixState.listShown !== (device === 'mobile')
      || matrixState.otherAggregateVisible || matrixState.pageOverflow) {
      failures.push(`standard matchups matrix [${device}]: Wild matrix is incomplete (${JSON.stringify(matrixState)})`);
    }
    if (device === 'desktop') {
      await page.hover('#matchups-matrix tbody tr:nth-child(1) [role="gridcell"]:nth-child(3)');
      await page.waitForSelector('.ui-matchup-matrix__tip:not([hidden])');
      const matchupTooltipState = await page.evaluate(() => {
        const tip = document.querySelector('.ui-matchup-matrix__tip');
        const rect = tip?.getBoundingClientRect();
        return {
          text: tip?.textContent?.replace(/\s+/g, ' ').trim() || '',
          visible: Boolean(rect && rect.width > 0 && rect.height > 0),
          withinViewport: Boolean(rect && rect.left >= 0 && rect.right <= window.innerWidth + 1),
        };
      });
      if (!matchupTooltipState.visible || !matchupTooltipState.withinViewport
        || !matchupTooltipState.text.includes('Вольный Рено Маг') || !matchupTooltipState.text.includes('57,2')
        || !matchupTooltipState.text.includes('надёжно')) {
        failures.push(`standard matchups tooltip [${device}]: content or geometry regressed (${JSON.stringify(matchupTooltipState)})`);
      }
      await page.screenshot({ path: `${OUT}/standard-matchups-tooltip-${device}.png`, fullPage: false });
      await page.focus('#matchups-matrix tbody tr:nth-child(1) [role="gridcell"]');
      await page.keyboard.press('ArrowRight');
      const keyboardState = await page.evaluate(() => ({
        focusedCell: document.activeElement?.getAttribute('role') === 'gridcell',
        label: document.activeElement?.getAttribute('aria-label') || '',
      }));
      if (!keyboardState.focusedCell || !keyboardState.label.includes('против Вольный Рено Маг')) {
        failures.push(`standard matchups keyboard [${device}]: arrows stopped moving through the grid (${JSON.stringify(keyboardState)})`);
      }
    }
    await auditAccessibility(page, `standard matchups Wild matrix [${device}]`, '.standard-matchups');
    await page.screenshot({ path: `${OUT}/standard-matchups-wild-${device}.png`, fullPage: false });
    await page.goto(`${BASE}/standard/vicious-gold`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.vsgold-tier .arena-tier-badge', { timeout: 20_000 });
    await page.waitForFunction(() => {
      const image = document.querySelector('.vsgold-build__art img');
      return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
    });
    const viciousGoldState = await page.evaluate(() => {
      const pageRoot = document.querySelector('.vsgold');
      const hero = document.querySelector('.traditional-mode-banner');
      const stats = document.querySelector('.traditional-mode-banner__summary');
      const title = document.querySelector('.traditional-mode-banner h1');
      const contents = document.querySelectorAll('.vsgold-report__contents a');
      const deckSearch = document.querySelector('.vsgold-search input');
      const classButton = document.querySelector('.vsgold-classbars button');
      const buildButton = document.querySelector('.vsgold-build__art');
      const copyImage = buildButton?.querySelector('img');
      const firstSection = document.querySelector('.vsgold-section');
      const heroRect = hero?.getBoundingClientRect();
      return {
        heroHeight: heroRect?.height ?? 0,
        titleSize: title ? parseFloat(getComputedStyle(title).fontSize) : 0,
        statsCount: stats?.children.length ?? 0,
        sectionCount: document.querySelectorAll('.vsgold-section').length,
        reportKpis: document.querySelectorAll('.vsgold-report__kpis > li').length,
        tiers: document.querySelectorAll('.vsgold-tier .arena-tier-badge').length,
        contentsCount: contents.length,
        contentsTargetHeight: Math.min(...[...contents].map(link => link.getBoundingClientRect().height)),
        deckSearchFontSize: deckSearch ? parseFloat(getComputedStyle(deckSearch).fontSize) : 0,
        classTargetHeight: classButton?.getBoundingClientRect().height ?? 0,
        buildTargetHeight: buildButton?.getBoundingClientRect().height ?? 0,
        buildButtonLabel: buildButton?.getAttribute('aria-label') || '',
        copyImage: copyImage?.getAttribute('src') || '',
        copyImageLoaded: copyImage instanceof HTMLImageElement && copyImage.complete && copyImage.naturalWidth > 0,
        panelFrame: firstSection ? getComputedStyle(firstSection).borderImageSource : '',
        scrollWidth: pageRoot?.scrollWidth ?? 0,
        clientWidth: pageRoot?.clientWidth ?? 0,
      };
    });
    if (viciousGoldState.heroHeight < 150 || viciousGoldState.heroHeight > 540
      || viciousGoldState.titleSize > 112 || viciousGoldState.statsCount !== 2
      || viciousGoldState.sectionCount < 2 || viciousGoldState.reportKpis !== 4 || viciousGoldState.tiers < 1
      || viciousGoldState.contentsCount !== 3
      || !viciousGoldState.copyImage.includes('deck-code-to-hearthstone.png')
      || !viciousGoldState.copyImageLoaded
      || !viciousGoldState.buildButtonLabel.startsWith('Скопировать код колоды')
      || !viciousGoldState.panelFrame.includes('main-page-rail-border.png')
      || (device === 'mobile' && (viciousGoldState.deckSearchFontSize < 16 || viciousGoldState.classTargetHeight < 44
        || viciousGoldState.buildTargetHeight < 44 || viciousGoldState.contentsTargetHeight < 44))
      || viciousGoldState.scrollWidth > viciousGoldState.clientWidth + 1) {
      failures.push(`vicious gold [${device}]: redesigned report or sections regressed (${JSON.stringify(viciousGoldState)})`);
    }
    const viciousGoldTourViolationCount = await auditPageTour(page, {
      label: `vicious gold [${device}]`,
      expectedSteps: 5,
      mobile: device === 'mobile',
    });
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async value => { window.__qaViciousDeckCode = value; } },
      });
    });
    // The deck block checks cover the «Картинки» deck view; the default tiles are checked in browser tests.
    await page.evaluate(() => { try { localStorage.setItem('hp:deck-layout', 'images'); } catch { /* storage is optional */ } });
    await page.click('.vsgold-build__open');
    await page.waitForSelector('.vsgold-deck-composition .archetype-deck-card .deck-list-view__body');
    const viciousDeckListState = await page.evaluate(() => ({
      card: Boolean(document.querySelector('.vsgold-deck-composition .archetype-deck-card__copy')),
      expanded: document.querySelector('.vsgold-build__open')?.getAttribute('aria-expanded'),
      overflow: document.querySelector('.vsgold')?.scrollWidth > document.querySelector('.vsgold')?.clientWidth,
    }));
    if (!viciousDeckListState.card || viciousDeckListState.expanded !== 'true' || viciousDeckListState.overflow) {
      failures.push(`vicious gold deck list [${device}]: the archetype deck block regressed (${JSON.stringify(viciousDeckListState)})`);
    }
    await page.click('.vsgold-build__art');
    await page.waitForFunction(() => document.querySelector('.vsgold-build__art')?.getAttribute('aria-label') === 'Код колоды скопирован');
    const viciousCopyState = await page.evaluate(() => ({
      label: document.querySelector('.vsgold-build__art')?.getAttribute('aria-label') || '',
      value: window.__qaViciousDeckCode || '',
    }));
    if (viciousCopyState.label !== 'Код колоды скопирован' || !viciousCopyState.value.startsWith('AAECAf0G')) {
      failures.push(`vicious gold [${device}]: graphical copy control failed (${JSON.stringify(viciousCopyState)})`);
    }
    await page.screenshot({ path: `${OUT}/vicious-gold-copy-${device}.png`, fullPage: false });
    await page.evaluate(() => { try { localStorage.removeItem('hp:deck-layout'); } catch { /* storage is optional */ } });
    if (device === 'mobile') {
      await page.$eval('.vsgold-classbars button', button => {
        const rect = button.getBoundingClientRect();
        window.scrollBy(0, rect.top + rect.height / 2 - innerHeight / 2);
      });
      await page.waitForFunction(() => {
        const button = document.querySelector('.vsgold-classbars button');
        if (!button) return false;
        const rect = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      });
      await page.click('.vsgold-classbars button');
      await new Promise(resolve => setTimeout(resolve, 250));
      const classFilterState = await page.evaluate(() => ({
        selectedClass: document.querySelector('.vsgold-decks__tools select')?.value || '',
        pressed: document.querySelector('.vsgold-classbars button')?.getAttribute('aria-pressed') || '',
        deckSectionTop: document.querySelector('#vsgold-decks')?.getBoundingClientRect().top ?? -1,
      }));
      if (classFilterState.selectedClass !== 'warlock' || classFilterState.pressed !== 'true'
        || classFilterState.deckSectionTop < -2 || classFilterState.deckSectionTop > 90) {
        failures.push(`vicious gold [${device}]: class-to-deck mobile flow regressed (${JSON.stringify(classFilterState)})`);
      }
      await page.click('.vsgold-report__contents a[href="#vsgold-power"]');
      await new Promise(resolve => setTimeout(resolve, 250));
      await page.screenshot({ path: `${OUT}/vicious-gold-power-${device}.png`, fullPage: false });
    }
    const viciousGoldViolationCount = await auditAccessibility(page, `vicious gold [${device}]`, '.vsgold');
    await page.screenshot({ path: `${OUT}/vicious-gold-${device}.png`, fullPage: false });

    await page.goto(`${BASE}/standard/cards`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.constructed-cards__gallery-card', { timeout: 20_000 });
    await page.waitForFunction(() => [...document.querySelectorAll('.constructed-cards__gallery-card > img')].every(image => image.complete && image.naturalWidth > 0));
    const constructedCardsState = await page.evaluate(() => {
      const root = document.querySelector('.constructed-cards');
      const controls = document.querySelector('.constructed-cards__controls');
      const search = document.querySelector('.constructed-card-search__field input');
      const viewButtons = [...document.querySelectorAll('.constructed-cards__view button')];
      const menuLinks = [...document.querySelectorAll('a[href="/standard/cards/"]')];
      return {
        cards: document.querySelectorAll('.constructed-cards__gallery-card').length,
        filters: document.querySelectorAll('.constructed-cards__filter').length,
        menuLinks: menuLinks.length,
        controlsVisible: Boolean(controls && controls.getBoundingClientRect().height > 0),
        searchFontSize: search ? parseFloat(getComputedStyle(search).fontSize) : 0,
        smallestViewTarget: Math.min(...viewButtons.map(button => button.getBoundingClientRect().height)),
        rootOverflow: (root?.scrollWidth ?? 0) > (root?.clientWidth ?? 0) + 1,
        documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        rankText: document.querySelector('.constructed-cards__header')?.textContent || '',
        coveragePresent: Boolean(document.querySelector('.constructed-cards__coverage')),
        resultsHeaderPresent: Boolean(document.querySelector('.constructed-cards__results-header')),
        formatControls: document.querySelectorAll('.constructed-cards__format').length,
        formatIcons: [...document.querySelectorAll('.constructed-cards__format img')].filter(image => image.complete && image.naturalWidth > 0).length,
        formatLabels: [...document.querySelectorAll('.constructed-cards__format button')].map(button => button.getAttribute('aria-label')),
        secondaryLabels: [...document.querySelectorAll('.constructed-cards__secondary-controls > .constructed-cards__filter > span')]
          .map(label => label.textContent?.trim() || ''),
        setMetricLabels: [...document.querySelectorAll('.constructed-cards__gallery-stat small')].filter(item => item.textContent?.includes('Дополнение')).length,
        defaultSort: document.querySelector('[data-tour-id="cards-sort"] .constructed-cards__filter-value')?.textContent?.trim() || '',
        rarity: document.querySelector('.constructed-cards__gallery-card')?.getAttribute('data-rarity') || '',
        rarityGlow: getComputedStyle(document.querySelector('.constructed-cards__gallery-card'), '::before').backgroundColor,
        hoverTransition: getComputedStyle(document.querySelector('.constructed-cards__gallery-card')).transitionDuration,
        advancedToggleHeight: document.querySelector('.constructed-cards__advanced-toggle')?.getBoundingClientRect().height || 0,
        advancedFiltersVisible: getComputedStyle(document.querySelector('.constructed-cards__secondary-controls')).display !== 'none',
      };
    });
    if (constructedCardsState.cards !== 8 || constructedCardsState.filters < 8 || constructedCardsState.menuLinks < 1
      || !constructedCardsState.controlsVisible || constructedCardsState.rankText.trim() !== 'Карты Hearthstone'
      || constructedCardsState.coveragePresent || constructedCardsState.resultsHeaderPresent
      || constructedCardsState.formatControls !== 1 || constructedCardsState.setMetricLabels !== 8 || constructedCardsState.defaultSort !== 'Новые дополнения'
      || constructedCardsState.formatIcons !== 2 || constructedCardsState.formatLabels.join(',') !== 'Стандарт,Вольный'
      || !constructedCardsState.secondaryLabels.includes('Ранг') || !constructedCardsState.secondaryLabels.includes('Механики')
      || !constructedCardsState.rarity || /^(rgba\(0, 0, 0, 0\)|transparent|)$/.test(constructedCardsState.rarityGlow) || constructedCardsState.hoverTransition === '0s'
      || constructedCardsState.rootOverflow || constructedCardsState.documentOverflow
      || (device === 'mobile' && (constructedCardsState.searchFontSize < 16 || constructedCardsState.smallestViewTarget < 44
        || constructedCardsState.advancedToggleHeight < 44 || constructedCardsState.advancedFiltersVisible))) {
      failures.push(`constructed cards [${device}]: menu, controls or responsive gallery regressed (${JSON.stringify(constructedCardsState)})`);
    }
    if (device === 'mobile') {
      await page.click('.constructed-cards__advanced-toggle');
      const advancedState = await page.evaluate(() => ({
        expanded: document.querySelector('.constructed-cards__advanced-toggle')?.getAttribute('aria-expanded'),
        visible: getComputedStyle(document.querySelector('.constructed-cards__secondary-controls')).display,
      }));
      if (advancedState.expanded !== 'true' || advancedState.visible !== 'grid') {
        failures.push(`constructed cards filters [${device}]: advanced filters did not expand (${JSON.stringify(advancedState)})`);
      }
      await page.click('.constructed-cards__advanced-toggle');
    }
    const constructedTourViolationCount = await auditPageTour(page, {
      label: `constructed cards [${device}]`,
      expectedSteps: 5,
      mobile: device === 'mobile',
    });
    await chooseConstructedCardFilter(page, 'cards-sort', 'Винрейт колод');
    await page.waitForFunction(() => [...document.querySelectorAll('.constructed-cards__gallery-stat small')]
      .every(element => element.textContent?.trim() === 'Винрейт колод'));
    const winrateSortState = await page.evaluate(() => ({
      labels: [...document.querySelectorAll('.constructed-cards__gallery-stat small')].map(element => element.textContent?.trim()),
      values: [...document.querySelectorAll('.constructed-cards__gallery-stat strong')].map(element => element.textContent?.trim()),
    }));
    if (winrateSortState.labels.length !== 8 || winrateSortState.labels.some(label => label !== 'Винрейт колод')
      || winrateSortState.values.some(value => value === '100%')) {
      failures.push(`constructed cards sorting [${device}]: card metric did not follow deck-winrate sorting (${JSON.stringify(winrateSortState)})`);
    }
    await page.$eval('.constructed-cards__format button:nth-child(2)', element => element.click());
    await page.waitForFunction(() => window.location.pathname.replace(/(.)\/$/, '$1') === '/standard/cards/wild');
    const wildFormatPressed = await page.$eval('.constructed-cards__format button:nth-child(2)', button => button.getAttribute('aria-pressed'));
    if (wildFormatPressed !== 'true') failures.push(`constructed cards [${device}]: Wild format URL state regressed`);
    await page.$eval('.constructed-cards__format button:first-child', element => element.click());
    await page.waitForFunction(() => window.location.pathname.replace(/(.)\/$/, '$1') === '/standard/cards/standard');
    await page.waitForSelector('.constructed-cards__gallery-card');
    await page.evaluate(() => window.history.back());
    await page.waitForFunction(() => window.location.pathname.replace(/(.)\/$/, '$1') === '/standard/cards/wild');
    await page.evaluate(() => window.history.back());
    await page.waitForFunction(() => window.location.pathname.replace(/(.)\/$/, '$1') === '/standard/cards');
    await page.waitForSelector('.constructed-cards__gallery-card');
    await chooseConstructedCardFilter(page, 'cards-sort', 'Винрейт колод');
    await page.waitForFunction(() => document.querySelector('[data-tour-id="cards-sort"] .constructed-cards__filter-value')?.textContent?.trim() === 'Винрейт колод');
    if (device === 'desktop') {
      await page.hover('.constructed-cards__gallery-card');
      await page.waitForSelector('.constructed-cards__tooltip');
      const tooltipState = await page.evaluate(() => ({
        rows: document.querySelectorAll('.constructed-cards__tooltip .constructed-cards__stats > div').length,
        text: document.querySelector('.constructed-cards__tooltip')?.textContent || '',
        display: getComputedStyle(document.querySelector('.constructed-cards__tooltip')).display,
        borderImage: getComputedStyle(document.querySelector('.constructed-cards__tooltip')).borderImageSource,
        velvetBackground: getComputedStyle(document.querySelector('.constructed-cards__tooltip-header')).backgroundImage,
      }));
      if (tooltipState.rows !== 6 || !tooltipState.text.includes('Популярность') || !tooltipState.text.includes('Партий в выборке')
        || tooltipState.text.includes('В % колод') || tooltipState.display === 'none'
        || !tooltipState.borderImage.includes('main-page-rail-border') || !tooltipState.velvetBackground.includes('arena-rail-red')) {
        failures.push(`constructed cards tooltip [${device}]: Legend hover statistics regressed (${JSON.stringify(tooltipState)})`);
      }
      await page.screenshot({ path: `${OUT}/constructed-cards-hover-${device}.png`, fullPage: false });
      await page.mouse.move(1, 1);
    }
    const constructedCardsViolationCount = await auditAccessibility(page, `constructed cards [${device}]`, '.constructed-cards');
    await page.screenshot({ path: `${OUT}/constructed-cards-gallery-${device}.png`, fullPage: false });
    await page.click('.constructed-cards__view button:nth-child(2)');
    await page.waitForSelector('.constructed-cards__table');
    const constructedTableState = await page.evaluate(() => {
      const wrapper = document.querySelector('.constructed-cards__table-wrap');
      const table = document.querySelector('.constructed-cards__table');
      return {
        rows: table?.querySelectorAll('tbody tr').length ?? 0,
        columns: table?.querySelectorAll('thead th').length ?? 0,
        internallyScrollable: (wrapper?.scrollWidth ?? 0) > (wrapper?.clientWidth ?? 0),
        documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        catalogTiles: table?.querySelectorAll('.constructed-catalog-tile').length ?? 0,
        deckRenderer: typeof window.HSReplayDeckView,
        englishSubtitles: table?.querySelectorAll('tbody th small').length ?? 0,
        maximumRowHeight: Math.max(...[...table?.querySelectorAll('tbody tr') || []].map(row => row.getBoundingClientRect().height)),
        readableNames: table?.querySelectorAll('.constructed-catalog-tile__name, .constructed-catalog-tile__image[alt]').length ?? 0,
        activeSort: table?.querySelector('thead th[aria-sort]')?.textContent?.trim() || '',
        mobileRows: table ? getComputedStyle(table.querySelector('tbody')).display : '',
      };
    });
    if (constructedTableState.rows !== 8 || constructedTableState.columns !== 9 || constructedTableState.documentOverflow
      || constructedTableState.catalogTiles !== 8 || constructedTableState.deckRenderer !== 'undefined' || constructedTableState.englishSubtitles !== 0
      || constructedTableState.readableNames !== 8
      || constructedTableState.activeSort !== 'Винрейт колод'
      || (device === 'desktop' && constructedTableState.maximumRowHeight > 62)
      || (device === 'mobile' && (constructedTableState.internallyScrollable || constructedTableState.mobileRows !== 'grid'))) {
      failures.push(`constructed cards table [${device}]: structure or containment regressed (${JSON.stringify(constructedTableState)})`);
    }
    if (device === 'desktop') {
      await page.hover('.constructed-cards__table tbody th a');
      await page.waitForSelector('.card-preview-tooltip img');
      const tableTooltipState = await page.evaluate(() => ({
        cardId: document.querySelector('.card-preview-tooltip')?.getAttribute('data-card-preview-id') || '',
        visible: getComputedStyle(document.querySelector('.card-preview-tooltip')).display !== 'none',
      }));
      if (tableTooltipState.cardId !== 'CARD_QA_1' || !tableTooltipState.visible) {
        failures.push(`constructed cards table tooltip [${device}]: full-card preview regressed (${JSON.stringify(tableTooltipState)})`);
      }
      await page.mouse.move(1, 1);
    }
    if (device === 'mobile') {
      await page.$eval('.constructed-cards__table-wrap', element => element.scrollIntoView({ block: 'start' }));
    }
    await page.screenshot({ path: `${OUT}/constructed-cards-table-${device}.png`, fullPage: false });
    await page.click('.constructed-cards__view button:first-child');
    // The gallery renders from a deferred value, a moment after the toggle.
    await page.waitForSelector('.constructed-cards__gallery-card-link');
    // The deck checks of the card page cover the «Картинки» deck view, as on the archetype page.
    await page.evaluate(() => { try { localStorage.setItem('hp:deck-layout', 'images'); } catch { /* storage is optional */ } });
    await page.$eval('.constructed-cards__gallery-card-link', element => element.click());
    await page.waitForSelector('.constructed-card-detail__hero');
    await page.waitForSelector('.constructed-card-detail__pool-toggle');
    await page.waitForFunction(() => {
      const grid = document.querySelector('.constructed-card-detail__pool-cards');
      if (!grid) return false;
      const columns = getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length;
      return columns > 0 && grid.children.length === Math.min(columns, 12);
    });
    const constructedDetailState = await page.evaluate(() => ({
      pathname: window.location.pathname.replace(/(.)\/$/, '$1'),
      scrollY: window.scrollY,
      statsRows: document.querySelectorAll('.constructed-card-detail__statistics .constructed-cards__stats > div').length,
      variants: document.querySelectorAll('.constructed-card-detail__variants button').length,
      variantLabels: [...document.querySelectorAll('.constructed-card-detail__variants button')].map(button => button.textContent?.trim()),
      tags: [...document.querySelectorAll('.constructed-card-detail__tags span')].map(tag => tag.textContent?.trim() || ''),
      patches: document.querySelectorAll('.constructed-card-detail__patches .card-patch-timeline__entry').length,
      firstPatchText: document.querySelector('.constructed-card-detail__patches .card-patch-timeline__entry')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      firstPatchHref: document.querySelector('.constructed-card-detail__patches .card-patch-timeline__entry .card-patch-timeline__links a')?.getAttribute('href') || '',
      relatedGroups: document.querySelectorAll('.constructed-card-detail__related-group').length,
      relatedCards: document.querySelectorAll('.constructed-card-detail__related-card').length,
      relatedHeadings: [...document.querySelectorAll('.constructed-card-detail__related-group h3')].map(element => element.textContent?.trim() || ''),
      pools: document.querySelectorAll('.constructed-card-detail__pool').length,
      poolCards: document.querySelectorAll('.constructed-card-detail__pool-cards > *').length,
      poolColumns: getComputedStyle(document.querySelector('.constructed-card-detail__pool-cards')).gridTemplateColumns.split(/\s+/).filter(Boolean).length,
      poolLabel: document.querySelector('.constructed-card-detail__pool > header strong')?.textContent?.trim(),
      poolDisplay: getComputedStyle(document.querySelector('.constructed-card-detail__pool-cards')).display,
      poolOverflow: (document.querySelector('.constructed-card-detail__pool-cards')?.scrollWidth ?? 0) > (document.querySelector('.constructed-card-detail__pool-cards')?.clientWidth ?? 0) + 1,
      gallery: document.querySelectorAll('.constructed-card-detail__gallery img').length,
      relatedFullArts: document.querySelectorAll('.constructed-card-detail__gallery button.is-contain img').length,
      relatedFullArtFits: [...document.querySelectorAll('.constructed-card-detail__gallery button.is-contain img')]
        .map(element => getComputedStyle(element).objectFit),
      cropInRelatedGallery: [...document.querySelectorAll('.constructed-card-detail__gallery button.is-contain img')]
        .some(element => element.getAttribute('src')?.includes('arena-logo-icon')),
      sounds: document.querySelectorAll('.constructed-card-detail__sounds audio').length,
      soundHeading: [...document.querySelectorAll('.constructed-card-detail__media-grid h2')].some(element => element.textContent?.includes('Звуки карты')),
      decks: document.querySelectorAll('.constructed-card-detail__deck').length,
      deckColumns: getComputedStyle(document.querySelector('.constructed-card-detail__deck-grid')).gridTemplateColumns.split(/\s+/).filter(Boolean).length,
      deckRenderSurfaces: document.querySelectorAll('.constructed-card-detail__deck-grid .deck-render-preview').length,
      deckTitles: [...document.querySelectorAll('.constructed-card-detail__deck-copy h3')].map(element => element.textContent?.trim() || ''),
      documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    if (constructedDetailState.pathname !== '/standard/cards/standard/CARD_QA_1' || constructedDetailState.scrollY > 2 || constructedDetailState.statsRows < 8
      || constructedDetailState.variants !== 2 || constructedDetailState.variantLabels.includes('Арт') || constructedDetailState.tags.length < 3
      || new Set(constructedDetailState.tags.map(value => value.toLocaleLowerCase('ru-RU'))).size !== constructedDetailState.tags.length
      || constructedDetailState.tags.filter(value => value.toLocaleLowerCase('ru-RU') === 'боевой клич').length !== 1
      || constructedDetailState.patches !== 2 || !constructedDetailState.firstPatchText.includes('Патч 35.0')
      || !constructedDetailState.firstPatchText.includes('2025') || !constructedDetailState.firstPatchHref.startsWith('https://hs-manacost.ru/')
      || constructedDetailState.relatedGroups !== 2 || constructedDetailState.relatedCards !== 4
      || constructedDetailState.relatedHeadings.join('|') !== 'Варианты задания|Награды'
      || constructedDetailState.pools !== 1 || constructedDetailState.poolCards !== constructedDetailState.poolColumns || constructedDetailState.poolCards >= 12
      || constructedDetailState.poolLabel !== 'Огненные заклинания' || constructedDetailState.poolDisplay !== 'grid' || constructedDetailState.poolOverflow
      || constructedDetailState.gallery !== 3 || constructedDetailState.relatedFullArts !== 2
      || constructedDetailState.relatedFullArtFits.some(value => value !== 'contain') || constructedDetailState.cropInRelatedGallery
      || constructedDetailState.sounds !== 0 || constructedDetailState.soundHeading
      || constructedDetailState.decks !== 3 || constructedDetailState.deckRenderSurfaces !== 3
      || constructedDetailState.deckTitles.some(title => /Control|Face|Warrior|Hunter/i.test(title))
      || (device === 'desktop' ? constructedDetailState.deckColumns !== 3 : constructedDetailState.deckColumns !== 1)
      || constructedDetailState.documentOverflow) {
      failures.push(`constructed card detail [${device}]: data sections or responsive containment regressed (${JSON.stringify(constructedDetailState)})`);
    }
    const constructedDetailTourViolationCount = await auditPageTour(page, {
      label: `constructed card detail [${device}]`,
      expectedSteps: 7,
      mobile: device === 'mobile',
    });
    await page.$eval('.constructed-card-detail__lower-grid', element => element.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: `${OUT}/constructed-card-detail-sections-${device}.png`, fullPage: false });
    await page.$eval('.constructed-card-detail__pools', element => element.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: `${OUT}/constructed-card-pool-collapsed-${device}.png`, fullPage: false });
    await page.click('.constructed-card-detail__pool-toggle');
    await page.waitForFunction(() => document.querySelectorAll('.constructed-card-detail__pool-cards > *').length === 12);
    const expandedPoolState = await page.evaluate(() => ({
      cards: document.querySelectorAll('.constructed-card-detail__pool-cards > *').length,
      expanded: document.querySelector('.constructed-card-detail__pool-toggle')?.getAttribute('aria-expanded'),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    if (expandedPoolState.cards !== 12 || expandedPoolState.expanded !== 'true' || expandedPoolState.overflow) {
      failures.push(`constructed card pool [${device}]: Show all flow regressed (${JSON.stringify(expandedPoolState)})`);
    }
    await page.screenshot({ path: `${OUT}/constructed-card-pool-expanded-${device}.png`, fullPage: false });
    await page.$eval('.constructed-card-detail__decks', element => element.scrollIntoView({ block: 'start' }));
    await page.waitForSelector('.constructed-card-detail__deck-grid .deck-render-preview[data-render-state="ready"]', { timeout: 20_000 });
    await page.click('.constructed-card-detail__decks .constructed-card-detail__pool-toggle');
    await page.waitForFunction(() => document.querySelectorAll('.constructed-card-detail__deck').length === 6);
    await page.click('.constructed-card-detail__deck-copy > button');
    await page.waitForFunction(() => document.querySelector('.constructed-card-detail__deck-copy > button')?.textContent?.includes('Код скопирован'));
    const expandedDeckState = await page.evaluate(() => ({
      decks: document.querySelectorAll('.constructed-card-detail__deck').length,
      renderSurfaces: document.querySelectorAll('.constructed-card-detail__deck-grid .deck-render-preview').length,
      previews: document.querySelectorAll('.constructed-card-detail__deck-grid .deck-render-preview[data-render-state="ready"]').length,
      copied: document.querySelector('.constructed-card-detail__deck-copy > button')?.textContent?.replace(/\s+/g, ' ').trim(),
      errors: document.querySelectorAll('.constructed-card-detail__deck-list-state button, .deck-render-preview__retry').length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    if (expandedDeckState.decks !== 6 || expandedDeckState.renderSurfaces !== 6 || expandedDeckState.previews < 1
      || expandedDeckState.errors !== 0 || !expandedDeckState.copied?.includes('Код скопирован') || expandedDeckState.overflow) {
      failures.push(`constructed card decks [${device}]: rendered deck grid, pagination or copy flow regressed (${JSON.stringify(expandedDeckState)})`);
    }
    await page.screenshot({ path: `${OUT}/constructed-card-decks-${device}.png`, fullPage: false });
    await page.evaluate(() => { try { localStorage.removeItem('hp:deck-layout'); } catch { /* storage is optional */ } });
    await page.click('.constructed-card-detail__visual-button');
    await page.waitForSelector('[role="dialog"]');
    const constructedLightboxState = await page.evaluate(() => ({
      dialog: document.querySelector('[role="dialog"]')?.getAttribute('role'),
      media: document.querySelectorAll('[role="dialog"] [data-slot="current"] img[data-lightbox-media], [role="dialog"] [data-slot="current"] video').length,
      navigation: document.querySelectorAll('[role="dialog"] button[aria-label="Предыдущая картинка"], [role="dialog"] button[aria-label="Следующая картинка"]').length,
      bodyLocked: document.body.style.overflow === 'hidden',
      bodyFixed: document.body.style.position === 'fixed',
      rootInert: document.getElementById('root')?.inert === true,
      rootHidden: document.getElementById('root')?.getAttribute('aria-hidden') === 'true',
      activeLabel: document.activeElement?.getAttribute('aria-label') || '',
      documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    if (constructedLightboxState.dialog !== 'dialog' || constructedLightboxState.media !== 1
      || constructedLightboxState.navigation < 2 || !constructedLightboxState.bodyLocked || !constructedLightboxState.bodyFixed
      || !constructedLightboxState.rootInert || !constructedLightboxState.rootHidden || constructedLightboxState.activeLabel !== 'Закрыть'
      || constructedLightboxState.documentOverflow) {
      failures.push(`constructed card lightbox [${device}]: media dialog regressed (${JSON.stringify(constructedLightboxState)})`);
    }
    await page.screenshot({ path: `${OUT}/constructed-card-lightbox-${device}.png`, fullPage: false });
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => [...document.querySelectorAll('[role="dialog"] span')].some(counter => counter.textContent?.startsWith('2 из ')));
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="dialog"]', { hidden: true });
    await page.waitForFunction(() => document.activeElement?.classList.contains('constructed-card-detail__visual-button'));
    const restoredLightboxState = await page.evaluate(() => ({
      rootInert: document.getElementById('root')?.inert === true,
      rootHidden: document.getElementById('root')?.hasAttribute('aria-hidden') === true,
      bodyOverflow: document.body.style.overflow,
      bodyPosition: document.body.style.position,
    }));
    if (restoredLightboxState.rootInert || restoredLightboxState.rootHidden
      || restoredLightboxState.bodyOverflow || restoredLightboxState.bodyPosition) {
      failures.push(`constructed card lightbox [${device}]: page isolation was not restored (${JSON.stringify(restoredLightboxState)})`);
    }
    await page.click('.constructed-card-detail__gallery button.is-contain');
    await page.waitForSelector('[role="dialog"]');
    const relatedArtLightboxState = await page.evaluate(() => ({
      title: document.getElementById(document.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby') ?? '')?.textContent?.trim() || '',
      description: document.querySelector('[role="dialog"] p:not([role="status"])')?.textContent?.trim() || '',
      source: document.querySelector('[role="dialog"] a[target="_blank"]')?.getAttribute('href') || '',
      imageFit: getComputedStyle(document.querySelector('[role="dialog"] [data-slot="current"] img[data-lightbox-media]')).objectFit,
    }));
    if (!relatedArtLightboxState.title.includes('полный арт')
      || !relatedArtLightboxState.description.includes('CARD_QA_TOKEN_1, CARD_QA_TOKEN_2')
      || !relatedArtLightboxState.description.includes('3000×4000')
      || relatedArtLightboxState.source !== 'https://example.test/wiki/file/shared'
      || relatedArtLightboxState.imageFit !== 'contain') {
      failures.push(`constructed related full-art lightbox [${device}]: wiki metadata or uncropped media regressed (${JSON.stringify(relatedArtLightboxState)})`);
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('[role="dialog"]', { hidden: true });
    await page.waitForFunction(() => document.activeElement?.closest('.constructed-card-detail__gallery'));
    const constructedDetailViolationCount = await auditAccessibility(page, `constructed card detail [${device}]`, '.constructed-card-detail');
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'auto' }));
    await page.screenshot({ path: `${OUT}/constructed-card-detail-${device}.png`, fullPage: false });
    if (runtimeErrors.length) failures.push(`admin dashboard [${device}]: ${runtimeErrors.join(' | ')}`);
    await page.screenshot({ path: `${OUT}/admin-dashboard-${device}.png`, fullPage: false });
    console.log(`✓ all 16 admin sections plus profile/standard panels [${device}] interactions + axe (${violationCount + articlesViolationCount + translationsViolationCount + mechanicTranslationsViolationCount + standardOpsViolationCount + galleryViolationCount + boostyViolationCount + telegramViolationCount + mailingViolationCount + contestsViolationCount + usersViolationCount + previouslyUncoveredViolationCount + profileViolationCount + profileTourViolationCount + archetypeViolationCount + archetypeTourViolationCount + standardMetaViolationCount + standardMetaTourViolationCount + standardMatchupsTourViolationCount + viciousGoldViolationCount + viciousGoldTourViolationCount + constructedCardsViolationCount + constructedTourViolationCount + constructedDetailViolationCount + constructedDetailTourViolationCount} violations)`);
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      body: document.body?.innerText.slice(0, 320).replace(/\s+/g, ' ') || 'empty body',
      stats: [...document.querySelectorAll('.admin-stat-grid > div')].map(element => ({
        value: element.querySelector('strong')?.textContent?.trim() || '',
        detail: element.querySelector('small')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      })),
      url: window.location.href,
    })).catch(() => ({ body: 'unavailable body', stats: [], url: page.url() }));
    failures.push(`admin dashboard [${device}]: ${error.message}; runtime: ${runtimeErrors.join(' | ') || 'none'}; state: ${JSON.stringify(diagnostic)}`);
  } finally {
    await page.close();
  }
}

// The card dossier also needs a wide-screen check because rendered deck images
// must not float inside oversized 600px columns.
{
  const page = await createQaPage();
  const runtimeErrors = collectRuntimeErrors(page);
  await page.setViewport({ width: 2048, height: 1152, deviceScaleFactor: 1 });
  await mockApplicationApi(page, { authenticated: true, admin: true, adminState: {} });
  // The wide check is about the Deckview pictures: the «Картинки» deck view.
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('hp:deck-layout', 'images'); } catch { /* storage is optional */ } });
  try {
    await page.goto(`${BASE}/standard/cards/standard/CARD_QA_1`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.constructed-card-detail__decks', { timeout: 20_000 });
    await page.$eval('.constructed-card-detail__decks', element => element.scrollIntoView({ block: 'start' }));
    await page.waitForFunction(() => document.querySelectorAll(
      '.constructed-card-detail__deck-grid .deck-render-preview[data-render-state="ready"]',
    ).length === 3);
    const wideDeckState = await page.evaluate(() => {
      const grid = document.querySelector('.constructed-card-detail__deck-grid');
      const gridRect = grid?.getBoundingClientRect();
      const cards = [...document.querySelectorAll('.constructed-card-detail__deck')];
      const firstCard = cards[0]?.getBoundingClientRect();
      const firstImage = document.querySelector('.constructed-card-detail__deck-list .deck-render-preview__image img')?.getBoundingClientRect();
      const titles = [...document.querySelectorAll('.constructed-card-detail__deck-copy h3')].map(element => element.textContent?.trim() || '');
      return {
        columns: getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length,
        cardWidth: firstCard?.width ?? 0,
        imageWidth: firstImage?.width ?? 0,
        previews: document.querySelectorAll('.constructed-card-detail__deck-grid .deck-render-preview[data-render-state="ready"]').length,
        centered: Math.abs(((cards[0]?.getBoundingClientRect().left ?? 0) - (gridRect?.left ?? 0)) - ((gridRect?.right ?? 0) - (cards.at(-1)?.getBoundingClientRect().right ?? 0))) < 3,
        titles,
        errors: document.querySelectorAll('.constructed-card-detail__deck-list-state button, .deck-render-preview__retry').length,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    });
    if (wideDeckState.columns !== 3 || wideDeckState.cardWidth > 432 || wideDeckState.imageWidth < wideDeckState.cardWidth * 0.9
      || wideDeckState.previews !== 3
      || !wideDeckState.centered || wideDeckState.titles.some(title => /Control|Face|Warrior|Hunter/i.test(title))
      || wideDeckState.errors || wideDeckState.overflow || runtimeErrors.length) {
      failures.push(`constructed card decks [2048px]: wide alignment, translation or stability regressed (${JSON.stringify(wideDeckState)}; ${runtimeErrors.join(' | ')})`);
    }
    await page.screenshot({ path: `${OUT}/constructed-card-decks-wide.png`, fullPage: false });
    console.log('✓ constructed card rendered deck grid [2048px] alignment + translations');
  } catch (error) {
    failures.push(`constructed card decks [2048px]: ${error.message}`);
  } finally {
    await page.evaluate(() => { try { localStorage.removeItem('hp:deck-layout'); } catch { /* storage is optional */ } }).catch(() => {});
    await page.close();
  }
}

// The two Standard analytics workspaces must remain fully usable on both the
// narrowest supported phone and a larger modern handset, not only at 390px.
for (const width of [320, 430]) {
  const page = await createQaPage();
  const runtimeErrors = collectRuntimeErrors(page);
  await page.setViewport({ width, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await mockApplicationApi(page, { authenticated: true, admin: true, adminState: {} });
  try {
    await page.goto(`${BASE}/standard/archetypes`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    // The catalog remounts with the full view once the account is known.
    await waitForAuthenticatedShell(page);
    await page.waitForSelector('.archetype-row', { timeout: 20_000 });
    const metaNarrowLayout = await page.evaluate(() => {
      const root = document.querySelector('.archetypes-page');
      const hero = document.querySelector('.traditional-mode-banner');
      const search = document.querySelector('.archetypes-search input');
      const formatButtons = [...document.querySelectorAll('.archetypes-format-switch a')];
      return {
        rootOverflow: (root?.scrollWidth ?? 0) > (root?.clientWidth ?? 0) + 1,
        documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        heroHeight: hero?.getBoundingClientRect().height ?? 0,
        searchFontSize: search ? parseFloat(getComputedStyle(search).fontSize) : 0,
        smallestFormatTarget: Math.min(...formatButtons.map(button => button.getBoundingClientRect().height)),
        rows: document.querySelectorAll('.archetype-row').length,
      };
    });
    const metaNarrowState = { ...metaNarrowLayout, smallestOpenTarget: await smallestArchetypeOpenTarget(page) };
    if (metaNarrowState.rootOverflow || metaNarrowState.documentOverflow || metaNarrowState.heroHeight > 620
      || metaNarrowState.searchFontSize < 16 || metaNarrowState.smallestFormatTarget < 44
      || metaNarrowState.smallestOpenTarget < 42 || metaNarrowState.rows !== qaArchetypeItems.length) {
      failures.push(`archetype catalog [${width}px]: narrow mobile layout regressed (${JSON.stringify(metaNarrowState)})`);
    }
    await auditArchetypeCatalog(page, `archetype catalog narrow ${width}px`);
    await page.screenshot({ path: `${OUT}/archetype-catalog-${width}px.png`, fullPage: false });

    await page.goto(`${BASE}/standard/vicious-gold`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.vsgold-tier .arena-tier-badge', { timeout: 20_000 });
    const viciousNarrowState = await page.evaluate(() => {
      const root = document.querySelector('.vsgold');
      const hero = document.querySelector('.traditional-mode-banner');
      const navTargets = [...document.querySelectorAll('.vsgold-report__contents a, .vsgold-power__ranks button')];
      const inputs = [...document.querySelectorAll('.vsgold-decks__tools input, .vsgold-decks__tools select, .vsgold-power__controls select')];
      const classTargets = [...document.querySelectorAll('.vsgold-classbars button')];
      return {
        rootOverflow: (root?.scrollWidth ?? 0) > (root?.clientWidth ?? 0) + 1,
        documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        heroHeight: hero?.getBoundingClientRect().height ?? 0,
        smallestNavTarget: Math.min(...navTargets.map(target => target.getBoundingClientRect().height)),
        classTargetCount: classTargets.length,
        smallestClassTarget: Math.min(...classTargets.map(target => target.getBoundingClientRect().height)),
        smallestInputFont: Math.min(...inputs.map(input => parseFloat(getComputedStyle(input).fontSize))),
      };
    });
    if (viciousNarrowState.rootOverflow || viciousNarrowState.documentOverflow || viciousNarrowState.heroHeight > 390
      || viciousNarrowState.classTargetCount < 1 || viciousNarrowState.smallestNavTarget < 44 || viciousNarrowState.smallestClassTarget < 44
      || viciousNarrowState.smallestInputFont < 16) {
      failures.push(`vicious gold [${width}px]: narrow mobile layout regressed (${JSON.stringify(viciousNarrowState)})`);
    }
    await page.click('.vsgold-report__contents a[href="#vsgold-power"]');
    await new Promise(resolve => setTimeout(resolve, 300));
    await auditAccessibility(page, `vicious gold narrow ${width}px`, '.vsgold');
    await page.screenshot({ path: `${OUT}/vicious-gold-power-${width}px.png`, fullPage: false });

    await page.goto(`${BASE}/admin?section=standard-data`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.admin-parser-control', { timeout: 20_000 });
    await page.waitForSelector('.admin-parser-audit__entry', { timeout: 20_000 });
    // Audit and schedule load independently; an audit entry does not mean schedule controls are ready.
    await page.waitForSelector('.admin-parser-schedule__rules summary', { visible: true, timeout: 20_000 });
    await page.waitForSelector('.admin-parser-schedule__state', { visible: true, timeout: 20_000 });
    await page.click('.admin-parser-audit__details summary');
    const parserControlNarrowState = await page.evaluate(() => {
      const root = document.querySelector('.admin-parser-control');
      const reasonInput = document.querySelector('.admin-parser-run-actions input');
      const scheduleSummary = document.querySelector('.admin-parser-schedule__rules summary');
      const scheduleState = document.querySelector('.admin-parser-schedule__state');
      const auditSummary = document.querySelector('.admin-parser-audit__details summary');
      return {
        rootOverflow: (root?.scrollWidth ?? 0) > (root?.clientWidth ?? 0) + 1,
        documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        reasonInputFontSize: reasonInput ? parseFloat(getComputedStyle(reasonInput).fontSize) : 0,
        scheduleSummaryHeight: scheduleSummary?.getBoundingClientRect().height ?? 0,
        scheduleStateText: scheduleState?.textContent?.trim() ?? '',
        auditSummaryHeight: auditSummary?.getBoundingClientRect().height ?? 0,
      };
    });
    if (parserControlNarrowState.rootOverflow || parserControlNarrowState.documentOverflow
      || parserControlNarrowState.reasonInputFontSize < 16 || parserControlNarrowState.scheduleSummaryHeight < 44
      || parserControlNarrowState.auditSummaryHeight < 44 || parserControlNarrowState.scheduleStateText !== 'Активен') {
      failures.push(`admin parser control [${width}px]: mobile containment or touch inputs regressed (${JSON.stringify(parserControlNarrowState)})`);
    }
    await auditAccessibility(page, `admin parser control narrow ${width}px`, '.admin-parser-control');
    await page.screenshot({ path: `${OUT}/admin-parser-control-${width}px.png`, fullPage: false });
    if (runtimeErrors.length) failures.push(`standard mobile analytics [${width}px]: ${runtimeErrors.join(' | ')}`);
    console.log(`✓ Standard analytics and parser control mobile adaptation [${width}px] interactions + axe`);
  } catch (error) {
    failures.push(`Standard analytics mobile adaptation [${width}px]: ${error.message}`);
  } finally {
    await page.close();
  }
}

// Reflow and operating-system accessibility modes. A 640 CSS-pixel viewport
// is the layout width of a 1280-pixel desktop viewport at 200% zoom.
{
  const page = await createQaPage();
  await page.setViewport({ width: 640, height: 900, deviceScaleFactor: 2 });
  await mockApplicationApi(page, { authenticated: true, admin: true, adminState: {} });
  const client = await page.createCDPSession();
  try {
    await client.send('Emulation.setEmulatedMedia', {
      media: 'screen',
      features: [
        { name: 'forced-colors', value: 'active' },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    await page.goto(`${BASE}/classes`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await waitForMeaningfulPage(page, 'Паладин');
    await page.waitForSelector('.arena-app-winrates');
    await page.focus('.arena-skip-link');
    const state = await page.evaluate(() => {
      const skip = document.querySelector('.arena-skip-link');
      const style = getComputedStyle(skip);
      return {
        forcedColors: matchMedia('(forced-colors: active)').matches,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        transitionSeconds: Math.max(...style.transitionDuration.split(',').map(value => parseFloat(value) || 0)),
        focusOutlineWidth: parseFloat(style.outlineWidth) || 0,
        focusOutlineStyle: style.outlineStyle,
      };
    });
    if (!state.forcedColors || !state.reducedMotion) failures.push('accessibility media: Chromium did not activate the requested modes');
    if (state.scrollWidth > state.clientWidth + 1) failures.push(`200% reflow: horizontal overflow ${state.scrollWidth} > ${state.clientWidth}`);
    if (state.transitionSeconds > 0.001) failures.push(`reduced motion: skip-link transition still lasts ${state.transitionSeconds}s`);
    if (state.focusOutlineWidth < 2 || state.focusOutlineStyle === 'none') failures.push('forced colors: focused skip link has no durable outline');
    const violationCount = await auditAccessibility(page, '/classes [200% reflow + forced colors + reduced motion]');
    await page.goto(`${BASE}/admin?section=standard-data`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.admin-parser-control', { timeout: 20_000 });
    await page.waitForSelector('.admin-parser-audit__entry', { timeout: 20_000 });
    // The schedule panel loads independently of the audit log.
    await page.waitForSelector('.admin-parser-schedule__state', { timeout: 20_000 });
    await page.click('.admin-parser-audit__details summary');
    const parserControlReflow = await page.evaluate(() => {
      const root = document.querySelector('.admin-parser-control');
      const reasonInput = document.querySelector('.admin-parser-run-actions input');
      const scheduleSummary = document.querySelector('.admin-parser-schedule__rules summary');
      const scheduleState = document.querySelector('.admin-parser-schedule__state');
      const auditSummary = document.querySelector('.admin-parser-audit__details summary');
      return {
        rootOverflow: (root?.scrollWidth ?? 0) > (root?.clientWidth ?? 0) + 1,
        documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        reasonInputFontSize: reasonInput ? parseFloat(getComputedStyle(reasonInput).fontSize) : 0,
        scheduleSummaryHeight: scheduleSummary?.getBoundingClientRect().height ?? 0,
        scheduleStateText: scheduleState?.textContent?.trim() ?? '',
        auditSummaryHeight: auditSummary?.getBoundingClientRect().height ?? 0,
      };
    });
    if (parserControlReflow.rootOverflow || parserControlReflow.documentOverflow
      || parserControlReflow.reasonInputFontSize < 16 || parserControlReflow.scheduleSummaryHeight < 44
      || parserControlReflow.auditSummaryHeight < 44 || parserControlReflow.scheduleStateText !== 'Активен') {
      failures.push(`admin parser control [200% reflow]: containment or touch inputs regressed (${JSON.stringify(parserControlReflow)})`);
    }
    await auditAccessibility(page, 'admin parser control [200% reflow + forced colors + reduced motion]', '.admin-parser-control');
    console.log(`✓ 200% reflow, forced colors and reduced motion (${violationCount} axe violations)`);
  } catch (error) {
    failures.push(`accessibility media and reflow: ${error.message}`);
  } finally {
    await client.detach().catch(() => {});
    await page.close();
  }
}

// Guest access must render the themed paywall instead of leaking private data.
{
  const page = await createQaPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await mockApplicationApi(page, { authenticated: false });
  try {
    await page.goto(`${BASE}/classes`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.arena-paywall', { visible: true, timeout: 20_000 });
    const state = await page.$eval('.arena-paywall', element => {
      const preview = element.querySelector('.arena-paywall__preview');
      const dialog = element.querySelector('.arena-paywall__dialog');
      return {
        text: element.textContent || '',
        previewInert: preview?.hasAttribute('inert') || false,
        previewHidden: preview?.getAttribute('aria-hidden') === 'true',
        landmark: dialog?.tagName || '',
        purchaseLinks: element.querySelectorAll('.arena-paywall__purchase-options a').length,
      };
    });
    if (!state.text.includes('подпис')) failures.push('/classes [guest]: paywall copy is missing');
    if (!state.previewInert || !state.previewHidden) failures.push('/classes [guest]: private preview is exposed to interaction or assistive technology');
    if (state.landmark !== 'SECTION') failures.push(`/classes [guest]: paywall must be a section, got ${state.landmark || 'nothing'}`);
    if (state.purchaseLinks !== 2) failures.push(`/classes [guest]: expected 2 purchase links, got ${state.purchaseLinks}`);
    const violationCount = await auditAccessibility(page, '/classes [mobile guest]');
    console.log(`✓ /classes [mobile guest] paywall + axe (${violationCount} violations)`);
  } catch (error) {
    failures.push(`/classes [mobile guest]: ${error.message}`);
  } finally {
    await page.close();
  }
}

// Traditional analytics require Diamond, while the card catalog stays public
// and locks only its statistical fields.
for (const path of ['/standard/meta']) {
  const page = await createQaPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await mockApplicationApi(page, { authenticated: false });
  try {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    // The meta page of a guest is the subscriber's page with locks in place of the paid parts (no gate block).
    const metaGuest = path === '/standard/meta';
    await page.waitForSelector(metaGuest ? '.standard-meta-card' : '.arena-paywall', { visible: true, timeout: 20_000 });
    const state = await page.evaluate(() => ({
      diamond: document.querySelector('.arena-paywall, .arena-inline-paywall')?.textContent?.includes('Алмаз')
        || document.querySelector('[aria-label*="по подписке"]') !== null,
      previewProtected: Boolean(
        document.querySelector('.arena-paywall__preview')?.hasAttribute('inert')
        || document.querySelector('[aria-label*="по подписке"]'),
      ),
      standardLinks: document.querySelectorAll('a[href^="/standard/"]').length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    if (!state.diamond || !state.previewProtected || state.standardLinks < 4 || state.overflow) {
      failures.push(`${path} [mobile guest]: Diamond paywall regressed (${JSON.stringify(state)})`);
    }
    await auditAccessibility(page, `${path} [mobile guest]`);
    await page.screenshot({ path: `${OUT}/${path.includes('vicious') ? 'vicious-gold' : 'standard-meta'}-diamond-paywall-mobile.png`, fullPage: false });
    console.log(`✓ ${path} [mobile guest] Diamond paywall + axe`);
  } catch (error) {
    failures.push(`${path} [mobile guest]: ${error.message}`);
  } finally {
    await page.close();
  }
}

// The Vicious Gold report of a guest (#656) is the subscriber's report on the open frame: a lock stands in place of
// every paid value and opens the Standard (Diamond) offer; there is no gate.
{
  const page = await createQaPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await mockApplicationApi(page, { authenticated: false });
  try {
    await page.goto(`${BASE}/standard/vicious-gold`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.vsgold[data-locked] .vsgold-deck-row', { visible: true, timeout: 20_000 });
    for (let attempt = 0; attempt < 20 && !(await page.$('[data-testid="arena-paid-offer"]')); attempt += 1) {
      await page.click('button[aria-label^="Лидер Power Tier: по подписке"]');
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    const state = await page.evaluate(() => ({
      gate: Boolean(document.querySelector('.arena-paywall')),
      diamond: document.querySelector('[data-testid="arena-paid-offer"]')?.textContent?.includes('Алмаз') || false,
      locks: document.querySelectorAll('.vsgold [aria-label*="по подписке"]').length,
      standardLinks: document.querySelectorAll('a[href^="/standard/"]').length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    if (state.gate || !state.diamond || state.locks < 4 || state.standardLinks < 4 || state.overflow) {
      failures.push(`/standard/vicious-gold [mobile guest]: locked open frame regressed (${JSON.stringify(state)})`);
    }
    await page.keyboard.press('Escape');
    await auditAccessibility(page, '/standard/vicious-gold [mobile guest]');
    await page.screenshot({ path: `${OUT}/vicious-gold-guest-locks-mobile.png`, fullPage: false });
    console.log('✓ /standard/vicious-gold [mobile guest] locked open frame + Diamond offer + axe');
  } catch (error) {
    failures.push(`/standard/vicious-gold [mobile guest]: ${error.message}`);
  } finally {
    await page.close();
  }
}

{
  const page = await createQaPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await mockApplicationApi(page, { authenticated: false });
  try {
    await page.goto(`${BASE}/standard/cards`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.constructed-cards__gallery-card', { visible: true, timeout: 20_000 });
    await page.click('.constructed-cards__advanced-toggle');
    await page.click('[data-tour-id="cards-sort"] .constructed-cards__filter-trigger');
    await page.waitForSelector('[data-tour-id="cards-sort"] [role="listbox"]', { visible: true, timeout: 5_000 });
    const state = await page.evaluate(() => ({
      fullPaywall: Boolean(document.querySelector('.arena-paywall')),
      lockedBadge: document.querySelector('.constructed-cards__beta')?.textContent?.includes('Алмаз') || false,
      lockedSorts: [...document.querySelectorAll('[data-tour-id="cards-sort"] [role="option"][aria-disabled="true"]')]
        .filter(option => option.textContent?.includes('Алмаз')).length,
      defaultSort: document.querySelector('[data-tour-id="cards-sort"] .constructed-cards__filter-value')?.textContent?.trim() || '',
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    await page.keyboard.press('Escape');
    if (state.fullPaywall || state.lockedSorts !== 3 || state.defaultSort !== 'Новые дополнения' || state.overflow) {
      failures.push(`/standard/cards [mobile guest]: partial statistics paywall regressed (${JSON.stringify(state)})`);
    }
    await page.type('.global-search input', 'контроль');
    await page.waitForSelector('.global-search-result', { visible: true, timeout: 10_000 });
    const globalPaywallState = await page.evaluate(() => ({
      articleLocked: Boolean(document.querySelector('.global-search-result svg[aria-label="Нужна подписка"]')),
      cardStatsLocked: Boolean(document.querySelector('.global-search-result__diamond')),
    }));
    if (!globalPaywallState.articleLocked || !globalPaywallState.cardStatsLocked) {
      failures.push(`/standard/cards [mobile guest]: global search paywall regressed (${JSON.stringify(globalPaywallState)})`);
    }
    await auditAccessibility(page, '/standard/cards [mobile guest]');
    await page.screenshot({ path: `${OUT}/constructed-cards-guest-stat-lock-mobile.png`, fullPage: false });
    console.log('✓ /standard/cards [mobile guest] public catalog + locked statistics + axe');
  } catch (error) {
    failures.push(`/standard/cards [mobile guest]: ${error.message}`);
  } finally {
    await page.close();
  }
}

// The card page's statistics block: no overflow at any width, controls stacked on a phone and level on a
// desktop, plain metric names with printed explanations, digits in the body face, and a visible focus ring.
for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900, deviceScaleFactor: 1 }],
  ['laptop', { width: 1280, height: 800, deviceScaleFactor: 1 }],
  ['mobile', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
]) {
  const page = await createQaPage();
  await page.setViewport(viewport);
  await mockApplicationApi(page, { authenticated: true });
  const label = `constructed card statistics [${device}]`;
  const runtimeErrors = collectRuntimeErrors(page);
  try {
    await page.goto(`${BASE}/standard/cards/standard/CARD_QA_1`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    const loadedRows = '.constructed-card-detail__statistics .constructed-cards__stats[data-stats-mode="full"] > div';
    await page.waitForSelector(loadedRows, { timeout: 20_000 });
    const verify = async step => {
      for (const problem of cardStatisticsProblems(await inspectCardStatistics(page), device)) failures.push(`${label} ${step}: ${problem}`);
    };
    await verify('opened');
    await page.click('.constructed-card-detail__statistics-format button:nth-child(2)');
    await page.waitForFunction(() => document.querySelector('.constructed-card-detail__statistics-format button:nth-child(2)')?.getAttribute('aria-pressed') === 'true');
    await page.waitForSelector(loadedRows, { timeout: 20_000 });
    await verify('after Standard → Wild');
    await chooseCardStatisticsOption(page, 'Ранг');
    await page.waitForSelector(loadedRows, { timeout: 20_000 });
    await verify('after the rank change');
    await chooseCardStatisticsOption(page, 'Период');
    await page.waitForSelector(loadedRows, { timeout: 20_000 });
    await verify('after the period change');
    if (device === 'desktop') {
      // Keyboard reaches the switch and draws a ring on it. The period select hands focus back to its trigger on
      // the next frame; moving focus before that would be undone.
      await page.waitForFunction(() => document.activeElement?.matches('.constructed-card-detail__statistics-controls .constructed-cards__filter-trigger'), { timeout: 5_000 });
      await page.focus('.constructed-card-detail__statistics-format button:first-child');
      await page.keyboard.press('Tab');
      const focus = await page.evaluate(() => {
        const active = document.activeElement;
        const style = active ? getComputedStyle(active) : null;
        return { inSwitch: Boolean(active?.closest('.constructed-card-detail__statistics-format')), visible: active?.matches(':focus-visible') ?? false,
          outline: style?.outlineStyle, outlineWidth: style?.outlineWidth, ring: style?.boxShadow ?? 'none' };
      });
      if (!focus.inSwitch || !focus.visible || focus.outline === 'none' || parseFloat(focus.outlineWidth) < 2 || focus.ring === 'none') {
        failures.push(`${label}: the format switch shows no keyboard focus ring (${JSON.stringify(focus)})`);
      }
      await page.screenshot({ path: `${OUT}/constructed-card-statistics-focus-${device}.png`, fullPage: false });
    }
    await page.evaluate(() => document.querySelector('.constructed-card-detail__statistics')?.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `${OUT}/constructed-card-statistics-${device}.png`, fullPage: false });
    await auditAccessibility(page, label, '.constructed-card-detail__statistics');
    if (runtimeErrors.length) failures.push(`${label}: ${runtimeErrors.join('; ')}`);
    console.log(`✓ ${label}: fit, level controls, names, digits, focus + axe`);
  } catch (error) {
    failures.push(`${label}: ${error.message}`);
  } finally {
    await page.close();
  }
  // The same slice without access: the same block, the open numbers in it and a lock on every paid place.
  const guest = await createQaPage();
  await guest.setViewport(viewport);
  await mockApplicationApi(guest, { authenticated: false });
  try {
    await guest.goto(`${BASE}/standard/cards/standard/CARD_QA_1`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await guest.waitForSelector('.constructed-card-detail__statistics .constructed-cards__stats[data-stats-mode="locked"] .paid-lock', { visible: true, timeout: 20_000 });
    const locked = await guest.evaluate(() => {
      const block = document.querySelector('.constructed-card-detail__statistics');
      const frame = block.getBoundingClientRect();
      // Six paid rows; rank and period are the subscriber's selects (the open slice, Platinum · last day: no lock mark).
      const locks = [...block.querySelectorAll('.paid-lock, .paid-filter-lock')];
      return {
        blockOverflow: block.scrollWidth - block.clientWidth,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        rows: block.querySelectorAll('.constructed-cards__stats > div').length,
        locks: locks.length,
        lockedChoices: block.querySelectorAll('.constructed-cards__filter-lock').length,
        locksInside: locks.every(lock => { const box = lock.getBoundingClientRect(); return box.left >= frame.left - 1 && box.right <= frame.right + 1; }),
        oldPaywall: Boolean(block.querySelector('.constructed-cards__stats-lock, .constructed-card-detail__statistics-blur')),
      };
    });
    if (locked.blockOverflow > 0 || locked.pageOverflow > 0 || locked.rows !== 9 || locked.locks !== 6 || locked.lockedChoices !== 0 || !locked.locksInside || locked.oldPaywall) {
      failures.push(`${label} without access: the locked block regressed (${JSON.stringify(locked)})`);
    }
    await guest.evaluate(() => document.querySelector('.constructed-card-detail__statistics')?.scrollIntoView({ block: 'center' }));
    await guest.screenshot({ path: `${OUT}/constructed-card-statistics-locked-${device}.png`, fullPage: false });
  } catch (error) {
    failures.push(`${label} without access: ${error.message}`);
  } finally {
    await guest.close();
  }
}

// Locked Battlegrounds routes must load their route shell skin even though the
// paywall deliberately prevents the heavy data component from mounting.
for (const [device, viewport] of [
  ['desktop', { width: 1280, height: 800, deviceScaleFactor: 1 }],
  ['mobile', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
]) {
  const page = await createQaPage();
  await page.setViewport(viewport);
  await mockApplicationApi(page, { authenticated: false });
  try {
    await page.goto(`${BASE}/library`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.arena-app-battlegrounds .bg-library-locks', { visible: true, timeout: 20_000 });
    const surface = await page.evaluate(() => {
      const app = document.querySelector('.arena-app-battlegrounds');
      const workspace = document.querySelector('.arena-workspace');
      const main = document.querySelector('.arena-main');
      const content = document.querySelector('.arena-content');
      const style = element => getComputedStyle(element);
      return {
        appBackground: style(app).backgroundImage,
        appVeilBackground: getComputedStyle(app, '::after').backgroundImage,
        workspaceBackground: style(workspace).backgroundColor,
        workspaceImage: style(workspace).backgroundImage,
        mainBackground: style(main).backgroundColor,
        mainImage: style(main).backgroundImage,
        contentBackground: style(content).backgroundImage,
      };
    });
    const prefix = `/library [${device} guest]`;
    if (!hasParchmentTexture(surface.appBackground)) failures.push(`${prefix}: BG route shell parchment is missing`);
    if (surface.appVeilBackground !== 'none') failures.push(`${prefix}: legacy blue shell veil remains above the parchment`);
    if (surface.workspaceBackground !== 'rgba(0, 0, 0, 0)' || surface.workspaceImage !== 'none') failures.push(`${prefix}: workspace paints a white frame`);
    if (surface.mainBackground !== 'rgba(0, 0, 0, 0)' || surface.mainImage !== 'none') failures.push(`${prefix}: main canvas paints a white frame`);
    if (!hasParchmentTexture(surface.contentBackground)) failures.push(`${prefix}: content parchment does not cover the locked route`);
    await page.screenshot({ path: `${OUT}/library-guest-${device}.png`, fullPage: true });
    const violationCount = await auditAccessibility(page, prefix);
    console.log(`✓ ${prefix} continuous parchment + axe (${violationCount} violations)`);
  } catch (error) {
    failures.push(`/library [${device} guest]: ${error.message}`);
  } finally {
    await page.close();
  }
}

// Public auth keeps one material owner across login, registration and reset.
for (const [device, viewport] of [
  ['desktop', { width: 1280, height: 800, deviceScaleFactor: 1 }],
  ['mobile', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }],
]) {
  const page = await createQaPage();
  const runtimeErrors = collectRuntimeErrors(page);
  await page.setViewport(viewport);
  await mockApplicationApi(page, { authenticated: false });
  try {
    await page.goto(`${BASE}/?login`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.login-card', { visible: true, timeout: 20_000 });
    await page.waitForSelector('.login-provider-grid', { visible: true, timeout: 10_000 });
    const loginState = await page.evaluate(() => {
      const card = document.querySelector('.login-card');
      const input = document.querySelector('.login-field input');
      // Links inside the legal sentence are inline text links, exempt from target size.
      const actionable = [...document.querySelectorAll('.login-card :is(button, a)')]
        .filter(element => !element.closest('.login-legal'));
      const socialProviders = [...document.querySelectorAll('.login-provider')];
      const cardStyle = getComputedStyle(card);
      return {
        headings: [...document.querySelectorAll('h1')].map(heading => heading.textContent?.trim() || ''),
        background: cardStyle.backgroundColor,
        radius: cardStyle.borderRadius,
        inputHeight: input.getBoundingClientRect().height,
        smallestAction: Math.min(...actionable.map(element => element.getBoundingClientRect().height)),
        inlineOwners: document.querySelectorAll('.login-page [style]').length,
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        labelledFields: [...document.querySelectorAll('.login-field')].every(label => Boolean(label.querySelector(':scope > span'))),
        socialProviderCount: socialProviders.length,
        socialProvidersLabelled: socialProviders.every(provider => provider.textContent?.trim()
          && provider.getBoundingClientRect().height >= 44),
        socialIconsLoaded: socialProviders.every(provider => {
          const icon = provider.querySelector('img');
          return icon?.complete && icon.naturalWidth > 0;
        }),
        legalLinks: [...document.querySelectorAll('.login-legal a')].map(link => link.getAttribute('href')).join(),
      };
    });
    loginState.stylesheetLoaded = (await loadedCssOwners(page)).loginPanel;
    if (!loginState.stylesheetLoaded
      || loginState.headings.join('|') !== 'Вход в HearthPulse'
      || loginState.background !== 'rgb(251, 243, 220)'
      || loginState.radius !== '16px'
      || loginState.inputHeight < 48
      || loginState.smallestAction < 44
      || loginState.inlineOwners !== 0
      || loginState.horizontalOverflow
      || !loginState.labelledFields
      || loginState.socialProviderCount !== 5
      || !loginState.socialProvidersLabelled
      || !loginState.socialIconsLoaded
      || loginState.legalLinks !== '/terms/,/privacy/') {
      failures.push(`public auth [${device}]: material or geometry changed (${JSON.stringify(loginState)})`);
    }

    await page.evaluate(() => [...document.querySelectorAll('.login-mode-tab')]
      .find(button => button.textContent?.includes('Регистрация'))?.click());
    await page.waitForSelector('.login-consent');
    const registrationState = await page.evaluate(() => ({
      title: document.querySelector('h1')?.textContent?.trim() || '',
      name: Boolean(document.querySelector('input[autocomplete="name"]')),
      country: Boolean(document.querySelector('.login-field select')),
      consentHeight: document.querySelector('.login-consent')?.getBoundingClientRect().height || 0,
      // The newsletter is an optional choice, never a condition of registration.
      consentRequired: Boolean(document.querySelector('.login-consent input')?.required),
      consentChecked: Boolean(document.querySelector('.login-consent input')?.checked),
      activeMode: document.querySelector('.login-mode-tab[aria-pressed="true"]')?.textContent?.trim() || '',
    }));
    if (registrationState.title !== 'Регистрация в HearthPulse' || !registrationState.name || !registrationState.country
      || registrationState.consentHeight < 44 || registrationState.consentRequired || registrationState.consentChecked
      || registrationState.activeMode !== 'Регистрация') {
      failures.push(`public auth [${device}]: registration fields are incomplete (${JSON.stringify(registrationState)})`);
    }

    await page.evaluate(() => [...document.querySelectorAll('.login-mode-tab')]
      .find(button => button.textContent?.trim() === 'Вход')?.click());
    await page.click('.login-link-button--footer');
    await page.waitForFunction(() => document.querySelector('#login-card-title')?.textContent?.includes('Восстановление'));
    const resetState = await page.evaluate(() => ({
      title: document.querySelector('#login-card-title')?.textContent?.trim() || '',
      emailLabel: document.querySelector('.login-field > span')?.textContent?.trim() || '',
      returnTarget: document.querySelector('.login-link-button--footer')?.getBoundingClientRect().height || 0,
    }));
    if (!resetState.title.includes('Восстановление') || resetState.emailLabel !== 'Почта' || resetState.returnTarget < 44) {
      failures.push(`public auth [${device}]: reset mode changed (${JSON.stringify(resetState)})`);
    }

    await page.click('.login-link-button--footer');
    await page.type('.login-field input[type="email"]', 'qa@example.test');
    await page.type('.login-password-field input', 'qa-password');
    await page.click('.login-submit');
    await page.waitForFunction(() => document.querySelector('.login-message--err')?.textContent?.includes('Контрольная ошибка входа'));
    const messageState = await page.$eval('.login-message--err', element => ({
      role: element.getAttribute('role'),
      radius: getComputedStyle(element).borderRadius,
      color: getComputedStyle(element).color,
    }));
    if (messageState.role !== 'alert' || messageState.radius !== '10px' || messageState.color !== 'rgb(122, 20, 20)') {
      failures.push(`public auth [${device}]: error feedback changed (${JSON.stringify(messageState)})`);
    }
    const violationCount = await auditAccessibility(page, `public auth [${device}]`, '.login-page');
    if (runtimeErrors.length) failures.push(`public auth [${device}]: ${runtimeErrors.join(' | ')}`);
    await page.screenshot({ path: `${OUT}/public-auth-${device}.png`, fullPage: false });
    console.log(`✓ public auth login/register/reset [${device}] + axe (${violationCount} violations)`);
  } catch (error) {
    failures.push(`public auth [${device}]: ${error.message}`);
  } finally {
    await page.close();
  }
}

// The directories are in the document, so the page index works on
// the first click, before any section script loads. Its own page: a pointer
// click would change which focus the next block's keyboard checks see.
{
  const page = await createQaPage();
  await page.setViewport({ width: 1440, height: 900 });
  await mockApplicationApi(page, { authenticated: true });
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    const missingIndexTargets = await page.evaluate(() => ['#home-bg-heading', '#home-arena-directory-heading']
      .filter(target => !document.querySelector(`#root ${target}`)));
    if (missingIndexTargets.length) throw new Error(`targets missing from the document: ${missingIndexTargets.join(', ')}`);
    await page.click('.home-page-index a[href="#home-arena-directory-heading"]');
    await page.waitForFunction(() => {
      const top = document.getElementById('home-arena-directory-heading')?.getBoundingClientRect().top ?? -1;
      return top >= 0 && top < window.innerHeight;
    }, { timeout: 5_000 });
    console.log('✓ home page index reaches server-rendered sections on the first click');
  } catch (error) {
    failures.push(`home page index: ${error.message}`);
  } finally {
    await page.close();
  }
}

// Below-fold home chunks and the delayed prompt must remain independently usable.
{
  const page = await createQaPage();
  const runtimeErrors = collectRuntimeErrors(page);
  await page.setViewport({ width: 1440, height: 900 });
  await mockApplicationApi(page, { authenticated: true });
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    // Streaming server rendering can hold a section in a hidden chunk after the
    // application root until React reveals it, so wait for the revealed copy.
    await page.waitForSelector('#root .home-latest-articles', { visible: true });
    await page.waitForSelector('#root .home-bg-directory', { visible: true });
    await page.waitForSelector('#root .home-arena-directory', { visible: true });
    await page.waitForSelector('.arena-footer__link');
    const homeLandmarks = await page.evaluate(() => ({
      stage: Boolean(document.querySelector('.home-stage')),
      character: Boolean(document.querySelector('.home-stage__character img')),
      articles: Boolean(document.querySelector('.home-latest-articles')),
      battlegrounds: Boolean(document.querySelector('.home-bg-directory')),
      arena: Boolean(document.querySelector('.home-arena-directory')),
      community: Boolean(document.querySelector('.home-community')),
    }));
    if (Object.values(homeLandmarks).some(value => value === false)) {
      failures.push(`home landmarks: one or more primary elements disappeared (${JSON.stringify(homeLandmarks)})`);
    }
    const cssOwners = await loadedCssOwners(page, ['homeArena', 'homeBattlegrounds', 'homeArticles']);
    const homeCssState = {
      routeCssLoaded: cssOwners.routeParchment,
      deferredRoutesCssLoaded: cssOwners.deferredRoutes,
      arenaCss: cssOwners.homeArena,
      battlegroundsCss: cssOwners.homeBattlegrounds,
      articlesCss: cssOwners.homeArticles,
      supportCss: cssOwners.supportPrompt,
      footerCss: cssOwners.siteFooter,
      ...await page.evaluate(() => ({
        footerMarkup: Boolean(document.querySelector('.arena-footer')),
        footerLinks: [...document.querySelectorAll('.arena-footer__link[href^="/"]')].map(link => link.getAttribute('href')),
      })),
    };
    if (homeCssState.routeCssLoaded) failures.push('home lazy sections: route-only parchment CSS leaked into the initial home route');
    if (homeCssState.deferredRoutesCssLoaded) failures.push('home lazy sections: deferred route-owner CSS leaked into the initial home route');
    if (!homeCssState.arenaCss || !homeCssState.battlegroundsCss || !homeCssState.articlesCss) failures.push(`home lazy sections: one or more owner CSS chunks did not load (${JSON.stringify(homeCssState)})`);
    if (await page.$('.home-faq-zone, #faq-heading, .home-page-index a[href="#faq-heading"]')) {
      failures.push('home lazy sections: retired FAQ block or index link is still rendered');
    }
    if (!homeCssState.supportCss) failures.push('home lazy sections: support-prompt owner CSS did not load');
    if (!homeCssState.footerCss || !homeCssState.footerMarkup) failures.push('home lazy sections: site-footer owner or markup did not load');
    const expectedFooterLinks = [
      '/standard/',
      '/wild/',
      '/arena/',
      '/battlegrounds/',
      '/',
      '/classes/',
      '/tierlist/',
      '/legendaries/',
      '/articles/',
      '/gallery/',
      '/developers/api/',
      '/api/v1/openapi.json',
      '/privacy/',
      '/terms/',
    ];
    if (JSON.stringify(homeCssState.footerLinks) !== JSON.stringify(expectedFooterLinks)) {
      failures.push(`home lazy sections: canonical footer links are incomplete (${homeCssState.footerLinks.join(', ')})`);
    }
    const initiallyVisibleHomeSections = await page.$$eval(
      '.home-latest-articles, .home-bg-directory, .home-arena-directory, .home-community',
      elements => elements.map(element => ({
        classes: element.className,
        opacity: Number(getComputedStyle(element).opacity),
        visibility: getComputedStyle(element).visibility,
      })),
    );
    const hiddenHomeSection = initiallyVisibleHomeSections.find(section => section.opacity < 0.99 || section.visibility !== 'visible');
    if (hiddenHomeSection) {
      failures.push(`home sections: content is hidden before scrolling (${JSON.stringify(hiddenHomeSection)})`);
    }
    const desktopContentCanvas = await page.$eval('.arena-content-open', element => {
      const styles = getComputedStyle(element);
      return {
        maxWidth: styles.maxWidth,
        padding: styles.padding,
        border: styles.borderTopWidth,
        radius: styles.borderRadius,
        color: styles.color,
        backgroundColor: styles.backgroundColor,
        backgroundImage: styles.backgroundImage,
        shadow: styles.boxShadow,
        filter: styles.filter,
        backdrop: styles.backdropFilter,
      };
    });
    if (desktopContentCanvas.maxWidth !== '1480px'
      || desktopContentCanvas.padding !== '34.56px 38.88px 48px'
      || desktopContentCanvas.border !== '0px'
      || desktopContentCanvas.radius !== '0px'
      || desktopContentCanvas.color !== 'rgb(48, 37, 28)'
      || desktopContentCanvas.backgroundColor !== 'rgba(0, 0, 0, 0)'
      || desktopContentCanvas.backgroundImage !== 'none'
      || desktopContentCanvas.shadow !== 'none'
      || desktopContentCanvas.filter !== 'none'
      || desktopContentCanvas.backdrop !== 'none') {
      failures.push(`home content canvas: desktop contract changed (${JSON.stringify(desktopContentCanvas)})`);
    }
    const desktopHeading = await page.$eval('#root .home-latest-articles .home-section-heading', element => {
      const label = element.querySelector(':scope > div > span');
      const heading = element.querySelector('h2');
      const summary = element.querySelector(':scope > p');
      const shown = node => { const box = node?.getBoundingClientRect(); return Boolean(box && box.width > 0 && box.height > 0); };
      return {
        marginBottom: getComputedStyle(element).marginBottom,
        labelColor: label ? getComputedStyle(label).color : '',
        headingColor: heading ? getComputedStyle(heading).color : '',
        summaryShown: shown(summary),
        // Diagnostic only: the parchment theme is scoped by the shell surface.
        surface: document.querySelector('.arena-app-shell')?.className.match(/arena-app-(?!shell)[\w-]+/g) ?? [],
      };
    });
    if (desktopHeading.marginBottom !== '21.6px'
      || desktopHeading.labelColor !== 'rgb(123, 21, 27)'
      || desktopHeading.headingColor !== 'rgb(59, 42, 31)'
      || desktopHeading.summaryShown) {
      failures.push(`home headings: desktop parchment typography changed (${JSON.stringify(desktopHeading)})`);
    }
    const desktopArenaDirectory = await page.$eval('.home-arena-directory', element => {
      const headingRow = element.querySelector('.home-section-heading');
      const signLabel = element.querySelector('.home-arena-directory__sign > span');
      const signHeading = element.querySelector('.home-arena-directory__sign h2');
      const summary = element.querySelector('.home-section-heading > p');
      const shown = node => { const box = node?.getBoundingClientRect(); return Boolean(box && box.width > 0 && box.height > 0); };
      const links = element.querySelector('.home-arena-directory__links');
      const linkStyles = links ? getComputedStyle(links) : null;
      // One look for every tile: same title type and padding, no coloured inset rail.
      const tileLooks = new Set(Array.from(element.querySelectorAll('.home-arena-directory__link'), tile => {
        const title = tile.querySelector('strong');
        return [getComputedStyle(tile).padding, title ? getComputedStyle(title).font : ''].join('|');
      }));
      const insetRail = Array.from(element.querySelectorAll('.home-arena-directory__link'))
        .some(tile => getComputedStyle(tile).boxShadow.includes('inset'));
      return {
        tileLooks: tileLooks.size,
        insetRail,
        headingMargin: headingRow ? getComputedStyle(headingRow).marginBottom : '',
        labelColor: signLabel ? getComputedStyle(signLabel).color : '',
        labelSize: signLabel ? getComputedStyle(signLabel).fontSize : '',
        headingColor: signHeading ? getComputedStyle(signHeading).color : '',
        headingSize: signHeading ? getComputedStyle(signHeading).fontSize : '',
        summaryShown: shown(summary),
        gridGap: linkStyles?.gap || '',
        gridPadding: linkStyles?.padding || '',
        gridBorder: linkStyles?.borderTopWidth || '',
        gridBackground: linkStyles?.backgroundColor || '',
      };
    });
    if (desktopArenaDirectory.tileLooks !== 1
      || desktopArenaDirectory.insetRail
      || desktopArenaDirectory.headingMargin !== '16px'
      || desktopArenaDirectory.labelColor !== 'rgb(239, 197, 104)'
      || desktopArenaDirectory.labelSize !== '11px'
      || desktopArenaDirectory.headingColor !== 'rgb(255, 240, 200)'
      || desktopArenaDirectory.headingSize !== '29.6px'
      || desktopArenaDirectory.summaryShown
      || desktopArenaDirectory.gridGap !== '8.8px'
      || desktopArenaDirectory.gridPadding !== '11.2px'
      || desktopArenaDirectory.gridBorder !== '66px'
      || desktopArenaDirectory.gridBackground !== 'rgb(195, 167, 126)') {
      failures.push(`home Arena directory: desktop frame changed (${JSON.stringify(desktopArenaDirectory)})`);
    }
    const desktopBgDirectory = await page.$eval('.home-bg-directory', element => {
      const rootStyles = getComputedStyle(element);
      const headingRow = element.querySelector('.home-section-heading');
      const signLabel = element.querySelector('.home-bg-directory__sign > span');
      const signHeading = element.querySelector('.home-bg-directory__sign h2');
      const summary = element.querySelector('.home-section-heading > p');
      const shown = node => { const box = node?.getBoundingClientRect(); return Boolean(box && box.width > 0 && box.height > 0); };
      const links = element.querySelector('.home-bg-directory__links');
      const linkStyles = links ? getComputedStyle(links) : null;
      const featured = element.querySelector('.home-bg-directory__link[data-featured="true"]');
      const featuredStyles = featured ? getComputedStyle(featured) : null;
      const featuredLabel = featured?.querySelector('small');
      const tileLooks = new Set(Array.from(element.querySelectorAll('.home-bg-directory__link'), tile => {
        const title = tile.querySelector('strong');
        return [getComputedStyle(tile).padding, title ? getComputedStyle(title).font : ''].join('|');
      }));
      return {
        tileLooks: tileLooks.size,
        overflow: rootStyles.overflow,
        border: rootStyles.borderTopWidth,
        radius: rootStyles.borderRadius,
        color: rootStyles.color,
        backgroundImage: rootStyles.backgroundImage,
        shadow: rootStyles.boxShadow,
        headingMargin: headingRow ? getComputedStyle(headingRow).marginBottom : '',
        labelColor: signLabel ? getComputedStyle(signLabel).color : '',
        labelSize: signLabel ? getComputedStyle(signLabel).fontSize : '',
        headingColor: signHeading ? getComputedStyle(signHeading).color : '',
        headingSize: signHeading ? getComputedStyle(signHeading).fontSize : '',
        summaryShown: shown(summary),
        gridGap: linkStyles?.gap || '',
        gridPadding: linkStyles?.padding || '',
        gridBorder: linkStyles?.borderTopWidth || '',
        gridBackground: linkStyles?.backgroundColor || '',
        featuredHeight: featuredStyles?.minHeight || '',
        featuredRadius: featuredStyles?.borderRadius || '',
        featuredColor: featuredStyles?.color || '',
        featuredBackground: featuredStyles?.backgroundColor || '',
        featuredLabelShown: shown(featuredLabel),
      };
    });
    if (desktopBgDirectory.tileLooks !== 1
      || desktopBgDirectory.overflow !== 'visible'
      || desktopBgDirectory.border !== '0px'
      || desktopBgDirectory.radius !== '0px'
      || desktopBgDirectory.color !== 'rgb(48, 37, 28)'
      || desktopBgDirectory.backgroundImage !== 'none'
      || desktopBgDirectory.shadow !== 'none'
      || desktopBgDirectory.headingMargin !== '12.8px'
      || desktopBgDirectory.labelColor !== 'rgb(217, 185, 130)'
      || desktopBgDirectory.labelSize !== '11px'
      || desktopBgDirectory.headingColor !== 'rgb(255, 240, 200)'
      || desktopBgDirectory.headingSize !== '29.6px'
      || desktopBgDirectory.summaryShown
      || desktopBgDirectory.gridGap !== '8.8px'
      || desktopBgDirectory.gridPadding !== '11.2px'
      || desktopBgDirectory.gridBorder !== '66px'
      || desktopBgDirectory.gridBackground !== 'rgb(195, 167, 126)'
      || desktopBgDirectory.featuredHeight !== '0px'
      || desktopBgDirectory.featuredRadius !== '0px'
      || desktopBgDirectory.featuredColor !== 'rgb(62, 47, 35)'
      || desktopBgDirectory.featuredBackground !== 'rgba(255, 245, 218, 0.48)'
      || desktopBgDirectory.featuredLabelShown) {
      failures.push(`home Battlegrounds directory: desktop frame changed (${JSON.stringify(desktopBgDirectory)})`);
    }
    await page.evaluate(() => {
      const board = document.querySelector('.home-draft-orbit__board');
      if (!document.querySelector('.home-orbit-class__copy')) {
        const fixture = document.createElement('div');
        fixture.dataset.qaHomeOrbitFixture = 'true';
        fixture.className = 'home-orbit-class';
        fixture.setAttribute('aria-hidden', 'true');
        fixture.style.visibility = 'hidden';
        fixture.innerHTML = `
          <span class="home-orbit-class__icon"><img alt="" width="44" height="44"></span>
          <span class="home-orbit-class__copy"><small>Class</small><strong>Name</strong><b>50%</b></span>`;
        board?.append(fixture);
      }
      if (!document.querySelector('.home-orbit-empty')) {
        const emptyFixture = document.createElement('div');
        emptyFixture.dataset.qaHomeOrbitEmptyFixture = 'true';
        emptyFixture.className = 'home-orbit-empty';
        emptyFixture.setAttribute('aria-hidden', 'true');
        emptyFixture.style.visibility = 'hidden';
        board?.append(emptyFixture);
      }
    });
    const desktopShell = await page.$eval('.home-workbench', element => {
      const stage = element.querySelector('.home-stage');
      const stageLabelDot = element.querySelector('.home-stage__label > span');
      const pageHeading = element.querySelector('#draft-home-title');
      const action = element.querySelector('.home-action');
      const orbit = element.querySelector('.home-draft-orbit');
      const orbitCaption = element.querySelector('.home-draft-orbit__caption');
      const orbitClass = element.querySelector('[data-qa-home-orbit-fixture]') || element.querySelector('.home-orbit-class');
      const orbitIcon = element.querySelector('.home-orbit-class__icon');
      const orbitSmall = element.querySelector('.home-orbit-class__copy small');
      const orbitStrong = element.querySelector('.home-orbit-class__copy strong');
      const orbitValue = element.querySelector('.home-orbit-class__copy b');
      const firstSection = element.querySelector('.home-latest-articles');
      const stageStyles = stage ? getComputedStyle(stage) : null;
      const labelDotStyles = stageLabelDot ? getComputedStyle(stageLabelDot) : null;
      const actionStyles = action ? getComputedStyle(action) : null;
      const orbitStyles = orbit ? getComputedStyle(orbit) : null;
      const orbitClassStyles = orbitClass ? getComputedStyle(orbitClass) : null;
      const orbitIconStyles = orbitIcon ? getComputedStyle(orbitIcon) : null;
      return {
        gap: Number.parseFloat(getComputedStyle(element).gap),
        color: getComputedStyle(element).color,
        stageRadius: stageStyles?.borderRadius || '',
        stageAfterDisplay: stage ? getComputedStyle(stage, '::after').display : '',
        labelDotWidth: labelDotStyles?.width || '',
        labelDotHeight: labelDotStyles?.height || '',
        labelDotBorder: labelDotStyles?.borderTopWidth || '',
        headingWeight: getComputedStyle(pageHeading).fontWeight,
        actionMinHeight: actionStyles?.minHeight || '',
        actionRadius: actionStyles?.borderRadius || '',
        actionFontSize: actionStyles?.fontSize || '',
        actionShadow: actionStyles?.boxShadow || '',
        orbitRadius: orbitStyles?.borderRadius || '',
        orbitAfterDisplay: orbit ? getComputedStyle(orbit, '::after').display : '',
        orbitCaptionSpacing: orbitCaption ? Number.parseFloat(getComputedStyle(orbitCaption).letterSpacing) : Number.NaN,
        orbitBorderColor: orbitClassStyles?.borderTopColor || '',
        orbitClassRadius: orbitClassStyles?.borderRadius || '',
        orbitClassColor: orbitClassStyles?.color || '',
        orbitClassBackground: orbitClassStyles?.backgroundColor || '',
        orbitClassShadow: orbitClassStyles?.boxShadow || '',
        orbitIconBorderColor: orbitIconStyles?.borderTopColor || '',
        orbitIconBackground: orbitIconStyles?.backgroundColor || '',
        orbitSmallColor: orbitSmall ? getComputedStyle(orbitSmall).color : '',
        orbitStrongColor: orbitStrong ? getComputedStyle(orbitStrong).color : '',
        orbitValueColor: orbitValue ? getComputedStyle(orbitValue).color : '',
        sectionPaddingTop: firstSection ? Number.parseFloat(getComputedStyle(firstSection).paddingTop) : Number.NaN,
      };
    });
    const desktopStageLayout = await page.$eval('.home-stage', element => {
      const stageStyles = getComputedStyle(element);
      const copy = element.querySelector('.home-stage__copy');
      const label = element.querySelector('.home-stage__label');
      const labelDot = element.querySelector('.home-stage__label > span');
      const heading = element.querySelector('h1');
      const headingAccent = heading?.querySelector('span');
      const summary = element.querySelector('.home-stage__copy > p');
      const shown = node => { const box = node?.getBoundingClientRect(); return Boolean(box && box.width > 0 && box.height > 0); };
      const actions = element.querySelector('.home-stage__actions');
      const primary = element.querySelector('.home-action--primary');
      const secondary = element.querySelector('.home-action--secondary');
      const orbit = element.querySelector('.home-draft-orbit');
      const caption = element.querySelector('.home-draft-orbit__caption');
      const board = element.querySelector('.home-draft-orbit__board');
      const orbitClass = element.querySelector('[data-qa-home-orbit-fixture]') || element.querySelector('.home-orbit-class');
      const orbitIcon = orbitClass?.querySelector('.home-orbit-class__icon');
      const orbitImage = orbitIcon?.querySelector('img');
      const orbitAction = element.querySelector('.home-orbit-action');
      const orbitEmpty = element.querySelector('[data-qa-home-orbit-empty-fixture]') || element.querySelector('.home-orbit-empty');
      const pageIndex = element.closest('.home-workbench')?.querySelector('.home-page-index');
      const copyStyles = copy ? getComputedStyle(copy) : null;
      const headingStyles = heading ? getComputedStyle(heading) : null;
      const primaryStyles = primary ? getComputedStyle(primary) : null;
      const secondaryStyles = secondary ? getComputedStyle(secondary) : null;
      const orbitStyles = orbit ? getComputedStyle(orbit) : null;
      const boardStyles = board ? getComputedStyle(board) : null;
      const orbitClassStyles = orbitClass ? getComputedStyle(orbitClass) : null;
      return {
        gridColumns: stageStyles.gridTemplateColumns,
        gap: Number.parseFloat(stageStyles.gap),
        minHeight: stageStyles.minHeight,
        overflow: stageStyles.overflow,
        padding: stageStyles.padding,
        borderWidth: stageStyles.borderTopWidth,
        borderImageSource: stageStyles.borderImageSource,
        color: stageStyles.color,
        backgroundImage: stageStyles.backgroundImage,
        shadow: stageStyles.boxShadow,
        copyMaxWidth: copyStyles?.maxWidth || '',
        labelColor: label ? getComputedStyle(label).color : '',
        labelDotBackground: labelDot ? getComputedStyle(labelDot).backgroundColor : '',
        labelDotShadow: labelDot ? getComputedStyle(labelDot).boxShadow : '',
        headingMaxWidth: headingStyles?.maxWidth || '',
        headingMarginTop: headingStyles?.marginTop || '',
        headingColor: headingStyles?.color || '',
        headingSize: headingStyles?.fontSize || '',
        headingLineHeight: headingStyles?.lineHeight || '',
        headingShadow: headingStyles?.textShadow || '',
        headingAccent: headingAccent ? getComputedStyle(headingAccent).color : '',
        summaryShown: shown(summary),
        actionsMarginTop: actions ? getComputedStyle(actions).marginTop : '',
        primaryBorder: primaryStyles?.borderTopColor || '',
        primaryColor: primaryStyles?.color || '',
        primaryBackground: primaryStyles?.backgroundImage || '',
        secondaryBorder: secondaryStyles?.borderTopColor || '',
        secondaryColor: secondaryStyles?.color || '',
        secondaryBackground: secondaryStyles?.backgroundColor || '',
        orbitWidth: orbit?.getBoundingClientRect().width || 0,
        orbitMinHeight: orbitStyles?.minHeight || '',
        orbitAlignSelf: orbitStyles?.alignSelf || '',
        orbitPadding: orbitStyles?.padding || '',
        orbitBorder: orbitStyles?.borderTopWidth || '',
        orbitColor: orbitStyles?.color || '',
        orbitBackground: orbitStyles?.backgroundImage || '',
        orbitShadow: orbitStyles?.boxShadow || '',
        captionPosition: caption ? getComputedStyle(caption).position : '',
        captionColor: caption ? getComputedStyle(caption).color : '',
        captionTransform: caption ? getComputedStyle(caption).transform : '',
        boardPosition: boardStyles?.position || '',
        boardWidth: board?.getBoundingClientRect().width || 0,
        boardMinHeight: boardStyles?.minHeight || '',
        boardMargin: boardStyles?.margin || '',
        orbitClassPosition: orbitClassStyles?.position || '',
        orbitClassMinHeight: orbitClassStyles?.minHeight || '',
        orbitClassColumns: orbitClassStyles?.gridTemplateColumns || '',
        orbitClassPadding: orbitClassStyles?.padding || '',
        orbitClassTransform: orbitClassStyles?.transform || '',
        orbitIconSize: orbitIcon ? getComputedStyle(orbitIcon).width : '',
        orbitImageSize: orbitImage ? getComputedStyle(orbitImage).width : '',
        orbitActionPosition: orbitAction ? getComputedStyle(orbitAction).position : '',
        orbitEmptyPosition: orbitEmpty ? getComputedStyle(orbitEmpty).position : '',
        orbitEmptyWidth: orbitEmpty?.getBoundingClientRect().width || 0,
        pageIndexMarginTop: pageIndex ? getComputedStyle(pageIndex).marginTop : '',
      };
    });
    await page.evaluate(() => {
      document.querySelector('[data-qa-home-orbit-fixture]')?.remove();
      document.querySelector('[data-qa-home-orbit-empty-fixture]')?.remove();
    });
    if (Math.abs(desktopShell.gap - 74.88) > 0.1
      || desktopShell.color !== 'rgb(48, 37, 28)'
      || desktopShell.stageRadius !== '0px'
      || desktopShell.stageAfterDisplay !== 'none'
      || desktopShell.labelDotWidth !== '7px'
      || desktopShell.labelDotHeight !== '7px'
      || desktopShell.labelDotBorder !== '0px'
      || desktopShell.headingWeight !== '800'
      || desktopShell.actionMinHeight !== '44px'
      || desktopShell.actionRadius !== '3px'
      || desktopShell.actionFontSize !== '12.48px'
      || desktopShell.actionShadow !== 'none'
      || desktopShell.orbitRadius !== '2px'
      || desktopShell.orbitAfterDisplay !== 'none'
      || Math.abs(desktopShell.orbitCaptionSpacing - 1.3056) > 0.02
      || desktopShell.orbitBorderColor !== 'rgba(237, 199, 111, 0.32)'
      || desktopShell.orbitClassRadius !== '3px'
      || desktopShell.orbitClassColor !== 'rgb(255, 240, 202)'
      || desktopShell.orbitClassBackground !== 'rgba(47, 4, 7, 0.72)'
      || desktopShell.orbitClassShadow === 'none'
      || desktopShell.orbitIconBorderColor !== 'rgba(232, 191, 94, 0.31)'
      || desktopShell.orbitIconBackground !== 'rgba(236, 195, 102, 0.09)'
      || desktopShell.orbitSmallColor !== 'rgb(212, 174, 99)'
      || desktopShell.orbitStrongColor !== 'rgb(255, 243, 211)'
      || desktopShell.orbitValueColor !== 'rgb(229, 190, 96)'
      || Math.abs(desktopShell.sectionPaddingTop - 56) > 0.1) {
      failures.push(`home shell: desktop stage and live-orbit theme changed (${JSON.stringify(desktopShell)})`);
    }
    if (desktopStageLayout.gridColumns.split(/\s+/).length !== 2
      || Math.abs(desktopStageLayout.gap - 34.56) > 0.1
      || desktopStageLayout.minHeight !== '0px'
      || desktopStageLayout.overflow !== 'hidden'
      || desktopStageLayout.padding !== '32px'
      || desktopStageLayout.borderWidth !== '12px'
      || !desktopStageLayout.borderImageSource.includes('main-page-rail-border.png')
      || desktopStageLayout.color !== 'rgb(255, 240, 200)'
      || !desktopStageLayout.backgroundImage.includes('arena-rail-red.jpg')
      || desktopStageLayout.shadow === 'none'
      || desktopStageLayout.copyMaxWidth !== '610px'
      || desktopStageLayout.labelColor !== 'rgb(232, 190, 98)'
      || desktopStageLayout.labelDotBackground !== 'rgb(116, 183, 120)'
      || desktopStageLayout.labelDotShadow === 'none'
      || desktopStageLayout.headingMaxWidth !== 'none'
      || desktopStageLayout.headingMarginTop !== '8.8px'
      || desktopStageLayout.headingColor !== 'rgb(255, 240, 200)'
      || desktopStageLayout.headingSize !== '58.4px'
      || desktopStageLayout.headingLineHeight !== '58.4px'
      || desktopStageLayout.headingShadow === 'none'
      || desktopStageLayout.headingAccent !== 'rgb(226, 184, 88)'
      || desktopStageLayout.summaryShown
      || desktopStageLayout.actionsMarginTop !== '17.6px'
      || desktopStageLayout.primaryBorder !== 'rgba(238, 196, 102, 0.72)'
      || desktopStageLayout.primaryColor !== 'rgb(59, 33, 18)'
      || desktopStageLayout.primaryBackground === 'none'
      || desktopStageLayout.secondaryBorder !== 'rgba(239, 203, 121, 0.34)'
      || desktopStageLayout.secondaryColor !== 'rgb(247, 228, 183)'
      || desktopStageLayout.secondaryBackground !== 'rgba(34, 4, 8, 0.28)'
      || desktopStageLayout.orbitWidth <= 0
      || desktopStageLayout.orbitMinHeight !== '0px'
      || desktopStageLayout.orbitAlignSelf !== 'stretch'
      || desktopStageLayout.orbitPadding !== '8.8px'
      || desktopStageLayout.orbitBorder !== '1px'
      || desktopStageLayout.orbitColor !== 'rgb(251, 233, 189)'
      || desktopStageLayout.orbitBackground === 'none'
      || desktopStageLayout.orbitShadow !== 'none'
      || desktopStageLayout.captionPosition !== 'static'
      || desktopStageLayout.captionColor !== 'rgb(217, 171, 73)'
      || desktopStageLayout.captionTransform !== 'none'
      || desktopStageLayout.boardPosition !== 'static'
      || desktopStageLayout.boardWidth <= 0
      || desktopStageLayout.boardMinHeight !== '0px'
      || desktopStageLayout.boardMargin !== '0px'
      || desktopStageLayout.orbitClassPosition !== 'static'
      || desktopStageLayout.orbitClassMinHeight !== '62px'
      || !desktopStageLayout.orbitClassColumns.startsWith('48px ')
      || desktopStageLayout.orbitClassPadding !== '7.2px 9.6px'
      || desktopStageLayout.orbitClassTransform !== 'none'
      || desktopStageLayout.orbitIconSize !== '46px'
      || desktopStageLayout.orbitImageSize !== '44px'
      || desktopStageLayout.orbitActionPosition !== 'static'
      || desktopStageLayout.orbitEmptyPosition !== 'static'
      || desktopStageLayout.orbitEmptyWidth <= 0
      || desktopStageLayout.pageIndexMarginTop !== '-24px') {
      failures.push(`home stage: desktop layout changed (${JSON.stringify(desktopStageLayout)})`);
    }
    const desktopCommunity = await page.$eval('.home-community', element => {
      const rootStyles = getComputedStyle(element);
      const lead = element.querySelector('.home-community__lead');
      const firstLink = element.querySelector(':scope > a');
      const small = lead?.querySelector('small');
      const strong = lead?.querySelector('strong');
      const leadStyles = lead ? getComputedStyle(lead) : null;
      const linkStyles = firstLink ? getComputedStyle(firstLink) : null;
      return {
        display: rootStyles.display,
        overflow: rootStyles.overflow,
        padding: rootStyles.padding,
        border: rootStyles.borderTopWidth,
        radius: rootStyles.borderRadius,
        color: rootStyles.color,
        backgroundImage: rootStyles.backgroundImage,
        shadow: rootStyles.boxShadow,
        beforeDisplay: getComputedStyle(element, '::before').display,
        leadMinHeight: leadStyles?.minHeight || '',
        leadPadding: leadStyles?.padding || '',
        leadColor: leadStyles?.color || '',
        leadBackground: leadStyles?.backgroundImage || '',
        linkBorderLeftWidth: linkStyles?.borderLeftWidth || '',
        linkBorderLeftColor: linkStyles?.borderLeftColor || '',
        smallColor: small ? getComputedStyle(small).color : '',
        strongColor: strong ? getComputedStyle(strong).color : '',
      };
    });
    if (desktopCommunity.display !== 'grid'
      || desktopCommunity.overflow !== 'hidden'
      || desktopCommunity.padding !== '5px 0px 0px'
      || desktopCommunity.border !== '0px'
      || desktopCommunity.radius !== '0px'
      || desktopCommunity.color !== 'rgb(247, 232, 195)'
      || desktopCommunity.backgroundImage === 'none'
      || desktopCommunity.shadow !== 'none'
      || desktopCommunity.beforeDisplay !== 'none'
      || desktopCommunity.leadMinHeight !== '105px'
      || desktopCommunity.leadPadding !== '19.2px'
      || desktopCommunity.leadColor !== 'rgb(247, 232, 195)'
      || !desktopCommunity.leadBackground.includes('arena-rail-red.jpg')
      || desktopCommunity.linkBorderLeftWidth !== '1px'
      || desktopCommunity.linkBorderLeftColor !== 'rgba(239, 202, 119, 0.23)'
      || desktopCommunity.smallColor !== 'rgb(212, 183, 123)'
      || desktopCommunity.strongColor !== 'rgb(255, 242, 205)') {
      failures.push(`home community: desktop tavern strip changed (${JSON.stringify(desktopCommunity)})`);
    }
    await page.$eval('.home-action', element => element.focus());
    const focusedAction = await page.$eval('.home-action', element => ({
      outlineWidth: getComputedStyle(element).outlineWidth,
      outlineColor: getComputedStyle(element).outlineColor,
      outlineOffset: getComputedStyle(element).outlineOffset,
    }));
    if (focusedAction.outlineWidth !== '3px'
      || focusedAction.outlineColor !== 'rgba(123, 21, 27, 0.72)'
      || focusedAction.outlineOffset !== '3px') {
      failures.push(`home shell: keyboard focus treatment changed (${JSON.stringify(focusedAction)})`);
    }
    await page.$eval('.home-action', element => element.blur());
    await page.hover('.home-action');
    await new Promise(resolve => setTimeout(resolve, 250));
    const hoveredAction = await page.$eval('.home-action', element => ({
      transform: getComputedStyle(element).transform,
      shadow: getComputedStyle(element).boxShadow,
    }));
    if (hoveredAction.transform !== 'matrix(1, 0, 0, 1, 0, -2)' || hoveredAction.shadow === 'none') {
      failures.push(`home shell: CTA hover treatment changed (${JSON.stringify(hoveredAction)})`);
    }
    await page.mouse.move(0, 0);
    await page.hover('.home-community > a');
    await new Promise(resolve => setTimeout(resolve, 220));
    const hoveredCommunityLink = await page.$eval('.home-community > a', element => getComputedStyle(element).backgroundColor);
    if (hoveredCommunityLink !== 'rgba(44, 3, 6, 0.25)') {
      failures.push(`home community: link hover treatment changed (${hoveredCommunityLink})`);
    }
    await page.mouse.move(0, 0);
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    const mobileContentCanvas = await page.$eval('.arena-content-open', element => {
      const styles = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        width: rect.width,
        viewportWidth: document.documentElement.clientWidth,
        maxWidth: styles.maxWidth,
        padding: styles.padding,
        border: styles.borderTopWidth,
        radius: styles.borderRadius,
        backgroundColor: styles.backgroundColor,
        backgroundImage: styles.backgroundImage,
        shadow: styles.boxShadow,
      };
    });
    if (Math.abs(mobileContentCanvas.width - mobileContentCanvas.viewportWidth) > 0.1
      || mobileContentCanvas.maxWidth !== '100%'
      || mobileContentCanvas.padding !== '0px 16px 32px'
      || mobileContentCanvas.border !== '0px'
      || mobileContentCanvas.radius !== '0px'
      || mobileContentCanvas.backgroundColor !== 'rgba(0, 0, 0, 0)'
      || mobileContentCanvas.backgroundImage !== 'none'
      || mobileContentCanvas.shadow !== 'none') {
      failures.push(`home content canvas: mobile contract changed (${JSON.stringify(mobileContentCanvas)})`);
    }
    const mobileHeading = await page.$eval('#root .home-latest-articles .home-section-heading', element => {
      const heading = element.querySelector('h2');
      const summary = element.querySelector(':scope > p');
      const shown = node => { const box = node?.getBoundingClientRect(); return Boolean(box && box.width > 0 && box.height > 0); };
      return {
        headingSize: heading ? getComputedStyle(heading).fontSize : '',
        alignItems: getComputedStyle(element).alignItems,
        summaryShown: shown(summary),
        sectionPaddingTop: Number.parseFloat(getComputedStyle(element.closest('.home-latest-articles')).paddingTop),
      };
    });
    // Home.css sets `align-items: flex-start`; the Chrome on the ubuntu-26.04 runner image
    // 20261122 serialises that computed value as `flow-start` (local Chromium 156 still
    // reports `flex-start`). Both mean the same start alignment of the stacked heading.
    if (!['flex-start', 'flow-start'].includes(mobileHeading.alignItems)
      || mobileHeading.headingSize !== '32px'
      || mobileHeading.summaryShown
      || Math.abs(mobileHeading.sectionPaddingTop - 35.2) > 0.1) {
      failures.push(`home headings: mobile parchment typography changed (${JSON.stringify(mobileHeading)})`);
    }
    const mobileArenaDirectory = await page.$eval('.home-arena-directory', element => {
      const heading = element.querySelector('.home-arena-directory__sign h2');
      const links = element.querySelector('.home-arena-directory__links');
      const linkStyles = links ? getComputedStyle(links) : null;
      return {
        headingSize: heading ? getComputedStyle(heading).fontSize : '',
        gridPadding: linkStyles?.padding || '',
        gridBorder: linkStyles?.borderTopWidth || '',
        gridWidth: links?.getBoundingClientRect().width || 0,
        viewportWidth: document.documentElement.clientWidth,
      };
    });
    if (mobileArenaDirectory.headingSize !== '20.8px'
      || mobileArenaDirectory.gridPadding !== '0px'
      || mobileArenaDirectory.gridBorder !== '30px'
      || mobileArenaDirectory.gridWidth > mobileArenaDirectory.viewportWidth) {
      failures.push(`home Arena directory: mobile frame changed (${JSON.stringify(mobileArenaDirectory)})`);
    }
    const mobileBgDirectory = await page.$eval('.home-bg-directory', element => {
      const heading = element.querySelector('.home-bg-directory__sign h2');
      const links = element.querySelector('.home-bg-directory__links');
      const linkStyles = links ? getComputedStyle(links) : null;
      const featured = element.querySelector('.home-bg-directory__link[data-featured="true"]');
      const featuredStyles = featured ? getComputedStyle(featured) : null;
      return {
        headingSize: heading ? getComputedStyle(heading).fontSize : '',
        gridPadding: linkStyles?.padding || '',
        gridBorder: linkStyles?.borderTopWidth || '',
        gridWidth: links?.getBoundingClientRect().width || 0,
        featuredHeight: featuredStyles?.minHeight || '',
        featuredPadding: featuredStyles?.padding || '',
        viewportWidth: document.documentElement.clientWidth,
      };
    });
    if (mobileBgDirectory.headingSize !== '20.8px'
      || mobileBgDirectory.gridPadding !== '0px'
      || mobileBgDirectory.gridBorder !== '30px'
      || mobileBgDirectory.featuredHeight !== '0px'
      || mobileBgDirectory.featuredPadding !== '12.48px'
      || mobileBgDirectory.gridWidth > mobileBgDirectory.viewportWidth) {
      failures.push(`home Battlegrounds directory: mobile frame changed (${JSON.stringify(mobileBgDirectory)})`);
    }
    const mobileShell = await page.$eval('.home-workbench', element => {
      const actions = element.querySelector('.home-stage__actions');
      const actionLinks = Array.from(actions?.querySelectorAll('.home-action') || []);
      const firstActionRect = actionLinks[0]?.getBoundingClientRect();
      const secondActionRect = actionLinks[1]?.getBoundingClientRect();
      const actionsRect = actions?.getBoundingClientRect();
      const community = element.querySelector('.home-community');
      const communityLead = community?.querySelector('.home-community__lead');
      const communityLink = community?.querySelector(':scope > a');
      const communityStyles = community ? getComputedStyle(community) : null;
      const communityLinkStyles = communityLink ? getComputedStyle(communityLink) : null;
      return {
        workbenchGap: getComputedStyle(element).gap,
        actionsDisplay: actions ? getComputedStyle(actions).display : '',
        actionColumns: actions ? getComputedStyle(actions).gridTemplateColumns : '',
        actionWidth: firstActionRect?.width || 0,
        actionsWidth: actionsRect?.width || 0,
        actionsStacked: Boolean(firstActionRect && secondActionRect && secondActionRect.top >= firstActionRect.bottom),
        communityDisplay: communityStyles?.display || '',
        communityColumns: communityStyles?.gridTemplateColumns || '',
        communityWidth: community?.getBoundingClientRect().width || 0,
        viewportWidth: document.documentElement.clientWidth,
        communityLeadMinHeight: communityLead ? getComputedStyle(communityLead).minHeight : '',
        communityLinkBorderLeft: communityLinkStyles?.borderLeftWidth || '',
        communityLinkBorderTop: communityLinkStyles?.borderTopWidth || '',
        communityLinkBorderTopColor: communityLinkStyles?.borderTopColor || '',
      };
    });
    if (mobileShell.workbenchGap !== '51.2px'
      || mobileShell.actionsDisplay !== 'grid'
      || mobileShell.actionColumns.split(/\s+/).length !== 1
      || Math.abs(mobileShell.actionWidth - mobileShell.actionsWidth) > 0.5
      || !mobileShell.actionsStacked
      || mobileShell.communityDisplay !== 'grid'
      || mobileShell.communityColumns.split(/\s+/).length !== 1
      || mobileShell.communityWidth > mobileShell.viewportWidth
      || mobileShell.communityLeadMinHeight !== '84px'
      || mobileShell.communityLinkBorderLeft !== '0px'
      || mobileShell.communityLinkBorderTop !== '1px'
      || mobileShell.communityLinkBorderTopColor !== 'rgba(239, 202, 119, 0.23)') {
      failures.push(`home shell: mobile CTA/community layout changed (${JSON.stringify(mobileShell)})`);
    }
    const mobileStageLayout = await page.$eval('.home-stage', element => {
      const stageStyles = getComputedStyle(element);
      const heading = element.querySelector('h1');
      const summary = element.querySelector('.home-stage__copy > p');
      const shown = node => { const box = node?.getBoundingClientRect(); return Boolean(box && box.width > 0 && box.height > 0); };
      const character = element.querySelector('.home-stage__character');
      const characterImage = character?.querySelector('img');
      const orbit = element.querySelector('.home-draft-orbit');
      const board = element.querySelector('.home-draft-orbit__board');
      const pageIndex = element.closest('.home-workbench')?.querySelector('.home-page-index');
      const headingStyles = heading ? getComputedStyle(heading) : null;
      const characterStyles = character ? getComputedStyle(character) : null;
      const characterImageStyles = characterImage ? getComputedStyle(characterImage) : null;
      const orbitStyles = orbit ? getComputedStyle(orbit) : null;
      const boardStyles = board ? getComputedStyle(board) : null;
      return {
        gridColumns: stageStyles.gridTemplateColumns,
        stageWidth: element.getBoundingClientRect().width,
        gap: stageStyles.gap,
        padding: stageStyles.padding,
        borderWidth: stageStyles.borderTopWidth,
        borderImageWidth: stageStyles.borderImageWidth,
        headingMaxWidth: headingStyles?.maxWidth || '',
        headingSize: headingStyles?.fontSize || '',
        headingLineHeight: headingStyles?.lineHeight || '',
        summaryShown: shown(summary),
        characterPosition: characterStyles?.position || '',
        characterWidth: character?.getBoundingClientRect().width || 0,
        characterHeight: character?.getBoundingClientRect().height || 0,
        characterMargin: characterStyles?.margin || '',
        characterBorderWidth: characterStyles?.borderTopWidth || '',
        characterImagePosition: characterImageStyles?.objectPosition || '',
        characterImageTransform: characterImageStyles?.transform || '',
        orbitWidth: orbit?.getBoundingClientRect().width || 0,
        orbitMinHeight: orbitStyles?.minHeight || '',
        boardWidth: board?.getBoundingClientRect().width || 0,
        boardTransform: boardStyles?.transform || '',
        pageIndexMarginTop: pageIndex ? getComputedStyle(pageIndex).marginTop : '',
        viewportWidth: document.documentElement.clientWidth,
      };
    });
    if (mobileStageLayout.gridColumns.split(/\s+/).length !== 1
      || mobileStageLayout.stageWidth > mobileStageLayout.viewportWidth
      || mobileStageLayout.gap !== '16px'
      || mobileStageLayout.padding !== '12.8px'
      || mobileStageLayout.borderWidth !== '9px'
      || mobileStageLayout.borderImageWidth !== '9px'
      || mobileStageLayout.headingMaxWidth !== 'none'
      || mobileStageLayout.headingSize !== '39px'
      || mobileStageLayout.headingLineHeight !== '39px'
      || mobileStageLayout.summaryShown
      || mobileStageLayout.characterPosition !== 'relative'
      || mobileStageLayout.characterWidth <= 0
      || Math.abs(mobileStageLayout.characterHeight - 171.6) > 0.2
      || mobileStageLayout.characterMargin !== '0px -8.8px'
      || mobileStageLayout.characterBorderWidth !== '4px'
      || mobileStageLayout.characterImagePosition !== '55% 32%'
      || mobileStageLayout.characterImageTransform !== 'none'
      || mobileStageLayout.orbitWidth <= 0
      || mobileStageLayout.orbitMinHeight !== '0px'
      || mobileStageLayout.boardWidth <= 0
      || Math.abs(mobileStageLayout.boardWidth - mobileStageLayout.orbitWidth + 19.6) > 0.5
      || mobileStageLayout.boardTransform !== 'none'
      || mobileStageLayout.pageIndexMarginTop !== '-22.4px') {
      failures.push(`home stage: mobile responsive layout changed (${JSON.stringify(mobileStageLayout)})`);
    }
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
    await page.$eval('.home-latest-articles', section => section.scrollIntoView({ block: 'start' }));
    await page.waitForSelector('.support-prompt--collapsed', { visible: true, timeout: 5_000 });
    await page.click('.support-prompt__trigger');
    await page.waitForSelector('.support-prompt--expanded', { visible: true });
    await auditAccessibility(page, 'home lazy sections and support prompt');
    if (runtimeErrors.length) failures.push(`home lazy sections: ${runtimeErrors.join(' | ')}`);
    await page.click('.support-prompt__close');
    // Home lists Standard; the reader picks the Arena banner of the mode switch to reach its pages.
    await page.click('.arena-sidebar details.hp-mode > summary');
    await page.waitForFunction(() => {
      const card = document.querySelector('.arena-sidebar [data-mode-card][data-mode="arena"]');
      return card?.checkVisibility() && !card.getAnimations({ subtree: true }).length && getComputedStyle(card).opacity === '1';
    }, { timeout: 5_000 });
    await page.click('.arena-sidebar [data-mode-card][data-mode="arena"]');
    await page.waitForSelector('.arena-sidebar .hp-nav-list a[href="/classes/"]', { visible: true, timeout: 15_000 });
    await page.click('.arena-sidebar .hp-nav-list a[href="/classes/"]');
    await page.waitForFunction(() => document.title.startsWith('Лучшие классы'), { timeout: 5_000 });
    const seoRegistryState = await page.evaluate(() => ({
      path: location.pathname,
      description: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
    }));
    if (seoRegistryState.path.replace(/\/$/, '') !== '/classes'
      || !seoRegistryState.description.includes('винрейты всех 11 классов')) {
      failures.push(`home lazy sections: client route metadata did not update (${JSON.stringify(seoRegistryState)})`);
    }
    console.log('✓ home lazy sections and delayed support prompt');
  } catch (error) {
    failures.push(`home lazy sections: ${error.message}`);
  } finally {
    await page.close();
  }
}

// Admin resilience: a section whose code cannot be downloaded shows its own error while the menu
// and the other sections keep working, and a request refused because the session ended tells the
// administrator to sign in again without dropping what is on the page.
{
  const page = await createQaPage();
  const adminState = {
    users: structuredClone(adminFixtures['/api/admin/users'].users),
    articles: structuredClone(adminFixtures['/api/articles'].articles),
  };
  await page.setViewport({ width: 1440, height: 900 });
  await mockApplicationApi(page, { authenticated: true, admin: true, adminState, strictApi: true });
  const openSection = label => page.evaluate(name => {
    const button = [...document.querySelectorAll('.admin-console .ui-sidebar__item')]
      .find(item => item.textContent?.trim() === name);
    if (!(button instanceof HTMLButtonElement)) throw new Error(`Missing admin navigation item: ${name}`);
    button.click();
  }, label);
  try {
    await page.goto(`${BASE}/admin?section=dashboard`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('.admin-overview-actions button', { timeout: 20_000 });
    adminState.adminChunkFailure = true;
    await openSection('Галерея');
    await page.waitForFunction(() => document.querySelector('.admin-workspace-content [data-recovery-state="error"]')
      ?.textContent?.includes('Раздел нужно обновить'), { timeout: 15_000 });
    adminState.adminChunkFailure = false;
    const sectionFailure = await page.evaluate(() => ({
      title: document.querySelector('#admin-section-title')?.textContent?.trim() || '',
      navigation: document.querySelectorAll('.admin-console .ui-sidebar__item').length,
      action: document.querySelector('.admin-workspace-content .recoverable-surface__action')?.textContent?.trim() || '',
      appError: Boolean(document.querySelector('[data-app-error]')),
    }));
    if (sectionFailure.title !== 'Галерея' || sectionFailure.navigation < 10 || sectionFailure.action !== 'Обновить страницу' || sectionFailure.appError) {
      failures.push(`admin recovery: a failed section chunk was not contained (${JSON.stringify(sectionFailure)})`);
    }
    // The menu still works: the next section opens normally.
    await openSection('Пользователи');
    await page.waitForFunction(() => document.querySelectorAll('.admin-people-row').length > 0, { timeout: 15_000 });

    adminState.sessionLost = true;
    await openSection('Статьи');
    await page.waitForFunction(() => document.querySelector('.admin-session-notice')?.textContent?.includes('Нет доступа к админке'), { timeout: 15_000 });
    const noticeState = await page.$eval('.admin-session-notice', element => ({
      role: element.getAttribute('role'),
      login: element.querySelector('a')?.getAttribute('href') || '',
      loginTarget: element.querySelector('a')?.getAttribute('target') || '',
      buttonHeight: element.querySelector('button')?.getBoundingClientRect().height || 0,
    }));
    if (noticeState.role !== 'alert' || noticeState.login !== '/?login' || noticeState.loginTarget !== '_blank' || noticeState.buttonHeight < 44) {
      failures.push(`admin recovery: signed-out notice contract changed (${JSON.stringify(noticeState)})`);
    }
    const noticeViolations = await auditAccessibility(page, 'admin signed-out notice', '.admin-session-notice');
    // After signing in again in another tab, «Проверить вход» clears the notice.
    adminState.sessionLost = false;
    await page.click('.admin-session-notice__actions button');
    await page.waitForFunction(() => !document.querySelector('.admin-session-notice'), { timeout: 15_000 });
    console.log(`✓ admin section failure stays local; signed-out notice appears and clears (${noticeViolations} violations)`);
  } catch (error) {
    failures.push(`admin recovery: ${error.message}`);
  } finally {
    await page.close();
  }
}

// A failed below-fold chunk must not remove the rest of Home. The section
// degrades inside its own frame and offers an explicit page refresh.
{
  const page = await createQaPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await mockApplicationApi(page, {
    authenticated: true,
    adminState: { homeArticlesChunkFailure: true },
  });
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.$eval('[data-home-deferred-section="Подборка статей"]', element => element.scrollIntoView({ block: 'center' }));
    await page.waitForSelector('[data-home-error]', { visible: true, timeout: 15_000 });
    await page.waitForSelector('.home-bg-directory', { visible: true });
    await page.waitForSelector('.home-arena-directory', { visible: true });
    await page.waitForSelector('.home-community', { visible: true });
    const recoveryState = await page.$eval('[data-home-error]', element => {
      const button = element.querySelector('button');
      const styles = getComputedStyle(element);
      const buttonStyles = button ? getComputedStyle(button) : null;
      return {
        text: element.textContent || '',
        role: element.getAttribute('role'),
        minHeight: styles.minHeight,
        buttonHeight: button?.getBoundingClientRect().height || 0,
        buttonCursor: buttonStyles?.cursor || '',
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    if (!recoveryState.text.includes('Подборка статей')
      || recoveryState.role !== 'alert'
      || recoveryState.minHeight !== '288px'
      || recoveryState.buttonHeight < 44
      || recoveryState.buttonCursor !== 'pointer'
      || recoveryState.horizontalOverflow) {
      failures.push(`home chunk recovery: contract changed (${JSON.stringify(recoveryState)})`);
    }
    console.log('✓ home chunk failure remains local and recoverable');
  } catch (error) {
    failures.push(`home chunk recovery: ${error.message}`);
  } finally {
    await page.close();
  }
}

// Keyboard entry: the skip link must be the first application control, become
// visible on focus and move focus to the main landmark without a pointer.
{
  const page = await createQaPage();
  await page.setViewport({ width: 1440, height: 900 });
  await mockApplicationApi(page, { authenticated: true });
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await waitForAuthenticatedShell(page);
    await page.keyboard.press('Tab');
    await page.waitForFunction(
      () => document.activeElement?.classList.contains('arena-skip-link'),
      { timeout: 5_000 },
    );
    const skipState = await page.evaluate(() => {
      const element = document.activeElement;
      const rect = element?.getBoundingClientRect();
      const root = document.querySelector('#root');
      const shell = root?.firstElementChild?.matches('.arena-app-shell') ? root.firstElementChild : root;
      return {
        className: element?.className || '',
        firstControl: shell?.querySelector('a[href], button, input, select, textarea, [tabindex="0"]') === element,
        width: rect?.width || 0,
        height: rect?.height || 0,
        top: rect?.top || 0,
      };
    });
    if (!String(skipState.className).includes('arena-skip-link') || !skipState.firstControl) failures.push('keyboard: skip link is not the first application control');
    if (skipState.height < 44 || skipState.width < 44 || skipState.top < 0) failures.push(`keyboard: skip link is not visibly actionable (${skipState.width}×${skipState.height}, top ${skipState.top})`);
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () => location.hash === '#main-content' && document.activeElement?.id === 'main-content',
      { timeout: 5_000 },
    );
    console.log('✓ keyboard skip link and main landmark focus');
  } catch (error) {
    failures.push(`keyboard skip link: ${error.message}`);
  } finally {
    await page.close();
  }
}

// Desktop sidebar: stable tavern frame, active/hover navigation and expandable groups.
{
  const page = await createQaPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await mockApplicationApi(page, { authenticated: true });
  try {
    await page.goto(`${BASE}/classes`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await waitForMeaningfulPage(page, 'Паладин');
    await page.waitForSelector('.arena-sidebar', { visible: true });
    const sidebarState = await page.evaluate(() => {
      const sidebar = document.querySelector('.arena-sidebar');
      const brand = sidebar?.querySelector('.arena-sidebar-brand');
      const brandName = brand?.querySelector('strong');
      const nav = sidebar?.querySelector('.arena-sidebar-nav');
      const section = sidebar?.querySelector('details.hp-mode > summary');
      const list = [...(sidebar?.querySelectorAll('.hp-nav-list') ?? [])].find(item => item.checkVisibility());
      const inactiveLink = list?.querySelector('a.hp-nav-link:not([aria-current="page"])');
      const activeLink = list?.querySelector('a.hp-nav-link[aria-current="page"]');
      const inactiveIcon = inactiveLink?.querySelector('.hp-nav-icon');
      const modeName = [...(sidebar?.querySelectorAll('.hp-mode-name') ?? [])].find(item => item.checkVisibility());
      const scrollRegion = sidebar?.querySelector('.hp-nav-scroll');
      const status = sidebar?.querySelector('.arena-sidebar-status');
      const profile = sidebar?.querySelector('.arena-sidebar-profile');
      let profileIcon = profile?.querySelector('.arena-sidebar-profile-icon');
      let profileIconFixture = null;
      if (!profileIcon && profile) {
        profileIconFixture = document.createElement('span');
        profileIconFixture.className = 'arena-sidebar-profile-icon';
        profileIconFixture.setAttribute('aria-hidden', 'true');
        profileIconFixture.style.visibility = 'hidden';
        profile.append(profileIconFixture);
        profileIcon = profileIconFixture;
      }
      const profileLabel = profile?.querySelector('.arena-sidebar-profile-label');
      const profileHint = profile?.querySelector('.arena-sidebar-profile-hint');
      const workspace = document.querySelector('.arena-workspace');
      const shell = document.querySelector('.bg-wood');
      const main = document.querySelector('.arena-main');
      const sidebarStyles = sidebar ? getComputedStyle(sidebar) : null;
      const brandStyles = brand ? getComputedStyle(brand) : null;
      const navStyles = nav ? getComputedStyle(nav) : null;
      const inactiveStyles = inactiveLink ? getComputedStyle(inactiveLink) : null;
      const inactiveIconStyles = inactiveIcon ? getComputedStyle(inactiveIcon) : null;
      const activeStyles = activeLink ? getComputedStyle(activeLink) : null;
      const profileStyles = profile ? getComputedStyle(profile) : null;
      const profileIconStyles = profileIcon ? getComputedStyle(profileIcon) : null;
      const shellStyles = shell ? getComputedStyle(shell) : null;
      const workspaceStyles = workspace ? getComputedStyle(workspace) : null;
      const mainStyles = main ? getComputedStyle(main) : null;
      const profileIconContract = {
        border: profileIconStyles?.borderTopColor || '',
        color: profileIconStyles?.color || '',
        background: profileIconStyles?.backgroundColor || '',
      };
      profileIconFixture?.remove();
      const rect = sidebar?.getBoundingClientRect();
      return {
        width: rect?.width || 0,
        height: rect?.height || 0,
        viewportHeight: innerHeight,
        padding: sidebarStyles?.padding || '',
        borderRight: sidebarStyles?.borderRightWidth || '',
        borderImage: sidebarStyles?.borderImageSource || '',
        borderImageWidth: sidebarStyles?.borderImageWidth || '',
        color: sidebarStyles?.color || '',
        background: sidebarStyles?.backgroundImage || '',
        shadow: sidebarStyles?.boxShadow || '',
        beforeDisplay: sidebar ? getComputedStyle(sidebar, '::before').display : '',
        brandMinHeight: brandStyles?.minHeight || '',
        brandPadding: brandStyles?.padding || '',
        brandColor: brandName ? getComputedStyle(brandName).color : '',
        brandSize: brandName ? getComputedStyle(brandName).fontSize : '',
        brandLineHeight: brandName ? getComputedStyle(brandName).lineHeight : '',
        brandShadow: brandName ? getComputedStyle(brandName).textShadow : '',
        navGap: navStyles?.gap || '',
        navMarginTop: navStyles?.marginTop || '',
        navPadding: navStyles?.padding || '',
        navBorderColor: navStyles?.borderTopColor || '',
        modeName: modeName?.textContent?.trim() || '',
        modeButtonHeight: section?.getBoundingClientRect().height || 0,
        modeNameFont: modeName ? getComputedStyle(modeName).fontFamily : '',
        modeNameSize: modeName ? getComputedStyle(modeName).fontSize : '',
        visibleLists: [...(sidebar?.querySelectorAll('.hp-nav-list') ?? [])].filter(item => item.checkVisibility()).length,
        listLinks: [...(list?.querySelectorAll('a') ?? [])].map(item => item.getBoundingClientRect().height),
        listGap: list ? getComputedStyle(list).rowGap : '',
        overflowX: scrollRegion ? scrollRegion.scrollWidth - scrollRegion.clientWidth : -1,
        asideOverflowX: sidebar ? sidebar.scrollWidth - sidebar.clientWidth : -1,
        linkFont: inactiveStyles?.fontFamily || '',
        iconIsImage: Boolean(inactiveIcon?.querySelector('img')) && !inactiveIcon?.querySelector('svg'),
        iconImage: inactiveIcon?.querySelector('img') ? { w: inactiveIcon.querySelector('img').getAttribute('width'), h: inactiveIcon.querySelector('img').getAttribute('height'), loading: inactiveIcon.querySelector('img').getAttribute('loading'), alt: inactiveIcon.querySelector('img').getAttribute('alt') } : null,
        linkMinHeight: inactiveStyles?.minHeight || '',
        linkGap: inactiveStyles?.gap || '',
        linkPadding: inactiveStyles?.padding || '',
        linkBorderTop: inactiveStyles?.borderTopWidth || '',
        linkBorderLeft: inactiveStyles?.borderLeftWidth || '',
        linkRadius: inactiveStyles?.borderRadius || '',
        linkColor: inactiveStyles?.color || '',
        linkBackground: inactiveStyles?.backgroundColor || '',
        linkSize: inactiveStyles?.fontSize || '',
        linkWeight: inactiveStyles?.fontWeight || '',
        linkShadow: inactiveStyles?.textShadow || '',
        linkBoxShadow: inactiveStyles?.boxShadow || '',
        iconWidth: inactiveIconStyles?.width || '',
        iconHeight: inactiveIconStyles?.height || '',
        iconFlexBasis: inactiveIconStyles?.flexBasis || '',
        iconBorder: inactiveIconStyles?.borderTopWidth || '',
        iconRadius: inactiveIconStyles?.borderRadius || '',
        iconColor: inactiveIconStyles?.color || '',
        iconBackground: inactiveIconStyles?.backgroundColor || '',
        // The current item's gold bar is drawn by ::after (transform/opacity only).
        activeIndicator: activeLink ? getComputedStyle(activeLink, '::after').opacity : '',
        activeColor: activeStyles?.color || '',
        activeBackground: activeStyles?.backgroundImage || '',
        activeShadow: activeStyles?.boxShadow || '',
        activePlate: activeLink ? getComputedStyle(activeLink, '::before').opacity : '',
        statusPresent: Boolean(status),
        profilePosition: profileStyles?.position || '',
        profileMinHeight: profileStyles?.minHeight || '',
        profilePadding: profileStyles?.padding || '',
        profileOverflow: profileStyles?.overflow || '',
        profileBorder: profileStyles?.borderTopWidth || '',
        profileRadius: profileStyles?.borderRadius || '',
        profileColor: profileStyles?.color || '',
        profileBackground: profileStyles?.backgroundColor || '',
        profileShadow: profileStyles?.boxShadow || '',
        profileAfterContent: profile ? getComputedStyle(profile, '::after').content : '',
        profileAfterInset: profile ? getComputedStyle(profile, '::after').top : '',
        profileAfterBackground: profile ? getComputedStyle(profile, '::after').backgroundImage : '',
        profileIconBorder: profileIconContract.border,
        profileIconColor: profileIconContract.color,
        profileIconBackground: profileIconContract.background,
        profileLabelColor: profileLabel ? getComputedStyle(profileLabel).color : '',
        profileLabelFont: profileLabel ? getComputedStyle(profileLabel).fontFamily : '',
        profileLabelSize: profileLabel ? getComputedStyle(profileLabel).fontSize : '',
        profileLabelShadow: profileLabel ? getComputedStyle(profileLabel).textShadow : '',
        profileHintColor: profileHint ? getComputedStyle(profileHint).color : '',
        profileHintSize: profileHint ? getComputedStyle(profileHint).fontSize : '',
        workspaceMarginLeft: workspace ? getComputedStyle(workspace).marginLeft : '',
        workspaceLeft: workspace?.getBoundingClientRect().left || 0,
        shellBackgroundColor: shellStyles?.backgroundColor || '',
        shellBackgroundImage: shellStyles?.backgroundImage || '',
        shellBackgroundRepeat: shellStyles?.backgroundRepeat || '',
        shellBackgroundSize: shellStyles?.backgroundSize || '',
        shellAfterContent: shell ? getComputedStyle(shell, '::after').content : '',
        shellAfterDisplay: shell ? getComputedStyle(shell, '::after').display : '',
        shellAfterBackground: shell ? getComputedStyle(shell, '::after').backgroundImage : '',
        workspaceBackground: workspaceStyles?.backgroundImage || '',
        mainBackground: mainStyles?.backgroundImage || '',
        mainPaddingTop: mainStyles?.paddingTop || '',
      };
    });
    if (sidebarState.modeName !== 'Арена') failures.push(`desktop sidebar: the mode button names ${sidebarState.modeName}, the page is Arena`);
    if (/hsdisplay|hs-display/i.test(sidebarState.profileLabelFont)) failures.push('desktop sidebar: the profile block must not use the HSDisplay font');
    if (sidebarState.visibleLists !== 1) failures.push(`desktop sidebar: ${sidebarState.visibleLists} lists are shown, exactly one is expected`);
    if (sidebarState.overflowX > 0 || sidebarState.asideOverflowX > 0) failures.push(`desktop sidebar: scrolls horizontally (${sidebarState.overflowX}/${sidebarState.asideOverflowX} px)`);
    if (!sidebarState.iconIsImage || JSON.stringify(sidebarState.iconImage) !== '{"w":"40","h":"40","loading":"lazy","alt":""}') failures.push(`desktop sidebar: item icon is not a 40 px painted image (${JSON.stringify(sidebarState.iconImage)})`);
    if (/hsdisplay|hs-display/i.test(sidebarState.linkFont) || /hsdisplay|hs-display/i.test(sidebarState.modeNameFont)) failures.push('desktop sidebar: menu text must not use the HSDisplay font');
    if (sidebarState.listLinks.some(height => height < 52) || sidebarState.modeButtonHeight < 72 || sidebarState.listGap !== '4px') failures.push(`desktop sidebar: sizes shrank (${JSON.stringify([sidebarState.listLinks, sidebarState.modeButtonHeight, sidebarState.listGap])})`);
    if (Math.abs(sidebarState.width - 296) > 0.1
      || sidebarState.height < sidebarState.viewportHeight
      || sidebarState.padding !== '14.4px 11.52px'
      || sidebarState.borderRight !== '14px'
      || !sidebarState.borderImage.includes('main-page-rail-border.png')
      || sidebarState.borderImageWidth !== '0 14px 0 0'
      || sidebarState.color !== 'rgb(234, 210, 161)'
      || !sidebarState.background.includes('arena-rail-red.jpg')
      || sidebarState.shadow === 'none'
      || sidebarState.beforeDisplay !== 'none'
      || sidebarState.brandMinHeight !== '64px'
      || sidebarState.brandPadding !== '10.4px 0px 12.8px 8.8px'
      || sidebarState.brandColor !== 'rgb(255, 241, 200)'
      || sidebarState.brandSize !== '18.56px'
      || sidebarState.brandLineHeight !== '19.488px'
      || sidebarState.brandShadow === 'none'
      || sidebarState.navGap !== '12px'
      || sidebarState.navMarginTop !== '11.2px'
      || sidebarState.navPadding !== '11.2px 0px 0px'
      || sidebarState.navBorderColor !== 'rgba(232, 192, 103, 0.2)'
      || sidebarState.linkMinHeight !== '52px'
      || sidebarState.linkGap !== '12px'
      || sidebarState.linkPadding !== '6px 12px 6px 10px'
      || sidebarState.linkBorderTop !== '0px'
      || sidebarState.linkBorderLeft !== '0px'
      || sidebarState.linkRadius !== '12px'
      || sidebarState.linkColor !== 'rgb(251, 239, 213)'
      || sidebarState.linkBackground !== 'rgba(0, 0, 0, 0)'
      || sidebarState.linkSize !== '17px'
      || sidebarState.linkWeight !== '600'
      || sidebarState.linkShadow === 'none'
      || sidebarState.linkBoxShadow !== 'none'
      || sidebarState.iconWidth !== '40px'
      || sidebarState.iconHeight !== '40px'
      || sidebarState.iconFlexBasis !== '40px'
      || sidebarState.iconBorder !== '0px'
      || sidebarState.iconRadius !== '0px'
      || sidebarState.iconBackground !== 'rgba(0, 0, 0, 0)'
      || sidebarState.activePlate !== '1'
      || sidebarState.activeIndicator !== '1'
      || sidebarState.activeColor !== 'rgb(255, 250, 240)'
      || sidebarState.statusPresent
      || sidebarState.profilePosition !== 'relative'
      || sidebarState.profileMinHeight !== '74px'
      || sidebarState.profilePadding !== '12.48px 16px'
      || sidebarState.profileOverflow !== 'visible'
      || sidebarState.profileBorder !== '0px'
      || sidebarState.profileRadius !== '0px'
      || sidebarState.profileColor !== 'rgb(243, 210, 122)'
      || sidebarState.profileBackground !== 'rgba(38, 3, 6, 0.4)'
      || sidebarState.profileShadow === 'none'
      || sidebarState.profileAfterContent !== '""'
      || sidebarState.profileAfterInset !== '-5px'
      || !sidebarState.profileAfterBackground.includes('deck-border.png')
      || sidebarState.profileIconBorder !== 'rgba(237, 196, 105, 0.32)'
      || sidebarState.profileIconColor !== 'rgb(231, 185, 78)'
      || sidebarState.profileIconBackground !== 'rgba(48, 4, 7, 0.31)'
      || sidebarState.profileLabelColor !== 'rgb(255, 244, 211)'
      || sidebarState.profileLabelSize !== '17px'
      || sidebarState.profileLabelShadow === 'none'
      || sidebarState.profileHintColor !== 'rgb(210, 183, 127)'
      || sidebarState.profileHintSize !== '11.36px'
      || sidebarState.workspaceMarginLeft !== '296px'
      || Math.abs(sidebarState.workspaceLeft - 296) > 0.1
      || sidebarState.shellBackgroundColor !== 'rgb(234, 214, 167)'
      || !sidebarState.shellBackgroundImage.includes('arena-parchment-v2.webp')
      || sidebarState.shellBackgroundRepeat !== 'repeat, repeat'
      || sidebarState.shellBackgroundSize !== 'auto, 865px 878px'
      || sidebarState.shellAfterContent !== 'none'
      || sidebarState.shellAfterDisplay !== 'none'
      || sidebarState.shellAfterBackground !== 'none'
      || !sidebarState.workspaceBackground.includes('arena-parchment-v2.webp')
      || !sidebarState.mainBackground.includes('arena-parchment-v2.webp')
      || sidebarState.mainPaddingTop !== '16px') {
      failures.push(`desktop sidebar: parchment frame changed (${JSON.stringify(sidebarState)})`);
    }
    // Hover is a transform on the icon and a plate that fades in; nothing else moves. Reduced motion (the default of this
    // harness) keeps the plate and removes the movement.
    const hoverTarget = '.arena-sidebar .hp-nav-list a.hp-nav-link:not([aria-current="page"])';
    const firstVisible = await page.evaluateHandle(selector => [...document.querySelectorAll(selector)].find(item => item.checkVisibility()), hoverTarget);
    const readHover = () => firstVisible.evaluate(element => ({
      iconTransform: getComputedStyle(element.querySelector('.hp-nav-icon')).transform,
      labelTransform: getComputedStyle(element.querySelector('.hp-nav-label')).transform,
      plate: getComputedStyle(element, '::before').opacity,
      color: getComputedStyle(element).color,
    }));
    await firstVisible.hover();
    await new Promise(resolve => setTimeout(resolve, 260));
    const stillHover = await readHover();
    if (stillHover.iconTransform !== 'none' || stillHover.labelTransform !== 'none' || stillHover.plate !== '1') failures.push(`desktop sidebar: reduced motion must keep the hover plate and drop the movement (${JSON.stringify(stillHover)})`);
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await new Promise(resolve => setTimeout(resolve, 300));
    const hoveredLink = await readHover();
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    if (hoveredLink.iconTransform !== 'matrix(1.08, 0, 0, 1.08, 0, 0)'
      || hoveredLink.labelTransform !== 'matrix(1, 0, 0, 1, 2, 0)'
      || hoveredLink.plate !== '1'
      || hoveredLink.color !== 'rgb(255, 250, 240)') {
      failures.push(`desktop sidebar: hover treatment changed (${JSON.stringify(hoveredLink)})`);
    }
    // The mode switch opens on a click only, shows the five banners and closes on Escape with focus back on its button.
    const switchState = () => page.evaluate(() => {
      const panel = document.querySelector('.arena-sidebar details.hp-mode');
      const cards = [...panel.querySelectorAll('[data-mode-card]')];
      const box = panel.getBoundingClientRect();
      return {
        open: panel.open,
        shown: cards.filter(card => card.checkVisibility()).length,
        current: cards.filter(card => card.getAttribute('aria-current') === 'true').map(card => card.dataset.mode),
        badge: cards.filter(card => card.checkVisibility() && getComputedStyle(card.querySelector('.hp-mode-badge')).display !== 'none').map(card => card.dataset.mode),
        columns: new Set(cards.filter(card => card.checkVisibility()).map(card => Math.round(card.getBoundingClientRect().left))).size,
        inViewport: cards.every(card => { const rect = card.getBoundingClientRect(); return rect.bottom <= innerHeight && rect.right <= innerWidth; }),
        focusOnButton: document.activeElement === panel.querySelector('summary'),
      };
    });
    await page.hover('.arena-sidebar details.hp-mode > summary');
    await new Promise(resolve => setTimeout(resolve, 260));
    if ((await switchState()).open) failures.push('desktop sidebar: the mode switch opened on hover instead of a click');
    await page.click('.arena-sidebar details.hp-mode > summary');
    await page.waitForFunction(() => [...document.querySelectorAll('.arena-sidebar [data-mode-card]')].every(card => card.checkVisibility() && !card.getAnimations({ subtree: true }).length), { timeout: 5_000 });
    const opened = await switchState();
    // Five in a row from 1360 px, three and two below.
    if (!opened.open || opened.shown !== 5 || JSON.stringify(opened.current) !== '["arena"]' || JSON.stringify(opened.badge) !== '["arena"]' || opened.columns !== 5 || !opened.inViewport) {
      failures.push(`desktop sidebar: the mode panel is wrong (${JSON.stringify(opened)})`);
    }
    await page.screenshot({ path: `${OUT}/desktop-mode-panel.png`, fullPage: false });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => [...document.querySelectorAll('.arena-sidebar [data-mode-card]')].every(card => !card.checkVisibility()), { timeout: 5_000 });
    const closed = await switchState();
    if (closed.open || !closed.focusOnButton) failures.push(`desktop sidebar: Escape did not close the panel and return focus (${JSON.stringify(closed)})`);
    // Choosing a banner opens the mode's main page, and the list of that mode replaces the current one.
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.arena-sidebar [data-mode-card]')].every(card => card.checkVisibility() && !card.getAnimations({ subtree: true }).length), { timeout: 5_000 });
    await page.click('.arena-sidebar [data-mode-card][data-mode="community"]');
    await page.waitForFunction(() => location.pathname === '/articles/' || location.pathname === '/articles', { timeout: 15_000 });
    await page.waitForSelector('.arena-sidebar .hp-nav-list a[href="/streamers/"]', { visible: true, timeout: 15_000 });
    const afterPick = await page.evaluate(() => ({
      mode: [...document.querySelectorAll('.arena-sidebar .hp-mode-name')].find(item => item.checkVisibility())?.textContent,
      current: document.querySelector('.arena-sidebar a[aria-current="page"]')?.getAttribute('href'),
      arenaShown: Boolean(document.querySelector('.arena-sidebar .hp-nav-list a[href="/classes/"]')?.checkVisibility()),
      panelOpen: document.querySelector('.arena-sidebar details.hp-mode').open,
    }));
    if (afterPick.mode !== 'Сообщество' || afterPick.current !== '/articles/' || afterPick.arenaShown || afterPick.panelOpen) failures.push(`desktop sidebar: choosing a banner did not switch the list (${JSON.stringify(afterPick)})`);
    await page.click('.arena-sidebar .hp-nav-list a[href="/streamers/"]');
    await page.waitForFunction(() => location.pathname === '/streamers/' || location.pathname === '/streamers', { timeout: 15_000 });
    await page.waitForFunction(() => document.querySelector('.arena-sidebar .hp-nav-list a[href="/streamers/"][aria-current="page"]'), { timeout: 15_000 });
    await auditAccessibility(page, 'desktop sidebar');
    await page.screenshot({ path: `${OUT}/desktop-sidebar.png`, fullPage: false });
    console.log('✓ desktop sidebar frame, mode switch and flat list');
  } catch (error) {
    failures.push(`desktop sidebar: ${error.message}`);
  } finally {
    await page.close();
  }
}

// Mobile drawer: visible controls, grouped navigation and background scroll lock.
{
  const page = await createQaPage();
  let stage = 'load';
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await mockApplicationApi(page, { authenticated: true });
  try {
    // A reader who remembered no mode: Home lists Standard (earlier scenarios in this profile chose others).
    await page.evaluateOnNewDocument(() => { try { localStorage.removeItem('hp:nav:mode'); } catch { /* storage is optional */ } });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await waitForAuthenticatedShell(page);
    stage = 'open';
    await page.click('.arena-mobile-nav-toggle');
    await page.waitForSelector('.arena-mobile-menu', { visible: true });
    stage = 'initial focus';
    await page.waitForFunction(() => document.querySelector('#arena-mobile-menu')?.contains(document.activeElement), { timeout: 5_000 });
    await page.waitForFunction(() => (
      document.querySelector('.auth-avatar > span')?.textContent === 'QS'
      && getComputedStyle(document.querySelector('.auth-avatar img')).display === 'none'
    ), { timeout: 5_000 }).catch(() => {});
    const openState = await page.evaluate(() => {
      const topbar = document.querySelector('.arena-mobile-topbar');
      const brand = document.querySelector('.arena-mobile-brand');
      const toggle = document.querySelector('.arena-mobile-nav-toggle');
      const menu = document.querySelector('.arena-mobile-menu');
      const profile = document.querySelector('.arena-mobile-menu-profile');
      const list = [...(menu?.querySelectorAll('.hp-nav-list') ?? [])].find(item => item.checkVisibility());
      const inactiveLink = list?.querySelector('a.hp-nav-link:not([aria-current="page"])');
      // Home is the current page here, so its own row carries the current-page treatment.
      const activeLink = menu?.querySelector('a.hp-nav-link[aria-current="page"]');
      const section = menu?.querySelector('details.hp-mode > summary');
      const modeName = [...(menu?.querySelectorAll('.hp-mode-name') ?? [])].find(item => item.checkVisibility());
      const rect = profile?.getBoundingClientRect();
      const topbarStyles = topbar ? getComputedStyle(topbar) : null;
      const toggleStyles = toggle ? getComputedStyle(toggle) : null;
      const menuStyles = menu ? getComputedStyle(menu) : null;
      const inactiveLinkStyles = inactiveLink ? getComputedStyle(inactiveLink) : null;
      const activeLinkStyles = activeLink ? getComputedStyle(activeLink) : null;
      const profileStyles = profile ? getComputedStyle(profile) : null;
      const activeContract = {
        borderColor: activeLinkStyles?.borderLeftColor || '',
        color: activeLinkStyles?.color || '',
        background: activeLinkStyles?.backgroundColor || '',
        plate: activeLink ? getComputedStyle(activeLink, '::before').opacity : '',
        indicator: activeLink ? getComputedStyle(activeLink, '::after').opacity : '',
      };
      return {
        bodyPosition: getComputedStyle(document.body).position,
        htmlOverflow: getComputedStyle(document.documentElement).overflow,
        profileWidth: rect?.width || 0,
        profileRight: rect?.right || 0,
        viewportWidth: innerWidth,
        modeName: modeName?.textContent?.trim() || '',
        visibleLists: [...(menu?.querySelectorAll('.hp-nav-list') ?? [])].filter(item => item.checkVisibility()).length,
        modeButtons: menu ? menu.querySelectorAll('details.hp-mode > summary').length : 0,
        iconSizes: [...new Set([...(menu?.querySelectorAll('.hp-nav-list .hp-nav-art') ?? [])].map(img => `${img.getAttribute('width')}x${img.getAttribute('height')}`))],
        overflowX: menu ? menu.scrollWidth - menu.clientWidth : -1,
        avatarFallback: document.querySelector('.auth-avatar > span')?.textContent || '',
        avatarImageHidden: getComputedStyle(document.querySelector('.auth-avatar img')).display === 'none',
        avatarFrame: getComputedStyle(document.querySelector('.auth-avatar')).backgroundImage,
        avatarSurface: getComputedStyle(document.querySelector('.auth-avatar > span')).backgroundImage,
        missingRoutes: [
          '/articles', '/standard/matchups', '/standard/deck-builder', '/classes', '/tierlist', '/legendaries',
          '/heroes', '/library', '/battlegrounds/tier-list', '/battlegrounds/strategies',
          '/battlegrounds/tier-builder', '/gallery', '/guides-archive', '/contests',
        ].filter(path => !document.querySelector(`#arena-mobile-menu .hp-nav-list a[href="${path}/"]`)),
        toggleSize: (() => {
          const toggleRect = toggle?.getBoundingClientRect();
          return { width: toggleRect?.width || 0, height: toggleRect?.height || 0 };
        })(),
        topbarMinHeight: topbarStyles?.minHeight || '',
        topbarBorder: topbarStyles?.borderBottomWidth || '',
        topbarBorderImage: topbarStyles?.borderImageSource || '',
        topbarBorderImageWidth: topbarStyles?.borderImageWidth || '',
        topbarColor: topbarStyles?.color || '',
        topbarBackground: topbarStyles?.backgroundImage || '',
        topbarShadow: topbarStyles?.boxShadow || '',
        topbarBackdrop: topbarStyles?.backdropFilter || '',
        brandColor: brand ? getComputedStyle(brand).color : '',
        brandSize: brand ? getComputedStyle(brand).fontSize : '',
        toggleBorder: toggleStyles?.borderTopColor || '',
        toggleRadius: toggleStyles?.borderRadius || '',
        toggleColor: toggleStyles?.color || '',
        toggleBackground: toggleStyles?.backgroundColor || '',
        toggleShadow: toggleStyles?.boxShadow || '',
        menuTop: menuStyles?.top || '',
        menuGap: menuStyles?.gap || '',
        menuPadding: menuStyles?.padding || '',
        menuBorder: menuStyles?.borderTopWidth || '',
        menuBorderImage: menuStyles?.borderImageSource || '',
        menuBorderImageWidth: menuStyles?.borderImageWidth || '',
        menuRadius: menuStyles?.borderRadius || '',
        menuBackground: menuStyles?.backgroundImage || '',
        menuShadow: menuStyles?.boxShadow || '',
        menuBackdrop: menuStyles?.backdropFilter || '',
        linkMinHeight: inactiveLinkStyles?.minHeight || '',
        linkPadding: inactiveLinkStyles?.padding || '',
        linkBorderTop: inactiveLinkStyles?.borderTopWidth || '',
        linkBorderLeft: inactiveLinkStyles?.borderLeftWidth || '',
        linkRadius: inactiveLinkStyles?.borderRadius || '',
        linkColor: inactiveLinkStyles?.color || '',
        linkBackground: inactiveLinkStyles?.backgroundColor || '',
        linkSize: inactiveLinkStyles?.fontSize || '',
        linkWeight: inactiveLinkStyles?.fontWeight || '',
        linkShadow: inactiveLinkStyles?.textShadow || '',
        activeColor: activeContract.color,
        activeBackground: activeContract.background,
        activePlate: activeContract.plate,
        activeIndicator: activeContract.indicator,
        modeButtonHeight: section?.getBoundingClientRect().height || 0,
        linkHeight: inactiveLink?.getBoundingClientRect().height || 0,
        linkFont: inactiveLinkStyles?.fontFamily || '',
        profilePosition: profileStyles?.position || '',
        profileMinHeight: profileStyles?.minHeight || '',
        profilePadding: profileStyles?.padding || '',
        profileOverflow: profileStyles?.overflow || '',
        profileBorder: profileStyles?.borderTopWidth || '',
        profileRadius: profileStyles?.borderRadius || '',
        profileColor: profileStyles?.color || '',
        profileBackground: profileStyles?.backgroundImage || '',
        profileShadow: profileStyles?.boxShadow || '',
        profileAfterDisplay: profile ? getComputedStyle(profile, '::after').display : '',
        undersizedControls: [...document.querySelectorAll('#arena-mobile-menu a[href], #arena-mobile-menu button:not([disabled])')]
          .filter(element => element.checkVisibility())
          .map(element => element.getBoundingClientRect())
          .filter(rect => rect.width < 44 || rect.height < 44)
          .length,
      };
    });
    if (openState.bodyPosition !== 'fixed' || openState.htmlOverflow !== 'hidden') failures.push('mobile menu: background is not scroll-locked');
    if (openState.modeName !== 'Стандарт') failures.push(`mobile menu: on Home the mode button names ${openState.modeName}, the default is Standard`);
    if (openState.visibleLists !== 1 || openState.modeButtons !== 1) failures.push(`mobile menu: ${openState.visibleLists} lists / ${openState.modeButtons} mode buttons, one of each is expected`);
    if (openState.iconSizes.length !== 1 || openState.iconSizes[0] !== '40x40') failures.push(`mobile menu: icons must be painted 40 px images (${openState.iconSizes})`);
    if (openState.overflowX > 0) failures.push(`mobile menu: the drawer scrolls horizontally by ${openState.overflowX} px`);
    if (/hsdisplay|hs-display/i.test(openState.linkFont)) failures.push('mobile menu: menu text must not use the HSDisplay font');
    if (openState.linkHeight < 56 || openState.modeButtonHeight < 72) failures.push(`mobile menu: rows shrank (${openState.linkHeight} / ${openState.modeButtonHeight})`);
    if (!openState.profileWidth || openState.profileRight > openState.viewportWidth + 1) failures.push('mobile menu: profile control frame overflows');
    if (openState.missingRoutes.length) failures.push(`mobile menu: missing routes ${openState.missingRoutes.join(', ')}`);
    if (openState.avatarFallback !== 'QS' || !openState.avatarImageHidden) failures.push('mobile menu: broken avatar did not fall back to user initials');
    if (!openState.avatarFrame.includes('conic-gradient') || !openState.avatarSurface.includes('radial-gradient')) failures.push('mobile menu: branded avatar frame or personalized surface is missing');
    if (openState.toggleSize.width < 44 || openState.toggleSize.height < 44) failures.push(`mobile menu: toggle target is ${openState.toggleSize.width}×${openState.toggleSize.height}`);
    if (openState.undersizedControls) failures.push(`mobile menu: ${openState.undersizedControls} visible controls are smaller than 44×44`);
    if (openState.topbarMinHeight !== '61px'
      || openState.topbarBorder !== '10px'
      || !openState.topbarBorderImage.includes('main-page-rail-border.png')
      || openState.topbarBorderImageWidth !== '0 0 10px'
      || openState.topbarColor !== 'rgb(255, 241, 202)'
      || !openState.topbarBackground.includes('arena-rail-red.jpg')
      || openState.topbarShadow === 'none'
      || openState.topbarBackdrop !== 'none'
      || openState.brandColor !== 'rgb(255, 240, 196)'
      || openState.brandSize !== '18.88px'
      || openState.toggleBorder !== 'rgb(241, 210, 126)'
      || openState.toggleRadius !== '4px'
      || openState.toggleColor !== 'rgb(255, 239, 199)'
      || openState.toggleBackground !== 'rgba(45, 4, 7, 0.62)'
      || openState.toggleShadow === 'none'
      || openState.menuTop !== '61px'
      || openState.menuGap !== '8px'
      || openState.menuPadding !== '11.2px 11.2px 16px'
      || openState.menuBorder !== '0px'
      || !openState.menuBorderImage.includes('main-page-rail-border.png')
      || openState.menuBorderImageWidth !== '0 7px 0 0'
      || openState.menuRadius !== '0px'
      || !openState.menuBackground.includes('arena-rail-red.jpg')
      || openState.menuShadow === 'none'
      || openState.menuBackdrop !== 'none'
      || openState.linkMinHeight !== '56px'
      || openState.linkPadding !== '6px 12px 6px 10px'
      || openState.linkBorderTop !== '0px'
      || openState.linkBorderLeft !== '0px'
      || openState.linkRadius !== '12px'
      || openState.linkColor !== 'rgb(251, 239, 213)'
      || openState.linkBackground !== 'rgba(0, 0, 0, 0)'
      || openState.linkSize !== '17px'
      || openState.linkWeight !== '600'
      || openState.linkShadow === 'none'
      || openState.activeIndicator !== '1'
      || openState.activeColor !== 'rgb(255, 250, 240)'
      || openState.activePlate !== '1'
      || openState.profilePosition !== 'relative'
      || openState.profileMinHeight !== '50px'
      || openState.profilePadding !== '10.88px 12.8px'
      || openState.profileOverflow !== 'hidden'
      || openState.profileBorder !== '1px'
      || openState.profileRadius !== '2px'
      || openState.profileColor !== 'rgb(255, 240, 200)'
      || openState.profileBackground === 'none'
      || openState.profileShadow === 'none'
      || openState.profileAfterDisplay !== 'none') {
      failures.push(`mobile menu: parchment visual contract changed (${JSON.stringify(openState)})`);
    }
    await auditAccessibility(page, 'mobile menu open');
    await page.screenshot({ path: `${OUT}/mobile-menu-open.png`, fullPage: false });

    stage = 'forward focus trap';
    await page.evaluate(() => {
      const menu = document.querySelector('#arena-mobile-menu');
      const visible = [...menu.querySelectorAll('a[href], button:not([disabled]), summary')]
        .filter(element => element.checkVisibility());
      visible.at(-1)?.focus();
    });
    await page.keyboard.press('Tab');
    // The first control of the drawer is the mode switch, then «Главная» and the list.
    const cycledToFirst = await page.evaluate(() => document.activeElement === document.querySelector('#arena-mobile-menu summary.hp-mode-button'));
    if (!cycledToFirst) failures.push('mobile menu: Tab escaped instead of cycling to the first control');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    const cycledToLast = await page.evaluate(() => {
      const visible = [...document.querySelectorAll('#arena-mobile-menu a[href], #arena-mobile-menu button:not([disabled]), #arena-mobile-menu summary')]
        .filter(element => element.checkVisibility());
      return document.activeElement === visible.at(-1);
    });
    if (!cycledToLast) failures.push('mobile menu: Shift+Tab escaped instead of cycling to the last control');
    stage = 'escape close and restore';
    await page.keyboard.press('Escape');
    await page.waitForSelector('.arena-mobile-menu', { hidden: true });
    await page.waitForFunction(() => document.activeElement?.classList.contains('arena-mobile-nav-toggle'), { timeout: 5_000 });

    stage = 'backdrop close';
    await page.click('.arena-mobile-nav-toggle');
    await page.waitForSelector('.arena-mobile-menu', { visible: true });
    await page.click('.arena-mobile-drawer-backdrop');
    await page.waitForSelector('.arena-mobile-menu', { hidden: true });
    const closedPosition = await page.evaluate(() => getComputedStyle(document.body).position);
    if (closedPosition === 'fixed') failures.push('mobile menu: scroll lock was not released');
    await page.screenshot({ path: `${OUT}/mobile-menu-closed.png`, fullPage: false });
    console.log('✓ mobile menu interaction and scroll lock');
  } catch (error) {
    const active = await page.evaluate(() => ({
      tag: document.activeElement?.tagName || '',
      className: document.activeElement?.className || '',
      label: document.activeElement?.getAttribute('aria-label') || '',
    })).catch(() => ({}));
    failures.push(`mobile menu [${stage}]: ${error.message}; active=${JSON.stringify(active)}`);
  } finally {
    await page.close();
  }
}

async function assertCardLightboxPresentation(page, label, expectedColumns) {
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.card-modal-lightbox')).opacity === '1');
  const material = await page.evaluate(() => {
    const element = selector => document.querySelector(selector);
    const style = selector => getComputedStyle(element(selector));
    const rect = selector => {
      const bounds = element(selector).getBoundingClientRect();
      return { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom, width: bounds.width, height: bounds.height };
    };
    const backdrop = style('.card-modal-backdrop');
    const shell = style('.card-modal-shell');
    const stats = style('.card-modal-stats');
    const close = style('.card-modal-close');
    const inlineOwners = [
      '.card-modal-lightbox',
      '.card-modal-backdrop',
      '.card-modal-shell',
      '.card-modal-image',
      '.card-modal-close',
    ].filter(selector => element(selector)?.hasAttribute('style'));
    return {
      backdropImage: backdrop.backgroundImage,
      shellImage: shell.backgroundImage,
      shellBorderImage: shell.borderImageSource,
      shellBorderWidth: Number.parseFloat(shell.borderTopWidth),
      shellColumnCount: shell.gridTemplateColumns.split(' ').filter(Boolean).length,
      statsBackground: stats.backgroundColor,
      closeBackground: close.backgroundImage,
      closeSize: [close.width, close.height],
      shellRect: rect('.card-modal-shell'),
      imageRect: rect('.card-modal-image'),
      statsRect: rect('.card-modal-stats'),
      viewport: { width: innerWidth, height: innerHeight },
      inlineOwners,
    };
  });
  const prefix = `lightbox ${label}`;
  if (!material.backdropImage.includes('arena-rail-red.jpg')) failures.push(`${prefix}: canonical red backdrop texture is missing`);
  if (!material.shellImage.includes('arena-rail-red.jpg')) failures.push(`${prefix}: canonical red panel texture is missing`);
  if (!material.shellBorderImage.includes('main-page-rail-border.png') || material.shellBorderWidth < 9) failures.push(`${prefix}: wooden panel frame is missing`);
  if (material.shellColumnCount !== expectedColumns) failures.push(`${prefix}: expected ${expectedColumns} grid columns, received ${material.shellColumnCount}`);
  if (material.statsBackground !== 'rgba(45, 3, 7, 0.56)') failures.push(`${prefix}: unexpected stats material ${material.statsBackground}`);
  if (!material.closeBackground.includes('linear-gradient')) failures.push(`${prefix}: shared close-button material is missing`);
  if (material.closeSize[0] !== '44px' || material.closeSize[1] !== '44px') failures.push(`${prefix}: close target is ${material.closeSize.join(' × ')}`);
  if (material.inlineOwners.length) failures.push(`${prefix}: presentation leaked back into inline styles (${material.inlineOwners.join(', ')})`);
  for (const [name, bounds] of [['shell', material.shellRect], ['image', material.imageRect], ['stats', material.statsRect]]) {
    if (bounds.width <= 0 || bounds.height <= 0) failures.push(`${prefix}: ${name} has no rendered area`);
    if (bounds.left < -1 || bounds.top < -1 || bounds.right > material.viewport.width + 1 || bounds.bottom > material.viewport.height + 1) {
      failures.push(`${prefix}: ${name} escapes the viewport (${JSON.stringify(bounds)})`);
    }
  }
}

async function assertCardTooltipPresentation(page, label) {
  await page.hover('.hs-tier-card');
  await page.waitForSelector('.card-stats-tooltip--parchment', { visible: true });
  const material = await page.evaluate(() => {
    const tooltip = document.querySelector('.card-stats-tooltip--parchment');
    const header = tooltip.querySelector('.card-stats-tooltip-header');
    const row = tooltip.querySelector('.card-stats-tooltip-row');
    const bounds = tooltip.getBoundingClientRect();
    const tooltipStyle = getComputedStyle(tooltip);
    const headerStyle = getComputedStyle(header);
    const rowStyle = getComputedStyle(row);
    return {
      borderImage: tooltipStyle.borderImageSource,
      borderWidth: Number.parseFloat(tooltipStyle.borderTopWidth),
      background: tooltipStyle.backgroundImage,
      headerBackground: headerStyle.backgroundImage,
      rowBackground: rowStyle.backgroundColor,
      rowRadius: rowStyle.borderRadius,
      rect: { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom, width: bounds.width, height: bounds.height },
      viewport: { width: innerWidth, height: innerHeight },
    };
  });
  const prefix = `card tooltip ${label}`;
  if (!material.borderImage.includes('main-page-rail-border.png') || material.borderWidth < 8) failures.push(`${prefix}: wooden frame is missing`);
  if (!hasParchmentTexture(material.background)) failures.push(`${prefix}: parchment surface is missing`);
  if (!material.headerBackground.includes('arena-rail-red.jpg')) failures.push(`${prefix}: red header texture is missing`);
  if (material.rowBackground !== 'rgba(255, 244, 216, 0.28)' || material.rowRadius !== '0px') failures.push(`${prefix}: row material changed`);
  if (material.rect.width <= 0 || material.rect.height <= 0) failures.push(`${prefix}: preview has no rendered area`);
  if (material.rect.left < -1 || material.rect.top < -1 || material.rect.right > material.viewport.width + 1 || material.rect.bottom > material.viewport.height + 1) {
    failures.push(`${prefix}: preview escapes the viewport (${JSON.stringify(material.rect)})`);
  }
}

for (const [label, viewport] of [
  ['desktop', { width: 1280, height: 720 }],
  ['compact desktop', { width: 1024, height: 640 }],
]) {
  const page = await createQaPage();
  await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
  await mockApplicationApi(page, { authenticated: true });
  try {
    await page.goto(`${BASE}/tierlist`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await waitForMeaningfulPage(page, 'Тир-лист');
    await page.waitForSelector('.hs-tier-card');
    await assertCardTooltipPresentation(page, label);
    await page.$eval('.hs-tier-card', element => element.click());
    await page.waitForSelector('.card-modal-lightbox', { visible: true });
    await assertCardLightboxPresentation(page, label, 2);
    await page.click('.card-modal-lightbox [aria-label="Закрыть"]');
    await page.waitForSelector('.card-modal-lightbox', { hidden: true });
    console.log(`✓ ${label} lightbox material and geometry`);
  } catch (error) {
    failures.push(`${label} lightbox: ${error.message}`);
  } finally {
    await page.close();
  }
}

// Card lightbox: opening it must freeze the underlying mobile document and
// closing it must restore both the scroll position and inline styles.
{
  const page = await createQaPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await mockApplicationApi(page, { authenticated: true });
  try {
    await page.goto(`${BASE}/tierlist`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await waitForMeaningfulPage(page, 'Тир-лист');
    await page.waitForSelector('.hs-tier-card');
    await page.evaluate(() => window.scrollTo(0, 650));
    await new Promise(resolve => setTimeout(resolve, 150));
    await page.$eval('.hs-tier-card', element => element.click());
    await page.waitForSelector('.card-modal-lightbox', { visible: true });
    await auditAccessibility(page, 'mobile lightbox open', '.card-modal-lightbox');
    await assertCardLightboxPresentation(page, 'mobile', 1);
    const locked = await page.evaluate(() => ({
      bodyPosition: getComputedStyle(document.body).position,
      htmlOverflow: getComputedStyle(document.documentElement).overflow,
      bodyTop: document.body.style.top,
      scrollY: window.scrollY,
    }));
    await page.evaluate(() => window.scrollBy(0, 500));
    const afterAttempt = await page.evaluate(() => ({ bodyTop: document.body.style.top, scrollY: window.scrollY }));
    if (locked.bodyPosition !== 'fixed' || locked.htmlOverflow !== 'hidden') failures.push('lightbox: background is not scroll-locked');
    if (afterAttempt.bodyTop !== locked.bodyTop || afterAttempt.scrollY !== locked.scrollY) failures.push('lightbox: background moved while open');
    await page.click('.card-modal-lightbox [aria-label="Закрыть"]');
    await page.waitForSelector('.card-modal-lightbox', { hidden: true });
    const restored = await page.evaluate(() => ({ position: getComputedStyle(document.body).position, scrollY: window.scrollY }));
    if (restored.position === 'fixed') failures.push('lightbox: body remained fixed after close');
    if (restored.scrollY < 500) failures.push(`lightbox: scroll position was not restored (${restored.scrollY})`);
    console.log('✓ mobile lightbox scroll lock and restore');
  } catch (error) {
    const diagnostic = await page.evaluate(() => document.body?.innerText.slice(0, 240).replace(/\s+/g, ' ') || 'empty body').catch(() => 'unavailable body');
    failures.push(`mobile lightbox: ${error.message}; page: ${diagnostic}`);
  } finally {
    await page.close();
  }
}

await browser.close();

if (failures.length) {
  console.error('\nE2E QA FAILURES:');
  failures.forEach(failure => console.error(`  ✗ ${failure}`));
  process.exit(1);
}

console.log(`\nAll authenticated/mobile E2E checks passed. Screenshots: ${OUT}`);
