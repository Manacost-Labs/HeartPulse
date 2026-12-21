import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent } from 'storybook/test';
import { ReplayNavigation } from './replayNavigation';
import { ReplayTurnButton, ReplayViewer } from './Replay3DPlayer';
import { replayTurnKey } from '@/apps/public-web/lib/replay3dFrame';
import '@/apps/public-web/app/replay/[id]/replay.css';

const meta = {
  title: 'Replay/Turn',
  component: ReplayTurnButton,
  args: { title: 'Ход 3 · соперник', turn: 3, side: 'opposing' },
  decorators: [(Story, { args }) => (
    <div className="replay-page">
      <section className="replay-page__timeline" aria-label="Ход игры">
        <details open>
          <summary>{args.title}</summary>
          <Story />
          <ol><li>Соперник разыгрывает карту</li></ol>
        </details>
      </section>
    </div>
  )],
} satisfies Meta<typeof ReplayTurnButton>;
export default meta;
type Story = StoryObj<typeof meta>;

const goTo = fn();
const ready = { turns: new Map([[replayTurnKey(3, 'friendly'), 31], [replayTurnKey(3, 'opposing'), 39]]), goTo };

export const Ready: Story = {
  decorators: [Story => <ReplayNavigation.Provider value={ready}><Story /></ReplayNavigation.Provider>],
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Показать в 3D — Ход 3 · соперник' }));
    await expect(goTo).toHaveBeenCalledWith(39);
  },
};

export const TimelineOnly: Story = {
  decorators: [Story => <ReplayViewer id="abcDEF1234" enabled={false}><Story /></ReplayViewer>],
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Соперник разыгрывает карту')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: /Показать в 3D/ })).toBeNull();
  },
};
