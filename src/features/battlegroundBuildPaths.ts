/**
 * The page of an open Firestone build: `/battlegrounds/builds/<name>/`, the build's key without its source prefix
 * (`firestone-demon-self-damage` → `demon-self-damage`). Only Firestone's builds have pages: they carry the average
 * place and the cards' tavern tiers the page is made of.
 */
const PREFIX = 'firestone-';
const SLUG = /^[a-z0-9][a-z0-9-]{0,98}$/;

export function battlegroundBuildPath(key: string): string | null {
  if (!key.startsWith(PREFIX)) return null;
  const slug = key.slice(PREFIX.length);
  return SLUG.test(slug) ? `/battlegrounds/builds/${slug}/` : null;
}

/** The key of the build a page address names, or null for an address no build can have. */
export function battlegroundBuildKey(slug: string): string | null {
  return SLUG.test(slug) ? `${PREFIX}${slug}` : null;
}
