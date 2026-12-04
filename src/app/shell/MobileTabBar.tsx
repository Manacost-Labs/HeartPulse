import { MoreHorizontal } from 'lucide-react';
import { canonicalPagePath } from '../routing/canonicalPagePath';
import { pathOfMenuItem, type MenuItemId } from '../routing/navigationPlace';
import type { NavigationModeId } from '../routing/navigationData';
import { NavigationIcon } from './NavigationIcon';
import { isPlainNavigationClick } from '../routing/isPlainNavigationClick';
import './MobileTabBar.css';

/**
 * The four pages of each mode a phone reaches most, with a short name that fits a fifth of the screen; the rest of
 * the mode and the other modes stay in the drawer behind «Ещё».
 */
const BAR_ITEMS: Record<NavigationModeId, ReadonlyArray<readonly [MenuItemId, string]>> = {
  standard: [['standard-meta', 'Мета'], ['constructed-archetypes', 'Архетипы'], ['standard-cards', 'Карты'], ['deck-builder', 'Колода']],
  wild: [['wild-meta', 'Мета'], ['wild-archetypes', 'Архетипы'], ['wild-cards', 'Карты'], ['wild-deck-builder', 'Колода']],
  arena: [['winrates', 'Классы'], ['tierlist', 'Тир-лист'], ['legendaries', 'Легендарки']],
  battlegrounds: [['bg-heroes', 'Герои'], ['bg-tier-list', 'Сборки'], ['bg-lobby', 'Лобби'], ['bg-library', 'Библиотека']],
  community: [['articles', 'Подборка'], ['leaderboards', 'Лидеры'], ['streamers', 'Стримеры'], ['gallery', 'Галерея']],
};

/** The art of an item: a Wild page shows its Standard twin's. */
const artOf = (id: MenuItemId) => (id.startsWith('wild-') ? { 'wild-meta': 'standard-meta', 'wild-archetypes': 'constructed-archetypes',
  'wild-cards': 'standard-cards', 'wild-deck-builder': 'deck-builder' }[id] ?? id : id);

/**
 * The phone's bottom bar (below 1024 px, where the sidebar becomes a drawer): the main pages of the reader's mode
 * within thumb's reach, and «Ещё», which opens the drawer with everything else.
 */
export function MobileTabBar({ mode, activeItem, menuOpen, onNavigate, onToggleMenu }: {
  mode: NavigationModeId; activeItem: MenuItemId | null; menuOpen: boolean;
  onNavigate: (item: MenuItemId) => void; onToggleMenu: () => void;
}) {
  return <nav className="arena-mobile-tabbar lg:hidden" aria-label="Главные разделы режима">
    {BAR_ITEMS[mode].map(([id, label]) => <a key={id} href={canonicalPagePath(pathOfMenuItem(id))} className="arena-mobile-tabbar__item"
      aria-current={activeItem === id ? 'page' : undefined}
      onClick={event => { if (!isPlainNavigationClick(event)) return; event.preventDefault(); onNavigate(id); }}>
      <NavigationIcon id={artOf(id)} size={28} />
      <span>{label}</span>
    </a>)}
    <button type="button" className="arena-mobile-tabbar__item" popoverTarget="arena-mobile-menu"
      aria-expanded={menuOpen} aria-controls="arena-mobile-menu"
      onClick={event => { event.preventDefault(); onToggleMenu(); }}>
      <MoreHorizontal size={26} aria-hidden="true" />
      <span>Ещё</span>
    </button>
  </nav>;
}
