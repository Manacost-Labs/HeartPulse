import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { register } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import { type BoostyConfirmation } from '../src/modules/identity/ui/AccountAccessOptions';
import { accountPlanSummary } from '../src/modules/identity/model/accountPlan';
import AccountContests from '../src/modules/identity/ui/AccountContests';
import { accountRedirectFromHash, accountTabFromHash } from '../src/modules/identity/model/accountTabs';
import { abandonSectionScroll, scrollToSectionWhenShown, SECTION_SCROLL_WAIT_MS } from '../src/modules/identity/model/accountSectionScroll';
import { savedDecksFromPayload } from '../src/modules/identity/model/savedDeck';
import AccountLinks from '../src/modules/identity/ui/AccountLinks';
import AccountSessions from '../src/modules/identity/ui/AccountSessions';
import AccountSettings from '../src/modules/identity/ui/AccountSettings';
import { accountSessionDetail, accountSessionsFromPayload, revokedSessionsMessage } from '../src/modules/identity/model/accountSessions';
import { TelegramAccountLinkActionsView } from '../src/modules/identity/ui/TelegramAccountLinkActions';
import type { AuthUser } from '../src/modules/identity/public';
import type { SubscriptionStatus } from '../src/modules/subscriptions/public';

// The plan section and the hero bring their stylesheets, as the bundler expects;
// Node gets an empty module for each so the markup renders here.
register('data:text/javascript,export async function load(url, context, next) { return url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, context); }');
const { default: AccountHero } = await import('../src/modules/identity/ui/AccountHero');
const { default: AccountPlanSection } = await import('../src/modules/identity/ui/AccountPlanSection');
const { default: AccountTabs } = await import('../src/modules/identity/ui/AccountTabs');
const { default: AccountDecks } = await import('../src/modules/identity/ui/AccountDecks');
const { default: AccountPublicProfile } = await import('../src/modules/identity/ui/AccountPublicProfile');
const { default: AccountBillingPlanCard } = await import('../src/features/AccountBillingPlanCard');
const { AccountPlanCardSlot } = await import('../src/modules/identity/ui/accountPlanCardSlot');

const noop = () => {};
const boosty: BoostyConfirmation = {
  email: '', code: '', step: 'email', busy: false,
  onEmailChange: noop, onCodeChange: noop, onSubmit: noop,
};
const user = { id: 'user-1', email: 'maria@example.com', name: 'Мария', role: 'user' } as AuthUser;
const telegram = { userId: 'user-1', mode: 'oidc' as const, botUsername: '', onMessage: noop };

function subscription(patch: Partial<SubscriptionStatus> = {}): SubscriptionStatus {
  return {
    hasAccess: false, source: 'none', checkedAt: null, stale: false, message: '',
    boosty: {}, patreon: {}, telegram: {}, ...patch,
  };
}

const active = subscription({
  hasAccess: true, source: 'boosty',
  entitlements: { arena: true, battlegrounds: false, standard: true },
  boosty: { hasAccess: true, levelName: 'Алмаз', price: 300 },
});

const NOW = Date.parse('2026-10-21T12:00:00.000Z');

function accessCard(input: { subscription: SubscriptionStatus | null; loading?: boolean; checked?: boolean; checkedAt?: string; boosty?: BoostyConfirmation; composed?: boolean }) {
  return renderToStaticMarkup(
    <AccountPlanCardSlot.Provider value={input.composed === false ? null : AccountBillingPlanCard}>
      <AccountPlanSection
        plan={accountPlanSummary(input.subscription, input.checked ?? true, NOW)}
        subscription={input.subscription}
        loading={input.loading ?? false}
        checkedAt={input.checkedAt ?? '02.10, 21:34'}
        onRefresh={noop}
        boosty={input.boosty ?? boosty}
        patreonLinkUrl="/api/auth/patreon/start"
      />
    </AccountPlanCardSlot.Provider>,
  );
}

const sectionLinks = (markup: string) => [...markup.matchAll(/<a class="account-access__tile" href="([^"]+)"/g)].map(match => match[1]);

