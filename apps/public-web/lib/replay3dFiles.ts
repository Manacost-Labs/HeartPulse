import { constants } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * The server folders of the 3D player (docs/specs/web-replays.md, «3D-плеер»). Neither is in a release or in git:
 * `deploy/replay-3d-sync.sh` puts them there, and the origin nginx serves them at `/replay-player/` and
 * `/replay-assets/` from the same root (`deploy/nginx/hearthpulse-replay-3d.conf`). Keep the default and nginx's `root`
 * equal; the variables exist for another host and for tests.
 */
export const REPLAY_3D_ROOT = '/var/www/koloda/data/www/hs-arena.ru/shared/replay-3d';

export type Replay3dDirs = { player: string; assets: string };

export function replay3dDirs(env: Record<string, string | undefined> = process.env): Replay3dDirs {
  return {
    player: env.REPLAY_PLAYER_DIR || join(REPLAY_3D_ROOT, 'replay-player'),
    assets: env.REPLAY_ASSETS_DIR || join(REPLAY_3D_ROOT, 'replay-assets'),
  };
}

/** The player's own rule for a build folder name (hearthpulse-replay `packages/player/src/load/pack.ts`). */
const BUILD = /^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/;
const MAX_CURRENT_BYTES = 4096;

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Read one bounded snapshot. The sync job publishes by atomic rename while requests are in flight. */
async function currentBuild(path: string): Promise<unknown> {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const file = await open(path, flags);
  try {
    if (!(await file.stat()).isFile()) return null;
    const bytes = Buffer.alloc(MAX_CURRENT_BYTES + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await file.read(bytes, used, bytes.length - used, null);
      if (bytesRead === 0) break;
      used += bytesRead;
    }
    if (used > MAX_CURRENT_BYTES) return null;
    return (JSON.parse(bytes.toString('utf8', 0, used)) as { build?: unknown } | null)?.build;
  } finally {
    await file.close();
  }
}

/**
 * True when both halves are on the server: the player's `app.html`, and a pack whose `current.json` names a build
 * folder with its `manifest.json`. Anything missing or malformed is false, and the page stays 2D.
 */
export async function replay3dFilesReady(dirs: Replay3dDirs): Promise<boolean> {
  if (!(await isFile(join(dirs.player, 'app.html')))) return false;
  let build: unknown;
  try {
    build = await currentBuild(join(dirs.assets, 'current.json'));
  } catch {
    return false;
  }
  return typeof build === 'string' && BUILD.test(build) && isFile(join(dirs.assets, build, 'manifest.json'));
}

/** A pack synced or removed shows on the page within this time, without a restart. */
export const REPLAY_3D_CHECK_MS = 60_000;

let checked: { at: number; ready: Promise<boolean> } | undefined;

/** `replay3dFilesReady` of the configured folders, read at most once a minute per process. */
export function replay3dReady(now = Date.now()): Promise<boolean> {
  if (!checked || now - checked.at >= REPLAY_3D_CHECK_MS) {
    checked = { at: now, ready: replay3dFilesReady(replay3dDirs()).catch(() => false) };
  }
  return checked.ready;
}
