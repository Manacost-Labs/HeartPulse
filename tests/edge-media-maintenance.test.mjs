import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(new URL('..', import.meta.url).pathname);
const syncScript = join(root, 'deploy/arena-card-image-sync.sh');
const warmScript = join(root, 'deploy/warm-arena-public-resources.sh');
const warm = readFileSync(warmScript, 'utf8');
const sync = readFileSync(syncScript, 'utf8');

assert.doesNotMatch(warm, /arena\.hs-manacost\.ru/,
  'the warm must target the active public hosts, not the retired redirect host');
assert.match(warm, /--resolve "\$\{site_host\}:443:\$\{edge_ip\}"/,
  'every warm request must be pinned to the edge being warmed');
assert.doesNotMatch(warm, /--location/,
  'a redirect must be reported as a failure instead of being followed to another edge');
assert.match(warm, /_client-reference-manifest\.js/,
  'the warm must cover the hashed Next.js assets of the current build');
assert.match(warm, /api\/card-image\/\\\\1\/\\\\2\.webp\?v=\$\{card_version\}/,
  'card images must be warmed through the CDN with the canonical cache version');
assert.match(warm, /deadline_seconds="\$\{ARENA_WARM_DEADLINE_SECONDS:-2400\}"/,
  'the warm must finish with a report before the 45-minute unit timeout');
assert.doesNotMatch(sync, /162\.19\.220\.14/,
  'card image topology must come from the root-managed edge configuration');
assert.match(sync, /ARENA_STATIC_EDGE_SPECS/,
  'card images must follow the same edge topology as the frontend sync');

for (const unit of ['arena-public-resource-warm-ru-novosibirsk', 'arena-public-resource-warm-eu-london']) {
  const service = readFileSync(join(root, `deploy/systemd/${unit}.service`), 'utf8');
  assert.match(service, /TimeoutStartSec=45min/, `${unit} must keep a bounded run time`);
  assert.match(service, /ExecStart=\/usr\/local\/sbin\/warm-arena-public-resources \d+\.\d+\.\d+\.\d+$/m,
    `${unit} must name the edge it warms`);
  const timer = readFileSync(join(root, `deploy/systemd/${unit}.timer`), 'utf8');
  assert.match(timer, /^OnCalendar=/m, `${unit} must survive a daemon-reload after a boot`);
  assert.doesNotMatch(timer, /^On(?:Boot|UnitInactive)Sec=/m);
}
assert.match(readFileSync(join(root, 'deploy/systemd/arena-card-image-sync.service'), 'utf8'), /TimeoutStartSec=/,
  'the card image sync must not hang on an unreachable edge');

