import assert from 'node:assert/strict';
import {
  battlegroundHeroPowersOf,
  battlegroundHeroPowerText,
  withBattlegroundHeroPowerTexts,
} from '../server/battlegroundHeroPowerTexts.js';

// HearthstoneJSON texts of hero powers whose numbers the statistics source loses (build 258741).
const jaraxxus = '[x]После того как ваши существа\nнанесут 150 ед. урона, откры[d]вает портал в Круговерть\nПустоты! <i>(Еще 150!)</i>';
const edwin = 'Выбранное существо\nполучает +2/+2.\nУлучшается после того,\nкак вы покупаете 4 карты. <i>(Еще 4!)</i>';
const marin = 'На 5-м ходу вы покупаете [x]малый <b>аксессуар</b> на выбор.\n<i>(Еще 4 |4(ход,хода,ходов)!)</i>4На 5-м ходу вы покупаете малый <b>аксессуар</b> на выбор. <i>(Готово!)</i>';
const cthun = '[x]В конце хода ваше\nсущество получает +1/+1.\nПовторяется 0 |4(раз,раза,раз).\n<i>  (Улучшается каждый ход!)</i>';
const zephrys = 'Если у вас есть две копии существа, вы находите третью. <i>(Осталось 3 |4(желание,желания,желаний)!)</i>.';

// The source printed «(Еще !)» and «получает + /+ .»: the numbers come back.
assert.equal(battlegroundHeroPowerText(jaraxxus),
  'После того как ваши существа нанесут 150 ед. урона, открывает портал в Круговерть Пустоты! (Еще 150!)');
assert.equal(battlegroundHeroPowerText(edwin),
  'Выбранное существо получает +2/+2. Улучшается после того, как вы покупаете 4 карты. (Еще 4!)');
// A text glued to its own copy after the counter keeps the first copy; counted nouns take their form.
assert.equal(battlegroundHeroPowerText(marin), 'На 5-м ходу вы покупаете малый аксессуар на выбор. (Еще 4 хода!)');
assert.equal(battlegroundHeroPowerText(cthun),
  'В конце хода ваше существо получает +1/+1. Повторяется 0 раз. (Улучшается каждый ход!)');
assert.equal(battlegroundHeroPowerText(zephrys),
  'Если у вас есть две копии существа, вы находите третью. (Осталось 3 желания!).');

const powers = battlegroundHeroPowersOf([
  { id: 'TB_BaconShop_HP_036', dbfId: 59808, type: 'HERO_POWER', set: 'BATTLEGROUNDS', name: 'Кровавая ярость', text: jaraxxus },
  { id: 'TB_BaconShop_HP_001', dbfId: 57567, type: 'HERO_POWER', set: 'BATTLEGROUNDS', name: 'Заточка клинков', text: edwin },
  // Not Battlegrounds hero powers: a constructed hero power, a Battlegrounds minion, a broken row.
  { id: 'HERO_02bp', dbfId: 687, type: 'HERO_POWER', set: 'CORE', name: 'Тотемный зов', text: 'Призывает тотем.' },
  { id: 'BG37_005', dbfId: 134521, type: 'MINION', set: 'BATTLEGROUNDS', name: 'Выносливая гончая Скверны', text: '<b>Стойкость</b>' },
  { id: 'TB_BaconShop_HP_X', dbfId: '1', type: 'HERO_POWER', set: 'BATTLEGROUNDS', name: 'x', text: 'x' },
]);
assert.deepEqual([...powers.keys()], [59808, 57567]);
assert.deepEqual(powers.get(57567), {
  cardId: 'TB_BaconShop_HP_001', name: 'Заточка клинков',
  text: 'Выбранное существо получает +2/+2. Улучшается после того, как вы покупаете 4 карты. (Еще 4!)',
  image: 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/TB_BaconShop_HP_001.png',
});
assert.equal(battlegroundHeroPowersOf(null).size, 0);

