import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { battlegroundBuildTitle, battlegroundBuildTribe } from '../apps/public-web/lib/publicBattlegroundBuildTitle';
import type { PublicBattlegroundBuilds } from '../apps/public-web/lib/publicBattlegroundBuildsData';
import { elements, headings, importWithoutStyles, visibleText } from './helpers/renderedMarkup';

// /battlegrounds/strategies/ prints the Firestone strategies, which the source names and describes in English.

// apps/public-web compiles JSX for Next.js (`preserve`), so outside Next its files use the classic runtime.
Object.assign(globalThis, { React });
const { BattlegroundBuildsPublicList } = await importWithoutStyles<typeof import('../apps/public-web/ui/BattlegroundBuildsPublicList')>(
  new URL('../apps/public-web/ui/BattlegroundBuildsPublicList', import.meta.url));

test('an English build name becomes «Tribe: build» in Russian, like the HSReplay compositions', () => {
  assert.equal(battlegroundBuildTitle('Mech APM'), 'Механизмы: APM');
  assert.equal(battlegroundBuildTitle('Elemental Azerite'), 'Элементали: Живой азерит');
  assert.equal(battlegroundBuildTitle('Murloc End Of Turn'), 'Мурлоки: Конец хода');
  assert.equal(battlegroundBuildTitle('Beasts Self-Damage'), 'Звери: Урон себе', 'a plural tribe and a hyphen');
  assert.equal(battlegroundBuildTitle('Dragon Ring Bearer'), 'Драконы: Ring Bearer', 'an unknown build keeps its own name');
  assert.equal(battlegroundBuildTitle('Easter Egg'), 'Easter Egg', 'no tribe: the name as it is');
  assert.equal(battlegroundBuildTitle('Нежить: APM-нежить'), 'Нежить: APM-нежить', 'a Russian name is left alone');
  assert.equal(battlegroundBuildTribe('Aberration Deathrattle'), 'Аберрации');
  assert.equal(battlegroundBuildTribe('Нежить: APM-нежить'), null);
  assert.equal(battlegroundBuildTribe('Undead'), null, 'a tribe alone is not a build name');
});

const card = (dbfId: number, name: string) => ({ dbfId, cardId: `BG_${dbfId}`, name, image: null, frame: null, text: null, races: [], tavernTier: null });
const data = (description: string): PublicBattlegroundBuilds => ({
  list: 'strategies', updatedAt: '2026-12-01T06:00:00.000Z', source: 'Firestone',
  builds: [{
    key: 'firestone-mech-apm', tier: 'S', title: 'Mech APM', description, difficulty: 'Сложная', archetype: 'Свинобраз',
    avgPlacement: 3.23, popularity: 12.5, coreCards: [card(1, 'Автобудильник')], additionalCards: [card(2, 'Искрохват')],
  }],
});

test('a build reads in Russian: name, facts and minions; the English advice waits behind a disclosure', () => {
  const html = renderToStaticMarkup(React.createElement(BattlegroundBuildsPublicList, {
    data: data('You need a lot of economy (Sky Admiral Rogers + Proud Privateer) then buy all low cost minions'),
  }));
  assert.deepEqual(headings(html), ['h2 Тир S', 'h3 Механизмы: APM']);
  assert.match(visibleText(html), /Тип Механизмы Сложность сложная Среднее место 3,23 Популярность 12,5%/);
  const details = elements(html).filter(item => item.tag === 'details');
  assert.equal(details.length, 1);
  assert.equal('open' in details[0].attrs, false, 'collapsed');
  assert.match(details[0].text, /^Описание из Firestone \(на английском\) You need a lot of economy/);
  const english = elements(html).filter(item => item.attrs.lang === 'en');
  assert.deepEqual(english.map(item => item.tag), ['p'], 'the English text is marked as English');
  assert.equal(elements(html).filter(item => item.tag === 'p' && !item.attrs.lang && item.text.startsWith('You need')).length, 0,
    'no English paragraph in the body');
});

test('a Russian description stays the body text', () => {
  const html = renderToStaticMarkup(React.createElement(BattlegroundBuildsPublicList, { data: data('Копите золото и усиливайте механизмы') }));
  assert.equal(elements(html).some(item => item.tag === 'details'), false);
  assert.ok(elements(html).some(item => item.tag === 'p' && item.text === 'Копите золото и усиливайте механизмы'));
});
