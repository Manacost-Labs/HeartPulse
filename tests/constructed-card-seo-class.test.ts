import assert from 'node:assert/strict';
import { projectPublicConstructedCardSeoData } from '../server/constructedCardSeoRoutes';

// The server card page names a multi-class card by its classes (CardClass ids 7 and 10), not «Нейтральная карта».
const card = (fields: Record<string, unknown>) => projectPublicConstructedCardSeoData({
  card_id: 'YOP_015', dbf: 64570, name: { ru: 'Карта двух классов', en: 'Dual Card' }, collectible: true,
  formats: [{ slug: 'wild' }], ...fields,
}, 'https://hearthpulse.net');
assert.equal(card({ class: 'NEUTRAL', multi_class: [7, 10] }).className, 'Разбойник, Воин');
assert.equal(card({ class: 'NEUTRAL', multi_class: [] }).className, 'Нейтральная карта');
assert.equal(card({ class: 'MAGE' }).className, 'Маг');

console.log('constructed card seo class tests passed');