// The catalog row, a duos detail and a library hero: every `hero_power` card takes HearthstoneJSON's text.
const payload = {
  view: { heroes: [
    { dbfId: 59807, hero_power: { dbf: 59808, card: { dbf: 59808, text: 'После того как … Пустоты! (Еще !)', text_gold: 'После того как … Пустоты! (Еще !)' } } },
    { dbfId: 57566, hero_power: { dbf: 57567, card: { text: 'Выбранное существо получает + /+ .', text_gold: 'Золотой текст' } } },
    { dbfId: 1, hero_power: { dbf: 2, card: { text: 'Сила, которой нет в HearthstoneJSON.' } } },
  ] },
  libraryHero: { hero_power: { dbf: 57567, card: { name: { ru: 'Заточка клинков' }, text: { ru: '+ /+', en: '+2/+2' } } } },
};
assert.equal(withBattlegroundHeroPowerTexts(payload, powers), payload, 'the payload is worded in place');
const [first, second, third] = payload.view.heroes;
assert.equal(first.hero_power.card.text, powers.get(59808)?.text);
assert.equal(first.hero_power.card.text_gold, powers.get(59808)?.text, 'a golden text equal to the plain one follows it');
assert.equal(second.hero_power.card.text, powers.get(57567)?.text);
assert.equal(second.hero_power.card.text_gold, 'Золотой текст', 'a golden text of its own is kept');
assert.equal(third.hero_power.card.text, 'Сила, которой нет в HearthstoneJSON.', 'an unknown power keeps the source text');
assert.deepEqual(payload.libraryHero.hero_power.card.text, { ru: powers.get(57567)?.text, en: '+2/+2' });
const untouched = { heroes: [{ hero_power: { dbf: 59808, card: { text: '(Еще !)' } } }] };
assert.equal(withBattlegroundHeroPowerTexts(untouched, new Map()).heroes[0].hero_power.card.text, '(Еще !)',
  'before HearthstoneJSON is downloaded the source text stays');

// Right after a patch HSReplay names a new hero in English and sends its power without the card (Eternus, 37.2).
const eternusPower = '[x]Вы пропускаете первый ход\nи попадаете в ключевую\n<b>хрономалию</b>. <i>(Еще 45!)</i>';
const withHeroes = battlegroundHeroPowersOf([
  { id: 'BG37_HERO_301', dbfId: 136236, type: 'HERO', set: 'BATTLEGROUNDS', battlegroundsHero: true, heroPowerDbfId: 136237, name: 'Вечнос' },
  { id: 'BG37_HERO_301_SKIN_A', dbfId: 999001, type: 'HERO', set: 'BATTLEGROUNDS', battlegroundsHero: true, heroPowerDbfId: 136237, name: 'Вечнос в шляпе' },
  { id: 'BG37_HERO_301p', dbfId: 136237, type: 'HERO_POWER', set: 'BATTLEGROUNDS', name: 'Рассвет Бесконечности', text: eternusPower },
]);
assert.deepEqual(withHeroes.get(136237)?.hero, { dbfId: 136236, name: 'Вечнос' }, 'the hero, not its skin');
const fresh = { view: { heroes: [
  { hero: 'Eternus', dbfId: 136236, hero_power: { dbf: 136237, card: null } },
  { hero: 'Эксперимент Вечноса', dbfId: 555, hero_power: { dbf: 136237, card: null } },
] } };
withBattlegroundHeroPowerTexts(fresh, withHeroes);
const [eternus, other] = fresh.view.heroes;
assert.equal(eternus.hero, 'Вечнос');
assert.deepEqual(eternus.hero_power.card, { dbf: 136237, card_id: 'BG37_HERO_301p', name: 'Рассвет Бесконечности',
  text: 'Вы пропускаете первый ход и попадаете в ключевую хрономалию. (Еще 45!)',
  image: 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/BG37_HERO_301p.png' });
assert.equal(other.hero, 'Эксперимент Вечноса', 'a Russian name and another hero\'s row keep their name');

console.log('battleground hero power texts: ok');
