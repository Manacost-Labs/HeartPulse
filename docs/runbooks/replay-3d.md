# 3D-плеер реплеев: файлы на сервере

How the 3D player of `/replay/<id>` gets to the server, and how to roll it
back. Design: [web replays, «3D-плеер»](../specs/web-replays.md#3d-плеер).

## What is where

Root: `/var/www/koloda/data/www/hs-arena.ru/shared/replay-3d/`.

- Player: hearthpulse-replay `npm run build -w @hearthpulse/player`, the
  folder `packages/player/dist`; on the server `replay-player/`, served at
  `/replay-player/`.
- Pack: one hs-assets build folder (e.g. `37.2.2.260747`); on the server
  `replay-assets/`, served at `/replay-assets/`.

Neither is committed, built in CI or copied by a release. The pack is made
from client files: never put it in git, an artifact or a public bucket other
than this folder. Upload a player and a pack that work together (the player
checks the pack's schema and shows «Пакет ресурсов устарел» otherwise).

## Upload

From the machine with the builds (needs `ssh` to the origin as the site user;
`rsync` on both ends is used when present, else `tar` over ssh):

```bash
REPLAY_3D_SSH=koloda@<origin> deploy/replay-3d-sync.sh \
  --player ../hearthpulse-replay/packages/player/dist \
  --pack ../hs-assets/37.2.2.260747 --dry-run
# then without --dry-run; --prune 2 keeps the current and one previous build
```

The script uploads the build folder as `<build>-<sha256(manifest)[:8]>`
(unchanged files hard-linked to the previous build), then the hashed
bundles, then switches `app.html`, then `current.json`. Re-running it is safe.
The page shows the player within a minute; nothing restarts.

Check:

```bash
# 200 and Cache-Control: no-cache, then {"build":"…-xxxxxxxx"}
curl -sI https://hearthpulse.net/replay-assets/current.json
curl -s https://hearthpulse.net/replay-assets/current.json
# 200 with Content-Security-Policy
curl -sI https://hearthpulse.net/replay-player/app.html
```

Then open any `/replay/<id>/`: the 3D board above the timeline.

## Nginx (once)

- The origin vhost includes `/etc/nginx/snippets/hearthpulse-replay-3d.conf`
  before `arena-html-routing.conf`. On a new host install the replay snippet
  from `deploy/nginx/hearthpulse-replay-3d.conf`. The release manifest covers
  both snippets. The existing origin has served these routes since 2026-12-18
  and supports the previous release as well. Keep the routes in one snippet
  to avoid duplicate locations. Run `nginx -t` before reloading a changed
  vhost. A player or pack sync needs no reload.
- Edges: `deploy/install-hearthpulse-edge-nginx.sh` installs
  `arena-edge-cache-path.conf` (zone `hearthpulse_replay_3d`, 2 GB, nginx
  creates `/var/cache/nginx/hearthpulse-replay-3d`) and
  `hearthpulse-shadow-app.conf`. The edge locations use `gunzip on`: check
  `nginx -V 2>&1 | grep -o with-http_gunzip_module` on each edge first.

## Other folders

The page reads `REPLAY_PLAYER_DIR` and `REPLAY_ASSETS_DIR` (systemd drop-in
for `hs-arena-next`, `Environment=…`); nginx's `root` in both locations and
`REPLAY_3D_REMOTE_ROOT` of the script must point at the same place.

## Turn off or roll back

- Off: remove or rename `replay-player/app.html`; within a minute the page is
  2D only. The frame also hides itself in a browser that cannot play.
- Older pack: write the previous folder name into `current.json`
  (`{"build":"<name>"}`), atomically (`mv` of a temporary file).
- Older player: upload the older `dist` with `--player`; old bundles stay.
