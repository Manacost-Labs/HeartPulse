'use client';

import { CabinetOverviewPage, CabinetPlaceholder, cabinetHref, type CabinetSectionId } from '@/src/modules/playerStats/public';

export { CabinetOverviewPage as PlayerCabinetOverviewPage };

const TITLES: Record<Exclude<CabinetSectionId, 'overview'>, string> = {
  battlegrounds: 'Поля сражений',
  standard: 'Стандарт',
  wild: 'Вольный',
  arena: 'Арена',
  games: 'История игр',
};

/**
 * A `/me/` page whose own view a later release adds (P2–P4 of
 * docs/specs/player-stats-pages.md); each replaces its route's use of this.
 */
export function PlayerCabinetPlaceholderPage({ section, detail }: { section: Exclude<CabinetSectionId, 'overview'>; detail?: string }) {
  return <CabinetPlaceholder title={detail ? `${TITLES[section]}: ${detail}` : TITLES[section]} links={[
    { href: cabinetHref({ section: 'overview' }), label: 'Обзор всех режимов' },
    ...(section === 'games' ? [] : [{ href: cabinetHref({ section: 'games' }, { mode: section }), label: 'История игр' }]),
  ]} />;
}
