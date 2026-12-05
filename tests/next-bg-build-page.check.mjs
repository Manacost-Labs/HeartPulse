import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import express from 'express';
import { startNextServer } from '../scripts/lib/next-server.mjs';
import { createBattlegroundBuildsRouter } from '../server/battlegroundBuildsPublicRoutes.ts';

// The built /battlegrounds/builds/<name>/ against an Express that serves the open Firestone builds with their cards'
// tavern tiers and a community tip: the page prints the build's figures and types, its key minions large, its cards by
// tavern tier with the key ones marked, the tip with its author, the related builds, its JSON-LD; a name no build has is a 404.

const card = (id, name, tavernTier, races) => ({ id: `BG_${id}`, dbfId: id, ruName: name, tavernTier, races,
  card: `https://api.kolodahearthstone.com/uploads/cards/BG_${id}.png` });
const SOURCE = { list: 'strategies', source: 'firestone', fetchedAt: '2026-12-04T06:00:00Z', tiers: {
  S: [{ key: 'firestone-demon-self-damage', title: 'Demon Self Damage', difficulty: 'Средняя', avgPlacement: 2.95, popularity: 9.4,
    coreCards: [card(1, 'Заклинатель гнева', 1, ['DEMON']), card(2, 'Пепельный осквернитель', 4, ['DEMON'])],
    additionalCards: [card(3, 'Бранн Бронзобород', 5, ['NONE'])] }],
  A: [{ key: 'firestone-beast-goldrinn', title: 'Beast Goldrinn', difficulty: 'Легкая', avgPlacement: 3.6,
    coreCards: [card(4, 'Голдринн', 6, ['BEAST'])] }],
} };
const TIP = { author: 'slyders', text: 'Cycle Demons with Eredar Escapist.', whenToCommit: 'Wrath Weaver + Eredar Escapist', date: '2026-10-17' };

test('a Firestone build has a page of its own: figures, cards by tavern tier, the players\' tip', async () => {
  assert.equal(existsSync('apps/public-web/.next/BUILD_ID'), true, 'run build:next before this test');
  const app = express();
  app.get('/api/auth/me', (_request, response) => response.json({ user: null }));
  app.use('/api', createBattlegroundBuildsRouter({
    loadSource: async list => (list === 'strategies' ? SOURCE : { error: 'none' }), fallbackDir: null,
    tipsFor: title => (title === 'Demon Self Damage' ? [TIP] : []), onError: () => undefined,
  }));
  const legacy = app.listen(0, '127.0.0.1');
  await once(legacy, 'listening');
  const next = await startNextServer({ legacyOrigin: `http://127.0.0.1:${legacy.address().port}` });
  try {
    let response;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      response = await fetch(`${next.origin}/battlegrounds/builds/demon-self-damage/`);
      if (response.status === 200) break;
      await delay(250);
    }
    assert.equal(response.status, 200);
    const html = (await response.text()).replace(/<!-- -->/g, '');
    assert.match(html, /<h1>Демоны: Урон себе<\/h1>/, 'the Russian name');
    assert.match(html, /<link rel="canonical" href="https:\/\/hearthpulse\.net\/battlegrounds\/builds\/demon-self-damage\/"/);
    // The average place large (coloured by its quarter of the list once the list has four builds or more).
    assert.match(html, /<span class="bg-hero-row__place"(?: data-band="[a-z]+")?>2,95<\/span>/, 'the average place');
    // The cards by the tavern tier they are bought at, the key ones marked.
    const tiers = [...html.matchAll(/<h3>(?:<img[^>]*>)?Таверна (\d)<\/h3>/g)].map(match => Number(match[1]));
    assert.deepEqual(tiers, [1, 4, 5]);
    assert.match(html, /<li class="bg-build-page__card bg-build-page__card--core"><img [^>]*alt="Заклинатель гнева"[^>]*><small>ключевое<\/small><\/li>/);
    assert.match(html, /<li class="bg-build-page__card"><img [^>]*alt="Бранн Бронзобород"[^>]*><\/li>/, 'an additional card is not marked');
    // The key minions large, as the game draws them, each with the tier it is bought at.
    const core = html.match(/<ul class="bg-build-page__core">([\s\S]*?)<\/ul>/)?.[1] ?? '';
    assert.deepEqual([...core.matchAll(/alt="([^"]+)"[^>]*><span>Таверна (\d)<\/span>/g)].map(match => `${match[1]} ${match[2]}`),
      ['Заклинатель гнева 1', 'Пепельный осквернитель 4']);
    // The types the build needs, on the banner; the other build among the related ones.
    assert.match(html, /<li class="bg-build-page__chip"><img src="\/bg-legacy\/assset\/[^"]+" alt=""[^>]*>Демоны<\/li>/);
    assert.match(html, /<section class="bg-build-page__section" aria-labelledby="bg-build-related">[\s\S]*?href="\/battlegrounds\/builds\/beast-goldrinn\/"/);
    // The tip: when to commit, the text in English, the author and the date.
    assert.match(html, /<b>Когда переходить:<\/b> <span lang="en">Wrath Weaver \+ Eredar Escapist<\/span>/);
    assert.match(html, /<blockquote lang="en">Cycle Demons with Eredar Escapist\.<\/blockquote><figcaption>— slyders, 2026-10-17<\/figcaption>/);
    const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json" data-server-entity-jsonld[^>]*>([\s\S]*?)<\/script>/)[1]);
    const work = jsonLd['@graph'].find(node => node['@id']?.endsWith('#build'));
    assert.equal(work.name, 'Демоны: Урон себе');
    assert.equal(work.alternateName, 'Demon Self Damage');
    // A build without tips has no «Как играть»; a name no build has is a 404.
    const other = await (await fetch(`${next.origin}/battlegrounds/builds/beast-goldrinn/`)).text();
    assert.doesNotMatch(other, /Как играть/);
    assert.equal((await fetch(`${next.origin}/battlegrounds/builds/no-such-build/`)).status, 404);
    assert.equal((await fetch(`${next.origin}/battlegrounds/builds/Bad_Name/`)).status, 404);
  } finally {
    await next.close();
    legacy.closeAllConnections();
    await new Promise(resolve => legacy.close(resolve));
  }
});
