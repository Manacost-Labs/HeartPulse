import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const DAY_MS = 86_400_000;

/**
 * At most `limit` tasks at once; the rest wait in order. A finishing task hands its slot straight to the next
 * one, so a caller arriving meanwhile cannot slip past the limit.
 */
export function createConcurrencyLimit(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active < limit) active += 1;
    else await new Promise<void>(resolve => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

type TransformStoreOptions = {
  /** Where the copies are kept; null keeps none (tests, a server without a data directory). */
  directory: string | null;
  /** A copy older than this is cut again from the source. */
  maxAgeMs?: number;
  /** The copies together stay under this size; the oldest go first. */
  maxBytes?: number;
  now?: () => number;
};

/**
 * The resized copies of the resource proxy on the server's disk. Each of the three edges caches its own copy and
 * asks the server on its own miss, and a cold copy costs a source download and a sharp pass: kept here, a copy
 * is cut once a week instead of once per edge and day. `run` also joins requests for the same copy while it is
 * being cut.
 */
export function createPublicResourceTransformStore(options: TransformStoreOptions) {
  const { directory } = options;
  const maxAgeMs = options.maxAgeMs ?? 7 * DAY_MS;
  const maxBytes = options.maxBytes ?? 1_500_000_000;
  const now = options.now ?? Date.now;
  const running = new Map<string, Promise<unknown>>();
  const file = (key: string) => join(directory ?? '', key.slice(0, 2), `${key}.webp`);

  return {
    key: (url: string, variant: string): string => createHash('sha256').update(`${url}\n${variant}`).digest('hex'),

    async read(key: string): Promise<Buffer | null> {
      if (!directory) return null;
      // One handle for the age and the bytes: the copy cannot be replaced between the two.
      const handle = await open(file(key), 'r').catch(() => null);
      if (!handle) return null;
      try {
        if (now() - (await handle.stat()).mtimeMs > maxAgeMs) return null;
        return await handle.readFile();
      } catch {
        return null;
      } finally {
        await handle.close();
      }
    },

    async write(key: string, body: Buffer): Promise<void> {
      if (!directory) return;
      const path = file(key);
      // Written under a temporary name and renamed: a reader never gets half a file.
      const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
      try {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(temporary, body);
        await rename(temporary, path);
      } catch (error) {
        await rm(temporary, { force: true });
        console.warn('[public-resource] the resized copy was not kept', error instanceof Error ? error.message : error);
      }
    },

    /** `produce` once for a key at a time: a second request for a copy being cut waits for the same result. */
    run<T>(key: string, produce: () => Promise<T>): Promise<T> {
      const current = running.get(key) as Promise<T> | undefined;
      if (current) return current;
      const job = produce().finally(() => running.delete(key));
      running.set(key, job);
      return job;
    },

    /** Removes expired copies, then the oldest ones while the rest is over `maxBytes`. */
    async prune(): Promise<{ removed: number; kept: number; bytes: number }> {
      if (!directory) return { removed: 0, kept: 0, bytes: 0 };
      const files: Array<{ path: string; size: number; mtimeMs: number }> = [];
      let removed = 0;
      for (const folder of await readdir(directory).catch(() => [] as string[])) {
        if (!/^[0-9a-f]{2}$/.test(folder)) continue;
        for (const name of await readdir(join(directory, folder)).catch(() => [] as string[])) {
          const path = join(directory, folder, name);
          const info = await stat(path).catch(() => null);
          if (!info?.isFile()) continue;
          const stale = name.endsWith('.tmp') ? now() - info.mtimeMs > DAY_MS : now() - info.mtimeMs > maxAgeMs;
          if (stale) {
            await rm(path, { force: true });
            removed += 1;
          } else if (name.endsWith('.webp')) {
            files.push({ path, size: info.size, mtimeMs: info.mtimeMs });
          }
        }
      }
      files.sort((left, right) => left.mtimeMs - right.mtimeMs);
      let bytes = files.reduce((total, item) => total + item.size, 0);
      while (bytes > maxBytes) {
        const oldest = files.shift();
        if (!oldest) break;
        await rm(oldest.path, { force: true });
        bytes -= oldest.size;
        removed += 1;
      }
      return { removed, kept: files.length, bytes };
    },
  };
}

export type PublicResourceTransformStore = ReturnType<typeof createPublicResourceTransformStore>;

/** The server's store of resized copies, pruned a minute after the start and then every six hours. */
export function startPublicResourceTransformStore(directory: string): PublicResourceTransformStore {
  const store = createPublicResourceTransformStore({ directory });
  const prune = () => {
    store.prune()
      .then(result => { if (result.removed) console.info('[public-resource] resized copies pruned', result); })
      .catch(error => console.warn('[public-resource] pruning resized copies failed', error instanceof Error ? error.message : error));
  };
  setTimeout(prune, 60_000).unref();
  setInterval(prune, 6 * 3_600_000).unref();
  return store;
}
