import assert from 'node:assert/strict';
import { cardTextWithoutRepeat, tightCardPunctuation } from '../shared/hearthstoneCardText.js';
import { plainCardText } from '../src/modules/battlegrounds/model/tierBuilder.js';
import { bgDetailCardTooltipText } from '../src/features/battlegroundTierListItems.js';

// HearthstoneJSON glues some Battlegrounds texts to their own copy after a counter (Упорный кодо, BG34_322).
const kodo = 'Когда вы призываете другое существо во время боя, оно получает удвоенные максимальные [x]характеристики этого существа. <i>(3 раза за бой.)</i>3Когда вы призываете другое существо во время боя, оно получает удвоенные максимальные характеристики этого существа. <i>(Осталось: 3.)</i>';
assert.equal(cardTextWithoutRepeat(kodo),
  'Когда вы призываете другое существо во время боя, оно получает удвоенные максимальные [x]характеристики этого существа. <i>(3 раза за бой.)</i>');
assert.equal(cardTextWithoutRepeat('Получает +3/+3. Получает +3/+3 ещё раз.'), 'Получает +3/+3. Получает +3/+3 ещё раз.',
  'a phrase repeated in a sentence is not a copy of the text');
assert.equal(tightCardPunctuation('Вы получаете задание . Выполните его , чтобы получить награду !'),
  'Вы получаете задание. Выполните его, чтобы получить награду!');

assert.equal(plainCardText('Вы получаете <b>задание</b>. Выполните его.'), 'Вы получаете задание. Выполните его.');
assert.equal(plainCardText(kodo),
  'Когда вы призываете другое существо во время боя, оно получает удвоенные максимальные характеристики этого существа. (3 раза за бой.)');
assert.equal(bgDetailCardTooltipText('<b>Боевой клич:</b> вы получаете <b>задание</b>.'), 'Боевой клич: вы получаете задание.');

console.log('hearthstone card text tests passed');
