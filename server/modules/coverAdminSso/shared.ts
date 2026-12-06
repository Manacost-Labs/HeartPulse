import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

export const HANDOFF_TTL_MS = 2 * 60_000;
export const SESSION_TTL_MS = 8 * 60 * 60_000;
export const MIN_SHARED_SECRET_LENGTH = 32;

export type AdminSsoPurpose = 'handoff' | 'session';

/** One protected web application behind the shared HearthPulse administrator hand-off. */
export type AdminSsoApp = {
  host: 'cover.hs-manacost.ru' | 'inbox.hs-manacost.ru' | 'kolodahs.ru' | 'manacost.app';
  cookie: string;
  /** Set only for a zone-wide app: the session cookie then covers every subdomain of this domain. */
  cookieDomain?: string;
  proxyHeader: string;
  /** Authorize also answers with the current administrator's id and URI-encoded name for the gateway to forward. */
  identityHeaders?: boolean;
  unavailableError: string;
  forbiddenStartError: string;
  invalidTicketError: string;
  usedTicketError: string;
  revokedError: string;
  loginRedirect: string;
};

export const COVER_APP: AdminSsoApp = {
  host: 'cover.hs-manacost.ru',
  cookie: 'cover_admin_session',
  proxyHeader: 'x-cover-sso-key',
  unavailableError: 'Cover SSO is not configured',
  forbiddenStartError: 'Доступ к Cover разрешён только администраторам HearthPulse',
  invalidTicketError: 'Недействительный или устаревший вход Cover',
  usedTicketError: 'Вход Cover уже использован',
  revokedError: 'Доступ к Cover больше не разрешён',
  loginRedirect: '/?login&returnTo=%2Fapi%2Fauth%2Fcover%2Fstart',
};

export const MAIL_APP: AdminSsoApp = {
  host: 'inbox.hs-manacost.ru',
  cookie: 'mail_admin_session',
  proxyHeader: 'x-mail-sso-key',
  unavailableError: 'Mail SSO is not configured',
  forbiddenStartError: 'Доступ к почте разрешён только администраторам HearthPulse',
  invalidTicketError: 'Недействительный или устаревший вход в почту',
  usedTicketError: 'Вход в почту уже использован',
  revokedError: 'Доступ к почте больше не разрешён',
  loginRedirect: '/?login&returnTo=%2Fapi%2Fauth%2Fmail%2Fstart',
};

export const KOLODAHS_APP: AdminSsoApp = {
  host: 'kolodahs.ru',
  cookie: 'kolodahs_admin_session',
  proxyHeader: 'x-kolodahs-sso-key',
  unavailableError: 'Kolodahs SSO is not configured',
  forbiddenStartError: 'Доступ к kolodahs.ru разрешён только администраторам HearthPulse',
  invalidTicketError: 'Недействительный или устаревший вход в kolodahs.ru',
  usedTicketError: 'Вход в kolodahs.ru уже использован',
  revokedError: 'Доступ к kolodahs.ru больше не разрешён',
  loginRedirect: '/?login&returnTo=%2Fapi%2Fauth%2Fkolodahs%2Fstart',
};

/**
 * Every current and future site of the manacost.app zone. One session cookie
 * scoped to the zone serves all of them; the start request names the site
 * (`?site=`), so `loginRedirect` is only the prefix the site is appended to.
 */
export const MANACOST_APP: AdminSsoApp = {
  host: 'manacost.app',
  cookie: 'manacost_admin_session',
  cookieDomain: 'manacost.app',
  proxyHeader: 'x-manacost-sso-key',
  identityHeaders: true,
  unavailableError: 'manacost.app SSO is not configured',
  forbiddenStartError: 'Доступ к сайтам manacost.app не открыт для этого аккаунта HearthPulse',
  invalidTicketError: 'Недействительный или устаревший вход на manacost.app',
  usedTicketError: 'Вход на manacost.app уже использован',
  revokedError: 'Доступ к сайтам manacost.app больше не разрешён',
  loginRedirect: '/?login&returnTo=%2Fapi%2Fauth%2Fmanacost%2Fstart',
};

