import assert from 'node:assert/strict';
import express from 'express';
import { createBattlegroundHeroSeoRouter } from '../server/battlegroundSeoRoutes.js';
// The open ranking of /heroes/ (E21 OL2a): hosted here until its own file can be added to tests/test-suites.json.
import './battleground-hero-ranking-public.check';
// The open builds of the tier list and strategies (E21 R7): hosted here for the same reason.
import './battleground-builds-public.check';

// As in production: the hs-data-api root is a loopback upstream that has no hero library.
process.env.HS_DATA_API_BASE_URL = 'http://127.0.0.1:9';

const privateSentinels = [
  'QA_BG_PRIVATE_PICK_RATE_97_77',
  'QA_BG_PRIVATE_PLACEMENT_DISTRIBUTION',
  'QA_BG_PRIVATE_PAYWALL_PAYLOAD',
];

const catalog = {
  ok: true,
  source_id: 'hsreplay_battlegrounds_heroes',
  fetched_at: '2026-07-21T16:02:52.020Z',
  view: {
    type: 'bg_heroes',
    heroes: [
      {
        hero: 'А. Ф. Ка <script>alert("x")</script>',
        dbfId: 57944,
        id: 'TB_BaconShop_HERO_16',
        image: '/images/heroes/TB_BaconShop_HERO_16.png',
        tier: 'S',
        pick_rate: privateSentinels[0],
        placement_distribution: [privateSentinels[1]],
        best_composition: privateSentinels[2],
        statsAccess: privateSentinels[2],
        hero_power: {
          dbf: 57945,
          privateMetric: privateSentinels[0],
          card: {
            dbf: 57945,
            card_id: 'TB_BaconShop_HP_044',
            name: 'Прокрастинация & польза',
            text: 'Пропустите первые два хода. <b>Начните</b> с существа 3-го уровня.',
            image: 'https://cdn.example.test/cards/TB_BaconShop_HP_044.png',
            image_gold: privateSentinels[1],
            sounds: [privateSentinels[2]],
          },
        },
      },
      {
        hero: 'Миллифисент Манашторм',
        dbfId: 57946,
        id: 'TB_BaconShop_HERO_17',
        image: 'javascript:alert(1)',
        hero_power: {
          card: {
            name: 'Механическое могущество',
            text: 'Ваши механизмы получают +1/+1.',
            image: 'data:image/svg+xml,unsafe',
          },
        },
      },
    ],
  },
};

const duoCatalog = {
  type: 'bg_heroes',
  mode: 'duos',
  heroes: [
    {
      hero: 'Madam Goya',
      dbfId: 107183,
      id: 'BGDUO_HERO_104',
      tier: 'A',
      pick_rate: privateSentinels[0],
      placement_distribution: [privateSentinels[1]],
    },
  ],
};

// The library row of the rated hero: its open profile reaches the projection (production read the library from a
// loopback root without `/heroes` and answered `profile: null`).
const libraryHero57944 = { data: [{
  dbf: 57944, card_id: 'TB_BaconShop_HERO_57944', name: { ru: 'А. Ф. Кай' }, artist: 'QA Library Artist', race: 'Gnome',
  health: 30, armor: { normal: 5, duos: 3 }, character: { description: 'Library description' },
  wiki: { page: { url: 'https://hearthstone.wiki.gg/wiki/Battlegrounds/A._F._Kay' }, card_changes: [{ heading: 'Balance',
    entries: [{ date: '2025-01-01', patch: 'Patch 31.2', items: ['Now has 5 armor (previously: 7).'] }] }] },
}] };

const duoLibraryHero = {
  data: [
    {
      card_id: 'BGDUO_HERO_104',
      dbf: 107183,
      name: { ru: 'Мадам Гойя', en: 'Madam Goya' },
      images: { hero: 'https://cdn.example.test/heroes/madam-goya.png' },
      hero_power: {
        card: {
          name: 'Выгодный обмен',
          text: '<b>Передает</b> незолотое существо.',
          image: 'https://cdn.example.test/cards/madam-goya-power.png',
        },
      },
    },
  ],
};

// What the Battlegrounds service answers for the open base-range ranking (`mmr=TOP_50_PERCENT`): the hero is rated and
// carries open figures only, so the statistics block of the public projection has something to project.
const rankingCatalog = (hero: unknown) => ({
  ok: true, fetched_at: '2026-07-21T16:02:52.020Z',
  view: { heroes: [{ ...(hero as object), tier: 'S', avg_placement: '3.80', pick_rate: '12.5%', best_composition: undefined,
    placement_distribution: undefined, statsAccess: undefined, hero_power: undefined }] },
});

type FetchCall = { url: string; init?: RequestInit };
const calls: FetchCall[] = [];
const app = express();
app.use(createBattlegroundHeroSeoRouter({
  fetchImpl: async (url, init) => {
    calls.push({ url: String(url), init });
    const payload = String(url).includes('api.kolodahearthstone.com')
      ? (String(url).endsWith('dbf=57944') ? libraryHero57944 : duoLibraryHero)
      : String(url).includes('mmr=TOP_50_PERCENT')
        ? rankingCatalog(catalog.view.heroes[0])
        : (String(url).includes('mode=duos') ? duoCatalog : catalog);
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  },
}));

