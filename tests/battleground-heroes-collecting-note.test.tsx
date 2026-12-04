import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PublicBattlegroundHeroesRanking } from '../apps/public-web/lib/publicBattlegroundHeroesData';

// The line under the legend of /heroes/: right after a patch HSReplay serves its last full ranking (`collecting`),
// and the line says so next to the date instead of passing old figures off as the current patch's.
// The Next app compiles its JSX itself (`jsx: preserve`); here it is the classic transform.
Object.assign(globalThis, { React });
const styles = registerHooks({ resolve(specifier, context, nextResolve) {
  return specifier.endsWith('.css')
    ? { url: 'data:text/javascript,export{}', shortCircuit: true }
    : nextResolve(specifier, context);
} });
const { BattlegroundHeroesOpenList } = await import('../apps/public-web/ui/BattlegroundHeroesOpenList');
const { BattlegroundsHubHeroes } = await import('../apps/public-web/ui/BattlegroundsHubSummary');
styles.deregister();

const ranking = (collecting: boolean): PublicBattlegroundHeroesRanking => ({
  mode: 'solo', updatedAt: '2026-12-01T17:00:54.303Z', source: 'HSReplay', ...(collecting ? { collecting: true as const } : {}),
  heroes: [{ dbfId: 59807, name: 'Лорд Джараксус', image: null, tier: 'A', avgPlacement: 3.96, top4Rate: 60.5, pickRate: 53.46,
    games: null, heroPowerName: 'Кровавая ярость', heroPowerText: null, heroPowerImage: null, bestComposition: null, keyMinions: [] }],
});
const paywall = { status: 'guest' } as never;
/** The visible text of the markup: tags removed until none is left. */
function withoutTags(value: string): string {
  let current = value;
  let previous;
  do {
    previous = current;
    current = current.replace(/<[^>]*>/g, '');
  } while (current !== previous);
  return current;
}
const text = (collecting: boolean) => withoutTags(renderToStaticMarkup(
  <BattlegroundHeroesOpenList solo={ranking(collecting)} duos={null} paywall={paywall} onNavigate={() => undefined} />,
));

assert.match(text(true),
  /HSReplay · Соло · Топ 50% · обновлено 1 декабря 2026, 20:00 МСК\. HSReplay ещё набирает игры нового патча, поэтому здесь его последний полный рейтинг/);
assert.match(text(false), /обновлено 1 декабря 2026, 20:00 МСК/);
assert.doesNotMatch(text(false), /набирает игры/, 'a current ranking has no note');

// The «Сейчас на Полях сражений» block of /battlegrounds/ reads the same ranking and says the same.
const hub = (collecting: boolean) => withoutTags(renderToStaticMarkup(<BattlegroundsHubHeroes ranking={ranking(collecting)} />));
assert.match(hub(true), /Соло, «Топ 50%» · обновлено 1 декабря 2026, 20:00 МСК · HSReplay\. HSReplay ещё набирает игры нового патча/);
assert.doesNotMatch(hub(false), /набирает игры/);

console.log('battleground heroes collecting note: ok');
