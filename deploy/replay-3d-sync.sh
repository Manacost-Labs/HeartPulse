#!/usr/bin/env bash
# Uploads the 3D replay player (a hearthpulse-replay `packages/player/dist`) and
# its asset pack (one build folder of hs-assets) to the origin, where nginx
# serves them at /replay-player/ and /replay-assets/ and the /replay/<id> page
# shows the player once both are there. Run it from the machine that built
# them; neither half is ever in git or in a release. docs/runbooks/replay-3d.md
#
#   REPLAY_3D_SSH=koloda@origin deploy/replay-3d-sync.sh \
#     --player ../hearthpulse-replay/packages/player/dist \
#     --pack ../hs-assets/37.2.2.260747 [--prune 2] [--dry-run]
#
# Order keeps every visitor on a whole pair: a new build folder and the new
# hashed bundles go up first under names nobody requests yet, then `app.html`,
# then `current.json` switches the pack. A build folder is named
# `<build>-<first 8 of sha256(manifest.json)>`; the manifest lists every file's
# sha256, so the name changes whenever any file does, and nginx may mark the
# folder immutable. Files unchanged since the previous build are hard links
# (`--link-dest`), so a new build costs only what changed.
#
# Environment:
#   REPLAY_3D_SSH          ssh target, e.g. koloda@arena.hs-manacost.ru (required)
#   REPLAY_3D_REMOTE_ROOT  default /var/www/koloda/data/www/hs-arena.ru/shared/replay-3d
#                          (nginx `root` and REPLAY_3D_ROOT of the page must match)
#   REPLAY_3D_SSH_OPTS     extra ssh options, e.g. "-i ~/.ssh/origin -p 22"
set -euo pipefail

usage() {
  sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
}

player=''
pack=''
previous=''
remote_build=''
assets=''
prune=0
dry_run=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --player) player=${2:?}; shift 2 ;;
    --pack) pack=${2:?}; shift 2 ;;
    --prune) prune=${2:?}; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    -h|--help) usage ;;
    *) echo "Unknown argument: $1" >&2; usage ;;
  esac
done

target=${REPLAY_3D_SSH:-}
remote_root=${REPLAY_3D_REMOTE_ROOT:-/var/www/koloda/data/www/hs-arena.ru/shared/replay-3d}
read -r -a ssh_opts <<< "${REPLAY_3D_SSH_OPTS:-}"
[[ -n "$target" ]] || { echo "REPLAY_3D_SSH is not set" >&2; exit 2; }
[[ -n "$player" || -n "$pack" ]] || { echo "Nothing to sync: pass --player and/or --pack" >&2; exit 2; }
[[ "$prune" =~ ^[0-9]+$ ]] || { echo "--prune takes a number of builds to keep" >&2; exit 2; }
[[ "$remote_root" =~ ^/[A-Za-z0-9._/-]+$ ]] || { echo "Unsafe remote root: $remote_root" >&2; exit 2; }

# The player's own rule for a build folder name (packages/player/src/load/pack.ts).
build_name_ok() { [[ "$1" =~ ^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$ ]]; }

sha256_of() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -c1-64; else shasum -a 256 "$1" | cut -c1-64; fi
}

remote() {
  # The command is built here from checked names on purpose.
  # shellcheck disable=SC2029
  ssh "${ssh_opts[@]}" -o BatchMode=yes "$target" "$@"
}

run() {
  if (( dry_run )); then printf 'dry-run:'; printf ' %q' "$@"; printf '\n'; else "$@"; fi
}

have_rsync=0
if command -v rsync >/dev/null && remote 'command -v rsync >/dev/null'; then have_rsync=1; fi

