import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join, relative, resolve } from 'node:path';

const outputArg = process.argv.find(argument => argument.startsWith('--output='));
const shaArg = process.argv.find(argument => argument.startsWith('--sha='));
const output = outputArg ? resolve(outputArg.slice('--output='.length)) : null;
const sha = (shaArg?.slice('--sha='.length) || process.env.RELEASE_SHA || '').trim().toLowerCase();
const nginxContractDefinitions = [
  { source: 'deploy/nginx/hearthpulse-replay-3d.conf', installPath: '/etc/nginx/snippets/hearthpulse-replay-3d.conf', roles: ['origin'] },
  { source: 'deploy/nginx/arena-html-routing.conf', installPath: '/etc/nginx/snippets/arena-html-routing.conf', roles: ['origin'] },
  { source: 'deploy/nginx/arena-seo-map.conf', installPath: '/etc/nginx/conf.d/31-arena-seo-map.conf', roles: ['origin'] },
  { source: 'deploy/nginx/arena-edge-region-map.conf', installPath: '/etc/nginx/conf.d/32-arena-edge-region-map.conf', roles: ['origin'] },
  { source: 'deploy/nginx/arena-origin-real-ip.conf', installPath: '/etc/nginx/conf.d/koloda-ru-proxy-realip.conf', roles: ['origin'] },
  { source: 'deploy/nginx/arena-card-local-maps.conf', installPath: '/etc/nginx/conf.d/31-arena-card-local-maps.conf', roles: ['edge'] },
  { source: 'deploy/nginx/arena-edge-client-region-map.conf', installPath: '/etc/nginx/conf.d/33-arena-edge-client-region-map.conf', roles: ['edge'] },
  { source: 'deploy/nginx/arena-edge-cache-path.conf', installPath: '/etc/nginx/conf.d/34-arena-edge-cache-path.conf', roles: ['edge'] },
  { source: 'deploy/nginx/arena-edge-region-forward.conf', installPath: '/etc/nginx/snippets/arena-edge-region-forward.conf', roles: ['edge'] },
  { source: 'deploy/nginx/arena-edge-static-cache.conf', installPath: '/etc/nginx/snippets/arena-edge-static-cache.conf', roles: ['edge'] },
  { source: 'deploy/nginx/arena-cdn-card-image-cache.conf', installPath: '/etc/nginx/snippets/arena-cdn-card-image-cache.conf', roles: ['edge'] },
  { source: 'deploy/nginx/arena-cdn-public-static.conf', installPath: '/etc/nginx/snippets/arena-cdn-public-static.conf', roles: ['edge'] },
  { source: 'deploy/nginx/hearthpulse-shadow-app.conf', installPath: '/etc/nginx/sites-available/hearthpulse-shadow-app.conf', roles: ['edge'] },
  { source: 'deploy/nginx/hearthpulse-shadow-cdn.conf', installPath: '/etc/nginx/sites-available/hearthpulse-shadow-cdn.conf', roles: ['edge'] },
  { source: 'deploy/nginx/hearthpulse-legacy-hs-arena.conf', installPath: '/etc/nginx/sites-available/hearthpulse-legacy-hs-arena.conf', roles: ['edge'] },
  { source: 'deploy/nginx/arena-legacy-app-redirect.conf', installPath: '/etc/nginx/sites-available/arena.hs-manacost.ru.conf', roles: ['edge'] },
  { source: 'deploy/nginx/arena-legacy-cdn-redirect.conf', installPath: '/etc/nginx/sites-available/cdn.arena.hs-manacost.ru.conf', roles: ['edge'] },
  { source: 'deploy/nginx/arena-canonical-host-redirect.conf', installPath: '/etc/nginx/snippets/arena-canonical-host-redirect.conf', roles: ['origin'] },
  { source: 'deploy/nginx/arena-security-headers.conf', installPath: '/etc/nginx/snippets/arena-security-headers.conf', roles: ['origin'] },
  { source: 'deploy/nginx/hearthpulse-identity-origin-ca.crt', installPath: '/etc/nginx/ssl/hearthpulse-identity-origin-ca.crt', roles: ['edge'] },
];
const nginxContractFiles = nginxContractDefinitions.map(file => file.source);
// `next start` loads next.config.mjs from the release, so every local module
// it imports ships next to it; a missing one stops the public web at boot.
const nextConfigFiles = ['apps/public-web/next.config.mjs', ...[...readFileSync('apps/public-web/next.config.mjs', 'utf8')
  .matchAll(/^import[^;]*?from\s+'\.\/([^']+)'/gm)].map(([, file]) => `apps/public-web/${file}`)];
const systemdFiles = [
  'deploy/hs-arena-next.service',
  'deploy/systemd/hs-arena-card-image-sync.service',
  'deploy/systemd/hs-arena-card-image-sync.timer',
  'deploy/systemd/arena-geodns-monitor.service',
  'deploy/systemd/arena-geodns-monitor.timer',
];
const operationalFiles = [
  'deploy/activate-arena-static.sh',
  'deploy/arena-static-sync.sh',
  'deploy/activate-arena-card-images.sh',
  'deploy/arena-card-image-sync.sh',
  'deploy/monitor-arena-geodns.sh',
  'deploy/monitor-hearthpulse-shadow.sh',
  'deploy/install-hearthpulse-edge-nginx.sh',
  'deploy/deploy-hearthpulse-cert.sh',
  'deploy/systemd/hearthpulse-shadow-monitor.service',
  'deploy/systemd/hearthpulse-shadow-monitor.timer',
  'deploy/sync-hs-arena-ru-cert.sh',
  'deploy/systemd/hs-arena-ru-cert-sync.service',
  'deploy/systemd/hs-arena-ru-cert-sync.timer',
];

if (!output) throw new Error('Usage: node scripts/create-release.mjs --output=/path/to/release --sha=<git-sha>');
if (!/^[a-f0-9]{7,40}$/.test(sha)) throw new Error(`Invalid release SHA: ${sha || 'missing'}`);
if (existsSync(output)) throw new Error(`Release output already exists: ${output}`);

for (const required of [
  'build/server/index.js',
  'build/server/scraper.js',
  'build/server/scraperBrowserRuntime.js',
  'build/server/constructedCardImagePrewarmer.js',
  'dist/index.html',
  'dist/runtime-config.js',
  'dist/sitemap.xml',
  'dist/sitemaps/static.xml',
  'apps/public-web/.next/BUILD_ID',
  ...nextConfigFiles,
  'package.json',
  'package-lock.json',
  'scripts/verify-nginx-contract.mjs',
  ...nginxContractFiles,
  ...systemdFiles,
  ...operationalFiles,
]) {
  if (!existsSync(required)) throw new Error(`Required release input is missing: ${required}`);
}

mkdirSync(output, { recursive: false });
for (const directory of ['build', 'dist', 'public']) cpSync(directory, join(output, directory), { recursive: true });
mkdirSync(join(output, 'apps', 'public-web'), { recursive: true });
for (const file of nextConfigFiles) cpSync(file, join(output, file));
const nextBuildSource = resolve('apps/public-web/.next');
const nextBuildCache = join(nextBuildSource, 'cache');
cpSync(nextBuildSource, join(output, 'apps', 'public-web', '.next'), {
  recursive: true,
  filter: source => source !== nextBuildCache,
});

// Next.js renders every public page. `__APP_RELEASE_SHA__` (apps/public-web/
// next.config.mjs) is inlined as a string literal into client incident reports.
const releaseLiteral = new RegExp(`["'\`]${sha}["'\`]`);
const nextClientChunks = listFiles(join(output, 'apps', 'public-web', '.next', 'static'))
  .filter(file => file.endsWith('.js'));
if (!nextClientChunks.some(file => releaseLiteral.test(readFileSync(join(output, file), 'utf8')))) {
  throw new Error('Next.js client bundle does not contain the release SHA; rebuild with RELEASE_SHA or GITHUB_SHA');
}

mkdirSync(join(output, 'server'), { recursive: true });
cpSync('server/gen_legendary_image.py', join(output, 'server', 'gen_legendary_image.py'));
mkdirSync(join(output, 'scripts'), { recursive: true });
for (const script of [
  'backup-shared-data.sh',
  'verify-backup.sh',
  'restore-backup.sh',
  'replicate-backup.sh',
  'verify-nginx-contract.mjs',
]) {
  cpSync(join('scripts', script), join(output, 'scripts', script));
}
cpSync('package.json', join(output, 'package.json'));
cpSync('package-lock.json', join(output, 'package-lock.json'));
mkdirSync(join(output, 'deploy', 'nginx'), { recursive: true });
for (const file of nginxContractFiles) cpSync(file, join(output, file));
mkdirSync(join(output, 'deploy', 'systemd'), { recursive: true });
for (const file of systemdFiles) cpSync(file, join(output, file));
for (const file of operationalFiles) cpSync(file, join(output, file));

async function sha256(file) {
  const hash = createHash('sha256');
  await new Promise((resolveStream, rejectStream) => {
    const stream = createReadStream(file);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', rejectStream);
    stream.on('end', resolveStream);
  });
  return hash.digest('hex');
}

function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [relative(output, path)];
  });
}

