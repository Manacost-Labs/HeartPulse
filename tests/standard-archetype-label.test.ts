import assert from 'node:assert/strict';
import {
  archetypeIdentity,
  archetypeLabel,
  disambiguateArchetypeLabels,
  findDuplicateArchetypeLabels,
  matchArchetypeTranslation,
} from '../server/modules/constructedArchetypes/public.js';

const translations = {
  piglock: 'Чернокнижник с Расхождением',
  'pirate warrior': 'Пират Воин',
  'void dh': 'Охотник на демонов Бездны',
  'harold rogue': 'Разбойник на возвещении',
  'zee shaman': 'Зи Шаман',
};

assert.equal(archetypeLabel('Piglock', translations), 'Чернокнижник с Расхождением');
assert.equal(archetypeLabel('  Pirate Warrior ', translations), 'Пират Воин');

// HSGuru's variants of a translated archetype keep the words that set them apart,
// so two archetypes of one slice never share a label: the automatic label names
// every word in Russian when it can.
assert.equal(archetypeLabel('Harold Piglock', translations), 'Чернокнижник на возвещении с Расхождением');
assert.equal(archetypeLabel('Dragon Pirate Warrior', translations), 'Воин на драконах и пиратах');
assert.equal(archetypeLabel('Sneaky Harold Rogue', translations), 'Разбойник на скрытности и возвещении');
assert.equal(archetypeLabel('Harold Void DH', translations), 'Охотник на демонов Бездны на возвещении');
// Otherwise the contained translation lends its label and the rest stays in brackets.
assert.equal(archetypeLabel('XL Zee Shaman Deluxe', translations), 'Зи Шаман (XL Deluxe)');
assert.equal(archetypeLabel('Blorp Pirate Warrior', translations), 'Пират Воин (Blorp)');

// The longest contained name wins; a name without any gets the automatic label,
// and one the automatic label cannot read keeps its English form.
assert.equal(
  archetypeLabel('Harold Pirate Warrior', { ...translations, 'harold pirate warrior': 'Пират Воин на возвещении' }),
  'Пират Воин на возвещении',
);
assert.equal(archetypeLabel('Quest Priest', translations), 'Квест Жрец');
assert.equal(archetypeLabel('Tyrande Priest', translations), 'Тиранда Жрец');
assert.equal(archetypeLabel('Mystery Blob', translations), 'Mystery Blob');

const labels = ['Piglock', 'Harold Piglock', 'Pirate Warrior', 'Dragon Pirate Warrior', 'Void DH', 'Harold Void DH']
  .map(name => archetypeLabel(name, translations));
assert.equal(new Set(labels).size, labels.length);

// Two names translated alike in the source data still get distinct labels in one list.
{
  const rows = [
    { archetype: 'Void Soul DH', archetypeLabel: 'Охотник на демонов Бездны', winrate: 55.9 },
    { archetype: 'Void DH', archetypeLabel: 'Охотник на демонов Бездны', winrate: 61.4 },
    { archetype: 'Quest Priest', archetypeLabel: 'Квест Жрец', winrate: 60 },
  ];
  const labelled = disambiguateArchetypeLabels(rows);
  assert.deepEqual(labelled.map(row => row.archetypeLabel), ['Охотник на демонов Бездны (Void Soul DH)', 'Охотник на демонов Бездны', 'Квест Жрец']);
  assert.equal(labelled[2], rows[2]);
  assert.equal(labelled[0].winrate, 55.9);
}

// BlizzCore translates «xl hl igneous warrior» as «Ренатал Хайландер Воин», dropping Igneous: the Wild list shared that
// label with «XL Highlander Warrior» and printed «Ренатал Хайландер Воин (XL HL Igneous Warrior)». The automatic label
// keeps every word of the translation and names Igneous, so it replaces the English brackets.
{
  const imported = { 'xl hl igneous warrior': 'Ренатал Хайландер Воин' };
  const labelled = disambiguateArchetypeLabels(['XL Highlander Warrior', 'XL HL Igneous Warrior', 'Pirate Warrior']
    .map(archetype => ({ archetype, archetypeLabel: archetypeLabel(archetype, imported) })));
  assert.deepEqual(labelled.map(row => row.archetypeLabel), ['Ренатал Хайландер Воин', 'Ренатал Хайландер Магмоед Воин', 'Воин на пиратах']);
}

// Keys of any casing or spacing match, and the matcher reports what it covered.
assert.equal(archetypeLabel('  Harold   PIGLOCK ', { ' harold piglock ': 'Чернокнижник с Расхождением на возвещении' }), 'Чернокнижник с Расхождением на возвещении');
assert.deepEqual(matchArchetypeTranslation('Dragon Pirate Warrior', translations), { key: 'pirate warrior', label: 'Пират Воин', qualifier: 'Dragon' });
assert.equal(matchArchetypeTranslation('Quest Priest', translations), null);
assert.equal(matchArchetypeTranslation('   ', translations), null);