const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});
const address = server.address();
assert.ok(address && typeof address === 'object');
const origin = `http://127.0.0.1:${address.port}`;

function assertNoPrivateData(html: string, label: string): void {
  assert.doesNotMatch(
    html,
    /\b(?:pick_rate|placement_distribution|best_composition|statsAccess|privateMetric|image_gold|sounds)\b/i,
    `${label} must not expose private or statistical field names`,
  );
  for (const sentinel of privateSentinels) {
    assert.equal(html.includes(sentinel), false, `${label} leaked ${sentinel}`);
  }
}

try {
  const publicProjection = await fetch(`${origin}/api/bg/heroes/public/57944`);
  assert.equal(publicProjection.status, 200);
  assert.equal(publicProjection.headers.get('cache-control'), 'public, max-age=60');
  const projection = await publicProjection.json();
  assert.equal(projection.hero.dbfId, 57944);
  // The hero library is read from the kolodahearthstone API root (`KOLODAHS_API_BASE_URL`), not from
  // `HS_DATA_API_BASE_URL`: production points that one at a loopback upstream without `/heroes` (a 404).
  assert.ok(calls.some(call => call.url === 'https://api.kolodahearthstone.com/api/v1/heroes?dbf=57944'), 'profile read from the hero library');
  assert.equal(calls.some(call => call.url.includes('127.0.0.1:9') && call.url.includes('/heroes')), false);
  assert.equal(projection.profile?.artist, 'QA Library Artist', 'the open profile is read back, not null');
  assert.deepEqual(projection.profile?.armor, { normal: 5, duos: 3 });
  assert.deepEqual(projection.profile?.patches?.[0]?.entries?.[0]?.items, ['Now has 5 armor (previously: 7).']);
  assert.deepEqual(projection.profile?.links, [{ label: 'Hearthstone Wiki', url: 'https://hearthstone.wiki.gg/wiki/Battlegrounds/A._F._Kay' }]);
  assert.match(projection.hero.name, /А\. Ф\. Ка/);
  assertNoPrivateData(JSON.stringify(projection), 'public hero API');
  const missingProjection = await fetch(`${origin}/api/bg/heroes/public/999999`);
  assert.equal(missingProjection.status, 404);
  const invalidProjection = await fetch(`${origin}/api/bg/heroes/public/57944-extra`);
  assert.equal(invalidProjection.status, 404);
  assert.equal(calls[0]?.url, 'http://127.0.0.1:3108/api/bg/heroes');
  const upstreamHeaders = new Headers(calls[0]?.init?.headers);
  assert.equal(upstreamHeaders.get('cookie'), null);
  assert.equal(upstreamHeaders.get('authorization'), null);
  assert.equal(upstreamHeaders.get('user-agent'), 'HearthPulse/BattlegroundHeroSEO');

  // The hero pages moved to hs-manacost.ru (docs/specs/external-page-redirects.md): the router serves the JSON only.
  const movedPage = await fetch(`${origin}/heroes/57944/`);
  assert.equal(movedPage.status, 404);
  assert.match(await movedPage.text(), /Cannot GET \/heroes\/57944\//, 'no route of this router answers the page');

  const unsafeImage = await fetch(`${origin}/api/bg/heroes/public/57946`);
  assert.equal(unsafeImage.status, 200);
  const unsafeImageJson = await unsafeImage.text();
  assert.doesNotMatch(unsafeImageJson, /javascript:|data:image/i, 'unsafe hero and hero-power image schemes never leave the API');
  assertNoPrivateData(unsafeImageJson, 'unsafe-image hero');

  const duoHero = await fetch(`${origin}/api/bg/heroes/public/107183`);
  assert.equal(duoHero.status, 200);
  const duoHeroJson = await duoHero.text();
  assert.match(duoHeroJson, /Мадам Гойя/);
  assert.match(duoHeroJson, /Выгодный обмен/);
  assert.doesNotMatch(duoHeroJson, /https:\/\/cdn\.example\.test/);
  assertNoPrivateData(duoHeroJson, 'duo hero');

  const callsBeforeInvalid = calls.length;
  for (const invalidPath of ['/api/bg/heroes/public/0', '/api/bg/heroes/public/01', '/api/bg/heroes/public/not-a-number']) {
    assert.equal((await fetch(`${origin}${invalidPath}`)).status, 404, `${invalidPath} must be a real 404`);
  }
  assert.equal(calls.length, callsBeforeInvalid, 'invalid dbfId values must not query the catalog');
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => (error ? reject(error) : resolve())));
}

