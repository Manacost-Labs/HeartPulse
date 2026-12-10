import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { parseCabinetFilters } from '../../../model/cabinetRoutes';
import type { ConstructedStats } from '../../../model/stats';
import { CabinetProvider } from '../CabinetContext';
import { CabinetLayout, type CabinetState } from '../CabinetLayout';
import { CabinetFilters, CabinetPageHeader } from '../CabinetParts';
import { CABINET_MODES_FIXTURE } from '../cabinetFixtures';
import { CabinetConstructedBody } from './CabinetConstructedPage';
import { CabinetCopyDeckCode } from './CabinetCopyDeckCode';
import { CabinetDeckBody } from './CabinetDeckPage';
import { BLOOD_DK_ID, CONSTRUCTED_FIXTURE, CONSTRUCTED_SUBSCRIPTION_FIXTURE, DECK_FIXTURE, constructedHistory } from './constructedFixtures';

const READY: CabinetState = { status: 'ready', modes: CABINET_MODES_FIXTURE };
const FILTERS = parseCabinetFilters('?period=30');
const HISTORY = { data: constructedHistory(CONSTRUCTED_FIXTURE.recentGames), status: 'ready', retry: () => {} };

/**
 * Стандарт and one deck of `/me/` (docs/specs/player-stats-pages.md) with fixed
 * answers. The matchup heat grid comes from `src/features/playerStats` through
 * the page's composition, so these stories show the page without it.
 */
function ConstructedCabinet({ page, stats }: { page: 'format' | 'deck'; stats: ConstructedStats }) {
  return (
    <div style={{ padding: '1rem', maxWidth: 1200, margin: '0 auto' }}>
      <CabinetLayout current="standard" accountName="Arena_Fan" state={READY} loginHref="/?login" onRetry={() => {}}>
        <CabinetProvider value={{ modes: CABINET_MODES_FIXTURE }}>
          {page === 'format' ? (
            <>
              <CabinetPageHeader eyebrow="Моя статистика" title="Стандарт" description="Ваши игры Стандарта: ранг, колоды, матчапы и последние игры." />
              <CabinetFilters period="30" onPeriod={() => {}} />
              <CabinetConstructedBody stats={stats} format="standard" filters={FILTERS} history={HISTORY} />
            </>
          ) : (
            <>
              <CabinetPageHeader eyebrow="Стандарт · колода" title="Кровь и лёд" description="Рыцарь смерти · Blood Death Knight"
                actions={<CabinetCopyDeckCode code="AAECAfHhBAKH9gWV8gUOh+MEq+8E" deckTitle="Кровь и лёд" labelled />} />
              <CabinetFilters period="30" onPeriod={() => {}} />
              <CabinetDeckBody answer={DECK_FIXTURE} deck={DECK_FIXTURE.decks[0]} format="standard" deckId={BLOOD_DK_ID} filters={FILTERS}
                history={HISTORY} />
            </>
          )}
        </CabinetProvider>
      </CabinetLayout>
    </div>
  );
}

const meta = {
  title: 'Profile/Player cabinet/Constructed',
  component: ConstructedCabinet,
  parameters: { layout: 'fullscreen', backgrounds: { default: 'parchment' } },
  args: { page: 'format', stats: CONSTRUCTED_FIXTURE },
} satisfies Meta<typeof ConstructedCabinet>;

export default meta;
type Story = StoryObj<typeof meta>;

/** `/me/standard/` with the comparison: numbers, rank line, sortable decks, opponents and latest games. */
export const FormatPage: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 1, name: 'Стандарт' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Стандарт' })).toHaveAttribute('aria-current', 'page');
    const decks = canvas.getByRole('list', { name: 'Колоды' });
    await userEvent.click(canvas.getByRole('button', { name: 'Сортировать по столбцу «Винрейт»' }));
    await expect(within(decks).getAllByRole('link')[0]).toHaveAttribute('href', `/me/standard/decks/${BLOOD_DK_ID}/?period=30`);
    await userEvent.click(canvas.getByRole('button', { name: 'Винрейт: сортировка по убыванию' }));
    await expect(within(decks).getAllByRole('link')[0]).toHaveTextContent('Драконы');
  },
};

/** Without the Standard subscription: no averages, one line on what opens them. */
export const WithoutSubscription: Story = { args: { stats: CONSTRUCTED_SUBSCRIPTION_FIXTURE } };

/** `/me/standard/decks/<id>/`: the archetype's average, win rate line, opponents and the deck's games. */
export const DeckPage: Story = {
  args: { page: 'deck' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Архетип в среднем')).toBeVisible();
    await expect(canvas.getByRole('link', { name: /^Маг/ })).toHaveAttribute('href',
      `/me/games/?mode=standard&period=30&opponentClass=MAGE&deck=${BLOOD_DK_ID}`);
  },
};

const fitsPhone = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  const root = canvasElement.ownerDocument.documentElement;
  await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
};

/** A phone: decks and opponents become two-line rows; nothing scrolls the page sideways. */
export const FormatPhone: Story = { globals: { viewport: { value: 'mobile1', isRotated: false } }, play: fitsPhone };

export const DeckPhone: Story = { args: { page: 'deck' }, globals: { viewport: { value: 'mobile1', isRotated: false } }, play: fitsPhone };