// Summoner Mage / Manastorm Mage: the admin table gave both one Russian name.
// The list keeps the shorter English name bare and qualifies the other, and the
// admin lists the pair so a translator can tell them apart.
{
  const adminRows = [
    { nameEn: 'Manastorm Mage', nameRu: 'Манашторм Маг' },
    { nameEn: 'Summoner Mage', nameRu: 'манашторм маг' },
    { nameEn: 'Void DH', nameRu: 'Охотник на демонов Бездны' },
  ];
  assert.deepEqual(findDuplicateArchetypeLabels(adminRows), [{ nameRu: 'Манашторм Маг', namesEn: ['Manastorm Mage', 'Summoner Mage'] }]);
  const map = Object.fromEntries(adminRows.map(row => [row.nameEn.toLowerCase(), row.nameRu]));
  const labelled = disambiguateArchetypeLabels(['Manastorm Mage', 'Summoner Mage'].map(archetype => ({
    archetype,
    archetypeLabel: archetypeLabel(archetype, { ...map, 'summoner mage': 'Манашторм Маг' }),
  })));
  assert.deepEqual(labelled.map(row => row.archetypeLabel), ['Манашторм Маг (Manastorm Mage)', 'Манашторм Маг']);
}

{
  // Deck sites spell one archetype their own way: typographic apostrophes, another word order, their word for the card
  // («Troublemaker» is HSGuru's «Two-Bit», «Aya» its «AYAYA»). One archetype keeps one label, without English brackets.
  const spellings = ['C’Thun Warlock', "C'Thun Warlock", 'Troublemaker Rogue', 'Two-Bit Rogue', 'Aya Rogue', 'AYAYA Rogue',
    'Herald Blood Death Knight', 'Blood Herald Death Knight'];
  const labelled = disambiguateArchetypeLabels(spellings.map(archetype => ({ archetype, archetypeLabel: archetypeLabel(archetype, {}) })));
  assert.deepEqual(labelled.map(row => row.archetypeLabel), ["К'тун Чернокнижник", "К'тун Чернокнижник", 'Смутьян Разбойник',
    'Смутьян Разбойник', 'Айя Разбойник', 'Айя Разбойник', 'Рыцарь смерти Крови на возвещении', 'Рыцарь смерти Крови на возвещении']);
  assert.equal(archetypeIdentity('Troublemaker Rogue'), archetypeIdentity('Two-Bit Rogue'));
  // HSGuru also cuts «Two-Bit» to «Two»; hearthstone-decks.net says «Stealth» for HSGuru's «Sneaky».
  const more = disambiguateArchetypeLabels(['Two Rogue', 'Two-Bit Rogue', 'Troublemaker Rogue', 'Sneaky Herald Rogue', 'Stealth Herald Rogue']
    .map(archetype => ({ archetype, archetypeLabel: archetypeLabel(archetype, {}) })));
  assert.deepEqual(more.map(row => row.archetypeLabel), ['Смутьян Разбойник', 'Смутьян Разбойник', 'Смутьян Разбойник',
    'Разбойник на скрытности и возвещении', 'Разбойник на скрытности и возвещении']);
  assert.notEqual(archetypeIdentity('Void Demon Hunter'), archetypeIdentity('Void Soul Demon Hunter'));
  // «DH» / «Demon Hunter» / «DemonHunter» and «DK» / «Death Knight» / «DeathKnight» spell one class.
  assert.equal(archetypeIdentity("C'Thun DH"), archetypeIdentity('C’Thun Demon Hunter'));
  assert.equal(archetypeIdentity('Unholy DK'), archetypeIdentity('Unholy  Death Knight'));
  assert.equal(archetypeIdentity('Unholy DeathKnight'), archetypeIdentity('Unholy DK'));
  assert.notEqual(archetypeIdentity('Demon DH'), archetypeIdentity("C'Thun DH"));
  const cthunLabel = "К'тун Охотник на демонов";
  const cthun = disambiguateArchetypeLabels(["C'Thun DH", "C'Thun Demon Hunter"].map(archetype => ({ archetype, archetypeLabel: cthunLabel })));
  assert.deepEqual(cthun.map(row => row.archetypeLabel), [cthunLabel, cthunLabel]);
  // One archetype under two spellings may share a label; a third archetype with it is reported, with every name.
  const aliasRows = [{ nameEn: "C'Thun DH", nameRu: cthunLabel }, { nameEn: "C'Thun Demon Hunter", nameRu: cthunLabel }];
  assert.deepEqual(findDuplicateArchetypeLabels(aliasRows), []);
  assert.deepEqual(findDuplicateArchetypeLabels([...aliasRows, { nameEn: 'Void DH', nameRu: cthunLabel }]),
    [{ nameRu: cthunLabel, namesEn: ["C'Thun Demon Hunter", "C'Thun DH", 'Void DH'] }]);
}
