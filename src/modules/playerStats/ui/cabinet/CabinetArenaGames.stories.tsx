import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { CabinetFilters as Filters } from '../../model/cabinetRoutes';
import { historyFilters } from '../../model/cabinetGames';
import { parseCabinetFilters } from '../../model/cabinetRoutes';
import { CabinetArenaBody } from './CabinetArenaPage';
import { CabinetProvider } from './CabinetContext';
import { CabinetGameBody, CabinetGameNotFound } from './CabinetGamePage';
import { CabinetHistoryBody, CabinetHistoryFilters } from './CabinetHistoryPage';
import { CabinetLayout } from './CabinetLayout';
import { CabinetFilters, CabinetPageHeader } from './CabinetParts';
import { CABINET_MODES_FIXTURE } from './cabinetFixtures';
import {
  ARENA_GAME_FIXTURE,
  ARENA_HISTORY_FIXTURE,
  ARENA_STATS_FIXTURE,
  BATTLEGROUNDS_GAME_FIXTURE,
  CONSTRUCTED_GAME_FIXTURE,
  EMPTY_HISTORY_FIXTURE,
  HISTORY_FIXTURE,
} from './cabinetGamesFixtures';

type Page = 'arena' | 'history' | 'history-empty' | 'game-constructed' | 'game-battlegrounds' | 'game-arena' | 'game-missing';

const noop = () => {};

type Handlers = { onPage: (page: number) => void; setFilters: (patch: Partial<Filters>) => void };

function Body({ page, onPage, setFilters }: { page: Page } & Handlers) {
  switch (page) {
    case 'arena': {
      const filters = parseCabinetFilters('?period=30');
      return (
        <>
          <CabinetPageHeader eyebrow="Моя статистика" title="Арена" description="Забеги, классы и средние победы на Арене и в Подземелье." />
          <CabinetFilters period={filters.period} onPeriod={noop} />
          <CabinetArenaBody stats={ARENA_STATS_FIXTURE} latest={ARENA_HISTORY_FIXTURE} filters={filters} />
        </>
      );
    }
    case 'history':
    case 'history-empty': {
      const filters = historyFilters(parseCabinetFilters(page === 'history' ? '?page=3' : '?mode=standard&class=MAGE&deck=AbCdEfGh12345678'));
      return (
        <>
          <CabinetPageHeader eyebrow="Моя статистика" title="История игр" />
          <CabinetHistoryFilters filters={filters} names={{ hero: null, deck: 'Blood DK' }} setFilters={setFilters} />
          <CabinetHistoryBody history={page === 'history' ? HISTORY_FIXTURE : EMPTY_HISTORY_FIXTURE} filters={filters} onPage={onPage} />
        </>
      );
    }
    case 'game-missing': return <CabinetGameNotFound />;
    default: {
      const answer = page === 'game-constructed' ? CONSTRUCTED_GAME_FIXTURE : page === 'game-battlegrounds' ? BATTLEGROUNDS_GAME_FIXTURE : ARENA_GAME_FIXTURE;
      return <CabinetGameBody game={answer.game} names={answer.cards} />;
    }
  }
}

/** Арена, История игр and one game of `/me/` (P4) inside the shell, with fixed answers instead of the API. */
function Cabinet({ page, onPage, setFilters }: { page: Page } & Handlers) {
  const current = page === 'arena' ? 'arena' : 'games';
  return (
    <div style={{ padding: '1rem', maxWidth: 1200, margin: '0 auto' }}>
      <CabinetLayout current={current} accountName="Arena_Fan" state={{ status: 'ready', modes: CABINET_MODES_FIXTURE }}
        loginHref="/?login" onRetry={noop}>
        <CabinetProvider value={{ modes: CABINET_MODES_FIXTURE }}>
          <Body page={page} onPage={onPage} setFilters={setFilters} />
        </CabinetProvider>
      </CabinetLayout>
    </div>
  );
}

const meta = {
  title: 'Profile/Player cabinet/Arena and games',
  component: Cabinet,
  parameters: { layout: 'fullscreen', backgrounds: { default: 'parchment' } },
  args: { page: 'arena', onPage: fn(), setFilters: fn() },
} satisfies Meta<typeof Cabinet>;

export default meta;
type Story = StoryObj<typeof meta>;
const phone = { viewport: { value: 'mobile1', isRotated: false } };

/** `/me/arena/`: summary with the average-wins line, runs, classes and the latest games. */
export const Arena: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 1, name: 'Арена' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Арена' })).toHaveAttribute('aria-current', 'page');
    await expect(canvas.getByText('Среднее побед после каждого забега')).toBeVisible();
    await expect(canvas.getByRole('region', { name: 'Классы на Арене' })).toBeVisible();
    const best = canvas.getByRole('button', { name: 'Лучшие' });
    await userEvent.click(best);
    await expect(best).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(canvas.getByRole('button', { name: /Показать все забеги/ }));
    await expect(canvas.getByRole('button', { name: 'Свернуть' })).toHaveAttribute('aria-expanded', 'true');
  },
};

export const ArenaPhone: Story = { globals: phone };

/** `/me/games/?page=3`: every mode, the 5 000 bound reached, page links. */
export const History: Story = {
  args: { page: 'history' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('navigation', { name: 'Страницы истории' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Страница 3' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(canvas.getByRole('link', { name: 'Страница 4' }));
    await expect(args.onPage).toHaveBeenCalledWith(4);
    await userEvent.click(canvas.getByRole('button', { name: 'Арена' }));
    await expect(args.setFilters).toHaveBeenCalledWith(expect.objectContaining({ mode: 'arena', heroCardId: null }));
  },
};

export const HistoryPhone: Story = { args: { page: 'history' }, globals: phone };

/** A filter without games: the class selects, the deck chip and «Сбросить фильтры». */
export const HistoryEmptyFilter: Story = {
  args: { page: 'history-empty' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('За выбранный период игр нет')).toBeVisible();
    await expect(canvas.getByRole('link', { name: /Сбросить фильтры/ })).toHaveAttribute('href', '/me/games/');
    await userEvent.click(canvas.getByRole('button', { name: 'Убрать фильтр «Колода: Blood DK»' }));
    await expect(args.setFilters).toHaveBeenCalledWith({ deckId: null });
  },
};

/** A ranked Standard game with its web replay, deck code and card lists. */
export const GameConstructed: Story = {
  args: { page: 'game-constructed' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 1, name: 'Победа: Рыцарь смерти против Мага' })).toBeVisible();
    await expect(canvas.getByTitle('Повтор игры')).toHaveAttribute('src', '/embed/replay/Ab3dE5gH9k/');
  },
};

export const GameConstructedPhone: Story = { args: { page: 'game-constructed' }, globals: phone };

/** A Battlegrounds game: place, rating change, final board, combats; no replay. */
export const GameBattlegrounds: Story = { args: { page: 'game-battlegrounds' } };

/** An Underground game without a deck code or replay. */
export const GameArena: Story = { args: { page: 'game-arena' } };

/** Unknown, malformed or another account's game. */
export const GameNotFound: Story = {
  args: { page: 'game-missing' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('heading', { level: 1, name: 'Игра не найдена' })).toBeVisible();
  },
};
