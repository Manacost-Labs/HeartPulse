import type { DatabaseSync } from 'node:sqlite';
import type { IncomingMessage } from 'node:http';
import type { Configuration } from 'oidc-provider';

export interface ReaderIdentity {
  subject: string;
  displayName?: string;
}

export interface BrowserIdentityClient {
  id: string;
  secret: string;
  redirectUri: string;
}

export const READER_STAGING_CLIENT_ID = 'manacost-reader-staging';
export const READER_PRODUCTION_CLIENT_ID = 'manacost-reader-production';
export const READER_STAGING_CALLBACK = 'https://test.hs-manacost.ru/reader-auth/callback';
export const READER_PRODUCTION_CALLBACK = 'https://hs-manacost.ru/reader-auth/callback';

const READER_CALLBACKS = new Map([
  [READER_STAGING_CLIENT_ID, READER_STAGING_CALLBACK],
  [READER_PRODUCTION_CLIENT_ID, READER_PRODUCTION_CALLBACK],
]);

export const MANACOST_STUDIO_CLIENT_ID = 'manacost-studio';
export const MANACOST_STUDIO_CALLBACK = 'https://studio.manacost.app/auth/callback';
// Studio moved from studio.hearthpulse.net. Production BROWSER_IDENTITY_CLIENTS still lists the old
// callback and an unmatched client fails the whole provider closed, so the old exact value stays
// accepted until that env is switched; remove it afterwards.
const MANACOST_STUDIO_LEGACY_CALLBACK = 'https://studio.hearthpulse.net/auth/callback';
const MANACOST_STUDIO_CALLBACKS: readonly string[] = [MANACOST_STUDIO_CALLBACK, MANACOST_STUDIO_LEGACY_CALLBACK];

// Studio is a reserved first-party client but not a Reader: it gets no offline_access policy
// and no access to the reader-entitlements/reader-permissions APIs.
function isExactStudioClient(client: BrowserIdentityClient): boolean {
  return client.id === MANACOST_STUDIO_CLIENT_ID && MANACOST_STUDIO_CALLBACKS.includes(client.redirectUri);
}

/** What a person sees as the destination of a hearthpulse.net sign-in. */
export interface ClientPresentation {
  displayName: string;
  host: string;
}

const RESERVED_PRESENTATIONS = new Map<string, ClientPresentation>([
  [READER_STAGING_CLIENT_ID, { displayName: 'Манакост — тест', host: 'test.hs-manacost.ru' }],
  [READER_PRODUCTION_CLIENT_ID, { displayName: 'Манакост', host: 'hs-manacost.ru' }],
  [MANACOST_STUDIO_CLIENT_ID, { displayName: 'Манакост Студия', host: 'studio.manacost.app' }],
]);

export function isExactReaderClient(client: BrowserIdentityClient): boolean {
  return READER_CALLBACKS.get(client.id) === client.redirectUri;
}

function isExactReservedClient(client: BrowserIdentityClient): boolean {
  return isExactReaderClient(client) || isExactStudioClient(client);
}

/** Reserved Manacost clients get their brand name; any other client is shown by its callback host. */
export function clientPresentation(client: BrowserIdentityClient): ClientPresentation {
  const reserved = isExactReservedClient(client) ? RESERVED_PRESENTATIONS.get(client.id) : undefined;
  if (reserved) return { ...reserved };
  const { hostname } = new URL(client.redirectUri);
  return { displayName: hostname, host: hostname };
}

export function isReaderClientId(clientId: string): boolean {
  return READER_CALLBACKS.has(clientId);
}

export interface BrowserIdentityOptions {
  issuer: string;
  deployment: 'production' | 'staging' | 'test';
  allowStagingClient?: boolean;
  database: DatabaseSync;
  encryptionKey: Uint8Array;
  signingKeys: NonNullable<Configuration['jwks']>;
  cookieKeys: string[];
  clients: BrowserIdentityClient[];
  // Composition must implement authoritative block/epoch/grant checks, not a profile cache.
  resolveAccount(subject: string, grantId?: string): Promise<ReaderIdentity | undefined>;
  resolveBrowserAccount?(subject: string, request: IncomingMessage): Promise<ReaderIdentity | undefined>;
}

function secureUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search
    || value.includes('*') || url.href !== value) throw new Error('Identity URL must be exact HTTPS');
  return url;
}

export function validateIdentityOptions(options: BrowserIdentityOptions): void {
  const issuer = secureUrl(options.issuer);
  const production = options.deployment === 'production';
  if (options.allowStagingClient && !production) throw new Error('Staging bridge requires production identity');
  if (!['production', 'staging', 'test'].includes(options.deployment)
    || issuer.port || issuer.pathname !== '/identity'
    || (!production && issuer.hostname === 'hearthpulse.net')
    || production !== (options.issuer === 'https://hearthpulse.net/identity')) {
    throw new Error('Identity issuer does not match deployment');
  }
  if (!options.cookieKeys.length || options.cookieKeys.some((key) => key.length < 43)
    || !options.signingKeys.keys.length || options.encryptionKey.byteLength !== 32) {
    throw new Error('Explicit persistent identity keys required');
  }
  const ids = new Set<string>();
  if (!options.clients.length) throw new Error('At least one static identity client required');
  for (const client of options.clients) {
    const url = secureUrl(client.redirectUri);
    const productionHost = url.hostname === 'hs-manacost.ru' || url.hostname === 'hs-manacost.com';
    const stagingBridge = options.allowStagingClient === true && production
      && client.id === READER_STAGING_CLIENT_ID && client.redirectUri === READER_STAGING_CALLBACK;
    const productionReader = production
      && client.id === READER_PRODUCTION_CLIENT_ID && client.redirectUri === READER_PRODUCTION_CALLBACK;
    const studio = production && isExactStudioClient(client);
    if (!client.id || ids.has(client.id) || client.secret.length < 43
      || (url.pathname !== '/reader-auth/callback' && !studio) || url.port
      || (!production && productionHost)
      || (production && !productionReader && !stagingBridge && !studio)) {
      throw new Error('Invalid identity client or deployment mismatch');
    }
    ids.add(client.id);
  }
}
