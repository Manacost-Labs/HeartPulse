/**
 * Pages that moved to another site, answered with one permanent redirect
 * before any page code runs (`proxy.ts`). One declarative entry per old path:
 *
 * - `from`: the HearthPulse path, without the trailing slash. A `:name`
 *   segment captures one path segment; `params.name` (a RegExp) must accept
 *   it, or the path is not redirected. Both the slash-less and the canonical
 *   slash form match.
 * - `to`: the absolute target URL. `:name` in its path is replaced by the
 *   captured segment, already validated. A function instead receives the
 *   validated segments and the request query and returns the absolute URL,
 *   for targets that depend on a value (a card's own page, the old
 *   `/tierlist?class=` view); `base` then names the page it falls back to,
 *   which the route inventory lists as the route's `redirectTarget`.
 * - `query`: the only query keys carried over, in the target's order. `from`
 *   is the old key, `to` the new one (defaults to `from`), `match` the values
 *   the target understands. Every other key or value is dropped, so tracking or
 *   stale state never reaches the new site.
 *
 * Rules must not carry the `g` or `y` flag (a stateful `.test`); compiling an
 * entry with one throws.
 *
 * Every `from` must also be covered by the literal `config.matcher` of
 * `proxy.ts` (Next.js cannot read it from here) and by the moved-pages location
 * of `deploy/nginx/arena-html-routing.conf`;
 * `tests/external-page-redirects.test.mjs` fails when one is missing, and the
 * route inventory marks each moved route `kind: "external-redirect"`. See
 * docs/specs/external-page-redirects.md.
 */
import { MANACOST_BG_CARDS } from './manacostBattlegroundCards.mjs';

const CARD_ID = /^[A-Za-z0-9_]{2,80}$/;

const MANACOST = 'https://hs-manacost.ru';
const ARENA_CLASS = /^(?:death-knight|demon-hunter|druid|hunter|mage|paladin|priest|rogue|shaman|warlock|warrior|neutral)$/;
const ARENA_CARD_TIERS = `${MANACOST}/arena/card-tier-list/`;
const BG_LIBRARY = `${MANACOST}/library/battlegrounds/`;
const BG_STRATEGIES = `${MANACOST}/battleground/strategies/`;
const BG_HEROES = `${MANACOST}/battleground/heroes/`;
/** The Timewarped minions, a list of their own in the hs-manacost.ru library. */
const BG_TIMEWARPED = `${BG_LIBRARY}timewarped-minions/`;
/** HearthPulse's library kinds that hs-manacost.ru lists under the same slug. */
const SHARED_BG_KINDS = /^(?:minions|spells|anomalies|quests|rewards|darkmoon-prizes|trinkets)$/;
/** Every kind of HearthPulse's current library: the shared ones, the Dark Gifts (no page there) and the Timewarped cards (their own page there). */
const BG_KIND = /^(?:minions|spells|anomalies|dark-gifts|quests|rewards|darkmoon-prizes|trinkets|timewarped)$/;
/** An old card address: any (often percent-encoded Russian) slug, then the dbfId. */
const BG_CARD = /^[^/]*-[1-9][0-9]{0,8}$/;
const BG_ARCHIVE_KIND = SHARED_BG_KINDS;

/** The list of a library kind on hs-manacost.ru; `archive` opens its archived pool. */
function bgKindTarget(kind, archive = false) {
  if (kind === 'timewarped') return BG_TIMEWARPED;
  if (!SHARED_BG_KINDS.test(kind)) return BG_LIBRARY;
  return `${BG_LIBRARY}${kind}/${archive ? '?pool=archive' : ''}`;
}

/**
 * A card's own page on hs-manacost.ru, found by its dbfId in the table synced from that site's sitemap
 * (`scripts/sync-manacost-bg-card-redirects.mjs`): its slug is English, so the old Russian slug cannot be reused
 * without a second redirect there. A card it does not list goes to the list of its kind.
 */
function bgCardTarget(kind, card, archive = false) {
  const dbfId = card.slice(card.lastIndexOf('-') + 1);
  const path = Object.hasOwn(MANACOST_BG_CARDS, dbfId) ? MANACOST_BG_CARDS[dbfId] : null;
  return path ? `${BG_LIBRARY}${path}/` : bgKindTarget(kind, archive);
}

/** The old class view `/tierlist?class=<id>` (`any` was the neutral cards) opens that class's page. */
function tierListTarget(values, searchParams) {
  const value = searchParams.get('class');
  const slug = value === 'any' ? 'neutral' : value;
  return slug && ARENA_CLASS.test(slug) ? `${ARENA_CARD_TIERS}${slug}/` : ARENA_CARD_TIERS;
}

/** @typedef {{ from: string, to?: string, match: RegExp }} QueryRule */
/** @typedef {(values: Record<string, string>, searchParams: URLSearchParams) => string} TargetFunction */
/** @typedef {{ from: string, to: string | TargetFunction, base?: string, params?: Record<string, RegExp>, query?: QueryRule[] }} ExternalRedirect */