const fixture = mkdtempSync(join(tmpdir(), 'arena-edge-media-maintenance-'));
try {
  // A quarantined edge is skipped before any network access.
  const quarantine = join(fixture, 'monitor.env');
  writeFileSync(quarantine, 'HEARTHPULSE_MONITOR_QUARANTINED_REGIONS=novosibirsk\n');
  const skipped = spawnSync('bash', [warmScript, '186.246.28.244'], {
    encoding: 'utf8',
    env: { ...process.env, ARENA_WARM_QUARANTINE_FILE: quarantine, ARENA_WARM_STATE_ROOT: join(fixture, 'state') },
  });
  assert.equal(skipped.status, 0, skipped.stderr);
  assert.match(skipped.stdout, /edge=ru-novosibirsk is quarantined/);
  const unsupported = spawnSync('bash', [warmScript, '203.0.113.9'], { encoding: 'utf8' });
  assert.equal(unsupported.status, 2, 'an unknown edge must be rejected');
  assert.equal(spawnSync('bash', [warmScript], { encoding: 'utf8' }).status, 2, 'an edge must be named');

  // The card sync contacts only the configured edges.
  const bin = join(fixture, 'bin');
  const release = join(fixture, 'release');
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(release, 'build/server'), { recursive: true });
  writeFileSync(join(release, 'build/server/cardImageCache.js'), "export const CARD_IMAGE_CACHE_VERSION = 'card_img_v9_test';\n");
  const calls = join(fixture, 'calls.log');
  for (const tool of ['ssh', 'rsync']) {
    writeFileSync(join(bin, tool), `#!/usr/bin/env bash\nprintf '${tool} %s\\n' "$*" >> '${calls}'\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  const config = join(fixture, 'edge-static-sync.conf');
  writeFileSync(config, 'ARENA_STATIC_EDGE_SPECS=(\n  "root@edge-a.test|/dev/null"\n)\n');
  const synced = spawnSync('bash', [syncScript], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      ARENA_CARD_IMAGE_SYNC_CONFIG: config,
      ARENA_CARD_IMAGE_RELEASE_ROOT: release,
      ARENA_CARD_IMAGE_SOURCE_ROOT: fixture,
    },
  });
  assert.equal(synced.status, 0, synced.stderr);
  assert.match(synced.stdout, /Card images already current on root@edge-a\.test/);
  const log = readFileSync(calls, 'utf8');
  assert.match(log, /root@edge-a\.test sudo \/usr\/local\/sbin\/activate-arena-card-images prepare 'card_img_v9_test'/);
  assert.doesNotMatch(log, /162\.19\.220\.14/, 'a removed edge must not be contacted');

  // A failing best-effort edge is logged and recorded but never fails the run.
  const failingBin = join(fixture, 'failing-bin');
  mkdirSync(failingBin, { recursive: true });
  writeFileSync(join(failingBin, 'ssh'),
    `#!/usr/bin/env bash\nprintf 'ssh %s\\n' "$*" >> '${calls}'\n[[ "$*" == *edge-eu.test* ]] && exit 255\nexit 0\n`);
  chmodSync(join(failingBin, 'ssh'), 0o755);
  const optional = join(fixture, 'optional.conf');
  writeFileSync(optional, 'ARENA_CARD_IMAGE_OPTIONAL_EDGE_SPECS=(\n  "debian@edge-eu.test|/dev/null"\n)\n');
  const statusDir = join(fixture, 'status');
  const bestEffort = spawnSync('bash', [syncScript], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${failingBin}:${bin}:${process.env.PATH}`,
      ARENA_CARD_IMAGE_SYNC_CONFIG: config,
      ARENA_CARD_IMAGE_OPTIONAL_CONFIG: optional,
      ARENA_CARD_IMAGE_STATUS_DIR: statusDir,
      ARENA_CARD_IMAGE_RELEASE_ROOT: release,
      ARENA_CARD_IMAGE_SOURCE_ROOT: fixture,
    },
  });
  assert.equal(bestEffort.status, 0, 'a best-effort edge must not fail the sync');
  assert.match(bestEffort.stderr, /Best-effort card image edge failed and is not counted: debian@edge-eu\.test/);
  assert.match(readFileSync(join(statusDir, 'debian@edge-eu.test.status'), 'utf8'), /^failed card_img_v9_test /);
  assert.match(readFileSync(join(statusDir, 'root@edge-a.test.status'), 'utf8'), /^ok card_img_v9_test /);

  writeFileSync(config, 'ARENA_STATIC_EDGE_SPECS=()\n');
  const empty = spawnSync('bash', [syncScript], {
    encoding: 'utf8',
    env: { ...process.env, ARENA_CARD_IMAGE_SYNC_CONFIG: config, ARENA_CARD_IMAGE_RELEASE_ROOT: release },
  });
  assert.equal(empty.status, 2, 'an empty topology must fail instead of reporting success');

  // The warm list: data API pictures on the current origin go through the
  // resource proxy, and a bare `/uploads/…` path from page data is not
  // requested from the site, which only serves its own `/uploads/admin/`.
  const warmBin = join(fixture, 'warm-bin');
  const serverData = join(fixture, 'server-data');
  const warmRelease = join(fixture, 'warm-release');
  mkdirSync(warmBin, { recursive: true });
  mkdirSync(serverData, { recursive: true });
  for (const folder of ['ad', 'archetype-art', 'auth-icons', 'bg-legacy', 'class_icon', 'constructed-filter-icons',
    'generated', 'main_assets', 'site-icons', 'source-logos', 'wallpaper']) {
    mkdirSync(join(warmRelease, 'dist', folder), { recursive: true });
  }
  writeFileSync(join(serverData, 'cards.json'), JSON.stringify({
    current: 'https://api.kolodahearthstone.com/uploads/constructed-related/CORE_EX1_284.png',
    retired: 'https://db.kolodahs.ru/uploads/cards/BG28_300.png',
  }));
  writeFileSync(join(warmBin, 'curl'), `#!/usr/bin/env bash
url="\${@: -1}"
case "$url" in
  */favicon.ico) printf 200 ;;
  */sitemaps/static.xml) printf '<urlset><url><loc>https://hearthpulse.net/standard/cards/</loc></url></urlset>' ;;
  */standard/cards/) printf '%s' '<img src="/uploads/card-history-media/abc.png"><img src="/uploads/admin/cover.webp"><img src="/api/public-resource/db/uploads/art/BG28_300.jpg?width=96">' ;;
  */api/bg/library/public/listing) printf '%s' '{"kinds":[{"kind":"minions"},{"kind":"trinkets"},{"kind":"../x"}]}' ;;
  */api/bg/library/public/listing/minions) printf '%s' '{"items":[{"cardId":"BG_T1"}]}' ;;
  */api/bg/library/public/listing/trinkets) printf '%s' '{"items":[{"cardId":"BG_X2"},{"cardId":"bad id"}]}' ;;