async function assertUnavailable(
  label: string,
  fetchImpl: typeof fetch,
  expectedRetryAfter = '300',
): Promise<void> {
  const unavailableApp = express();
  unavailableApp.use(createBattlegroundHeroSeoRouter({
    fetchImpl,
    catalogTimeoutMs: label === 'timeout' ? 10 : 1_000,
    retryAfterSeconds: Number(expectedRetryAfter),
    onError: () => {
      throw new Error('QA diagnostics callback failure');
    },
  }));
  const unavailableServer = unavailableApp.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    unavailableServer.once('listening', resolve);
    unavailableServer.once('error', reject);
  });
  const unavailableAddress = unavailableServer.address();
  assert.ok(unavailableAddress && typeof unavailableAddress === 'object');
  try {
    const unavailableProjection = await fetch(`http://127.0.0.1:${unavailableAddress.port}/api/bg/heroes/public/57944`);
    assert.equal(unavailableProjection.status, 503, `${label} projection must be retryable`);
    assert.equal(unavailableProjection.headers.get('retry-after'), expectedRetryAfter);
    assert.equal(unavailableProjection.headers.get('cache-control'), 'no-store');
  } finally {
    await new Promise<void>((resolve, reject) => unavailableServer.close(error => (error ? reject(error) : resolve())));
  }
}

await assertUnavailable('HTTP failure', async () => new Response('upstream private error', { status: 500 }));
await assertUnavailable('invalid payload', async () => new Response(JSON.stringify({ view: { heroes: 'broken' } }), { status: 200 }));
await assertUnavailable('empty catalog', async () => new Response(JSON.stringify({ view: { heroes: [] } }), { status: 200 }));
await assertUnavailable('timeout', () => new Promise<Response>(() => {}), '15');

// After a patch the ratings lag the game: a new hero is in the hero library and HearthstoneJSON, not in any rating
// yet. Its page opens without figures; a rated hero's power text comes from HearthstoneJSON with its numbers.
{
  const patchApp = express();
  const ratedRow = { hero: 'Лорд Джараксус', dbfId: 59807, id: 'TB_BaconShop_HERO_37', tier: 'A', avg_placement: '3.96',
    hero_power: { dbf: 59808, card: { dbf: 59808, name: 'Кровавая ярость', text: 'Открывает портал в Круговерть Пустоты! (Еще !)' } } };
  const libraryRows: Record<string, unknown> = {
    136099: { data: [{ dbf: 136099, card_id: 'BG37_HERO_300', name: { ru: 'Главарь Ванесса', en: 'Vanessa the Ringleader' },
      images: { hero: 'https://d15f34w2p8l1cc.cloudfront.net/hearthstone/vanessa.png' }, hero_power: { dbf: 136100, card: null } }] },
  };
  patchApp.use(createBattlegroundHeroSeoRouter({
    fetchImpl: async url => {
      const address = String(url);
      const dbf = address.match(/heroes\?dbf=(\d+)$/)?.[1];
      const payload = dbf ? (libraryRows[dbf] ?? { data: [] }) : { ok: true, view: { heroes: [ratedRow] } };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
    heroPowers: async () => new Map([
      [59808, { cardId: 'TB_BaconShop_HP_036', name: 'Кровавая ярость', text: 'Открывает портал в Круговерть Пустоты! (Еще 150!)',
        image: 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/TB_BaconShop_HP_036.png' }],
      [136100, { cardId: 'BG37_HERO_300p', name: 'Стратегическое преимущество', text: 'Вы раскапываете существо 1-го уровня.',
        image: 'https://art.hearthstonejson.com/v1/bgs/latest/ruRU/512x/BG37_HERO_300p.png' }],
    ]),
  }));
  const patchServer = patchApp.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => patchServer.once('listening', resolve));
  const patchAddress = patchServer.address();
  assert.ok(patchAddress && typeof patchAddress === 'object');
  const patchOrigin = `http://127.0.0.1:${patchAddress.port}`;
  try {
    const rated = await (await fetch(`${patchOrigin}/api/bg/heroes/public/59807`)).json();
    assert.equal(rated.hero.heroPower.text, 'Открывает портал в Круговерть Пустоты! (Еще 150!)');

    const fresh = await fetch(`${patchOrigin}/api/bg/heroes/public/136099`);
    assert.equal(fresh.status, 200, 'a hero no rating has yet opens from the hero library');
    const freshBody = await fresh.json();
    assert.equal(freshBody.hero.name, 'Главарь Ванесса');
    assert.equal(freshBody.hero.image, 'https://hearthpulse.net/api/public-resource/blizzard/hearthstone/vanessa.png',
      'its portrait from the library, not the placeholder');
    assert.deepEqual(freshBody.hero.heroPower, {
      name: 'Стратегическое преимущество', text: 'Вы раскапываете существо 1-го уровня.',
      image: 'https://hearthpulse.net/api/public-resource/hsjson/v1/bgs/latest/ruRU/512x/BG37_HERO_300p.png',
    });
    assert.equal(freshBody.stats, null, 'and states no figures it does not have');

    assert.equal((await fetch(`${patchOrigin}/api/bg/heroes/public/999999`)).status, 404,
      'a dbfId the library does not know stays a 404');
  } finally {
    await new Promise<void>((resolve, reject) => patchServer.close(error => (error ? reject(error) : resolve())));
  }
}

console.log('battleground hero SEO route tests passed');
