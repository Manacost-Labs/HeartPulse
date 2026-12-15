import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { INDEXABLE_ROBOTS } from '../src/shared/seo/robots.ts';
import { PAID_SENTINELS } from './helpers/metaReportFixture.ts';
import { LEAKED, startMetaReportStand } from './helpers/metaReportStand.mjs';

// The weekly meta report pages as a guest and a crawler get them, server-rendered from the
// snapshots (docs/specs/meta-report-snapshots.md, «Report pages»): 30 November is compared with
// 23 November (one HSGuru period), 7 December is not (the period changed), 23 November is the first.

const decoded = text => text.replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&lt;', '<')
  .replaceAll('&gt;', '>').replaceAll('&nbsp;', ' ').replaceAll('&amp;', '&').replaceAll(' ', ' ');
const plain = html => decoded(html.replaceAll('<!-- -->', '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const main = html => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
/** The rows of the table under the heading with this id, cell texts joined with « | ». */
function tableRows(html, headingId) {
  const start = html.indexOf(`id="${headingId}"`);
  const table = html.slice(start, html.indexOf('</table>', start));
  return [...table.matchAll(/<tbody>([\s\S]*)<\/tbody>/g)].flatMap(body => [...body[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)])
    .map(row => [...row[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(cell => plain(cell[1])).join(' | '));
}
/** The line under the H1. */
const lead = html => {
  const start = html.indexOf('class="meta-report__lead"');
  return plain(html.slice(html.indexOf('>', start) + 1, html.indexOf('</p>', start)));
};
const links = html => [...main(html).matchAll(/<a\b[^>]*href="([^"]*)"/g)].map(match => match[1]);
// The pages a link opens on hs-manacost.ru, read from the parsed address (origin and path), never from a substring.
const manacostPaths = hrefs => hrefs.filter(href => /^https?:\/\//.test(href)).map(href => new URL(href))
  .filter(url => url.origin === 'https://hs-manacost.ru').map(url => url.pathname);
// Next adds its own noindex to a 404 next to the one of the not-found page: every robots tag must say noindex.
const noindexed = html => {
  const robots = meta(html, 'robots');
  return robots.length > 0 && robots.every(value => value.startsWith('noindex'));
};
const meta = (html, name) => [...html.matchAll(new RegExp(`<meta name="${name}" content="([^"]*)"`, 'g'))].map(match => decoded(match[1]));

test('a report prints the snapshot with the change to the previous week of the same HSGuru period', async () => {
  assert.equal(existsSync('apps/public-web/.next/BUILD_ID'), true, 'run build:next before this test');
  const stand = await startMetaReportStand();
  try {
    const response = await fetch(`${stand.origin}/reports/meta/2026-11-30/`);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.deepEqual([...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map(match => plain(match[1])),
      ['Мета Hearthstone на 30 ноября 2026: еженедельный отчёт']);
    assert.match(html, /<title>Мета Hearthstone на 30 ноября 2026: еженедельный отчёт \| HearthPulse<\/title>/);
    assert.deepEqual(meta(html, 'description'), ['Мета Hearthstone на 30 ноября 2026: лидер по винрейту — Йогг Воин (60,2%), '
      + 'самый популярный — Зоо Чернокнижник (10,4%). Стандарт, матчапы, классы Арены и герои Полей сражений.']);
    assert.deepEqual(meta(html, 'robots'), [INDEXABLE_ROBOTS], 'a report on settled data is indexed (#612)');
    assert.deepEqual([...html.matchAll(/<link rel="canonical" href="([^"]*)"/g)].map(match => match[1]),
      ['https://hearthpulse.net/reports/meta/2026-11-30/'], 'and canonical to itself');
    assert.match(html, /"@type":"Dataset"[^<]*"temporalCoverage":"2026-11-30"/, 'its Dataset is dated by the snapshot, not by the request');

    // Under the H1 one line of data: the date of the snapshot and the sources; methodology only in «Об отчёте».
    assert.equal(lead(html), 'Срез 30 ноября 2026 · HSGuru, HSReplay');
    assert.equal(plain(html.slice(html.indexOf('</h1>'), html.indexOf('<section'))),
      'Срез 30 ноября 2026 · HSGuru, HSReplay Об отчёте Изменения к прошлому отчёту считаются только внутри одного периода HSGuru: '
      + 'в новом периоде игры копятся заново.', 'nothing else stands between the H1 and the data');
    assert.deepEqual(tableRows(html, 'meta-report-standard-winrate'), [
      '1 | Йогг Воин | 60,2% +1,1 п.п. | 3,0% +0,1 п.п. | 8 100 +2 100 за неделю',
      '2 | Зоо Чернокнижник | 56,9% −0,6 п.п. | 10,4% +0,6 п.п. | 26 000 +6 000 за неделю',
      '3 | Большой Шаман новый в топе | 55,5% | 1,2% | 3 000',
      '4 | Вор Жрец | 54,0% −0,1 п.п. | 4,2% +0,2 п.п. | 10 500 +2 500 за неделю',
      '5 | ДК Крови | 53,1% +1,1 п.п. | 8,1% −0,7 п.п. | 22 000 +4 000 за неделю',
    ], 'a rare archetype (0.4 %) is not ranked by winrate');
    const text = plain(main(html));
    for (const line of [
      'Изменения к отчёту на 23 ноября 2026',
      'Выбыли из топа: Редкость 5.',
      'Данные на 30 ноября 2026, 03:00 МСК · источник HSGuru.',
      'Зоо Чернокнижник Лучший матчап: ДК Крови — 52,9% (32 997 игр). Худший матчап: Вор Жрец — 44,8% (197 688 игр).',
      'Вор Жрец Лучший матчап: Зоо Чернокнижник — 55,2% (197 688 игр). Худший матчап: нет пары с достаточной выборкой.',
      'Рыцарь смерти — 52,3%, 1 308 забегов',
      'Охотник — 51,7%, 682 забега',
      'Мало данных (меньше 100 забегов), без места в рейтинге: Друид (89), Охотник на демонов (35).',
      'Лорд Джараксус — тир A, среднее место 3,98, топ-4 59,6%',
      'Последний патч на день среза — патч 37.0.2 (3 ноября 2026).',
    ]) assert.ok(text.includes(line), `the report says «${line}»`);
    assert.ok(!text.includes('Безымянный'), 'a hero without an average place is not ranked');

    const hrefs = links(html);
    for (const href of ['/standard/archetypes/standard/zoo-warlock/', '/standard/archetypes/standard/yogg-warrior/',
      '/reports/meta/2026-11-23/', '/reports/meta/2026-12-07/', '/reports/meta/', '/standard/meta/', '/standard/matchups/',
    ]) assert.ok(hrefs.includes(href), `links ${href}`);
    for (const path of ['/arena/class-tier-list/', '/battleground/heroes/']) {
      assert.ok(manacostPaths(hrefs).includes(path), `links https://hs-manacost.ru${path}`);
    }
    // Arena and Battlegrounds moved to hs-manacost.ru: no link leads to a HearthPulse page that only redirects.
    assert.deepEqual(hrefs.filter(href => /^\/(classes|heroes|tierlist|legendaries|library|battlegrounds|arena)\//.test(href)), []);
    for (const href of ['/standard/archetypes/standard/thief-priest/', '/standard/archetypes/standard/big-shaman/']) {
      assert.ok(!hrefs.includes(href), `${href} is not an indexable archetype page, so it is not linked`);
    }
  } finally {
    await stand.close();
  }
});

test('no change across a new HSGuru period, none for the first report; nothing paid in HTML, RSC or JSON-LD', async () => {
  const stand = await startMetaReportStand();
  try {
    const changed = await (await fetch(`${stand.origin}/reports/meta/2026-12-07/`)).text();
    assert.deepEqual(tableRows(changed, 'meta-report-standard-winrate'), [
      '1 | Йогг Воин | 58,0% | 2,5% | 1 500',
      '2 | ДК Крови | 55,4% | 9,1% | 5 200',
      '3 | Зоо Чернокнижник | 51,0% | 7,0% | 4 000',
    ]);
    const changedText = plain(main(changed));
    assert.ok(changedText.includes('Сменился период HSGuru: Патч 37.0.2 → Патч 37.2.0, изменений к прошлому отчёту нет.'));
    assert.ok(changedText.includes('На этой неделе вышел патч 37.2.0 (5 декабря 2026).'));
    assert.equal(lead(changed), 'Срез 7 декабря 2026 · HSGuru, HSReplay · ранние данные: патч вышел меньше чем за 72 часа до среза');
    assert.ok(!changedText.includes('п.п.') && !changedText.includes('Выбыли'), 'no difference between periods');
    assert.ok(!links(changed).some(href => href === '/reports/meta/2026-12-14/'), 'the newest report has no next one');

    const first = await (await fetch(`${stand.origin}/reports/meta/2026-11-23/`)).text();
    const firstText = plain(main(first));
    assert.ok(firstText.includes('Первый отчёт: изменений нет.'));
    assert.equal(lead(first), 'Срез 23 ноября 2026 · HSGuru, HSReplay');
    assert.ok(!firstText.includes('п.п.') && !firstText.includes('новый в топе'));

    const archive = await (await fetch(`${stand.origin}/reports/meta/`)).text();
    assert.deepEqual(meta(archive, 'robots'), [INDEXABLE_ROBOTS], 'three reports: the archive is indexed');
    assert.ok(archive.includes('"@type":"CollectionPage"'));
    assert.deepEqual(meta(changed, 'robots'), ['noindex, follow'], 'a report after a patch younger than 72 hours stays out of the index');
    assert.ok(!changed.includes('"@type":"Dataset"'), 'and has no Dataset JSON-LD');
    assert.deepEqual(meta(first, 'robots'), [INDEXABLE_ROBOTS]);
    assert.match(archive, /<title>Мета-отчёты Hearthstone по неделям \| HearthPulse<\/title>/);
    assert.equal(lead(archive), '3 отчёта, последний — 7 декабря 2026', 'the archive has one line under its H1, then the list');
    assert.deepEqual(links(archive).filter(href => href.startsWith('/reports/meta/2')),
      ['/reports/meta/2026-12-07/', '/reports/meta/2026-11-30/', '/reports/meta/2026-11-23/']);

    for (const [path, html] of [['/reports/meta/2026-12-07/', changed], ['/reports/meta/2026-11-23/', first], ['/reports/meta/', archive]]) {
      assert.ok(html.includes('self.__next_f.push'), `${path} carries an RSC payload, so the check is not vacuous`);
      assert.deepEqual([...LEAKED, ...PAID_SENTINELS].filter(value => html.includes(value)), [], `${path} holds no paid value`);
    }
  } finally {
    await stand.close();
  }
});

test('with one report the archive stays noindex without JSON-LD, the report is indexed', async () => {
  const stand = await startMetaReportStand({ scenario: 'first' });
  try {
    const archive = await (await fetch(`${stand.origin}/reports/meta/`)).text();
    assert.deepEqual(meta(archive, 'robots'), ['noindex, follow']);
    assert.ok(!archive.includes('"@type":"CollectionPage"'));
    assert.equal(lead(archive), '1 отчёт, последний — 23 ноября 2026');
    const report = await (await fetch(`${stand.origin}/reports/meta/2026-11-23/`)).text();
    assert.deepEqual(meta(report, 'robots'), [INDEXABLE_ROBOTS]);
    assert.ok(report.includes('"@type":"Dataset"'));
  } finally {
    await stand.close();
  }
});

test('after a missed Monday the change is to the older report, not «за неделю»; stale Arena and Battlegrounds are skipped', async () => {
  const stand = await startMetaReportStand({ scenario: 'gap' });
  try {
    const html = await (await fetch(`${stand.origin}/reports/meta/2026-12-07/`)).text();
    assert.deepEqual(tableRows(html, 'meta-report-standard-winrate'), [
      '1 | Йогг Воин | 60,2% +1,1 п.п. | 3,0% +0,1 п.п. | 8 100 +2 100 с 23 ноября',
      '2 | Зоо Чернокнижник | 56,9% −0,6 п.п. | 10,4% +0,6 п.п. | 26 000 +6 000 с 23 ноября',
      '3 | Большой Шаман новый в топе | 55,5% | 1,2% | 3 000',
      '4 | Вор Жрец | 54,0% −0,1 п.п. | 4,2% +0,2 п.п. | 10 500 +2 500 с 23 ноября',
      '5 | ДК Крови | 53,1% +1,1 п.п. | 8,1% −0,7 п.п. | 22 000 +4 000 с 23 ноября',
    ]);
    const text = plain(main(html));
    assert.ok(text.includes('Изменения к отчёту на 23 ноября 2026'));
    assert.ok(!text.includes('за неделю'), 'two weeks of games are not called a week');
    assert.ok(text.includes('Арена Источник не обновлялся с 1 декабря 2026, раздел в этом отчёте пропущен.'));
    assert.ok(text.includes('Поля сражений Источник не обновлялся с 1 декабря 2026, раздел в этом отчёте пропущен.'));
    for (const stale of ['Рыцарь смерти', 'Мало данных', 'Лорд Джараксус', 'Изера']) {
      assert.ok(!text.includes(stale), `a stale section shows no ranking (${stale})`);
    }
    assert.ok(!manacostPaths(links(html)).includes('/battleground/heroes/'), 'a stale section has no live link');
  } finally {
    await stand.close();
  }
});

test('an unknown or impossible date and an empty archive are noindex 404s', async () => {
  const stand = await startMetaReportStand();
  try {
    for (const path of ['/reports/meta/2026-11-24/', '/reports/meta/2026-02-30/', '/reports/meta/latest/']) {
      const response = await fetch(`${stand.origin}${path}`);
      assert.equal(response.status, 404, path);
      assert.deepEqual(noindexed(await response.text()), true, path);
    }
  } finally {
    await stand.close();
  }
  const empty = await startMetaReportStand({ empty: true });
  try {
    for (const path of ['/reports/meta/', '/reports/meta/2026-11-23/']) {
      const response = await fetch(`${empty.origin}${path}`);
      assert.equal(response.status, 404, path);
      assert.deepEqual(noindexed(await response.text()), true, path);
    }
  } finally {
    await empty.close();
  }
});
