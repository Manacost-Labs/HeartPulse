import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const cache = readFileSync('deploy/nginx/arena-edge-cache-path.conf', 'utf8');
const cdnServer = readFileSync('deploy/nginx/arena-cdn-public-static.conf', 'utf8');
const originRealIp = readFileSync('deploy/nginx/arena-origin-real-ip.conf', 'utf8');

for (const address of ['57.129.183.118', '2001:41d0:801:2000::8de2', '186.246.28.244']) {
  assert.match(originRealIp, new RegExp(`set_real_ip_from ${address.replaceAll('.', '\\.')};`),
    `origin real-IP trust must cover ${address}`);
}

// The OVH London edge (2026-10-20) serves European visitors through Cloudflare geo
// steering; the origin must trust its socket and label its Web Vitals with the
// existing EU region until a dedicated label ships.
const edgeRegionMap = readFileSync('deploy/nginx/arena-edge-region-map.conf', 'utf8');
for (const address of ['57.129.183.118', '2001:41d0:801:2000::8de2']) {
  assert.match(originRealIp, new RegExp(`set_real_ip_from ${address.replaceAll('.', '\\.')};`),
    `origin real-IP trust must cover the EU edge ${address}`);
  assert.match(edgeRegionMap, new RegExp(`${address.replaceAll('.', '\\.')} eu-germany-limburg;`),
    `edge region map must label the EU edge ${address}`);
}

// Limburg was given up in 2026-10 and Moscow went silent on 2026-12-22. Neither address is ours:
// whoever gets it must not be trusted, probed or handed a certificate.
const deployFiles = spawnSync('git', ['ls-files', 'deploy'], { encoding: 'utf8' }).stdout.trim().split('\n')
  .filter(file => existsSync(file));
assert.ok(deployFiles.includes('deploy/nginx/arena-origin-real-ip.conf'));
for (const file of deployFiles) {
  assert.doesNotMatch(readFileSync(file, 'utf8'), /162\.19\.220\.14|2001:41d0:701:1100::709b|194\.67\.92\.242/,
    `${file} must not name an address that is not ours`);
}

assert.doesNotMatch(originRealIp, /^\s*real_ip_header\b/m,
  'the Arena trust list must not override the shared validated CF-Connecting-IP header');

assert.match(cache, /max_size=4g/,
  'the shared cache must leave capacity headroom on the 48 GB Novosibirsk edge');
assert.match(cache, /inactive=7d/,
  'inactive cache entries must age out before filling the smallest edge');

assert.match(cdnServer, /gzip on;/);
assert.match(cdnServer, /gzip_vary on;/);
assert.match(cdnServer, /gzip_types[^;]*application\/javascript/,
  'the CDN hostname must compress JavaScript when public assets are enabled');

console.log('edge CDN operational contracts passed');

// Every managed edge file that proxies to the origin must find the upstream in
// the managed files themselves: until 2026-10-27 it lived only in the hand-made
// hs-arena.ru vhost, and retiring that vhost failed `nginx -t` on both edges.
const managedEdgeFiles = [
  'deploy/nginx/arena-edge-cache-path.conf',
  'deploy/nginx/arena-edge-static-cache.conf',
  'deploy/nginx/hearthpulse-shadow-app.conf',
  'deploy/nginx/hearthpulse-shadow-cdn.conf',
  'deploy/nginx/hearthpulse-legacy-hs-arena.conf',
].map(file => readFileSync(file, 'utf8'));
const upstreamDeclarations = managedEdgeFiles.join('\n').match(/^upstream hs_arena_origin \{/gm) ?? [];
assert.equal(upstreamDeclarations.length, 1, 'the managed edge files must declare upstream hs_arena_origin exactly once');
assert.match(cache, /^upstream hs_arena_origin \{[^}]*server 127\.0\.0\.1:18443 [^}]*server 127\.0\.0\.1:18444 [^}]*server 127\.0\.0\.1:18445 [^}]*\}/m,
  'the origin upstream must use the three edge SSH tunnels');
