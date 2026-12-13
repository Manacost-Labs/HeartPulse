import { isExactReaderClient, type BrowserIdentityOptions } from './configuration.js';
import { hashIdentifier } from './encryption.js';
import { IdentityStorage } from './storage.js';

const MODEL = 'ReaderEmailConsent';
export const SOCIAL_HINT = 'manacost:verified-social';
export const EMAIL_HINT = 'manacost:verified-email';

type Attempt = { origin: string; state: string; nonce: string; codeChallenge: string };

// The key commits to the canonical session and every requested authorization parameter.
// The public hint merely selects this path and cannot identify or authorize a user.
function proofKey(sessionHash: string, params: Record<string, unknown>) {
  const values = Object.keys(params).sort().map(key => [key, params[key]]);
  return JSON.stringify([sessionHash, values]);
}

export function createReaderEmailConsent(options: Pick<BrowserIdentityOptions, 'clients' | 'database' | 'encryptionKey' | 'issuer'>) {
  const storage = new IdentityStorage(options.database, options.encryptionKey, () => Math.floor(Date.now() / 1000));
  return {
    begin(attempt: Attempt, sessionToken: string, hint = EMAIL_HINT) {
      const client = options.clients.find(item => isExactReaderClient(item) && new URL(item.redirectUri).origin === attempt.origin);
      if (!client) throw new Error('Reader client unavailable');
      const params = {
        client_id: client.id, redirect_uri: client.redirectUri, response_type: 'code', prompt: 'login consent',
        scope: 'openid profile offline_access', state: attempt.state, nonce: attempt.nonce,
        code_challenge: attempt.codeChallenge, code_challenge_method: 'S256', login_hint: hint,
      };
      storage.upsert(MODEL, proofKey(hashIdentifier(sessionToken), params), {}, 60);
      return options.issuer + '/auth?' + new URLSearchParams(params);
    },
    consume(sessionHash: string, params: Record<string, unknown>) {
      return storage.consume(MODEL, proofKey(sessionHash, params));
    },
  };
}
