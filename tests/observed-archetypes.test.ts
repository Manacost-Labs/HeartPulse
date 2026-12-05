import assert from 'node:assert/strict';
import { createObservedArchetypesLoader } from '../server/app/observedArchetypes.js';

// The translation queue must see every English archetype name the site shows:
// both matchup matrices, every meta slice and both archetype catalogs.
const CODE_A = 'AAECAa0GCJbUBM/GBc/2BdiBBqmVBsekBq+oBtfSBgvLoAS7xAX7+AWi6QXt9wX7gAbGnAbCtgaAuAamnQavqAYAAA==';
const CODE_B = 'AAECAaIHBqH0BcekBoqoBq+oBr2+BqrqBgyRnwT3nwT2nwTawwXfwwW/9wXIlAbungbZogbJqAa2tQYAAA==';

const matrix = (names: string[]) => ({ data: { tables: [{ headers: ['#', 'name', ...names], rows: [['header'], ...names.map((name, index) => [index, name])] }] } });
const meta = (names: string[]) => ({ data: { tables: [{ rows: names.map(name => [name, 50]) }] } });
const datasets: Record<string, unknown> = {
  matchups_std: matrix(['Zarimi Priest', 'Quest  Hunter']),
  matchups_wild: matrix(['Pirate Rogue']),
  meta_std_legend: meta(['Zarimi Priest', 'Aggro Paladin']),
};
let catalogCalls = 0;

const load = createObservedArchetypesLoader({
  fetchDataset: async id => {
    if (id === 'meta_wild_legend') throw new Error('upstream down');
    return datasets[id];
  },
  fetchConstructedRows: async () => [{ archetype: 'Aggro Paladin', deck_code: CODE_A }],
  parseConstructedDecks: (payload, archetype) => (payload.data as Array<{ archetype: string; deck_code: string }>)
    .filter(row => row.archetype === archetype).map(row => ({ deckCode: row.deck_code, quality: 1 })),
  loadCatalog: async format => {
    catalogCalls += 1;
    if (format === 'standard') return { items: [{ archetype: 'Rush DH', builds: [{ deckCode: 'short' }, { deckCode: CODE_B }] }] };
    return { items: [{ archetype: 'Plague DK', builds: [] }, { archetype: '  ', builds: [] }] };
  },
  matchupDatasets: [
    { datasetId: 'matchups_std', format: 'standard', label: 'Матчапы · Стандарт · Легенда' },
    { datasetId: 'matchups_wild', format: 'wild', label: 'Матчапы · Вольный · Легенда' },
  ],
  metaDatasets: [
    { datasetId: 'meta_std_legend', format: 'standard', rank: 'legend', label: 'Мета · Стандарт · Легенда' },
    { datasetId: 'meta_wild_legend', format: 'wild', rank: 'legend', label: 'Мета · Вольный · Легенда' },
  ],
});

const observed = await load();
const summary = observed.map(item => `${item.source}|${item.format}|${item.nameEn}|${item.deckCode ? item.deckCode.slice(0, 8) : '-'}|${item.rank}`);
assert.deepEqual(summary, [
  'matchups|standard|Zarimi Priest|-|Матчапы · Стандарт · Легенда',
  'matchups|standard|Quest Hunter|-|Матчапы · Стандарт · Легенда',
  'matchups|wild|Pirate Rogue|-|Матчапы · Вольный · Легенда',
  'meta|standard|Zarimi Priest|-|Мета · Стандарт · Легенда',
  'meta|standard|Aggro Paladin|AAECAa0G|Мета · Стандарт · Легенда',
  // The catalog's best valid build is the likely deck; a name without builds still enters the queue.
  'catalog|standard|Rush DH|AAECAaIH|Каталог архетипов · Стандарт',
  'catalog|wild|Plague DK|-|Каталог архетипов · Вольный',
]);
assert.equal(catalogCalls, 2);

// A source that fails entirely (here every one) leaves an empty list, not an error.
const empty = createObservedArchetypesLoader({
  fetchDataset: async () => { throw new Error('down'); },
  fetchConstructedRows: async () => { throw new Error('down'); },
  parseConstructedDecks: () => [],
  loadCatalog: async () => { throw new Error('down'); },
  matchupDatasets: [{ datasetId: 'x', format: 'standard', label: 'x' }],
  metaDatasets: [],
});
assert.deepEqual(await empty(), []);

console.log('observed archetype sources tests passed');
