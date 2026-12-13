import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Router, urlencoded, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import { clientPresentation, isExactReaderClient, type BrowserIdentityOptions } from './configuration.js';
import { createBrowserIdentityProvider, offlineAccessRequested, readerGrantPolicy, REMEMBERED_READER_GRANT_TTL_SECONDS } from './provider.js';
import { createSessionBindings } from './sessionBindings.js';
import { readerSocial, type StartReaderSocial } from './readerSocial.js';
import { createReaderEmailConsent, EMAIL_HINT, SOCIAL_HINT } from './readerEmail.js';
import { interactionView } from './interactionView.js';

type RuntimeOptions = Omit<BrowserIdentityOptions, 'resolveAccount' | 'resolveBrowserAccount'> & {
  startReaderSocial?: StartReaderSocial;
  authCookieName: string;
  legacyAuthCookieName?: string;
  trustedProxy: boolean;
};

/** This must be mounted before shared body parsers. No WordPress or bearer-token login path is accepted. */
export function createBrowserIdentityRuntime(options: RuntimeOptions) {
  const emailConsent = createReaderEmailConsent(options);
  const bindings = createSessionBindings(options.database, options.encryptionKey);
  const origin = new URL(options.issuer).origin;
  const browser = (request: IncomingMessage) => {
    const parts = (request.headers.cookie ?? '').split(';').map(part => part.trim());
    const primaryPresent = parts.some(part => part.startsWith(`${options.authCookieName}=`));
    const cookieName = !primaryPresent && options.legacyAuthCookieName ? options.legacyAuthCookieName : options.authCookieName;
    const cookies = parts.filter(part => part.startsWith(`${cookieName}=`));
    if (cookies.length !== 1) return undefined;
    let token: string;
    try { token = decodeURIComponent(cookies[0].slice(cookieName.length + 1)); } catch { return undefined; }
    if (!/^[a-f0-9]{64}$/.test(token)) return undefined;
    const sessionHash = createHash('sha256').update(token).digest('hex');
    const row = options.database.prepare('SELECT user_id FROM sessions WHERE token_hash = ?').get(sessionHash);
    if (!row) return undefined;
    const account = bindings.parent(String(row.user_id), sessionHash);
    return account ? { ...account, sessionHash } : undefined;
  };
  const provider = createBrowserIdentityProvider({ ...options,
    resolveAccount: async (subject, grantId) => bindings.resolve(subject, grantId),
    resolveBrowserAccount: async (subject, request) => {
      const account = browser(request);
      return account?.subject === subject ? account : undefined;
    },
  });
  provider.proxy = options.trustedProxy;
  const router = Router();
  router.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', Pragma: 'no-cache', 'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" });
    next();
  });
  router.use(rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false }));
  const takeReaderSocial = readerSocial(router, options, options.startReaderSocial,
    (attempt, token) => emailConsent.begin(attempt, token, SOCIAL_HINT));
  const csrf = (uid: string, parent: string) => createHmac('sha256', options.cookieKeys[0]).update(`${uid}:${parent}`).digest('base64url');
  // Guests need the destination name on the login card before they have a HearthPulse session, so this
  // answers for this browser's live interaction only (the interaction cookie is scoped to its uid path).
  router.all('/interaction/:uid/client', async (req, res) => {
    if (req.method !== 'GET') { res.set('Allow', 'GET').sendStatus(405); return; }
    try {
      const interaction = await provider.interactionDetails(req, res);
      const client = options.clients.find(item => item.id === interaction.params.client_id);
      if (interaction.uid !== req.params.uid || interaction.result || !client) { res.status(404).end(); return; }
      const { displayName, host } = clientPresentation(client);
      const hint = interaction.params.login_hint;
      const method = isExactReaderClient(client) && typeof hint === 'string' && !browser(req)
        ? /^manacost:(telegram|google|discord|yandex|register)$/.exec(hint)?.[1] : undefined;
      res.json({ name: displayName, host, method });
    } catch { if (!res.headersSent) res.status(404).end(); }
  });
  router.all('/interaction/:uid', urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
    try {
      if (!['GET', 'POST'].includes(req.method)) { res.sendStatus(405); return; }
      const interaction = await provider.interactionDetails(req, res);
      if (interaction.uid !== req.params.uid) { res.sendStatus(400); return; }
      const client = options.clients.find(item => item.id === interaction.params.client_id);
      if (!client) { res.sendStatus(400); return; }
      const account = browser(req);
      const readerApproved = isExactReaderClient(client) &&
        (interaction.params.login_hint === EMAIL_HINT || interaction.params.login_hint === SOCIAL_HINT);
      if (readerApproved && (req.method !== 'GET' || interaction.result || !account
        || !emailConsent.consume(account.sessionHash, interaction.params))) {
        res.redirect(303, new URL('/account/?login=failed', client.redirectUri).href); return;
      }
      if (!account) {
        res.redirect(303, '/?login#reader_interaction=' + encodeURIComponent(interaction.uid)); return;
      }
      const requestedScope = typeof interaction.params.scope === 'string' ? interaction.params.scope : undefined;
      const grantPolicy = readerGrantPolicy(client.id, requestedScope);
      if (!readerApproved) {
        const expected = csrf(interaction.uid, account.sessionHash);
        if (req.method === 'GET') {
          // Native form POSTs need a non-opaque Origin; cross-origin referrers stay suppressed.
          res.set('Referrer-Policy', 'same-origin');
          // Browsers also apply form-action to the authorization redirect back to this client.
          res.set('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${client.redirectUri}; frame-ancestors 'none'; base-uri 'none'`);
          res.type('html').send(interactionView(account.displayName ?? '', clientPresentation(client),
            expected, grantPolicy.rememberLogin)); return;
        }
        const supplied = typeof req.body?.csrf === 'string' ? req.body.csrf : '';
        if (req.get('Origin') !== origin || req.get('Sec-Fetch-Site') === 'cross-site'
          || supplied.length !== expected.length || !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
          res.sendStatus(403); return;
        }
        if (req.body.decision === 'deny') {
          await provider.interactionFinished(req, res, { error: 'access_denied' }, { mergeWithLastSubmission: false }); return;
        }
        if (req.body.decision !== 'continue') { res.sendStatus(400); return; }
      }
      if (offlineAccessRequested(requestedScope) && !grantPolicy.rememberLogin) {
        await provider.interactionFinished(req, res, { error: 'invalid_scope',
          error_description: 'offline_access is unavailable for this client' }, { mergeWithLastSubmission: false }); return;
      }
      const grant = new provider.Grant({ accountId: account.subject, clientId: client.id });
      grant.addOIDCScope(grantPolicy.rememberLogin ? 'openid profile offline_access' : 'openid profile');
      const grantId = await grant.save();
      bindings.bind(grantId, account.subject, account.sessionHash,
        grantPolicy.rememberLogin ? REMEMBERED_READER_GRANT_TTL_SECONDS * 1000 : undefined);
      await provider.interactionFinished(req, res, {
        login: { accountId: account.subject }, consent: { grantId },
      }, { mergeWithLastSubmission: false });
    } catch { if (!res.headersSent) res.status(400).type('text').send('Вход истёк. Вернитесь на сайт, с которого начали вход, и начните заново.'); }
  });
  router.get('/auth/:uid', resumePolicy(provider, options.clients));
  router.use(provider.callback());
  return { router, provider, bindings, takeReaderSocial, beginReaderEmail: emailConsent.begin };
}

function resumePolicy(
  provider: ReturnType<typeof createBrowserIdentityProvider>, clients: RuntimeOptions['clients'],
): RequestHandler<{ uid: string }> {
  // On an account switch oidc-provider emits a same-origin logout form. It only
  // adds the exact auto-submit script hash when an explicit script-src exists.
  return async (req, res, next) => {
    try {
      const interaction = await provider.Interaction.find(req.params.uid);
      const client = clients.find(item => item.id === interaction?.params.client_id);
      if (client && interaction?.result?.login) {
        res.set('Referrer-Policy', 'same-origin');
        res.set('Content-Security-Policy', "default-src 'none'; script-src; form-action 'self' "
          + client.redirectUri + "; frame-ancestors 'none'; base-uri 'none'");
      }
    } catch {
      res.status(503).type('text').send('Не удалось завершить вход. Вернитесь на сайт и попробуйте ещё раз.');
      return;
    }
    next();
  };
}
