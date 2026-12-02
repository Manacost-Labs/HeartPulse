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

const frontendAssets = [
  '<script type="module" crossorigin src="/assets/index-safe.js"></script>',
  '<link rel="stylesheet" crossorigin href="/assets/index-safe.css">',
].join('\n');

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
  frontendAssets,
}));

const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve, reject) => {
  server.once('listening', resolve);
  server.once('error', reject);
});
const address = server.address();
assert.ok(address && typeof address === 'object');
const origin = `http://127.0.0.1:${address.port}`;

function occurrences(value: string, pattern: RegExp): number {
  return [...value.matchAll(pattern)].length;
}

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
  const existing = await fetch(`${origin}/heroes/57944/`);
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
  assert.equal(existing.status, 200);
  assert.match(existing.headers.get('content-type') || '', /^text\/html; charset=utf-8/i);
  assert.equal(
    existing.headers.get('x-robots-tag'),
    'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
  );
  assert.match(existing.headers.get('cache-control') || '', /no-store/);
  const html = await existing.text();
  assert.equal(occurrences(html, /<title>/gi), 1, 'hero detail must have one title');
  assert.equal(occurrences(html, /<meta name="description"/gi), 1, 'hero detail must have one description');
  assert.equal(occurrences(html, /<link rel="canonical"/gi), 1, 'hero detail must have one canonical');
  assert.equal(occurrences(html, /<h1(?:\s[^>]*)?>/gi), 1, 'hero detail must have one H1');
  assert.match(
    html,
    /<title>А\. Ф\. Ка alert\(&quot;x&quot;\) — герой Полей сражений Hearthstone \| HearthPulse<\/title>/,
  );
  assert.match(html, /<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/hearthpulse\.net\/heroes\/57944\/">/);
  assert.match(html, /<meta property="og:type" content="website">/);
  assert.match(html, /<meta property="og:site_name" content="HearthPulse">/);
  assert.match(html, /<meta property="og:title"/);
  assert.match(html, /<meta property="og:description"/);
  assert.match(html, /<meta property="og:url" content="https:\/\/hearthpulse\.net\/heroes\/57944\/">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/hearthpulse\.net\/images\/heroes\/TB_BaconShop_HERO_16\.png">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(html, /<h1>А\. Ф\. Ка alert\(&quot;x&quot;\)<\/h1>/);
  assert.doesNotMatch(html, /<script>alert/i, 'upstream markup must not become executable HTML');
  assert.match(html, /<img[^>]+src="https:\/\/hearthpulse\.net\/images\/heroes\/TB_BaconShop_HERO_16\.png"/);
  assert.match(html, /<dt>DBF ID<\/dt><dd><code>57944<\/code><\/dd>/);
  assert.match(html, /<dt>ID карты<\/dt><dd><code>TB_BaconShop_HERO_16<\/code><\/dd>/);
  assert.match(html, /href="\/battlegrounds\/tier-list\/">Тир-лист Полей сражений<\/a>/);
  assert.match(html, /href="\/library\/">Библиотека Полей сражений<\/a>/);
  assert.match(html, /<h2>Сила героя<\/h2>/);
  assert.match(html, /Прокрастинация &amp; польза/);
  assert.match(html, /Пропустите первые два хода\. Начните с существа 3-го уровня\./,
    'hero-power text must remain useful while upstream HTML is stripped');
  assert.match(html, /src="\/assets\/index-safe\.js"/,
    'valid SSR must retain the Vite client entry');
  assert.match(html, /href="\/assets\/index-safe\.css"/);
  assert.match(html, /<div id="root" data-route-status="200">/);
  assert.match(html, /data-server-entity-jsonld data-entity-path="\/heroes\/57944"/);
  const jsonLdMatch = html.match(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(jsonLdMatch, 'existing hero must expose entity JSON-LD');
  const jsonLd = JSON.parse(jsonLdMatch[1]);
  assert.deepEqual(jsonLd['@graph'].map((node: any) => node['@type']), ['WebPage', 'CreativeWork', 'BreadcrumbList', 'Organization']);
  assert.equal(jsonLd['@graph'][0].mainEntity['@id'], 'https://hearthpulse.net/heroes/57944/#hero');
  assert.equal(jsonLd['@graph'][1].identifier, 57944);
  assert.equal(jsonLd['@graph'][1].alternateName, 'TB_BaconShop_HERO_16');
  assert.equal(jsonLd['@graph'][1].about.name, 'Прокрастинация & польза');
  assertNoPrivateData(html, 'existing hero');
  assert.equal(calls[0]?.url, 'http://127.0.0.1:3108/api/bg/heroes');
  const upstreamHeaders = new Headers(calls[0]?.init?.headers);
  assert.equal(upstreamHeaders.get('cookie'), null);
  assert.equal(upstreamHeaders.get('authorization'), null);
  assert.equal(upstreamHeaders.get('user-agent'), 'HearthPulse/BattlegroundHeroSEO');

  for (const headers of [
    { Cookie: 'session=private-user' },
    { Authorization: 'Bearer private-token' },
    { 'User-Agent': 'Googlebot/2.1' },
  ]) {
    const identityRequest = await fetch(`${origin}/heroes/57944/`, { headers });
    assert.equal(await identityRequest.text(), html,
      'SSR representation must not vary by identity or crawler headers');
    assert.doesNotMatch(identityRequest.headers.get('vary') || '', /cookie|authorization|user-agent/i);
  }

  const head = await fetch(`${origin}/heroes/57944/`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('x-robots-tag'), existing.headers.get('x-robots-tag'));

  const unsafeImage = await fetch(`${origin}/heroes/57946/`);
  assert.equal(unsafeImage.status, 200);
  const unsafeImageHtml = await unsafeImage.text();
  assert.doesNotMatch(unsafeImageHtml, /javascript:|data:image/i);
  assert.match(unsafeImageHtml, /https:\/\/hearthpulse\.net\/assets\/og\/hearthpulse-battlegrounds\.png\?v=\d{8}/,
    'unsafe hero and hero-power image schemes must use the public fallback');
  assertNoPrivateData(unsafeImageHtml, 'unsafe-image hero');

  const duoHero = await fetch(`${origin}/heroes/107183/`);
  assert.equal(duoHero.status, 200);
  const duoHeroHtml = await duoHero.text();
  assert.match(duoHeroHtml, /<h1>Мадам Гойя<\/h1>/);
  assert.match(duoHeroHtml, /Выгодный обмен/);
  assert.match(duoHeroHtml, /Передает незолотое существо\./);
  assert.doesNotMatch(duoHeroHtml, /https:\/\/cdn\.example\.test/);
  assert.match(duoHeroHtml, /https:\/\/hearthpulse\.net\/assets\/og\/hearthpulse-battlegrounds\.png\?v=\d{8}/);
  assertNoPrivateData(duoHeroHtml, 'duo hero');

  const missing = await fetch(`${origin}/heroes/999999/`);
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('x-robots-tag'), 'noindex, nofollow');
  const missingHtml = await missing.text();
  assert.match(missingHtml, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(missingHtml, /<div id="root" data-route-status="404">/);
  assert.match(missingHtml, /<h1>Герой не найден<\/h1>/);
  assert.doesNotMatch(missingHtml, /<link rel="canonical"/i);
  assert.doesNotMatch(missingHtml, /<script type="module"/i,
    'authoritative 404 must not be reclassified by client hydration');
  assertNoPrivateData(missingHtml, 'missing hero');

  const callsBeforeInvalid = calls.length;
  for (const invalidPath of [
    '/heroes/0/',
    '/heroes/01/',
    '/heroes/not-a-number/',
    '/heroes/57944-extra/',
  ]) {
    const invalid = await fetch(`${origin}${invalidPath}`);
    assert.equal(invalid.status, 404, `${invalidPath} must be a real 404`);
    assert.equal(invalid.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.match(await invalid.text(), /<meta name="robots" content="noindex, nofollow">/);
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
    frontendAssets,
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
    const unavailable = await fetch(`http://127.0.0.1:${unavailableAddress.port}/heroes/57944/`);
    assert.equal(unavailable.status, 503, `${label} must be retryable instead of a false 404`);
    assert.equal(unavailable.headers.get('retry-after'), expectedRetryAfter);
    assert.equal(unavailable.headers.get('x-robots-tag'), 'noindex, nofollow');
    const html = await unavailable.text();
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(html, /<div id="root" data-route-status="503">/);
    assert.match(html, /<h1>Каталог героев временно недоступен<\/h1>/);
    assert.doesNotMatch(html, /<script type="module"/i,
      '503 responses must stay authoritative without client hydration');
    assertNoPrivateData(html, `${label} response`);

    const head = await fetch(`http://127.0.0.1:${unavailableAddress.port}/heroes/57944/`, { method: 'HEAD' });
    assert.equal(head.status, 503);
    assert.equal(head.headers.get('retry-after'), expectedRetryAfter);
    assert.equal(await head.text(), '');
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
    frontendAssets,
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
    assert.equal((await fetch(`${patchOrigin}/heroes/136099/`)).status, 200);

    assert.equal((await fetch(`${patchOrigin}/api/bg/heroes/public/999999`)).status, 404,
      'a dbfId the library does not know stays a 404');
  } finally {
    await new Promise<void>((resolve, reject) => patchServer.close(error => (error ? reject(error) : resolve())));
  }
}

console.log('battleground hero SEO route tests passed');
