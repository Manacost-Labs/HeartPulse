import type { Meta, StoryObj } from '@storybook/react';
import type { BoardMinionCard } from '../../../shared/minionBoard';
import { MinionBoardRow } from './MinionBoardRow';

const SAMPLE_BOARD: BoardMinionCard[] = [
  { cardId: 'BGS_018', name: 'Голдринн, Великий волк', attack: 64, health: 88, baseAttack: 8, baseHealth: 8, golden: true, legendary: true, keywords: ['TAUNT', 'REBORN', 'DEATHRATTLE'] },
  { cardId: 'BG25_008', name: 'Элементаль-драконоид', attack: 1420, health: 1950, baseAttack: 4, baseHealth: 4, golden: false, keywords: ['DIVINE_SHIELD', 'WINDFURY'] },
  { cardId: 'BG26_172', name: 'Сварливый рокочун', attack: 124, health: 210, baseAttack: 10, baseHealth: 10, golden: true, keywords: ['VENOMOUS', 'STEALTH'] },
  { cardId: 'BG27_084', name: 'Шустрый скарабей', attack: 38, health: 42, baseAttack: 3, baseHealth: 2, golden: false, keywords: ['TAUNT', 'DIVINE_SHIELD', 'REBORN', 'DEATHRATTLE'] },
  { cardId: 'BG21_013', name: 'Бронированный змей', attack: 18, health: 7, baseAttack: 6, baseHealth: 12, damaged: true, golden: false, keywords: ['FROZEN'] },
  { cardId: 'BG26_817', name: 'Коллекционер мечей', attack: 240, health: 310, baseAttack: 6, baseHealth: 4, golden: true, keywords: ['MEGA_WINDFURY', 'TRIGGER'] },
  { cardId: 'BG26_135', name: 'Музыкант Южных Морей', attack: 4, health: 4, baseAttack: 4, baseHealth: 4, golden: false, keywords: ['IMMUNE', 'SILENCED'] },
];

const meta: Meta<typeof MinionBoardRow> = {
  title: 'Shared/MinionBoardRow',
  component: MinionBoardRow,
  parameters: { layout: 'padded' },
};

export default meta;
type Story = StoryObj<typeof MinionBoardRow>;

export const ReplayLarge: Story = {
  args: { minions: SAMPLE_BOARD, size: 'lg', label: 'Итоговый стол' },
};

export const CabinetMedium: Story = {
  args: { minions: SAMPLE_BOARD, size: 'md', label: 'Стол в конце игры' },
};

export const TimelineCompact: Story = {
  args: { minions: SAMPLE_BOARD.slice(0, 5), size: 'sm', interactive: false, label: 'Финальная доска' },
};
