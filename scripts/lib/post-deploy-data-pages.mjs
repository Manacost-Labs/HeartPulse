/**
 * Indexable pages whose server HTML carries data read from Express, and the
 * `marker` that only the HTML with that data has: a CSS class of the data
 * block, which does not depend on how much data there is (a word count does).
 * The copy without the data is what the build makes without Express, or what
 * a first-paint read that missed its 600 ms budget ships. `copyWords` and
 * `dataWords` are only what a stand measured on 2026-11-16 (the copy against the page with live data) and show the size
 * of the difference.
 * The warm-up after a deploy (`scripts/warm-prerendered-pages.mjs`) waits for
 * the marker, and a production monitor can use the same table.
 *
 * `isr` pages are prerendered at build time (the build has no Express), so
 * their copy is replaced through `/health/next/revalidate/`
 * (`DATA_PAGES` in apps/public-web/app/health/next/revalidate/route.ts must
 * list exactly these). Dynamic pages have no build copy; they ship without the
 * data when their first-paint read misses its budget (a cold or busy server).
 */
export const DATA_PAGES = [
  { path: '/standard/meta/', isr: true, marker: 'standard-meta__results', copyWords: 213, dataWords: 345 },
  { path: '/standard/meta/wild/', isr: true, marker: 'standard-meta__results', copyWords: 213, dataWords: 345 }, // words: the Standard page's, not a stand measurement
  { path: '/articles/', isr: true, marker: 'article-card-modern', copyWords: 144, dataWords: 895 },
  { path: '/standard/matchups/', isr: true, marker: 'ui-matchup-matrix__grid', copyWords: 120, dataWords: 1500 }, // words: an estimate, not a stand measurement
  // The open frame of the Vicious Gold report (#656): the archetype rows exist only with data; words not measured.
  { path: '/standard/vicious-gold/', isr: true, marker: 'vsgold-deck-row', copyWords: 0, dataWords: 0 },
  // Mode hubs (#557): the block «Сейчас в …» exists only with data; words not measured.
  { path: '/standard/', isr: true, marker: 'mode-hub__now', copyWords: 0, dataWords: 0 },
  { path: '/wild/', isr: true, marker: 'mode-hub__now', copyWords: 0, dataWords: 0 },
  // The guide archive: the first page of cards; the copy has skeletons, whose class lists have no `guide-archive-card-meta`.
  { path: '/guides-archive/', isr: true, marker: 'guide-archive-card-meta', copyWords: 0, dataWords: 0 },
  { path: '/leaderboards/', marker: 'leaderboards-table__rank', copyWords: 197, dataWords: 811 },
  { path: '/cosmetics/', marker: 'cosmetics-hero-card', copyWords: 192, dataWords: 314 },
  { path: '/cosmetics/heroes/', marker: 'cosmetics-hero-card', copyWords: 193, dataWords: 315 },
  { path: '/cosmetics/coins/', marker: 'cosmetics-grid-coins', copyWords: 133, dataWords: 437 },
  { path: '/cosmetics/pets/', marker: 'cosmetics-pet-card', copyWords: 134, dataWords: 234 },
  { path: '/streamers/', marker: 'streamers-toolbar', copyWords: 144, dataWords: 786 },
  { path: '/standard/archetypes/', marker: 'archetype-row__rank', copyWords: 186, dataWords: 3603 },
  // The Wild list (#637): the same rows as the Standard list; words not measured.
  { path: '/standard/archetypes/wild/', marker: 'archetype-row__rank', copyWords: 0, dataWords: 0 },
  // One deck card for every viewer (#675): the numbers of a deck exist only in a card with data (the loader draws
  // `fun-deck-tiles-skeleton-stats`, an empty selection a notice).
  { path: '/standard/fun-decks/', marker: 'fun-deck-tiles__stats', copyWords: 279, dataWords: 410 },
  // The deck hub and the class pages (#309, #650): dynamic, 503 with Retry-After until the catalog is warm after a
  // restart. The hub's marker is a deck code (only a copy whose builds came in time has one; the warm-up also fills
  // the shared build loader), a class page's the table of its archetypes. Words: not measured.
  { path: '/standard/decks/', marker: 'decks-hub__code', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/deathknight/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/demonhunter/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/druid/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/hunter/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/mage/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/paladin/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/priest/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/rogue/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/shaman/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/warlock/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/standard/decks/warrior/', marker: 'decks-class__table', copyWords: 0, dataWords: 0 },
  { path: '/', marker: 'home-orbit-class__copy', copyWords: 363, dataWords: 433 },
];

/** A streamer profile (`/streamers/<slug>/`): the slug is taken from the list page. */
export const STREAMER_PROFILE_PAGE = { marker: 'streamers-profile__identity', copyWords: 127, dataWords: 766 };

/** Whether the HTML has an element whose `class` names the marker. */
export function hasMarker(html, marker) {
  for (let from = html.indexOf('class="'); from !== -1; from = html.indexOf('class="', from + 7)) {
    const value = html.slice(from + 7, html.indexOf('"', from + 7));
    if (value.split(' ').includes(marker)) return true;
  }
  return false;
}

/** The text of an HTML document: tags are walked over one by one, `script` and `style` elements are skipped whole. */
export function visibleText(html) {
  const lower = html.toLowerCase();
  const parts = [];
  let position = 0;
  while (position < html.length) {
    const open = html.indexOf('<', position);
    if (open === -1) { parts.push(html.slice(position)); break; }
    parts.push(html.slice(position, open), ' ');
    const tagEnd = html.indexOf('>', open);
    if (tagEnd === -1) break;
    position = tagEnd + 1;
    for (const raw of ['script', 'style']) {
      if (!lower.startsWith(`<${raw}`, open) || !/[\s>/]/.test(lower[open + raw.length + 1] ?? '>')) continue;
      const close = lower.indexOf(`</${raw}`, position);
      position = close === -1 ? html.length : (html.indexOf('>', close) + 1 || html.length);
    }
  }
  return parts.join('');
}

/** Visible words of an HTML document. */
export function countWords(html) {
  return visibleText(html).split(/\s+/).filter(Boolean).length;
}
