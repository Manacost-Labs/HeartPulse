import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { registerHooks } from 'node:module';
import type { AuthUser } from '../src/modules/identity/public';

const styles = registerHooks({ resolve(specifier, context, nextResolve) {
  return specifier.endsWith('.css')
    ? { url: 'data:text/javascript,export{}', shortCircuit: true }
    : nextResolve(specifier, context);
} });
const { ContestsPage } = await import('../src/modules/contests/public');
styles.deregister();

const card = (html: string) => html.match(/<div class="contest-access-card">([\s\S]*?)<\/div>/)?.[1] ?? '';
const render = (authUser: AuthUser | null, subscriptionLoading: boolean) => renderToStaticMarkup(
  <ContestsPage authUser={authUser} subscriptionStatus={null} subscriptionLoading={subscriptionLoading}
    onRefreshSubscription={async () => null} initialContests={[]} />,
);

// A confirmed guest has nothing to refresh: the card offers the sign-in, which
// returns to the contests, instead of a disabled «Обновить».
const guest = render(null, false);
assert.match(card(guest), /Нужен вход/);
assert.match(card(guest), /<a class="contest-access-login" href="\/\?login&amp;returnTo=%2Fcontests%2F">Войти<\/a>/);
assert.doesNotMatch(card(guest), /<button/);
assert.match(guest, /Нажмите «Участвовать»/, 'Russian quotes, not “…”');

// While access is checked nobody is known yet; a signed-in viewer refreshes.
assert.match(card(render(null, true)), /<button type="button" disabled="">Обновить<\/button>/);
const viewer = { id: 'u1', email: 'viewer@example.test' } as unknown as AuthUser;
assert.match(card(render(viewer, false)), /<button type="button">Обновить<\/button>/);
assert.doesNotMatch(card(render(viewer, false)), /Войти/);

console.log('contests access card tests passed');
