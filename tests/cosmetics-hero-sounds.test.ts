import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cosmeticSoundGroups, cosmeticSoundKind, cosmeticSoundQuote } from '../src/features/cosmeticsHeroSounds';
import { buttons, elements, importWithoutStyles, visibleText } from './helpers/renderedMarkup';

// The voice lines of a hero skin page come from Hearthstone Wiki rows: English kinds and quotes in wiki markup.

const { CosmeticsHeroSounds } = await importWithoutStyles<typeof import('../src/features/CosmeticsHeroSounds')>(
  new URL('../src/features/CosmeticsHeroSounds', import.meta.url));

const sound = (type: string, transcript: string | null) => ({ url: `https://hearthstone.wiki.gg/images/${encodeURIComponent(type)}.wav`, type, transcript });
const SOUNDS = [
  sound('Trigger: Awakening Tremors', '<stomps and roars>'),
  sound('Attack underlay', '<_Burn!_>'),
  sound('Death underlay', '<underlay sound>'),
  sound('Emote: Greetings', "<_This world is Deathwing's territory._>"),
  sound('Unused: Sorry', '<_Sorry._>'),
  sound('Error: Need a weapon', '<_I need a weapon._>'),
  sound('Error: Hero already attacked', '<VO sound>'),
  sound('Selection in Choose Your Hero', 'The Scourge rises again.'),
  sound('Emote: Greetings [Lunar New Year]', '<_I will celebrate with a feast._>'),
  sound('Start [Garrosh Hellscream]', '<You look crunchy.>'),
  sound('Unused: Greetings [Pirate Day]', '<_Parrots make good snacks._>'),
  sound('Emote: Shrug', null),
];

test('a wiki kind becomes a Russian label in its group', () => {
  assert.deepEqual(cosmeticSoundKind('Emote: Greetings'), { group: 'emotes', label: 'Приветствие', card: null });
  assert.deepEqual(cosmeticSoundKind('Error: Need a weapon'), { group: 'errors', label: 'Ошибка: нужно оружие', card: null });
  assert.deepEqual(cosmeticSoundKind('Trigger: Big Dreams'), { group: 'cards', label: 'Реакция на карту', card: 'Big Dreams' });
  assert.deepEqual(cosmeticSoundKind('Emote: Greetings [Holidays]'), { group: 'occasions', label: 'Приветствие (Зимний Покров)', card: null });
  assert.deepEqual(cosmeticSoundKind('Start [Mirror]'), { group: 'occasions', label: 'Начало матча (зеркальный матч)', card: null });
  assert.deepEqual(cosmeticSoundKind('Start [Rexxar]'), { group: 'occasions', label: 'Начало матча (соперник: Рексар)', card: null });
  assert.deepEqual(cosmeticSoundKind('Unused: Sorry'), { group: 'unused', label: 'Извинение', card: null });
  assert.deepEqual(cosmeticSoundKind('Thinking'), { group: 'match', label: 'Раздумья', card: null });
  assert.equal(cosmeticSoundKind('Error: Cannot rope').label, 'Ошибка: Cannot rope', 'an unknown error keeps its own words');
  assert.equal(cosmeticSoundKind('Victory lap').label, 'Victory lap', 'an unknown kind is the original, cleaned');
});

test('a quote loses the wiki markup and a placeholder is no quote', () => {
  assert.equal(cosmeticSoundQuote('<_I need a weapon._>'), 'I need a weapon.');
  assert.equal(cosmeticSoundQuote('<_The true apex predator is Lord Deathwing.>'), 'The true apex predator is Lord Deathwing.');
  assert.equal(cosmeticSoundQuote('<stomps and roars>'), 'stomps and roars');
  assert.equal(cosmeticSoundQuote('Boom, boom, boom.'), 'Boom, boom, boom.');
  for (const placeholder of ['<VO sound>', '<underlay sound>', '', null]) assert.equal(cosmeticSoundQuote(placeholder), null);
});

test('the groups keep page order and put unused lines last', () => {
  assert.deepEqual(cosmeticSoundGroups(SOUNDS).map(group => [group.id, group.rows.length]),
    [['emotes', 2], ['match', 3], ['occasions', 2], ['cards', 1], ['errors', 2], ['unused', 2]]);
});

test('the board shows Russian labels with play buttons, loads no audio and folds the unused lines', () => {
  const html = renderToStaticMarkup(React.createElement(CosmeticsHeroSounds, { sounds: SOUNDS }));
  const text = visibleText(html);
  assert.equal(elements(html).some(item => item.tag === 'audio'), false, 'no audio element until a line is played');
  assert.match(text, /^Звуковые дорожки 12 Эмоции 2 Приветствие This world is Deathwing's territory\./);
  assert.doesNotMatch(text, /Emote:|Error:|Trigger:|Unused:|underlay|VO sound|<_|_>/);
  assert.ok(buttons(html).some(button => button.name === 'Слушать: Ошибка: нужно оружие'));
  assert.ok(buttons(html).some(button => button.name === 'Слушать: Реакция на карту: Awakening Tremors'));
  const unused = elements(html).find(item => item.tag === 'details');
  assert.ok(unused && !('open' in unused.attrs), 'unused lines are collapsed');
  assert.match(unused.text, /^Не используются в игре 2 Извинение Sorry\. Приветствие \(День пирата\)/);
  const english = elements(html).filter(item => item.attrs.lang === 'en').map(item => item.text);
  assert.ok(english.includes('I need a weapon.') && english.includes('Awakening Tremors'), 'English words are marked as English');
  assert.equal(renderToStaticMarkup(React.createElement(CosmeticsHeroSounds, { sounds: [] })), '');
});
