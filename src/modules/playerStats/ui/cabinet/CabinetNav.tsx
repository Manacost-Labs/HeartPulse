import { useLayoutEffect, useRef } from 'react';
import { CABINET_NAV, cabinetPath, type CabinetSection } from '../../model/cabinetRoutes';

const ICONS: Record<CabinetSection, string> = {
  overview: 'winrates',
  battlegrounds: 'mode-battlegrounds',
  standard: 'mode-standard',
  wild: 'mode-wild',
  arena: 'mode-arena',
  games: 'articles',
};

/**
 * No game counts here: `/modes` counts tracker events, which Standard and
 * Wild share and which include Arena run records, so a number would mislead.
 *
 * The section's own navigation: a column beside the page from 1024 px, one
 * row of chips scrolling inside itself below. Plain links; the public
 * navigation bridge turns them into client navigations.
 */
export function CabinetNav({ current }: { current: CabinetSection | null }) {
  const list = useRef<HTMLUListElement>(null);
  // On a phone the chips scroll sideways: bring the current one into view by
  // scrolling the row itself, never the page.
  useLayoutEffect(() => {
    const row = list.current;
    const item = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !item || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = Math.max(0, item.offsetLeft - (row.clientWidth - item.offsetWidth) / 2);
  }, [current]);
  return (
    <nav className="player-cabinet-nav" aria-label="Разделы статистики">
      <ul ref={list}>
        {CABINET_NAV.map(item => (
            <li key={item.section}>
              <a href={cabinetPath({ section: item.section })} aria-current={item.section === current ? 'page' : undefined}>
                <img src={`/menu/icons/${ICONS[item.section]}-40.webp`} srcSet={`/menu/icons/${ICONS[item.section]}-40.webp 40w, /menu/icons/${ICONS[item.section]}-80.webp 80w`}
                  sizes="28px" width={28} height={28} alt="" loading="lazy" decoding="async" />
                <span>{item.label}</span>
              </a>
            </li>
        ))}
      </ul>
    </nav>
  );
}
