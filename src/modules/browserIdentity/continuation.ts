const key = 'hp_reader_interaction';
const uidPattern = /^[A-Za-z0-9_-]{20,128}$/;
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The live interaction handle, if any. Unlike `readerAuthContinuation` it never writes, extends or clears storage. */
export function pendingReaderInteraction(storageSource: StoragePort | (() => StoragePort), now = Date.now()): string | null {
  try {
    const storage = typeof storageSource === 'function' ? storageSource() : storageSource;
    const remembered = JSON.parse(storage.getItem(key) ?? 'null');
    if (!remembered || !uidPattern.test(remembered.uid) || !Number.isFinite(remembered.expiresAt) || remembered.expiresAt <= now) return null;
    return remembered.uid;
  } catch { return null; }
}

export function readerInteractionFragment(search: string, hash: string): string | null {
  const params = new URLSearchParams(search);
  if (!params.has('login') || params.has('reader_interaction')) return null;
  return /^#reader_interaction=([A-Za-z0-9_-]{20,128})$/.exec(hash)?.[1] ?? null;
}

/**
 * The handle this visit brings, known before the fragment is captured: the one in `/?login#reader_interaction=…`
 * (only where `readerAuthContinuation` would store it) or the one already remembered. Writes nothing.
 */
export function incomingReaderInteraction(search: string, hash: string, storageSource: StoragePort | (() => StoragePort), now = Date.now()): string | null {
  return readerInteractionFragment(search, hash) ?? pendingReaderInteraction(storageSource, now);
}

/** Only a short-lived interaction handle survives social-login navigation; it is not an authentication credential. */
export function readerAuthContinuation(search: string, storageSource: StoragePort | (() => StoragePort), authenticated: boolean, now = Date.now(), hash = ''): string | null {
  try {
    const storage = typeof storageSource === 'function' ? storageSource() : storageSource;
    const uid = readerInteractionFragment(search, hash);
    if (uid) {
      storage.setItem(key, JSON.stringify({ uid, expiresAt: now + 600_000 }));
    }
    const remembered = JSON.parse(storage.getItem(key) ?? 'null');
    if (!remembered || !uidPattern.test(remembered.uid) || !Number.isFinite(remembered.expiresAt) || remembered.expiresAt <= now) {
      storage.removeItem(key); return null;
    }
    if (!authenticated) return null;
    storage.removeItem(key);
    return `/identity/interaction/${remembered.uid}`;
  } catch { return null; }
}
