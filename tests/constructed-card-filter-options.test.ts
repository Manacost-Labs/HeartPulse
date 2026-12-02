import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  classFilterOptions,
  constructedCardClassLabel,
  constructedTypeLabel,
  numericFilterOptions,
  rarityFilterOptions,
  setFilterOptions,
  statisticSortOptions,
  textFilterOptions,
} from '../src/features/constructedCardFilterOptions.js';
import { compareConstructedSets } from '../src/features/constructedCardLabels.js';

const classOptions = classFilterOptions(['DEATHKNIGHT', 'MAGE']);
assert.deepEqual(classOptions.map(option => option.label), [
  'Все классы',
  'Рыцарь смерти',
  'Маг',
]);
assert.equal(classOptions[0].icon, '/class_icon/ui/all-96.webp');
assert.equal(classOptions[1].icon, '/class_icon/ui/deathknight-64.webp');
assert.equal(classOptions[2].icon, '/class_icon/ui/mage-64.webp');
assert.doesNotMatch(classOptions.map(option => option.label).join(' '), /\(\d+\)/,
  'class filter options must not display facet counters');

const setOptions = setFilterOptions(['CATACLYSM', 'CORE', 'UNKNOWN_FUTURE_SET']);
assert.equal(setOptions[0].label, 'Все дополнения');
assert.equal(setOptions[1].icon, '/constructed-filter-icons/sets/cataclysm.webp');
assert.equal(setOptions[2].icon, '/constructed-filter-icons/sets/core.webp');
assert.equal(setOptions[3].label, 'Unknown Future Set');
assert.equal(setOptions[3].icon, undefined,
  'future sets must remain usable before a matching logo is synced');

assert.equal(
  setFilterOptions(['BE'])[1].label,
  'Власть Темной империи',
  'the current provider set code must use the published Russian expansion name',
);
assert.deepEqual(
  ['CORE', 'ESCAPEFROM_VIOLET_HOLD', 'BE', 'CATACLYSM'].sort(compareConstructedSets),
  ['BE', 'ESCAPEFROM_VIOLET_HOLD', 'CATACLYSM', 'CORE'],
  'the newest expansion must lead the set filter instead of trailing the evergreen sets',
);

const manaOptions = numericFilterOptions('Любая', '/assets/mana.png');
assert.equal(manaOptions.length, 12);
assert.deepEqual(manaOptions.slice(0, 3), [
  { value: '', label: 'Любая', icon: '/assets/mana.png', iconAlt: '' },
  { value: '0', label: '0', icon: '/assets/mana.png', iconAlt: '' },
  { value: '1', label: '1', icon: '/assets/mana.png', iconAlt: '' },
]);

const rarities = rarityFilterOptions(['COMMON', 'RARE', 'EPIC', 'LEGENDARY']);
assert.deepEqual(rarities.map(option => option.icon), [
  undefined,
  '/assets/common.png',
  '/assets/rare.png',
  '/assets/epic.png',
  '/assets/legendary.png',
]);

const mechanics = textFilterOptions('Все механики', ['TAUNT', 'BATTLECRY'], value => value);
assert.ok(mechanics.every(option => option.icon === undefined),
  'mechanics and other textual filters must not receive decorative icons');

const entitledStatisticSorts = statisticSortOptions(true);
assert.deepEqual(entitledStatisticSorts.map(option => option.label), [
  'Популярность',
  'Винрейт колод',
  'Партий',
], 'the sort menu must use the card page metric names, in their short form where a phone trigger is narrow');
assert.ok(entitledStatisticSorts.every(option => option.disabled === false));
assert.doesNotMatch(entitledStatisticSorts.map(option => option.label).join(' '), /🔒|Алмаз/,
  'subscribers must not see lock or plan decoration on available sort options');

const lockedStatisticSorts = statisticSortOptions(false);
assert.ok(lockedStatisticSorts.every(option => option.disabled === true));
assert.ok(lockedStatisticSorts.every(option => option.label.startsWith('🔒 ')));
assert.ok(lockedStatisticSorts.every(option => option.label.endsWith(' · Алмаз')));

const filterSource = readFileSync(
  new URL('../src/features/ConstructedCardFilterSelect.tsx', import.meta.url),
  'utf8',
);
assert.match(filterSource, /role="listbox"/);
assert.match(filterSource, /role="option"/);
assert.match(filterSource, /aria-activedescendant=/);
assert.match(filterSource, /event\.key === 'Escape'/);
assert.match(filterSource, /event\.key === 'ArrowDown'/);
assert.doesNotMatch(filterSource, /<select\b/,
  'the custom filter must not fall back to a browser-native select');

console.log('constructed-card filter option contracts passed');

const mixedRarities = rarityFilterOptions(['common', 'COMMON', 'EPIC', 'epic', 'LEGENDARY', 'legendary', 'rare', 'RARE']);
assert.deepEqual(mixedRarities.map(option => option.label), ['Любая', 'Обычная', 'Эпическая', 'Легендарная', 'Редкая']);
assert.equal(mixedRarities[1].value, 'COMMON');
assert.equal(mixedRarities[1].icon, '/assets/common.png');
const mixedTypes = textFilterOptions('Все типы', ['location', 'LOCATION', 'MINION', 'minion', 'SPELL', 'spell', 'WEAPON', 'weapon'], constructedTypeLabel);
assert.deepEqual(mixedTypes.map(option => option.label), ['Все типы', 'Локация', 'Существо', 'Заклинание', 'Оружие']);
assert.equal(setFilterOptions(['BE'])[1].icon, undefined, 'missing set artwork must use the consistent fallback, never a broken URL');

// A multi-class card names its classes: the catalog sends them as CardClass ids (7 Rogue, 10 Warrior, 14 Demon Hunter).
assert.deepEqual(constructedCardClassLabel({ class: 'NEUTRAL', multi_class: [7, 10] }), { label: 'Классы', value: 'Разбойник, Воин' });
assert.deepEqual(constructedCardClassLabel({ class: 'NEUTRAL', multi_class: [3, 14] }), { label: 'Классы', value: 'Охотник, Охотник на демонов' });
assert.deepEqual(constructedCardClassLabel({ class: 'MAGE', multi_class: [] }), { label: 'Класс', value: 'Маг' });
assert.deepEqual(constructedCardClassLabel({ class: null }), { label: 'Класс', value: 'Нейтральные' });