esac
`);
  chmodSync(join(warmBin, 'curl'), 0o755);
  const warmState = join(fixture, 'warm-state');
  const dryRunEnv = {
    ...process.env,
    PATH: `${warmBin}:${process.env.PATH}`,
    ARENA_WARM_DRY_RUN: '1',
    ARENA_WARM_RELEASE_ROOT: warmRelease,
    ARENA_WARM_SERVER_DATA: serverData,
    ARENA_WARM_STATE_ROOT: warmState,
    ARENA_WARM_QUARANTINE_FILE: join(fixture, 'absent.env'),
  };
  const dryRun = spawnSync('bash', [warmScript, '57.129.183.118'], { encoding: 'utf8', env: dryRunEnv });
  assert.equal(dryRun.status, 0, dryRun.stderr + dryRun.stdout);
  const [run] = readdirSync(join(warmState, 'eu-london/runs'));
  const listed = ['fast.txt', 'priority.txt', 'media.txt']
    .flatMap(file => readFileSync(join(warmState, 'eu-london/runs', run, file), 'utf8').trim().split('\n'))
    .map(line => line.replaceAll('\t', ''))
    .sort();
  assert.deepEqual(listed, [
    'hearthpulse.net/api/public-resource/db/uploads/art/BG28_300.jpg?width=96',
    'hearthpulse.net/api/public-resource/db/uploads/cards/BG28_300.png',
    // The library tiles: the catalog's picture for minions and spells, HearthstoneJSON's for the other kinds.
    'hearthpulse.net/api/public-resource/db/uploads/cards/BG_T1.png?width=240&quality=82&format=webp',
    'hearthpulse.net/api/public-resource/db/uploads/cards/BG_T1.png?width=480&quality=82&format=webp',
    'hearthpulse.net/api/public-resource/db/uploads/constructed-related/CORE_EX1_284.png',
    'hearthpulse.net/api/public-resource/hsjson/v1/bgs/latest/ruRU/512x/BG_X2.png?width=240&quality=82&format=webp',
    'hearthpulse.net/api/public-resource/hsjson/v1/bgs/latest/ruRU/512x/BG_X2.png?width=480&quality=82&format=webp',
    'hearthpulse.net/uploads/admin/cover.webp',
  ]);
  const priority = readFileSync(join(warmState, 'eu-london/runs', run, 'priority.txt'), 'utf8');
  assert.match(priority, /art\/BG28_300\.jpg\?width=96/, 'the pictures found on the pages go first');

  // A picture warmed within three days is skipped (the edge still has it); an older record is warmed again.
  const now = Math.floor(Date.now() / 1000);
  writeFileSync(join(warmState, 'eu-london/warmed-media.tsv'), [
    `${now - 60}\thearthpulse.net\t/api/public-resource/db/uploads/constructed-related/CORE_EX1_284.png`,
    `${now - 5 * 86400}\thearthpulse.net\t/api/public-resource/db/uploads/cards/BG28_300.png`,
  ].join('\n') + '\n');
  const second = spawnSync('bash', [warmScript, '57.129.183.118'], { encoding: 'utf8', env: dryRunEnv });
  assert.equal(second.status, 0, second.stderr + second.stdout);
  assert.match(second.stdout, /skipped_recent=1 /);
  const [latest] = readdirSync(join(warmState, 'eu-london/runs')).sort().reverse();
  const media = readFileSync(join(warmState, 'eu-london/runs', latest, 'media.txt'), 'utf8');
  assert.doesNotMatch(media, /CORE_EX1_284/, 'a picture warmed a minute ago waits');
  assert.match(media, /cards\/BG28_300\.png/, 'one warmed five days ago is warmed again');
} finally {
  rmSync(fixture, { recursive: true, force: true });
}

console.log('edge media maintenance contracts passed');