test('an active subscription shows the plan card and links the open sections before the closed ones', () => {
  const markup = accessCard({ subscription: active });
  assert.match(markup, /Ваш план/);
  assert.match(markup, /ui-billing-plan-card/);
  assert.match(markup, />Алмаз</);
  assert.match(markup, /300\s₽/);
  assert.match(markup, /\/ месяц/);
  assert.match(markup, /Проверено 02\.10, 21:34/);
  assert.match(markup, /Управлять на Boosty/);
  assert.deepEqual(sectionLinks(markup), ['https://hs-manacost.ru/arena/', '/standard/meta/']);
  assert.ok(markup.indexOf('/standard/meta/') < markup.indexOf('account-access__tile--locked'), 'closed sections follow the open ones');
  assert.match(markup, /<button[^>]*>Проверить снова<\/button>/);
  assert.doesNotMatch(markup, /account-boosty-email/, 'a subscriber is not asked to confirm Boosty again');
});

test('a refresh keeps the open sections on screen and only disables the button', () => {
  const markup = accessCard({ subscription: active, loading: true });
  assert.deepEqual(sectionLinks(markup), ['https://hs-manacost.ru/arena/', '/standard/meta/']);
  assert.match(markup, /<button[^>]*disabled=""[^>]*>Проверяем…<\/button>/);
});

test('the first check shows a neutral state without forms, sections or a button', () => {
  const markup = accessCard({ subscription: null, loading: true, checked: false });
  assert.match(markup, /Проверяем подписку…/);
  assert.doesNotMatch(markup, /account-access__tile|account-boosty-email|<button/);
});

test('a failed first check offers a retry and Boosty, not a subscription offer', () => {
  const markup = accessCard({ subscription: null, checked: true });
  assert.match(markup, /Не удалось проверить подписку/);
  assert.match(markup, /<button[^>]*>Проверить снова<\/button>/);
  assert.match(markup, /account-boosty-email/, 'Boosty can still be confirmed while the status check fails');
  assert.doesNotMatch(markup, /boosty\.to|Доступ закрыт|account-access__tile/);
  const retrying = accessCard({ subscription: null, checked: true, loading: true });
  assert.match(retrying, /<button[^>]*disabled=""[^>]*>Проверяем…<\/button>/, 'a retry keeps the same card');
});

test('without access the subscription can be checked again', () => {
  assert.match(accessCard({ subscription: subscription() }), /<button[^>]*>Проверить снова<\/button>/);
});

test('an administrator grant shows its note and no check date it does not have', () => {
  const markup = accessCard({
    subscription: subscription({ hasAccess: true, source: 'manual-access', message: 'Бессрочный доступ выдан администратором.' }),
    checkedAt: '',
  });
  assert.equal(markup.match(/Бессрочный доступ выдан администратором\./g)?.length, 1, 'the grant message is shown once');
  assert.doesNotMatch(markup, /Проверено|ui-billing-plan-card/, 'a grant has no price card and no check time');
});

test('without access the card offers Boosty, Patreon and a subscription, and lists what opens', () => {
  const markup = accessCard({ subscription: subscription({ patreon: { configured: true, connected: false } }) });
  assert.match(markup, /Откройте полный доступ/);
  assert.match(markup, /<label for="account-boosty-email">Почта, на которую оформлена подписка<\/label>/);
  assert.match(markup, /<button type="submit"[^>]*>Прислать код<\/button>/);
  assert.match(markup, /href="\/api\/auth\/patreon\/start"[^>]*>Подключить Patreon/);
  assert.match(markup, /href="https:\/\/boosty\.to\/kolodahearthstone" target="_blank" rel="noreferrer"/);
  assert.equal(sectionLinks(markup).length, 0, 'closed sections are not links');
  assert.equal(markup.match(/account-access__tile--locked/g)?.length, 7);
});

test('the Boosty code step asks for the one-time code', () => {
  const markup = accessCard({ subscription: subscription(), boosty: { ...boosty, email: 'maria@example.com', step: 'code' } });
  assert.match(markup, /autoComplete="one-time-code"|autocomplete="one-time-code"/);
  assert.match(markup, /<button type="submit"[^>]*>Подтвердить код<\/button>/);
});

