import type { SubscriptionEntitlementKey } from '../../modules/subscriptions/public';

/**
 * The public menu without icons or any client code: id, label, path, group.
 * The site menu (`navigationDefinitions.ts` adds the icons) and the server-built
 * «data unavailable» page (`apps/public-web/lib/unavailablePage.ts`) both read
 * it, so a label or a section changes here once.
 */
export type NavigationGroupId = 'home' | 'standard' | 'community' | 'footer' | 'admin';

/**
 * The three modes of the site: the menu shows the items of one at a time and a banner switches between them.
 * Arena and Battlegrounds moved to hs-manacost.ru (docs/specs/external-page-redirects.md).
 * `wild` is not a group of `NAVIGATION_DATA`: it lists the Standard pages opened in the Wild format
 * (`WILD_NAVIGATION_ITEMS`).
 */
export type NavigationModeId = Extract<NavigationGroupId, 'standard' | 'community'> | 'wild';

export const NAVIGATION_MODES = [
  { id: 'standard', label: 'Стандарт', description: 'Мета, матчапы, колоды, карты', homeTab: 'standard-meta', path: '/standard/meta' },
  { id: 'wild', label: 'Вольный', description: 'Все дополнения: мета, колоды, карты', homeTab: 'wild-meta', path: '/standard/meta/wild' },
  { id: 'community', label: 'Сообщество', description: 'Подборка, стримеры, конкурсы', homeTab: 'articles', path: '/articles' },
] as const satisfies readonly { id: NavigationModeId; label: string; description: string; homeTab: string; path: `/${string}` }[];

type NavigationDatum = {
  id: string;
  label: string;
  path: `/${string}`;
  group: NavigationGroupId;
  // The subscription the section sells; the page itself enforces access.
  entitlement: SubscriptionEntitlementKey | null;
  adminOnly?: boolean;
};

export const NAVIGATION_DATA = [
  { id: 'home', label: 'Главная', path: '/', group: 'home', entitlement: null },
  { id: 'standard-meta', label: 'Мета', path: '/standard/meta', group: 'standard', entitlement: 'standard' },
  { id: 'standard-matchups', label: 'Матчапы', path: '/standard/matchups', group: 'standard', entitlement: 'standard' },
  { id: 'constructed-archetypes', label: 'Архетипы', path: '/standard/archetypes', group: 'standard', entitlement: 'standard' },
  { id: 'fun-decks', label: 'Фан-колоды', path: '/standard/fun-decks', group: 'standard', entitlement: 'standard' },
  { id: 'standard-vicious-gold', label: 'VS Gold', path: '/standard/vicious-gold', group: 'standard', entitlement: 'standard' },
  { id: 'standard-cards', label: 'Карты', path: '/standard/cards', group: 'standard', entitlement: null },
  { id: 'deck-builder', label: 'Конструктор колод', path: '/standard/deck-builder', group: 'standard', entitlement: null },
  { id: 'articles', label: 'Подборка', path: '/articles', group: 'community', entitlement: null },
  { id: 'leaderboards', label: 'Таблицы лидеров', path: '/leaderboards', group: 'community', entitlement: null },
  { id: 'streamers', label: 'Стримеры', path: '/streamers', group: 'community', entitlement: null },
  { id: 'contests', label: 'Конкурсы', path: '/contests', group: 'community', entitlement: null },
  { id: 'gallery', label: 'Галерея', path: '/gallery', group: 'community', entitlement: null },
  { id: 'cosmetics', label: 'Косметика', path: '/cosmetics', group: 'community', entitlement: null },
  { id: 'guides-archive', label: 'Архив гайдов', path: '/guides-archive', group: 'community', entitlement: 'guidesArchive' },
  { id: 'faq', label: 'FAQ', path: '/faq', group: 'footer', entitlement: null },
  { id: 'developer-api', label: 'API', path: '/developers/api', group: 'footer', entitlement: null },
  { id: 'privacy', label: 'Конфиденциальность', path: '/privacy', group: 'footer', entitlement: null },
  { id: 'terms', label: 'Условия использования', path: '/terms', group: 'footer', entitlement: null },
  { id: 'admin-panel', label: 'Админ-панель', path: '/admin', group: 'admin', entitlement: null },
] as const satisfies readonly NavigationDatum[];

/** An item of the Wild list: a page of Standard opened in the Wild format. It takes its icon, label and access from its twin. */
type WildNavigationItem = {
  id: string;
  twin: Extract<(typeof NAVIGATION_DATA)[number]['id'], string>;
  path: `/${string}`;
  /** The twin is not format-bound: the page shows the format the reader chose last. */
  shared?: true;
};

const WILD_ITEM_TABLE = [
  { id: 'wild-meta', twin: 'standard-meta', path: '/standard/meta/wild' },
  { id: 'wild-matchups', twin: 'standard-matchups', path: '/standard/matchups?format=wild' },
  { id: 'wild-archetypes', twin: 'constructed-archetypes', path: '/standard/archetypes/wild' },
  { id: 'wild-fun-decks', twin: 'fun-decks', path: '/standard/fun-decks?format=wild' },
  { id: 'wild-cards', twin: 'standard-cards', path: '/standard/cards/wild' },
  { id: 'wild-deck-builder', twin: 'deck-builder', path: '/standard/deck-builder?format=wild' },
] as const satisfies readonly WildNavigationItem[];

/** The list of the Wild mode, in menu order. VS Gold has no Wild data and stays in Standard only. */
export const WILD_NAVIGATION_ITEMS = WILD_ITEM_TABLE.map(item => {
  const twin = NAVIGATION_DATA.find(route => route.id === item.twin);
  if (!twin) throw new Error(`Wild menu item ${item.id} has no twin ${item.twin}`);
  return { ...item, label: twin.label, entitlement: twin.entitlement, group: 'wild' as const };
});
