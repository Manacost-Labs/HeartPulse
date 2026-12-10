import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { parseCabinetFilters } from '../../model/cabinetRoutes';
import { CabinetProvider } from './CabinetContext';
import { CabinetLayout, type CabinetState } from './CabinetLayout';
import { CabinetOverviewBody } from './CabinetOverviewPage';
import { CabinetFilters, CabinetPageHeader, CabinetPlaceholder } from './CabinetParts';
import { CABINET_MODES_FIXTURE, OVERVIEW_DUOS_ONLY_FIXTURE, OVERVIEW_FIXTURE } from './cabinetFixtures';

const READY: CabinetState = { status: 'ready', modes: CABINET_MODES_FIXTURE };

/** The section `/me/` (docs/specs/player-stats-pages.md) with fixed answers instead of the API. */
function Cabinet({ state, overview = OVERVIEW_FIXTURE, current = 'overview' }: {
  state: CabinetState; overview?: typeof OVERVIEW_FIXTURE; current?: 'overview' | 'arena';
}) {
  return (
    <div style={{ padding: '1rem', maxWidth: 1200, margin: '0 auto' }}>
      <CabinetLayout current={current} accountName="Arena_Fan" state={state} loginHref="/?login&returnTo=%2Fme%2F" onRetry={() => {}}>
        {current === 'arena' ? (
          <CabinetPlaceholder title="Арена" links={[{ href: '/me/', label: 'Обзор всех режимов' }, { href: '/me/games/?mode=arena', label: 'История игр' }]} />
        ) : (
          <CabinetProvider value={{ modes: state.status === 'ready' ? state.modes : CABINET_MODES_FIXTURE }}>
            <CabinetPageHeader eyebrow="Моя статистика" title="Обзор" description="Все режимы за выбранный период: игры, результаты и динамика." />
            <CabinetFilters period="30" onPeriod={() => {}} />
            <CabinetOverviewBody overview={overview} filters={parseCabinetFilters('?period=30')} />
          </CabinetProvider>
        )}
      </CabinetLayout>
    </div>
  );
}

const meta = {
  title: 'Profile/Player cabinet',
  component: Cabinet,
  parameters: { layout: 'fullscreen', backgrounds: { default: 'parchment' } },
  args: { state: READY },
} satisfies Meta<typeof Cabinet>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Обзор with every mode played: mode cards, trends and the latest games. */
export const Overview: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 1, name: 'Обзор' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Обзор' })).toHaveAttribute('aria-current', 'page');
    await expect(canvas.getByText('Рейтинг Полей сражений')).toBeVisible();
    await expect(canvas.getByRole('link', { name: /Вся история/ })).toHaveAttribute('href', '/me/games/?period=30');
  },
};

/** Only Battlegrounds Duos in the period: Duos numbers lead, other modes say why they are empty. */
export const DuosOnly: Story = { args: { overview: OVERVIEW_DUOS_ONLY_FIXTURE } };

/** A phone: the navigation is one row of chips scrolling inside itself. */
export const Phone: Story = {
  globals: { viewport: { value: 'mobile1', isRotated: false } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.ownerDocument.documentElement.scrollWidth).toBeLessThanOrEqual(canvasElement.ownerDocument.documentElement.clientWidth);
  },
};

/** A page another release fills. */
export const Placeholder: Story = { args: { current: 'arena' } };

export const Checking: Story = { args: { state: { status: 'checking' } } };

export const SignedOut: Story = {
  args: { state: { status: 'signed-out' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('link', { name: 'Войти' })).toHaveAttribute('href', '/?login&returnTo=%2Fme%2F');
  },
};

export const NoGames: Story = { args: { state: { status: 'ready', modes: { battlegrounds: 0, standard: 0, wild: 0, arena: 0 } } } };

export const SwitchedOff: Story = { args: { state: { status: 'off' } } };

export const Failed: Story = { args: { state: { status: 'error' } } };
