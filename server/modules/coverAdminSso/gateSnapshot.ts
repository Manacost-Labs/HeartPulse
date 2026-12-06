import { closeSync, fstatSync, openSync, readFileSync } from 'node:fs';

const ZONE_SUFFIX = '.manacost.app';
const PORTAL_HOST = 'manacost.app';
const USER_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,191}$/;
const SERVICE_KEY_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const RESERVED_KEYS = new Set(['owner', 'none', 'portal', 'www', 'access', 'assets', 'media']);

type RawSnapshot = {
  version?: unknown;
  services?: unknown;
  members?: unknown;
  grants?: unknown;
};

type ParsedSnapshot = {
  hosts: Map<string, string>;
  members: Set<string>;
  grants: Map<string, Set<string>>;
};

export type ManacostGateSnapshotReader = {
  isMemberWithGrants: (userId: string) => boolean;
  canMemberAccessHost: (userId: string, host: string) => boolean;
};

const EMPTY_SNAPSHOT: ParsedSnapshot = {
  hosts: new Map(),
  members: new Set(),
  grants: new Map(),
};

/** Normalize a single Host header to lowercase hostname without port. */
export function normalizeManacostHost(raw: unknown): string {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value || value.includes(',') || /\s/.test(value)) return '';
  const colon = value.lastIndexOf(':');
  if (colon > 0 && /^\d+$/.test(value.slice(colon + 1))) {
    return value.slice(0, colon);
  }
  return value;
}

function isValidKey(key: unknown): key is string {
  return typeof key === 'string' && SERVICE_KEY_PATTERN.test(key) && !RESERVED_KEYS.has(key);
}

function isValidUserId(id: unknown): id is string {
  return typeof id === 'string' && USER_ID_PATTERN.test(id);
}

function parseSnapshot(raw: string): ParsedSnapshot | null {
  let parsed: RawSnapshot;
  try {
    parsed = JSON.parse(raw) as RawSnapshot;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || parsed.version !== 1 || !Array.isArray(parsed.services)) {
    return null;
  }
  const hosts = new Map<string, string>();
  const keys = new Set<string>();
  for (const item of parsed.services) {
    if (!item || typeof item !== 'object') return null;
    const key = (item as { key?: unknown }).key;
    const rawHost = (item as { host?: unknown }).host;
    if (!isValidKey(key) || typeof rawHost !== 'string') return null;
    const host = rawHost.toLowerCase();
    if (!host.endsWith(ZONE_SUFFIX) || host.slice(0, -ZONE_SUFFIX.length) !== key) return null;
    if (keys.has(key) || hosts.has(host)) return null;
    keys.add(key);
    hosts.set(host, key);
  }

  const members = new Set<string>();
  if (Array.isArray(parsed.members)) {
    for (const id of parsed.members) {
      if (isValidUserId(id)) members.add(id);
    }
  }

  const grants = new Map<string, Set<string>>();
  if (parsed.grants && typeof parsed.grants === 'object' && !Array.isArray(parsed.grants)) {
    for (const [userId, list] of Object.entries(parsed.grants as Record<string, unknown>)) {
      if (!isValidUserId(userId) || !Array.isArray(list)) continue;
      const allowed = new Set<string>();
      for (const key of list) {
        if (typeof key === 'string' && keys.has(key)) allowed.add(key);
      }
      if (allowed.size > 0) grants.set(userId, allowed);
    }
  }

  return { hosts, members, grants };
}

/**
 * Reads manacost.app's gate.json (mtime/size/inode cached) to check whether a
 * non-admin HearthPulse user was explicitly granted access to manacost.app.
 * Fail-closed: a missing file at start allows no non-admins; a corrupt write
 * keeps the last valid snapshot until replaced.
 */
export function createManacostGateSnapshotReader(
  filePath: string,
  onWarn?: (message: string) => void,
): ManacostGateSnapshotReader {
  const path = filePath.trim();
  const warn = onWarn ?? ((msg: string) => console.warn(msg));
  let snapshot: ParsedSnapshot = EMPTY_SNAPSHOT;
  let stamp = '';
  let lastErrorKey = '';

  const current = (): ParsedSnapshot => {
    if (!path) return EMPTY_SNAPSHOT;
    let fd: number | null = null;
    try {
      fd = openSync(path, 'r');
      const meta = fstatSync(fd);
      const nextStamp = `${meta.mtimeMs}:${meta.size}:${meta.ino}`;
      if (nextStamp === stamp) return snapshot;
      const next = parseSnapshot(readFileSync(fd, 'utf8'));
      if (next) {
        snapshot = next;
        lastErrorKey = '';
      } else {
        const errKey = `parse:${nextStamp}`;
        if (errKey !== lastErrorKey) {
          lastErrorKey = errKey;
          warn(`[manacost-sso] ignoring invalid gate snapshot at ${path}; keeping last valid snapshot`);
        }
      }
      stamp = nextStamp;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code ?? 'ERR';
      const errKey = `fs:${code}`;
      if (errKey !== lastErrorKey) {
        lastErrorKey = errKey;
        warn(`[manacost-sso] cannot read gate snapshot ${path} (${code}); keeping last valid snapshot`);
      }
    } finally {
      if (fd !== null) {
        try {
          closeSync(fd);
        } catch {
          // Ignore close failures on already-closed descriptors.
        }
      }
    }
    return snapshot;
  };

  return {
    isMemberWithGrants: (userId: string) => {
      const s = current();
      return s.members.has(userId) && (s.grants.get(userId)?.size ?? 0) > 0;
    },
    canMemberAccessHost: (userId: string, rawHost: string) => {
      const s = current();
      const userGrants = s.grants.get(userId);
      if (!s.members.has(userId) || !userGrants || userGrants.size === 0) return false;
      const host = normalizeManacostHost(rawHost);
      if (!host) return false;
      if (host === PORTAL_HOST) return true;
      const key = s.hosts.get(host);
      return Boolean(key && userGrants.has(key));
    },
  };
}

/** Path to manacost-portal's gate.json; empty disables non-admin grants (fail-closed). */
export function manacostGateSnapshotFileFromEnv(env: NodeJS.ProcessEnv): string {
  return (env.MANACOST_GATE_SNAPSHOT_FILE || '').trim();
}
