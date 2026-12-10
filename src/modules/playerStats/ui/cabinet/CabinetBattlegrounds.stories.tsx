import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { GameHistoryPage, HeroStatsAnswer } from '../../model/cabinet';
import { parseCabinetFilters } from '../../model/cabinetRoutes';
import type { BattlegroundsStats } from '../../model/stats';
import { CabinetBattlegroundsBody } from './CabinetBattlegroundsPage';
import {
  BATTLEGROUNDS_GLOBAL_FIXTURE,
  BATTLEGROUNDS_STATS_FIXTURE,
  HERO_EMPTY_FIXTURE,
  HERO_GAMES_FIXTURE,
  HERO_GLOBAL_FIXTURE,
  HERO_STATS_FIXTURE,
} from './cabinetBattlegroundsFixtures';
import { CABINET_MODES_FIXTURE } from './cabinetFixtures';
import { CabinetProvider } from './CabinetContext';
import { CabinetHeroBody } from './CabinetHeroPage';
import { CabinetLayout } from './CabinetLayout';
import { CabinetFilters, CabinetPageHeader } from './CabinetParts';

const HERO_ID = 'BG20_HERO_242';
const LOGIN_HREF = '/?login&returnTo=%2Fme%2Fbattlegrounds%2F';

/**
 * Поля сражений and the hero page of `/me/` (docs/specs/player-stats-pages.md, P2)
 * inside the section's shell, with fixed answers instead of the API.
 */
function BattlegroundsPages({ page, stats, hero, games, search }: {
  page: 'mode' | 'hero'; stats?: BattlegroundsStats; hero?: HeroStatsAnswer; games?: GameHistoryPage | null; search: string;
}) {
  const filters = parseCabinetFilters(search);
  const withGlobal = (page === 'mode' ? stats : hero)?.global.availability === 'available';
  return (
    <div style={{ padding: '1rem', maxWidth: 1200, margin: '0 auto' }}>
      <CabinetLayout current="battlegrounds" accountName="Arena_Fan" state={{ status: 'ready', modes: CABINET_MODES_FIXTURE }}
        loginHref={LOGIN_HREF} onRetry={() => {}}>
        <CabinetProvider value={{ modes: CABINET_MODES_FIXTURE }}>
          {page === 'mode'
            ? <CabinetPageHeader eyebrow="Моя статистика" title="Поля сражений" description="Места, рейтинг и герои по вашим играм из приложения Hearthpulse." />
            : <CabinetPageHeader eyebrow="Поля сражений · герой" title={hero?.cards[HERO_ID] ?? 'Герой'} />}
          <CabinetFilters period={filters.period} onPeriod={() => {}} duos={filters.duos} onDuos={() => {}}
            mmr={filters.mmr} onMmr={withGlobal ? () => {} : undefined} />
          <div className="player-cabinet-stack">
            {page === 'mode' && stats ? <CabinetBattlegroundsBody stats={stats} filters={filters} /> : null}
            {page === 'hero' && hero ? <CabinetHeroBody answer={hero} games={games ?? null} heroCardId={HERO_ID} filters={filters} /> : null}
          </div>
        </CabinetProvider>
      </CabinetLayout>
    </div>
  );
}

const meta = {
  title: 'Profile/Player cabinet/Battlegrounds',
  component: BattlegroundsPages,
  parameters: { layout: 'fullscreen', backgrounds: { default: 'parchment' } },
  args: { page: 'mode', stats: BATTLEGROUNDS_STATS_FIXTURE, search: '' },
} satisfies Meta<typeof BattlegroundsPages>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Solo without the subscription: summary, places, rating, the heroes table and the latest games. */
export const Mode: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 1, name: 'Поля сражений' })).toBeVisible();
    const table = canvas.getByRole('region', { name: 'Таблица героев' });
    const rows = () => within(table).getAllByRole('row').slice(1).map(row => row.querySelector('th')?.textContent);
    await expect(rows()[0]).toBe('Зирелла');
    await userEvent.click(within(table).getByRole('button', { name: /Среднее место/ }));
    await expect(within(table).getByRole('columnheader', { name: /Среднее место/ })).toHaveAttribute('aria-sort', 'ascending');
    await expect(rows()[0]).toBe('Куртрус Ливень Пепла');
    await expect(within(table).getByRole('link', { name: 'Рокара' })).toHaveAttribute('href', `/me/battlegrounds/heroes/BG20_HERO_100/`);
  },
};

/** A subscriber: every hero compared «в среднем по данным Hearthpulse», the bracket filter shown. */
export const ModeWithComparison: Story = { args: { stats: BATTLEGROUNDS_GLOBAL_FIXTURE, search: '?mmr=TOP_20_PERCENT' } };

/** Filters that leave no games: the reset link. */
export const ModeEmptyPeriod: Story = {
  args: { stats: { ...BATTLEGROUNDS_STATS_FIXTURE, games: 0, heroes: [], recentGames: [], ratingSeries: [] }, search: '?period=7' },
};

/** One hero: its numbers, places, combats by turn and games. */
export const Hero: Story = { args: { page: 'hero', hero: HERO_STATS_FIXTURE, games: HERO_GAMES_FIXTURE } };

/** One hero for a subscriber: global places, pick rate and combat line. */
export const HeroWithComparison: Story = { args: { page: 'hero', hero: HERO_GLOBAL_FIXTURE, games: HERO_GAMES_FIXTURE } };

/** A hero without games in the filters: the empty state, not a 404. */
export const HeroEmpty: Story = { args: { page: 'hero', hero: HERO_EMPTY_FIXTURE, games: null, search: '?period=7' } };

const fitsPhone = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const root = canvasElement.ownerDocument.documentElement;
  await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
};

/** A phone: the heroes table scrolls inside its own region, never the page. */
export const ModePhone: Story = { globals: { viewport: { value: 'mobile1', isRotated: false } }, play: fitsPhone };

export const HeroPhone: Story = {
  args: { page: 'hero', hero: HERO_GLOBAL_FIXTURE, games: HERO_GAMES_FIXTURE },
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  play: fitsPhone,
};
