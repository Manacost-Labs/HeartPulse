export type AccountTab = 'personal' | 'subscription' | 'app' | 'decks';

export const ACCOUNT_TABS: ReadonlyArray<{ id: AccountTab; label: string }> = [
  { id: 'personal', label: 'Персональные данные' },
  { id: 'subscription', label: 'Подписка' },
  { id: 'app', label: 'Приложение' },
  { id: 'decks', label: 'Мои колоды' },
];

/**
 * Section anchors that existed before the account had tabs. FAQ answers, the
 * Boosty row's «Подтвердить» and old bookmarks still link to them, so each
 * one opens the tab that now holds the section.
 */
const SECTION_TABS: Readonly<Record<string, AccountTab>> = {
  'account-access': 'subscription',
  'account-tracker-data': 'app',
  // The app's "My replays on the site" link (Settings → Account) opens the replay list.
  'account-replays': 'app',
  'account-public-profile': 'personal',
  'account-links': 'personal',
  'account-settings': 'personal',
  'account-contests': 'personal',
  'account-twitch': 'personal',
};

/**
 * The statistics moved from the account's tab to their own section `/me/`
 * (docs/specs/player-stats-pages.md): the tab's old anchors lead there.
 */
const MOVED_TO_CABINET = new Set(['stats', 'account-game-stats']);

/** `/me/` for an anchor of the old «Моя статистика» tab, else null. */
export function accountRedirectFromHash(hash: string): string | null {
  let key: string;
  try {
    key = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return null;
  }
  return MOVED_TO_CABINET.has(key) ? '/me/' : null;
}

/** The tab a location hash (`#stats`, `#account-access`) asks for, or null for any other hash. */
export function accountTabFromHash(hash: string): AccountTab | null {
  let key: string;
  try {
    key = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return null;
  }
  if (ACCOUNT_TABS.some(tab => tab.id === key)) return key as AccountTab;
  // Own keys only: `#constructor` must not resolve through the prototype.
  return Object.hasOwn(SECTION_TABS, key) ? SECTION_TABS[key] : null;
}