const nextBuildFiles = listFiles(join(output, 'apps', 'public-web', '.next')).sort();

const criticalFiles = [
  'build/server/index.js',
  'build/server/scraper.js',
  'build/server/scraperBrowserRuntime.js',
  'build/server/constructedCardImagePrewarmer.js',
  'dist/index.html',
  'dist/sitemap.xml',
  'dist/sitemaps/static.xml',
  ...nextConfigFiles,
  'package-lock.json',
  'scripts/backup-shared-data.sh',
  'scripts/verify-backup.sh',
  'scripts/restore-backup.sh',
  'scripts/replicate-backup.sh',
  'scripts/verify-nginx-contract.mjs',
  ...nginxContractFiles,
  ...systemdFiles,
  ...operationalFiles,
  ...nextBuildFiles,
];
const checksums = Object.fromEntries(await Promise.all(
  criticalFiles.map(async file => [file, await sha256(join(output, file))]),
));
const packageLockHash = createHash('sha256')
  .update(readFileSync(join(output, 'package-lock.json')))
  .digest('hex');
const nginxContractEntries = nginxContractDefinitions.map(file => ({
  ...file,
  sha256: checksums[file.source],
}));
const nginxContractHash = createHash('sha256')
  .update(nginxContractEntries
    .map(file => `${file.source}\0${file.installPath}\0${file.roles.join(',')}\0${file.sha256}\n`)
    .join(''))
  .digest('hex');

const manifest = {
  schemaVersion: 2,
  sha,
  releaseName: sha,
  createdAt: new Date().toISOString(),
  node: process.version,
  packageLockHash,
  checksums,
  nextWeb: {
    buildId: readFileSync(join(output, 'apps/public-web/.next/BUILD_ID'), 'utf8').trim(),
    fileCount: nextBuildFiles.length,
  },
  nginxContract: {
    schemaVersion: 1,
    hash: nginxContractHash,
    files: nginxContractEntries,
  },
};
writeFileSync(join(output, 'release.json'), `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`release artifact created: ${basename(output)} (${sha})`);