/** @type {readonly ExternalRedirect[]} */
export const EXTERNAL_PAGE_REDIRECTS = Object.freeze([
  // «Сборка» lives on hs-manacost.ru: Standard by default, `?format=wild`, and the chosen card.
  {
    from: '/standard/assemble',
    to: `${MANACOST}/standard/assemble/`,
    query: [{ from: 'format', match: /^wild$/ }, { from: 'card', match: CARD_ID }],
  },
  // Arena: the hub, the class tier list, the legendary groups and the card tier list with its class pages.
  { from: '/arena', to: `${MANACOST}/arena/` },
  { from: '/classes', to: `${MANACOST}/arena/class-tier-list/` },
  { from: '/legendaries', to: `${MANACOST}/arena/legendary-groups/` },
  { from: '/tierlist', to: tierListTarget, base: ARENA_CARD_TIERS },
  { from: '/tierlist/:classSlug', to: `${ARENA_CARD_TIERS}:classSlug/`, params: { classSlug: ARENA_CLASS } },
  // Battlegrounds: the hub; the build tier list, the lobby picker, the strategies builder and every build page
  // become the strategies tier list; the personal tier builder has no counterpart and opens the hub.
  { from: '/battlegrounds', to: `${MANACOST}/battlegrounds/` },
  { from: '/battlegrounds/tier-list', to: BG_STRATEGIES },
  { from: '/battlegrounds/strategies', to: BG_STRATEGIES },
  { from: '/battlegrounds/lobby', to: BG_STRATEGIES },
  { from: '/battlegrounds/tier-builder', to: `${MANACOST}/battlegrounds/` },
  { from: '/battlegrounds/builds/:buildSlug', to: BG_STRATEGIES, params: { buildSlug: /^[a-z0-9][a-z0-9-]{0,98}$/ } },
  // Heroes: hs-manacost.ru has one heroes tier list and no page per hero.
  { from: '/heroes', to: BG_HEROES },
  { from: '/heroes/:dbfId', to: BG_HEROES, params: { dbfId: /^[1-9][0-9]*$/ } },
  // The Battlegrounds card library: its overview, each kind, the archive and each card's own page.
  { from: '/library', to: BG_LIBRARY },
  { from: '/library/archive', to: BG_LIBRARY },
  {
    from: '/library/archive/:kind', to: ({ kind }) => bgKindTarget(kind, true), base: BG_LIBRARY,
    params: { kind: BG_ARCHIVE_KIND },
  },
  {
    from: '/library/archive/:kind/:slugAndDbfId', to: ({ kind, slugAndDbfId }) => bgCardTarget(kind, slugAndDbfId, true), base: BG_LIBRARY,
    params: { kind: BG_ARCHIVE_KIND, slugAndDbfId: BG_CARD },
  },
  { from: '/library/:kind', to: ({ kind }) => bgKindTarget(kind), base: BG_LIBRARY, params: { kind: BG_KIND } },
  {
    from: '/library/:kind/:slugAndDbfId', to: ({ kind, slugAndDbfId }) => bgCardTarget(kind, slugAndDbfId), base: BG_LIBRARY,
    params: { kind: BG_KIND, slugAndDbfId: BG_CARD },
  },
]);

/** A moved page is cached by browsers and shared caches for a day: long enough to spare requests, short enough to correct a wrong target. */
export const EXTERNAL_REDIRECT_CACHE_CONTROL = 'public, max-age=86400';

const PARAM_SEGMENT = /^:([A-Za-z][A-Za-z0-9]*)$/;

/** A `g` or `y` RegExp keeps `lastIndex` between `.test` calls, so the same value would pass and fail alternately. */
function assertStateless(rule, where) {
  if (rule instanceof RegExp && (rule.global || rule.sticky)) throw new Error(`${where}: a RegExp with the g or y flag is stateful`);
}

function compile(entry) {
  for (const [name, rule] of Object.entries(entry.params ?? {})) assertStateless(rule, `${entry.from} :${name}`);
  for (const rule of entry.query ?? []) assertStateless(rule.match, `${entry.from} ?${rule.from}`);
  const names = [];
  const source = entry.from.split('/').map(segment => {
    const param = segment.match(PARAM_SEGMENT);
    if (!param) return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    names.push(param[1]);
    return '([^/]+)';
  }).join('/');
  return { entry, names, pattern: new RegExp(`^${source}/?$`) };
}

const COMPILED = EXTERNAL_PAGE_REDIRECTS.map(compile);

/**
 * The absolute URL a moved page redirects to, or `null` when `pathname` is not
 * a moved page (or one of its path parameters is not valid).
 * @param {string} pathname
 * @param {URLSearchParams} searchParams
 * @param {readonly ExternalRedirect[]} [redirects]
 * @returns {string | null}
 */
export function externalRedirectTarget(pathname, searchParams, redirects) {
  const compiled = redirects ? redirects.map(compile) : COMPILED;
  for (const { entry, names, pattern } of compiled) {
    const found = pathname.match(pattern);
    if (!found) continue;
    const values = {};
    let valid = true;
    names.forEach((name, index) => {
      const value = found[index + 1];
      if (!entry.params?.[name]?.test(value)) valid = false;
      values[name] = value;
    });
    if (!valid) return null;
    const target = new URL(typeof entry.to === 'function' ? entry.to(values, searchParams)
      : entry.to.replace(/:([A-Za-z][A-Za-z0-9]*)/g, (whole, name) => values[name] ?? whole));
    // A function target may already carry the query its page needs; a string target starts without one.
    if (typeof entry.to !== 'function') target.search = '';
    for (const rule of entry.query ?? []) {
      const value = searchParams.get(rule.from);
      if (value !== null && rule.match.test(value)) target.searchParams.set(rule.to ?? rule.from, value);
    }
    return target.toString();
  }
  return null;
}