export const MANACOST_UNKNOWN_SITE_ERROR = 'Неизвестный сайт manacost.app';

/**
 * The apex or one label below it: the depth the zone's wildcard certificate
 * covers. Hand-off tickets are only ever redirected to these hosts.
 */
const MANACOST_SITE_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)?manacost\.app$/;

/** Origin of a manacost.app site named by a start request, or null for anything else. */
export function manacostSiteOrigin(site: unknown): string | null {
  return typeof site === 'string' && MANACOST_SITE_PATTERN.test(site) ? `https://${site}` : null;
}

export type AdminSsoPayload = {
  v: 1;
  audience: AdminSsoApp['host'];
  purpose: AdminSsoPurpose;
  userId: string;
  expiresAt: number;
  nonce: string;
};

export type AdminSsoUser = { id: string; name?: string };

export type AdminSsoCommon<User extends AdminSsoUser> = {
  authenticate: (request: Request) => User | null;
  resolveUser: (userId: string) => User | null;
  isAdmin: (user: User) => boolean;
  redeemHandoff: (ticketHash: string, expiresAt: number) => boolean;
  signingSecret: string;
  proxyKey: string;
  setPrivateNoStore: (response: Response) => void;
  now?: () => number;
  random?: (size: number) => Buffer;
};

export type CoverAdminSsoDependencies<User extends AdminSsoUser> = AdminSsoCommon<User> & { coverOrigin: string };
export type MailAdminSsoDependencies<User extends AdminSsoUser> = AdminSsoCommon<User> & { mailOrigin: string };
export type KolodahsAdminSsoDependencies<User extends AdminSsoUser> = AdminSsoCommon<User> & { kolodahsOrigin: string };
export type ManacostAdminSsoDependencies<User extends AdminSsoUser> = AdminSsoCommon<User> & {
  /** Non-admin users must still be active (not blocked) to use manacost.app grants. */
  isActiveUser?: (user: User) => boolean;
  /** True when a non-admin user has explicit manacost.app grants (optionally scoped to a host). */
  isGrantedMember?: (userId: string, host?: string) => boolean;
};

export function fixedTimeEquals(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function encodePayload(payload: AdminSsoPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded, secret)}`;
}

export function decodePayload(value: string, secret: string, host: AdminSsoApp['host'], purpose: AdminSsoPurpose, now: number): AdminSsoPayload | null {
  if (!value || value.length > 2_048 || !secret) return null;
  const [encoded, signature, extra] = value.split('.');
  if (!encoded || !signature || extra || !fixedTimeEquals(sign(encoded, secret), signature)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<AdminSsoPayload>;
    if (
      payload.v !== 1
      || payload.audience !== host
      || payload.purpose !== purpose
      || typeof payload.userId !== 'string'
      || !payload.userId
      || payload.userId.length > 240
      || typeof payload.expiresAt !== 'number'
      || !Number.isFinite(payload.expiresAt)
      || payload.expiresAt <= now
      || typeof payload.nonce !== 'string'
      || payload.nonce.length < 16
    ) return null;
    return payload as AdminSsoPayload;
  } catch {
    return null;
  }
}

export function cookieValue(request: Request, name: string): string {
  for (const part of String(request.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key !== name) continue;
    try {
      return decodeURIComponent(value.join('='));
    } catch {
      return '';
    }
  }
  return '';
}

export function normalizeOrigin(value: string, host: AdminSsoApp['host']): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== host || url.pathname !== '/' || url.search || url.hash) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function proxyAuthorized(request: Request, header: string, proxyKey: string): boolean {
  return Boolean(proxyKey) && fixedTimeEquals(String(request.headers[header] ?? ''), proxyKey);
}

export function setSession(response: Response, app: AdminSsoApp, value: string) {
  response.append('Set-Cookie', [
    `${app.cookie}=${encodeURIComponent(value)}`,
    ...(app.cookieDomain ? [`Domain=${app.cookieDomain}`] : []),
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ].join('; '));
}

