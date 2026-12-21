import assert from 'node:assert/strict';
import test from 'node:test';
import { register } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import type { BoardMinionCard } from '../shared/minionBoard';
import { fitMinionCardPreview } from '../src/shared/ui/minionBoardPreview';

register('data:text/javascript,export async function load(url, context, next) { return url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, context); }');
const { MinionBoardRow } = await import('../src/shared/ui/MinionBoardRow');

const SAMPLE: BoardMinionCard[] = [
  {
    cardId: 'BGS_018',
    name: 'Голдринн, Великий волк',
    attack: 1420,
    health: 1950,
    baseAttack: 8,
    baseHealth: 8,
    golden: true,
    legendary: true,
    keywords: ['TAUNT', 'DIVINE_SHIELD', 'REBORN', 'DEATHRATTLE'],
  },
  {
    cardId: 'BG21_013',
    name: 'Бронированный змей',
    attack: 18,
    health: 7,
    baseAttack: 6,
    baseHealth: 12,
    damaged: true,
    golden: false,
    keywords: ['FROZEN', 'VENOMOUS', 'WINDFURY'],
  },
  {
    cardId: 'BG26_135',
    name: 'Музыкант Южных Морей',
    attack: 4,
    health: 4,
    baseAttack: 4,
    baseHealth: 4,
    golden: false,
    keywords: ['IMMUNE', 'SILENCED', 'STEALTH', 'TRIGGER'],
  },
];

test('MinionBoardRow renders oval portrait frames, shortened stats, tones, keyword layers and accessible labels', () => {
  const html = renderToStaticMarkup(<MinionBoardRow minions={SAMPLE} size="lg" />);
  assert.match(html, /class="mino-board mino-board--lg"/);
  assert.match(html, /aria-label="Итоговый стол"/);
  assert.match(html, /\/bg-tokens-v1\/frame-golden\.webp/);
  assert.match(html, /\/bg-tokens-v1\/frame\.webp/);
  assert.match(html, /\/bg-tokens-v1\/taunt\.webp/);
  assert.match(html, /\/bg-tokens-v1\/divine-shield\.webp/);
  assert.match(html, /\/bg-tokens-v1\/reborn\.webp/);
  assert.match(html, /\/bg-tokens-v1\/deathrattle\.webp/);
  assert.match(html, /\/bg-tokens-v1\/poison\.webp/);
  assert.match(html, /\/bg-tokens-v1\/stealth\.webp/);
  assert.match(html, /\/api\/card-image\/BGS_018\/portrait\.webp/);
  // Shortened stats on badges, exact stats in accessible button names.
  assert.match(html, />1,4к<\/text>/);
  assert.match(html, />2к<\/text>/);
  assert.match(html, /fill="#38f424"/, 'buffed stat colour');
  assert.match(html, /fill="#ff5a4c"/, 'damaged health colour');
  assert.match(html, /fill="#ffffff"/, 'plain stat colour');
  assert.match(html, /атака 1420, здоровье 1950, провокация, божественный щит, перерождение, предсмертный хрип/);
  assert.match(html, /aria-expanded="false"/);
});

test('MinionBoardRow non-interactive mode renders static role=img slots without buttons', () => {
  const html = renderToStaticMarkup(<MinionBoardRow minions={SAMPLE.slice(0, 1)} size="sm" interactive={false} />);
  assert.doesNotMatch(html, /<button/);
  assert.match(html, /role="img"/);
});

test('fitMinionCardPreview clamps preview inside viewport on desktop and mobile', () => {
  const desktop = fitMinionCardPreview({ left: 20, right: 120, top: 450, bottom: 580 }, 1366, 900);
  assert.ok(desktop.left >= 8 && desktop.left + desktop.width <= 1358);
  assert.ok(desktop.top >= 8 && desktop.top + desktop.height <= 450);

  const mobile = fitMinionCardPreview({ left: 300, right: 380, top: 200, bottom: 300 }, 390, 844);
  assert.ok(mobile.left >= 8 && mobile.left + mobile.width <= 382);
  assert.ok(mobile.top >= 300);
});