test('sign-in methods show what is linked and how to link the rest', () => {
  const markup = renderToStaticMarkup(
    <AccountLinks user={user} subscription={subscription({ patreon: { configured: true } })} telegram={telegram} patreonLinkUrl="/api/auth/patreon/start" />,
  );
  assert.match(markup, /maria@example\.com/);
  assert.match(markup, /data-tour-id="profile-telegram-access"/);
  assert.match(markup, /<a class="[^"]*" href="#account-access">Подтвердить<\/a>/);
  assert.match(markup, /href="\/api\/auth\/patreon\/start">Подключить<\/a>/);
  const withoutPatreon = renderToStaticMarkup(
    <AccountLinks user={user} subscription={active} telegram={telegram} patreonLinkUrl="/api/auth/patreon/start" />,
  );
  assert.doesNotMatch(withoutPatreon, /Patreon|href="#account-access"/);
});

test('Telegram link actions appear only for an unlinked account that can link', () => {
  const links = (input: { user: AuthUser; mode?: 'oidc' | 'disabled' }) => renderToStaticMarkup(
    <AccountLinks user={input.user} subscription={active} telegram={{ ...telegram, mode: input.mode ?? 'oidc' }} patreonLinkUrl="" />,
  );
  assert.match(links({ user }), /account-links__telegram/);
  assert.doesNotMatch(links({ user: { ...user, telegramLinked: true } as AuthUser }), /account-links__telegram/);
  assert.doesNotMatch(links({ user, mode: 'disabled' }), /account-links__telegram/, 'no empty actions without OIDC or a bot');
  const view = renderToStaticMarkup(
    <TelegramAccountLinkActionsView mode="disabled" botUsername="" action={null} code="" expiresAt="" onOidcLink={noop} onBotCodeRequest={noop} />,
  );
  assert.equal(view, '');
});

test('before the first check the Boosty row offers no confirmation shortcut', () => {
  const markup = renderToStaticMarkup(
    <AccountLinks user={user} subscription={null} telegram={telegram} patreonLinkUrl="" />,
  );
  assert.doesNotMatch(markup, /href="#account-access"/);
  assert.match(markup, /Статус появится после проверки/);
});

test('contest history has no section until there are entries', () => {
  assert.equal(renderToStaticMarkup(<AccountContests entries={[]} loading={false} />), '');
  assert.equal(renderToStaticMarkup(<AccountContests entries={[]} loading />), '');
  const entries = renderToStaticMarkup(<AccountContests loading={false} entries={[{
    id: 'e1', contestId: 'c1', title: 'Турнир сборок', prize: 'Набор карт', imageUrl: '',
    status: 'completed', entryStatus: 'approved', joinedAt: '2026-09-12T10:00:00Z', isWinner: true,
  }]} />);
  assert.match(entries, /Турнир сборок/);
  assert.match(entries, /Завершён · участие одобрено/);
  assert.match(entries, /Приз: Набор карт/);
  assert.match(entries, /Победа/);
  assert.match(entries, /href="\/contests\/"/);
});

test('the newsletter comes first, then prize contacts, and every field has its label', () => {
  const markup = renderToStaticMarkup(
    <AccountSettings
      values={{ country: '', telegram: '', vkUrl: 'vk.com/maria', contactEmail: '', newsletter: false }}
      countries={['Россия']}
      saving={false}
      onChange={noop}
      onSubmit={noop}
    />,
  );
  assert.match(markup, /<section id="account-settings"[^>]*aria-labelledby="account-settings-title"/);
  assert.ok(markup.indexOf('account-settings__newsletter') < markup.indexOf('account-settings__contacts'), 'the newsletter switch is not hidden under the contacts');
  for (const id of ['account-country', 'account-telegram', 'account-vk', 'account-contact-email']) {
    assert.match(markup, new RegExp(`<label for="${id}">`), `${id} has a label`);
  }
  assert.doesNotMatch(markup, /type="url"/, 'a VK name without https:// must stay valid');
});

test('the account offers section navigation and help with clear contact groups', () => {
  const markup = renderToStaticMarkup(
    <AccountSettings values={{ country: '', telegram: '', vkUrl: '', contactEmail: '', newsletter: false }}
      countries={[]} saving={false} onChange={noop} onSubmit={noop} />,
  );
  assert.match(markup, /<fieldset/);
  assert.match(markup, /<legend class="account-row__label">Контакты для призов<\/legend>/);
  assert.match(markup, /<legend class="account-row__label">Рассылка<\/legend>/);
  assert.match(markup, /href="\/faq\/#faq-newsletter"/);
});

