# Вход через HearthPulse: гайд интегратора

Документ для разработчика сайта или приложения, которое хочет войти
пользователя через **hearthpulse.net**. Эпик E20, срез S4. Все факты сверены с
кодом `origin/main` (`f2c7ad6d`), с живым discovery и с живыми ответами
`GET /identity/auth` на 2026-11-01; как именно — в разделе
«Как сверено».

Сначала то, что нужно знать до начала работы:

- Провайдер — OpenID Connect на `https://hearthpulse.net/identity`.
  Поддержан только authorization code с обязательным PKCE `S256`.
- В обычном OIDC-сценарии пользователь вводит пароль на hearthpulse.net.
  Сайт или приложение интегратора не должно запрашивать его. Единственное
  исключение — [почтовая форма кабинета Манакоста](reader-email.md) для
  явно разрешённых клиентов Reader. В этой форме читатель может подтвердить
  вход и согласие одной кнопкой. После проверки кода сервер сверяет
  одноразовое подтверждение с новой сессией и параметрами входа.
- Для [входа через Telegram, Google, Discord и Яндекс](manacost-reader-v1.md#native-social-entry-on-manacost)
  Манакост показывает условия рядом с кнопками. После выбора сервиса читатель
  подтверждает вход у него и возвращается на исходную страницу Манакоста.
  Одного параметра `login_hint` для выдачи доступа недостаточно.
- Клиенты только confidential: у вас должен быть сервер (BFF), который хранит
  секрет и `code_verifier`. Чистый браузерный клиент (SPA без сервера) не
  поддерживается.
- Клиент выдаёт владелец HearthPulse по **точному списку в коде**.
  Самостоятельной регистрации нет (решение владельца ждёт задача
  [#333](https://github.com/Manacost-Labs/HeartPulse/issues/333)). Сегодня в
  production допустимы только клиенты Манакоста (кабинет читателя и
  Манакост Студия), подробности в разделе «Как получить клиента».
- Scope v1: только `openid profile`.
- Только переход в том же окне. Popup, iframe и SRI в v1 нет.
- Для нативных и десктопных приложений есть отдельный device flow `/connect`,
  но он не заменяет OIDC; см. «Приложения и десктоп».

## Схема входа

```text
кнопка на странице потребителя
  -> BFF потребителя: GET /hearthpulse/start
       (сервер создаёт code_verifier, state, nonce и хранит их у себя)
  -> 303 https://hearthpulse.net/identity/auth?...
  -> hearthpulse.net: вход в HearthPulse, если пользователь не вошёл
  -> hearthpulse.net: страница согласия «Вход через hearthpulse.net в <сайт>»
  -> 303 на redirect URI потребителя: ?code=...&state=...&iss=...
  -> BFF потребителя: обмен кода на токены по HTTPS, проверка id_token
  -> BFF потребителя создаёт СВОЮ сессию (HttpOnly cookie)
```

Кнопка (см. [спецификацию кнопки](hearthpulse-login-button.md)) — обычная
ссылка на старт входа вашего сервера. Authorize-URL с PKCE строит сервер, а не
браузер: `code_verifier` обязан оставаться на сервере, а токены не должны
попадать в JavaScript страницы.

### Почему нет iframe и popup

- Ответы провайдера `/identity/*` отдаются с
  `Content-Security-Policy: … frame-ancestors 'none'`, поэтому форму входа и
  согласия нельзя встроить во фрейм; главная страница hearthpulse.net отдаётся
  с `X-Frame-Options: SAMEORIGIN`.
- Cookie провайдера (`__Host-hp_identity`, `__Secure-hp_interaction`,
  `__Secure-hp_resume`) выставлены с `SameSite=Lax`, так что в стороннем
  контексте они не передаются.
- В обычном сценарии пароль вводят на hearthpulse.net. Почтовая форма
  Reader работает на hs-manacost.ru и на отдельно разрешённом тестовом
  домене. Скрипты этой страницы имеют доступ к введённому паролю и коду.
  Браузер отправляет их напрямую в HearthPulse. Серверы WordPress и Reader
  их не получают. После проверки кода действуют те же правила согласия OIDC.
- Кнопка тоже ничего не открывает через `window.open`: только обычный переход
  в том же окне.

## Параметры провайдера

Discovery:
`https://hearthpulse.net/identity/.well-known/openid-configuration`.

<!-- markdownlint-disable MD013 -->

| Что | Значение |
| --- | --- |
| `issuer` | `https://hearthpulse.net/identity` (без `/` на конце) |
| Authorization endpoint | `https://hearthpulse.net/identity/auth` |
| Token endpoint | `https://hearthpulse.net/identity/token` |
| Userinfo | `https://hearthpulse.net/identity/me` |
| JWKS | `https://hearthpulse.net/identity/jwks` |
| Revocation | `https://hearthpulse.net/identity/token/revocation` |
| Introspection | `https://hearthpulse.net/identity/token/introspection` |
| End session | `https://hearthpulse.net/identity/session/end` |
| `response_type` | только `code` |
| PKCE | обязателен, только `code_challenge_method=S256`; без PKCE провайдер возвращает на redirect URI `error=invalid_request` |
| Аутентификация клиента | `client_secret_basic` (секрет в заголовке `Authorization: Basic`) |
| Подпись `id_token` | `RS256` |
| Scope | `openid profile`; `offline_access` разрешён только зарезервированному клиенту Манакоста, остальные получают `error=invalid_scope` после согласия |
| Claims | `sub` (идентификатор пользователя HearthPulse, строка); `name` (имя профиля) приходит из userinfo, не из `id_token` |
| `state`, `nonce` | провайдер их не требует, но обязательно используйте оба: библиотека проверит их при обмене |
| `prompt` | передавайте `login consent`, как клиент Манакоста: без `prompt=consent` согласие показывается только первый раз, пока жив grant, а повторный `/auth` в живой сессии провайдера сразу отдаёт `code` без страницы согласия. Тесты провайдера покрывают именно вариант `login consent` |
| Ответ провайдера | используйте `response_mode=query` (по умолчанию); в ответе есть `iss`, его проверяет OIDC-библиотека |
| Время жизни | код авторизации 60 с; access token 300 с; `id_token` 300 с; интеракция (вход и согласие) 600 с; сессия провайдера 24 ч; grant 7 суток по умолчанию. Исключение: точный клиент Манакоста с `offline_access` получает 30 суток, дедлайн не продлевается при ротации refresh. Сторонним клиентам `offline_access` недоступен (`invalid_scope`) |
| Refresh token | не выдаётся без `offline_access`, поэтому у обычного клиента его нет: после обмена кода создавайте свою сессию |
| Revocation и introspection | только токены того же клиента; introspection отвечает `active: true` лишь пока жива исходная сессия HearthPulse |
| Redirect URI | ровно один на клиента, совпадение строгое (см. ниже) |
| CORS | нет: `clientBasedCORS` выключен, заголовка `Access-Control-Allow-Origin` у `/identity/*` нет (`Access-Control-Allow-Methods/Headers` в ответах есть, но без Allow-Origin браузер запрос не разрешит). Token endpoint вызывается только с сервера |
| Лимит | около 120 запросов в минуту с одного адреса на роутер провайдера (`/identity/auth`, `/token`, `/me` и др.); смонтированные раньше `/identity/reader-entitlements` и `/identity/reader-permissions` имеют свои лимиты |

<!-- markdownlint-enable MD013 -->

Discovery показывает и общие возможности библиотеки провайдера
(`client_secret_post`, `client_secret_jwt`, `private_key_jwt`, `none`, DPoP,
pushed authorization requests, `form_post`, `fragment`). Для клиентов
HearthPulse они не настроены и контрактом не являются: поддерживается только
`client_secret_basic`. Клиент регистрируется с
`response_types: ['code']`, `grant_types: ['authorization_code',
'refresh_token']` и `token_endpoint_auth_method: client_secret_basic`.
Динамической регистрации клиентов нет, параметр `request_uri` не
поддерживается.

`end_session_endpoint` присутствует в discovery, но для клиентов не
зарегистрированы `post_logout_redirect_uris`, и контрактом v1 он не
является. Выход из вашего сайта — это закрытие вашей локальной сессии и, по
желанию, отзыв токенов (см. «Выход и отзыв»). Выход пользователя из
HearthPulse **сам по себе вашу сессию не закрывает**: пример ниже после
обмена кода выбрасывает токены и живёт на своей сессии, а проверенный
`id_token` действует до своего `exp`. Закрывать вход на вашем сайте вслед за
HearthPulse можно только если сервер хранит access token и проверяет его
через introspection или userinfo (см. «Выход и отзыв»).

## Как получить клиента

Самостоятельной регистрации нет. Клиент — это запись в конфигурации
production-провайдера, а список допустимых клиентов зашит в код.

Что есть на сегодня (`server/modules/browserIdentity/configuration.ts`):

- В production провайдер принимает только точные клиенты Манакоста:
  `manacost-reader-production` с callback
  `https://hs-manacost.ru/reader-auth/callback`, `manacost-studio`
  (Манакост Студия) с callback `https://studio.manacost.app/auth/callback`
  (на время переезда Студии принимается и прежний точный callback
  `https://studio.hearthpulse.net/auth/callback`; карточка входа и страница
  согласия показывают хост `studio.manacost.app`) и (по отдельному флагу, по
  умолчанию выключен) `manacost-reader-staging` с callback
  `https://test.hs-manacost.ru/reader-auth/callback`. Студия — не
  кабинет читателя: scope только `openid profile`, `offline_access` ей
  недоступен, API `reader-entitlements` и `reader-permissions` её секрет не
  принимают. Любая другая запись в
  `BROWSER_IDENTITY_CLIENTS` не пройдёт `validateIdentityOptions`, и провайдер
  не запустится: конфигурация fail-closed.
- Путь redirect URI для любого клиента сегодня может быть только
  `/reader-auth/callback`; единственное исключение — точные callback
  `manacost-studio` (новый и прежний).
- Общие правила redirect URI: схема `https`, без логина и пароля, query,
  fragment, wildcard и явного порта; строка должна совпадать с нормализованным
  URL посимвольно. Один redirect URI на клиента. Близкие значения (`www`,
  другой домен, порт, слэш на конце) отклоняются.
- Секрет клиента — не короче 43 символов; задаётся в env
  `BROWSER_IDENTITY_CLIENTS` (JSON-массив `{id, secret, redirectUri}`) через
  root-only конфигурацию сервера. Секрет не попадает ни в репозиторий, ни в
  ответы API.

Значит, чтобы подключить новый сайт, нужны:

1. Заявка владельцу HearthPulse: имя клиента, точный redirect URI, домен.
2. **Правка кода** `configuration.ts` (расширение допустимых клиентов и, при
   необходимости, пути callback), ревью и релиз.
3. Новый секрет в root-only конфигурации production и перезапуск.
4. Секрет не публикуется; способ передачи согласуйте с владельцем.

Это ручной процесс владельца; формальной формы заявки и сроков не
определено. Решение,
нужна ли самостоятельная регистрация, ждёт владельца в
[#333](https://github.com/Manacost-Labs/HeartPulse/issues/333).
Для других клиентов страница согласия показывает в качестве названия и хоста
хост callback (`clientPresentation()`); красивое имя бренда есть только у
точных клиентов Манакоста («Манакост», «Манакост — тест», «Манакост Студия»).

## Серверный обмен кода

Пример для Node.js 22 на Express с `express-session` и
[`openid-client`](https://github.com/panva/openid-client) 6.x (та же
библиотека, что в BFF Манакоста). В примере нет настоящих клиентов и
секретов; значения берутся из окружения. Запускайте с `NODE_ENV=production`:
без него Express отдаёт ошибки (`next(error)`) в виде 500 со стеком.

```js
import express from 'express';
import session from 'express-session';
import * as oidc from 'openid-client';

const ISSUER = 'https://hearthpulse.net/identity';
const CLIENT_ID = process.env.HEARTHPULSE_CLIENT_ID; // выдаёт владелец
const CLIENT_SECRET = process.env.HEARTHPULSE_CLIENT_SECRET; // только сервер
const REDIRECT_URI = process.env.HEARTHPULSE_REDIRECT_URI; // как в allowlist

const app = express();
// За TLS-прокси (nginx, Cloudflare) запрос приходит по http. Без этой
// строки express-session не выставит cookie с secure: true, и callback
// всегда ответит 400. Число хопов задайте по своей инфраструктуре.
app.set('trust proxy', 1);
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, secure: true, sameSite: 'lax' },
  // store: серверное хранилище вашего приложения вместо MemoryStore
}));

let configPromise;
function getConfig() {
  // Клиенту HearthPulse выдан client_secret_basic. ClientSecretBasic нужен
  // явно, иначе openid-client отправит секрет в теле запроса.
  configPromise ??= oidc.discovery(
    new URL(ISSUER),
    CLIENT_ID,
    { id_token_signed_response_alg: 'RS256' },
    oidc.ClientSecretBasic(CLIENT_SECRET),
  ).catch((error) => {
    configPromise = undefined;
    throw error;
  });
  return configPromise;
}

// Сюда ведёт кнопка. Адрес и параметры строит только сервер.
app.get('/hearthpulse/start', async (req, res, next) => {
  try {
    const config = await getConfig();
    const attempt = {
      codeVerifier: oidc.randomPKCECodeVerifier(),
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
    };
    req.session.hearthpulse = attempt; // остаётся на сервере
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: 'openid profile',
      prompt: 'login consent',
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(
        attempt.codeVerifier,
      ),
      code_challenge_method: 'S256',
    });
    res.redirect(303, url.href);
  } catch (error) {
    next(error);
  }
});

// Должен совпадать с REDIRECT_URI посимвольно.
app.get('/reader-auth/callback', async (req, res, next) => {
  const attempt = req.session.hearthpulse;
  delete req.session.hearthpulse; // попытка одноразовая
  if (!attempt) return res.status(400).send('Вход истёк, начните заново.');
  try {
    const config = await getConfig();
    const callbackUrl = new URL(req.originalUrl, new URL(REDIRECT_URI).origin);
    const tokens = await oidc.authorizationCodeGrant(config, callbackUrl, {
      pkceCodeVerifier: attempt.codeVerifier,
      expectedState: attempt.state,
      expectedNonce: attempt.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    // name есть в userinfo, а не в id_token.
    const profile = await oidc.fetchUserInfo(
      config,
      tokens.access_token,
      claims.sub,
    );
    req.session.regenerate((error) => {
      if (error) return next(error);
      // Токены HearthPulse дальше не нужны: access живёт 300 с.
      req.session.user = { hearthpulseId: claims.sub, name: profile.name };
      // Токены не сохранены: выход из HearthPulse эта сессия не отслеживает.
      res.redirect(303, '/');
    });
  } catch (error) {
    if (error instanceof oidc.AuthorizationResponseError
      && error.error === 'access_denied') {
      return res.redirect(303, '/'); // пользователь нажал «Отмена»
    }
    next(error);
  }
});

export default app;
```

Что важно в примере:

- `code_verifier`, `state` и `nonce` генерируются на сервере и лежат только в
  серверной сессии потребителя. В браузер уходит лишь `code_challenge`.
- Попытка одноразовая: при любом callback запись удаляется, повторный
  callback с тем же кодом не пройдёт (код провайдера тоже одноразовый).
- `authorizationCodeGrant` сверяет `state`, `nonce`, `iss`, подпись, аудиторию
  и срок `id_token`. Не заменяйте это ручным разбором JWT.
- После успеха создаётся **своя** сессия потребителя (HttpOnly,
  `Secure`, `SameSite=Lax`), а `session.regenerate` защищает от фиксации
  сессии. Токены HearthPulse не передаются в браузер и в JavaScript. Если вам
  нужен только факт входа, access token можно сразу отозвать через
  `oidc.tokenRevocation`.
- Идентифицируйте пользователя по `sub`, а не по имени. Почты в claims нет
  в v1. `profile.name` — пользовательский текст: экранируйте его при выводе.
- Пример **не** закрывает вход на вашем сайте, когда пользователь вышел из
  HearthPulse, сбросил или потерял сессию: токены выброшены, а ваша сессия
  живёт сама. Если вам нужна такая политика, см. «Выход и отзыв».
- `prompt: 'login consent'` нужен, чтобы страница согласия показывалась при
  каждом входе: без него повторный `/auth` в живой сессии провайдера сразу
  отдаст `code`.
- Отмена на странице согласия приходит на тот же callback как
  `error=access_denied`.

## Кнопка

```html
<script src="https://hearthpulse.net/embed/hearthpulse-login-v1.js" defer>
</script>

<hearthpulse-login-button href="/hearthpulse/start">
  <a href="/hearthpulse/start">Войти через HearthPulse (hearthpulse.net)</a>
</hearthpulse-login-button>
```

`href` — ссылка на старт входа вашего сервера. Кнопка не авторизует сама и
не проверяет хост; не собирайте `href` из пользовательского ввода. Атрибуты
`theme` и `lang`, CSP сайта, версии и причина, по которой SRI в v1 нет,
описаны в [спецификации кнопки](hearthpulse-login-button.md).

## Что видит пользователь

1. Если он не вошёл в HearthPulse, он попадает на карточку входа HearthPulse
   на hearthpulse.net. Ссылка со стороны вашего сервера ведёт на
   `/?login#reader_interaction=<uid>`, и над формой карточка пишет в трёх
   строках: «Вход через hearthpulse.net», «для сайта `<название>`» и
   «(`<хост>`)», а под ними «Пароль вводится только на hearthpulse.net».
   Название и хост берутся с сервера HearthPulse по этому `<uid>` (то же имя,
   что на странице согласия), а не из ссылки: подделать название адресной
   строкой нельзя. Слишком длинное название обрезается многоточием, хост
   всегда виден целиком. Если название совпадает с хостом, хост не
   повторяется. Первая строка и строка с паролем видны сразу, место под
   название и хост занято заранее, поэтому, когда придёт ответ, форма не
   сдвигается. Если сервер не ответил или не знает этот `<uid>`, остаются
   только нейтральные слова без названия. Сама карточка («Вход в HearthPulse»),
   регистрация и восстановление пароля работают как обычно.
2. Затем страница согласия `GET /identity/interaction/<uid>`:
   «Вход через hearthpulse.net в `<название>` (`<хост>`)», знак HearthPulse,
   текст «Сайт … получит ваш идентификатор и имя профиля. Пароль, почта и
   платёжные данные не передаются» и кнопки «Продолжить» и «Отмена». Подробности
   страницы — в разделе «Consent page and client context» спецификации
   [Manacost reader v1](manacost-reader-v1.md).
3. После «Продолжить» браузер возвращается на ваш redirect URI с кодом, после
   «Отмена» — с `error=access_denied`.

Маршрут `GET /identity/interaction/<uid>/client` нужен только карточке входа
HearthPulse: он отвечает на конкретном браузере с его cookie интеракции и не
является API для интеграторов.

## Выход и отзыв

- Выход из вашего сайта — закрытие вашей сессии. HearthPulse он не затрагивает.
- Страница согласия говорит пользователю: «Выход или отзыв этой сессии
  HearthPulse также закроет вход на этом сайте». Пример этого не обеспечивает
  (токены выброшены, `id_token` действует до `exp`). Чтобы обещание
  выполнялось, храните на сервере access token (300 с, refresh нет) и перед
  чувствительными действиями проверяйте его через
  `oidc.tokenIntrospection` или `oidc.fetchUserInfo`: после выхода, сброса или
  блокировки канонической сессии HearthPulse эти ответы становятся
  неактивными, и тогда закрывайте свою сессию. Через 300 с токен истекает сам,
  так что такая проверка надёжна только в этот срок; более долгая политика
  требует нового входа.
- Токены клиента можно отозвать на
  `https://hearthpulse.net/identity/token/revocation`
  (`oidc.tokenRevocation`) и проверить на
  `https://hearthpulse.net/identity/token/introspection`
  (`oidc.tokenIntrospection`). Оба метода работают только с токенами вашего
  клиента, а introspection считает токен неактивным, как только исходная сессия
  HearthPulse завершена или истекла либо пользователь заблокирован.
- Access token живёт 300 с, а refresh token у обычного клиента не выдаётся,
  поэтому дальнейшую авторизацию держите на своей сессии.

## Приложения и десктоп

Для нативных и десктопных приложений в HearthPulse есть device flow на
странице `/connect` (модуль `src/modules/applicationConnect`, решение
[ADR 004](../decisions/004-desktop-device-authorization.md), контракт
[Public API v1](public-api-v1-first-slice.md#desktop-application-authorization),
границы клиента [application-connect-api-slice](../architecture/application-connect-api-slice.md)).
Схема:

1. Приложение вызывает `POST /api/v1/oauth/device/code` с телом
   `client_id=manacost-tracker` и `scope` (список через пробел) и получает
   `device_code`, `user_code`, `verification_uri_complete`, `interval`.
2. Открывает её в системном браузере, где пользователь входит в HearthPulse
   и подтверждает приложение на `/connect`.
3. Приложение опрашивает `POST /api/v1/oauth/token` не чаще `interval` с
   `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `client_id` и
   `device_code` и получает bearer-токен для Public API. Обновление — тот же
   endpoint с `grant_type=refresh_token`, `client_id` и `refresh_token`.

Ограничения, о которых лучше знать сразу:

- Это не OIDC: приложение получает не `id_token`, а токены Public API со
  scope вроде `profile.read` и `subscription.read`.
- Сегодня в коде зарегистрирован один публичный клиент `manacost-tracker`
  (`server/app/registerApplicationAuth.ts`), поэтому для стороннего
  приложения нужна такая же заявка владельцу.
- Поведение `/connect` этим документом не меняется.

Нативному приложению без собственного сервера OIDC сегодня недоступен:
клиенты провайдера только confidential. Приложению с собственным сервером
подходит схема OIDC и BFF выше.

## Вне v1

Popup и iframe; самостоятельная регистрация клиентов; публичные клиенты и
вход из браузера без сервера; `offline_access` для сторонних клиентов;
CORS и SRI для скрипта кнопки; выход через `end_session` с возвратом на
сайт; почта и платёжные данные в claims.

## Как сверено

- Код: модуль `server/modules/browserIdentity` (`configuration.ts`,
  `provider.ts`, `runtime.ts`, `interactionView.ts`, `sessionBindings.ts`),
  `server/app/registerBrowserIdentity.ts`,
  `server/app/registerApplicationAuth.ts`, тесты
  `tests/browser-identity-runtime.test.ts` и
  `tests/browser-identity-provider.test.ts`; карточка входа —
  `src/modules/browserIdentity/ReaderAccountRoute.tsx`,
  `src/modules/identity/ui/LoginCard.tsx` и браузерный тест
  `tests/browser-identity-continuation-browser.test.mjs`.
- Живой discovery: `curl -s
  https://hearthpulse.net/identity/.well-known/openid-configuration`.
- Живой `GET /identity/auth` с точным клиентом Манакоста и корректным PKCE
  отвечает `303` на страницу интеракции; неизвестный клиент и чужой
  redirect URI — `400`; запрос без PKCE — `303` на redirect URI с
  `error=invalid_request`.
- Пример кода проходит `node --check`, а `GET /hearthpulse/start` из него
  против живого discovery строит authorize-URL с `S256`, `state`, `nonce`,
  `scope=openid profile` и `redirect_uri` из окружения.
