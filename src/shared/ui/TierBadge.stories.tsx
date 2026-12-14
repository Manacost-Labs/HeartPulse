import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { TierBadge } from './TierBadge';

/** Every painted mark, a reader's own tier name (text plate) and the three sizes. */
function TierBadges() {
  return <div style={{ display: 'grid', gap: 12 }}>
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
      {['S', 'A', 'B', 'C', 'D', 'E', 'F', 'U', 'Мой'].map(tier => <TierBadge key={tier} tier={tier} />)}
    </div>
    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
      <TierBadge tier="S" size="sm" /><TierBadge tier="S" size="md" /><TierBadge tier="S" size="lg" />
    </div>
  </div>;
}

const meta = { title: 'Shared/Tier badge', component: TierBadges } satisfies Meta<typeof TierBadges>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Marks: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole('img', { name: 'Тир S' })).toHaveLength(4);
    await expect(canvas.getByRole('img', { name: 'Без тира' })).toBeVisible();
    await expect(canvas.getByRole('img', { name: 'Тир Мой' })).toBeVisible();
  },
};
