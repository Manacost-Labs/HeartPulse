/**
 * Pages that moved to another site, answered with one permanent redirect
 * before any page code runs (`proxy.ts`). One declarative entry per old path:
 *
 * - `from`: the HearthPulse path, without the trailing slash. A `:name`
 *   segment captures one path segment; `params.name` (a RegExp) must accept
 *   it, or the path is not redirected. Both the slash-less and the canonical
 *   slash form match.
 * - `to`: the absolute target URL. `:name` in its path is replaced by the
 *   captured segment, already validated.
 * - `query`: the only query keys carried over, in the target's order. `from`
 *   is the old key, `to` the new one (defaults to `from`), `match` the values
 *   the target understands. Every other key or value is dropped, so tracking or
 *   stale state never reaches the new site.
 *
 * Rules must not carry the `g` or `y` flag (a stateful `.test`); compiling an
 * entry with one throws.
 *
 * Every `from` must also be covered by the literal `config.matcher` of
 * `proxy.ts` (Next.js cannot read it from here);
 * `tests/external-page-redirects.test.mjs` fails when one is missing, and the
 * route inventory marks each moved route `kind: "external-redirect"`. See
 * docs/specs/external-page-redirects.md.
 */

const CARD_ID = /^[A-Za-z0-9_]{2,80}$/;

/** @typedef {{ from: string, to?: string, match: RegExp }} QueryRule */
/** @typedef {{ from: string, to: string, params?: Record<string, RegExp>, query?: QueryRule[] }} ExternalRedirect */

/** @type {readonly ExternalRedirect[]} */
export const EXTERNAL_PAGE_REDIRECTS = Object.freeze([
  // «Сборка» lives on hs-manacost.ru: Standard by default, `?format=wild`, and the chosen card.
  {
    from: '/standard/assemble',
    to: 'https://hs-manacost.ru/standard/assemble/',
    query: [{ from: 'format', match: /^wild$/ }, { from: 'card', match: CARD_ID }],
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
    const target = new URL(entry.to.replace(/:([A-Za-z][A-Za-z0-9]*)/g, (whole, name) => values[name] ?? whole));
    target.search = '';
    for (const rule of entry.query ?? []) {
      const value = searchParams.get(rule.from);
      if (value !== null && rule.match.test(value)) target.searchParams.set(rule.to ?? rule.from, value);
    }
    return target.toString();
  }
  return null;
}