const renewing = (willRenew?: boolean) => subscription({
  hasAccess: true, source: 'boosty', entitlements: { arena: true },
  boosty: { hasAccess: true, levelName: 'Алмаз', price: 300, dates: { nextPaymentAt: '2026-11-12T09:00:00.000Z' }, ...(willRenew === undefined ? {} : { willRenew }) },
});

test('without a composed card the plain plate keeps the price, date and Boosty link', () => {
  const plate = accessCard({ subscription: renewing(false), composed: false });
  assert.doesNotMatch(plate, /ui-billing-plan-card/);
  assert.match(plate, /<strong>300 ₽<\/strong> \/ месяц/);
  assert.match(plate, /Доступ до: 12 ноября 2026/);
  assert.match(plate, /href="https:\/\/boosty\.to\/kolodahearthstone" target="_blank" rel="noreferrer">Управлять на Boosty/);
});

test('the plan card names the paid-until date and whether it renews', () => {
  const auto = accessCard({ subscription: renewing(true) });
  assert.match(auto, /Следующий платёж/);
  assert.match(auto, /12 ноября 2026/);
  assert.match(auto, /Активна/);
  const ends = accessCard({ subscription: renewing(false) });
  assert.match(ends, /Доступ до/);
  assert.match(ends, /Не продлится/);
  const unknown = accessCard({ subscription: renewing() });
  assert.match(unknown, /Оплачено до/);
});

test('the hero names the plan status once and links to the public profile', () => {
  const hero = (input: SubscriptionStatus | null, checked = true, heroUser: AuthUser = { ...user, publicProfileId: '42' }) => renderToStaticMarkup(
    <AccountHero user={heroUser} name="Мария" contact="maria@example.com" plan={accountPlanSummary(input, checked, NOW)}
      onLogout={noop} />,
  );
  const subscriber = hero(renewing(true));
  assert.match(subscriber, /<h1 id="account-title">Мария<\/h1>/);
  assert.match(subscriber, /Подписка активна/);
  assert.doesNotMatch(subscriber, /Boosty · до 12 нояб\./, 'the plan details live in the plan section only');
  assert.match(subscriber, /href="\/id\/42\/"[^>]*>.*Мой профиль/);
  assert.match(subscriber, />Поделиться</, 'the profile can be shared from the header');
  assert.equal(subscriber.match(/>Выйти</g)?.length, 1);
  const free = hero(subscription());
  assert.equal(free.match(/Без подписки/g)?.length, 1, 'no repeated status');
  assert.match(hero(null, false), /Проверяем/);
  assert.doesNotMatch(hero(renewing(true), true, { ...user, publicProfileId: 'p_legacy' }), /Поделиться/);
  assert.doesNotMatch(hero(renewing(true), true, { ...user, publicProfileId: 'p_legacy' }), /Мой профиль/,
    'only a server-issued numeric ID becomes a profile link');
});