# Copies the contents of a local folder into a remote one (created if missing).
# rsync when both ends have it; otherwise tar over the same ssh, which cannot
# hard-link unchanged files and so uploads the whole folder.
upload() {
  local from=$1 to=$2 link_dest=${3:-}
  run remote "mkdir -p '$to'"
  if (( have_rsync )); then
    local args=(-rlt --chmod=D755,F644 --partial --stats -e "ssh ${ssh_opts[*]} -o BatchMode=yes")
    [[ -n "$link_dest" ]] && args+=("--link-dest=$link_dest")
    (( dry_run )) && args+=(--dry-run)
    rsync "${args[@]}" "$from/" "$target:$to/"
  else
    (( dry_run )) && { echo "dry-run: tar $from -> $target:$to"; return; }
    tar -C "$from" -cf - . | remote "umask 022 && tar -C '$to' --no-same-owner -xf -"
  fi
}

if [[ -n "$pack" ]]; then
  pack=${pack%/}
  [[ -f "$pack/manifest.json" ]] || { echo "Not a pack build folder (no manifest.json): $pack" >&2; exit 1; }
  local_build=$(basename "$pack")
  remote_build="$local_build-$(sha256_of "$pack/manifest.json" | cut -c1-8)"
  build_name_ok "$remote_build" || { echo "Build name is not one the player accepts: $remote_build" >&2; exit 1; }
  assets="$remote_root/replay-assets"
  previous=$(remote "cat '$assets/current.json' 2>/dev/null" | sed -n 's/.*"build"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' || true)
  if [[ "$previous" == "$remote_build" ]]; then
    echo "Pack $remote_build is already current"
  else
    if remote "test -f '$assets/$remote_build/manifest.json'"; then
      echo "Pack $remote_build is already uploaded"
    else
      link_dest=''
      if [[ -n "$previous" ]] && build_name_ok "$previous" && remote "test -d '$assets/$previous'"; then
        link_dest="../$previous/"
      fi
      echo "Uploading pack $local_build as $remote_build${link_dest:+ (unchanged files linked to $previous)}"
      # Into a staging name first: a folder under the final name is always whole.
      # --link-dest is relative to the destination: the staging folder is a
      # sibling of the previous build.
      upload "$pack" "$assets/.incoming-$remote_build" "$link_dest"
      run remote "mv '$assets/.incoming-$remote_build' '$assets/$remote_build'"
    fi
  fi
fi

if [[ -n "$player" ]]; then
  player=${player%/}
  [[ -f "$player/app.html" && -d "$player/assets" ]] || { echo "Not a player build (no app.html or assets/): $player" >&2; exit 1; }
  dest="$remote_root/replay-player"
  echo "Uploading the player bundles"
  # Hashed bundles never collide, so old ones stay for pages already open.
  upload "$player/assets" "$dest/assets"
  for extra in "$player"/*/; do
    [[ -d "$extra" ]] || continue
    name=$(basename "$extra")
    [[ "$name" == assets ]] || upload "${extra%/}" "$dest/$name"
  done
  echo "Switching app.html"
  if (( dry_run )); then
    echo "dry-run: app.html -> $target:$dest/app.html"
  else
    remote "cat > '$dest/.app.html.new' && chmod 644 '$dest/.app.html.new' && mv '$dest/.app.html.new' '$dest/app.html'" < "$player/app.html"
  fi
fi

if [[ -n "$pack" && "$previous" != "$remote_build" ]]; then
  echo "Switching current.json to $remote_build"
  if (( dry_run )); then
    echo "dry-run: {\"build\":\"$remote_build\"} -> $target:$assets/current.json"
  else
    printf '{"build":"%s"}\n' "$remote_build" |
      remote "cat > '$assets/.current.json.new' && chmod 644 '$assets/.current.json.new' && mv '$assets/.current.json.new' '$assets/current.json'"
  fi
fi

if [[ -n "$pack" ]] && (( prune > 0 )); then
  # Keeps the current build and the newest others up to the given count; a page
  # opened before the switch may still read the previous one.
  echo "Keeping the newest $prune builds"
  run remote "cd '$assets' && ls -1dt -- */ | sed 's#/\$##' | grep -vx '$remote_build' | tail -n +$prune | while read -r old; do rm -rf -- \"\$old\"; done"
fi

echo "Done. The page shows the player within a minute (apps/public-web/lib/replay3dFiles.ts)."