test('social providers show their link state only once it is known', () => {
  const providers = [{ provider: 'google', authUrl: '/api/auth/google/start?returnTo=x' }, { provider: 'discord', authUrl: '/api/auth/discord/start' }, { provider: 'vk', authUrl: '/x' }];
  const links = (linked: Set<string> | null) => renderToStaticMarkup(
    <AccountLinks user={user} subscription={active} telegram={telegram} patreonLinkUrl="" social={{ providers, linked }} />,
  );
  const unknown = links(null);
  assert.doesNotMatch(unknown, /Google|Discord/, 'unknown state is not shown as unlinked');
  const known = links(new Set(['google']));
  assert.match(known, /Google[\s\S]*Привязан/);
  assert.doesNotMatch(known, /href="\/api\/auth\/google\/start/);
  assert.match(known, /href="\/api\/auth\/discord\/start">Привязать<\/a>/);
  assert.doesNotMatch(known, /href="\/x"/, 'unsupported providers are ignored');
});

test('active sessions: this browser first, others can be ended, all others only after a confirmation', () => {
  const now = Date.parse('2026-10-21T12:00:00.000Z');
  const sessions = accountSessionsFromPayload({ sessions: [
    { id: 'this-browser-session-1', current: true, device: 'Chrome · Windows', place: 'Россия', signedInAt: '2026-10-01T10:00:00.000Z', lastActiveAt: '2026-10-21T11:59:40.000Z' },
    { id: 'phone-session-id-00001', current: false, device: 'Safari · iPhone', place: 'Европа', signedInAt: '2026-10-02T10:00:00.000Z', lastActiveAt: '2026-10-21T11:48:00.000Z' },
    { id: 'old-session-id-000001', current: false, device: '', place: null, signedInAt: '2026-10-03T10:00:00.000Z', lastActiveAt: null },
    { current: true },
  ] });
  assert.ok(sessions);
  assert.equal(sessions.length, 3, 'an entry without an id is dropped');
  assert.equal(accountSessionsFromPayload({ error: 'x' }), null);
  assert.equal(accountSessionDetail(sessions[1], now), 'Европа · активен 12 мин назад');
  assert.equal(accountSessionDetail(sessions[0], now), 'Россия · активен только что');
  assert.equal(accountSessionDetail({ ...sessions[1], lastActiveAt: '2026-10-21T09:00:00.000Z' }, now), 'Европа · активен 3 ч назад');
  assert.equal(accountSessionDetail(sessions[2], now), 'вход 3 окт.');
  assert.equal(revokedSessionsMessage(2), 'Завершено 2 сеанса.');

  const control = { sessions, failed: false, busy: null, revoke: noop, revokeOthers: noop };
  const html = renderToStaticMarkup(<AccountSessions control={control} now={now} />);
  assert.match(html, /Активные сеансы/);
  assert.match(html, /Chrome · Windows[\s\S]*Этот браузер[\s\S]*Safari · iPhone[\s\S]*Завершить/);
  assert.equal(html.match(/>Завершить</g)?.length, 2, 'every other session, never this browser');
  assert.match(html, /Неизвестное устройство/);
  assert.match(html, /Выйти на всех других устройствах/);
  assert.doesNotMatch(html, /alertdialog/, 'the confirmation appears only when asked');
  assert.match(renderToStaticMarkup(<AccountSessions control={{ ...control, busy: 'others' }} now={now} />), /Завершаем…/);

  const alone = renderToStaticMarkup(<AccountSessions control={{ ...control, sessions: [sessions[0]] }} now={now} />);
  assert.doesNotMatch(alone, /Выйти на всех других устройствах/, 'nothing to end elsewhere');
  assert.equal(renderToStaticMarkup(<AccountSessions control={{ ...control, sessions: null, failed: true }} />), '', 'no empty block');
  assert.match(renderToStaticMarkup(
    <AccountLinks user={user} subscription={active} telegram={telegram} patreonLinkUrl="" sessions={control} />,
  ), /id="account-links"[\s\S]*Активные сеансы/, 'the list lives in «Вход и привязки»');
});

test('a location hash opens its tab, including the section anchors from before the tabs', () => {
  assert.equal(accountTabFromHash('#subscription'), 'subscription');
  assert.equal(accountTabFromHash('#decks'), 'decks');
  assert.equal(accountTabFromHash('#account-access'), 'subscription');
  assert.equal(accountTabFromHash('#account-tracker-data'), 'app');
  assert.equal(accountTabFromHash('#account-replays'), 'app');
  assert.equal(accountTabFromHash('#account-settings'), 'personal');
  assert.equal(accountTabFromHash(''), null);
  assert.equal(accountTabFromHash('#faq-newsletter'), null);
  assert.equal(accountTabFromHash('#constructor'), null, 'inherited keys are not sections');
  assert.equal(accountTabFromHash('#__proto__'), null);
  assert.equal(accountTabFromHash('#%E0%A4%A'), null, 'a malformed hash is ignored');
});

test('the old statistics tab and its section anchor lead to the statistics section', () => {
  assert.equal(accountRedirectFromHash('#stats'), '/me/');
  assert.equal(accountRedirectFromHash('#account-game-stats'), '/me/');
  assert.equal(accountTabFromHash('#stats'), null, 'no tab of the account holds them any more');
  assert.equal(accountRedirectFromHash('#app'), null);
  assert.equal(accountRedirectFromHash('#account-tracker-data'), null, 'the app data stay on the account page');
  assert.equal(accountRedirectFromHash('#%E0%A4%A'), null);
});

test('the account shows four tabs and every panel stays mounted, only the first visible', () => {
  const markup = renderToStaticMarkup(
    <AccountTabs panels={{ personal: <p>личное</p>, subscription: <p>план</p>, app: <p>игры</p>, decks: <p>колоды</p> }} />,
  );
  const labels = [...markup.matchAll(/role="tab"[^>]*>([^<]+)</g)].map(match => match[1]);
  assert.deepEqual(labels, ['Персональные данные', 'Подписка', 'Приложение', 'Мои колоды']);
  assert.match(markup, /id="account-tab-personal"[^>]*aria-selected="true"[^>]*tabindex="0"/);
  assert.match(markup, /id="account-tab-decks"[^>]*aria-selected="false"[^>]*tabindex="-1"/);
  assert.match(markup, /id="account-panel-personal"[^>]*aria-labelledby="account-tab-personal"><p>личное/);
  assert.match(markup, /id="account-panel-app"[^>]*hidden=""><p>игры/);
  assert.match(markup, /data-tour-id="profile-tabs"/);
});

test('the decks tab loads the saved decks before showing a form or a gallery', () => {
  const markup = renderToStaticMarkup(<AccountDecks />);
  assert.match(markup, /<h2 id="account-decks-title">Мои колоды<\/h2>/);
  assert.match(markup, /Загружаем колоды…/);
  assert.doesNotMatch(markup, /saved-decks__form|saved-decks__gallery/, 'nothing is offered before the list is known');
  assert.match(markup, /href="\/me\/standard\/"/, 'the played decks are in the statistics section');
});

test('without access the subscription tab offers the Telegram VIP channel bought through Tribute', () => {
  const offer = (telegramLinked: boolean) => renderToStaticMarkup(
    <AccountPlanSection plan={accountPlanSummary(subscription(), true, NOW)} subscription={subscription()} loading={false}
      checkedAt="" onRefresh={noop} boosty={boosty} patreonLinkUrl="" telegramLinked={telegramLinked} />,
  );
  assert.match(offer(false), /Подписаны в Telegram/);
  assert.match(offer(false), /href="#account-links"[^>]*>Привязать Telegram/);
  assert.doesNotMatch(offer(true), /Привязать Telegram/, 'a linked Telegram is checked with «Проверить снова»');
  assert.match(offer(false), /href="https:\/\/web\.tribute\.tg\/s\/xz9"/);
  assert.match(offer(false), /href="\/faq\/#faq-access-missing"/);
});

test('the public profile section switches the statistics and decks on and off, starting hidden', () => {
  const section = (statsVisible: boolean, withSwitch = true) => renderToStaticMarkup(
    <AccountPublicProfile identity={{ publicProfileId: '7', nickname: null, nicknameChangeAvailableAt: null, statsVisible }}
      failed={false} saving={false} saveNickname={noop} saveStatsVisible={withSwitch ? noop : undefined} origin="https://hearthpulse.net" />,
  );
  assert.match(section(false), /role="switch"[^>]*aria-checked="false"[^>]*>.*Показывать мою статистику и колоды/);
  assert.match(section(true), /role="switch"[^>]*aria-checked="true"[^>]*>.*Показывать мою статистику и колоды/);
  assert.match(section(false), /без времени партий/);
  assert.doesNotMatch(section(false, false), /Показывать мою статистику/);
});

test('saved decks show only images the site serves itself', () => {
  const deck = { id: 'd1', deckCode: 'AAECAZ8F', name: 'Колода', format: 'wild', comment: 'план', status: 'ready', createdAt: '' };
  const [own, foreign, broken] = savedDecksFromPayload({ decks: [
    { ...deck, imageUrl: '/api/public-resource/deckview/static/generated/a.jpg', previewImageUrl: '/api/public-resource/deckview/static/generated/a.webp' },
    { ...deck, id: 'd2', imageUrl: 'https://evil.example/a.jpg', previewImageUrl: 'javascript:alert(1)' },
    { ...deck, id: 'd3', status: 'unknown' },
  ] }) ?? [];
  assert.equal(own.previewImageUrl, '/api/public-resource/deckview/static/generated/a.webp');
  assert.equal(own.format, 'wild');
  assert.deepEqual([foreign.imageUrl, foreign.previewImageUrl], [null, null]);
  assert.equal(broken, undefined, 'an unknown status is dropped');
  assert.equal(savedDecksFromPayload({ error: 'x' }), null);
});

test('an account anchor scrolls to its section once the section is on the page', () => {
  // A page whose elements, frames and DOM changes the test drives by hand: no timers, no waiting.
  const page = () => {
    const scrolled: string[] = [];
    const present = new Set<string>();
    const frames: Array<() => void> = [];
    const observers = new Set<() => void>();
    const timers = new Map<() => void, number>();
    return {
      scrolled,
      observers,
      timers,
      // The page's clock, moved by the test: every timer that is due runs, nothing sleeps.
      elapse: (milliseconds: number) => {
        for (const [run, left] of timers) {
          if (left > milliseconds) timers.set(run, left - milliseconds);
          else { timers.delete(run); run(); }
        }
      },
      show: (id: string) => { present.add(id); for (const notify of observers) notify(); },
      change: () => { for (const notify of observers) notify(); },
      frame: () => { for (const run of frames.splice(0)) run(); },
      host: {
        find: (id: string) => (present.has(id) ? { scrollIntoView: () => { scrolled.push(id); } } : null),
        observe: (onChange: () => void) => { observers.add(onChange); return () => { observers.delete(onChange); }; },
        nextFrame: (run: () => void) => { frames.push(run); },
        after: (milliseconds: number, run: () => void) => { timers.set(run, milliseconds); return () => { timers.delete(run); }; },
      },
    };
  };

  // The Twitch block renders nothing until GET /api/account/twitch answers: the answer comes after the frame.
  const late = page();
  scrollToSectionWhenShown('account-twitch', late.host);
  assert.deepEqual(late.scrolled, [], 'nothing before the frame: the panel is still hidden');
  late.frame();
  assert.deepEqual(late.scrolled, [], 'the section is not on the page yet');
  assert.equal(late.observers.size, 1, 'the scroll waits for the page to change');
  late.show('account-links');
  assert.deepEqual(late.scrolled, [], 'another section appearing is not the one asked for');
  late.show('account-twitch');
  assert.deepEqual(late.scrolled, ['account-twitch'], 'scrolled when the section appeared');
  assert.equal(late.observers.size, 0, 'and stopped watching');
  assert.equal(late.timers.size, 0, 'with no deadline left behind');
  late.change();
  assert.deepEqual(late.scrolled, ['account-twitch'], 'once');

  // A section that is already there scrolls on the frame, without watching.
  const ready = page();
  ready.show('account-access');
  scrollToSectionWhenShown('account-access', ready.host);
  ready.frame();
  assert.deepEqual(ready.scrolled, ['account-access']);
  assert.equal(ready.observers.size, 0);

  // Another anchor or leaving the page cancels a pending scroll, before or after the frame.
  const left = page();
  const cancelEarly = scrollToSectionWhenShown('account-twitch', left.host);
  cancelEarly();
  left.show('account-twitch');
  left.frame();
  assert.deepEqual(left.scrolled, []);
  const hidden = page();
  const cancelLate = scrollToSectionWhenShown('account-twitch', hidden.host);
  hidden.frame();
  cancelLate();
  assert.equal(hidden.observers.size, 0, 'a section that never comes leaves no watcher behind');
  assert.equal(hidden.timers.size, 0);
  hidden.show('account-twitch');
  assert.deepEqual(hidden.scrolled, []);

  // A section that takes too long: after the deadline the page is the visitor's, a late section does not jump it.
  const slow = page();
  scrollToSectionWhenShown('account-twitch', slow.host);
  slow.frame();
  slow.elapse(SECTION_SCROLL_WAIT_MS - 1);
  assert.equal(slow.observers.size, 1, 'still waiting just before the deadline');
  slow.elapse(1);
  assert.equal(slow.observers.size, 0, 'the deadline ends the wait');
  assert.equal(slow.timers.size, 0);
  slow.show('account-twitch');
  assert.deepEqual(slow.scrolled, [], 'and a section that comes later is not scrolled to');

  // A section that will not come (the Twitch extension is off, or its request failed): its owner says so
  // and the wait ends at once, for that section only.
  const off = page();
  scrollToSectionWhenShown('account-twitch', off.host);
  off.frame();
  const other = page();
  scrollToSectionWhenShown('account-replays', other.host);
  other.frame();
  abandonSectionScroll('account-twitch');
  assert.equal(off.observers.size, 0, 'no watcher is left for a section that stays hidden');
  assert.equal(off.timers.size, 0);
  assert.equal(other.observers.size, 1, 'another section is still awaited');
  off.show('account-twitch');
  assert.deepEqual(off.scrolled, []);
  other.show('account-replays');
  assert.deepEqual(other.scrolled, ['account-replays']);
  abandonSectionScroll('account-twitch');
  abandonSectionScroll('no-such-section');

  // Abandoned before the first frame: the frame must not start watching.
  const early = page();
  scrollToSectionWhenShown('account-twitch', early.host);
  abandonSectionScroll('account-twitch');
  early.frame();
  assert.equal(early.observers.size + early.timers.size, 0);
});

test('the account tabs end a pending anchor scroll on every other choice', async () => {
  // The wiring, read from the component: jsdom is not part of this project's tests.
  const { readFileSync } = await import('node:fs');
  const tabs = readFileSync(new URL('../src/modules/identity/ui/AccountTabs.tsx', import.meta.url), 'utf8');
  const follow = tabs.slice(tabs.indexOf('const follow = () => {'), tabs.indexOf('follow();'));
  assert.ok(follow.indexOf('endPendingScroll();') >= 0 && follow.indexOf('endPendingScroll();') < follow.indexOf('if (!tab) return;'),
    'an address that names no account section ends the wait too');
  const select = tabs.slice(tabs.indexOf('const select = useCallback('), tabs.indexOf('const onKeyDown'));
  assert.ok(select.indexOf('endPendingScroll();') >= 0 && select.indexOf('endPendingScroll();') < select.indexOf('replaceState'),
    'a tab picked by hand ends the wait: replaceState fires no hashchange');
  const cleanup = tabs.slice(tabs.indexOf('return () => {'), tabs.indexOf('}, [endPendingScroll]);'));
  assert.match(cleanup, /endPendingScroll\(\);/, 'leaving the page ends the wait');
});

test('the Twitch block says when it stays hidden', async () => {
  const { twitchBlockHidden } = await import('../src/modules/identity/ui/AccountTwitch');
  const state = (configured: boolean, linked: boolean) => ({ configured, linked, login: null, displayName: null });
  assert.equal(twitchBlockHidden(null, false), true, 'the request failed');
  assert.equal(twitchBlockHidden(null, true), true);
  assert.equal(twitchBlockHidden(state(false, false), false), true, 'the extension is not configured on the site');
  assert.equal(twitchBlockHidden(state(false, false), true), false, 'an OAuth result is still shown');
  assert.equal(twitchBlockHidden(state(true, false), false), false);
  assert.equal(twitchBlockHidden(state(false, true), false), false, 'a link made earlier can still be removed');
});

test('the Twitch block links, shows the linked channel and stays hidden without the extension', async () => {
  const { default: AccountTwitch } = await import('../src/modules/identity/ui/AccountTwitch');
  assert.equal(accountTabFromHash('#account-twitch'), 'personal');
  const unlinked = renderToStaticMarkup(<AccountTwitch initial={{ configured: true, linked: false, login: null, displayName: null }} />);
  assert.match(unlinked, /id="account-twitch"/);
  assert.match(unlinked, /href="\/api\/account\/twitch\/connect"/);
  assert.match(unlinked, /Привязать Twitch/);
  const linked = renderToStaticMarkup(<AccountTwitch initial={{ configured: true, linked: true, login: 'streamer', displayName: 'Streamer' }} />);
  assert.match(linked, /<strong>Streamer<\/strong>/);
  assert.match(linked, /Отвязать/);
  assert.doesNotMatch(linked, /twitch\/connect/);
  assert.equal(renderToStaticMarkup(<AccountTwitch initial={{ configured: false, linked: false, login: null, displayName: null }} />), '');
});
