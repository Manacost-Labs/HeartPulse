import assert from 'node:assert/strict';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer as createHttpServer, request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';

const projectRoot = resolve(new URL('..', import.meta.url).pathname);
const inventory = JSON.parse(readFileSync(
  join(projectRoot, 'src/shared/seo/publicRouteInventory.json'),
  'utf8',
));
const mapSource = readFileSync(join(projectRoot, 'deploy/nginx/arena-seo-map.conf'), 'utf8');
const edgeRegionMapSource = readFileSync(
  join(projectRoot, 'deploy/nginx/arena-edge-region-map.conf'),
  'utf8',
);
const edgeRegionForwardSource = readFileSync(
  join(projectRoot, 'deploy/nginx/arena-edge-region-forward.conf'),
  'utf8',
);
const edgeClientRegionMapSource = readFileSync(
  join(projectRoot, 'deploy/nginx/arena-edge-client-region-map.conf'),
  'utf8',
);
const edgeCachePathSource = readFileSync(
  join(projectRoot, 'deploy/nginx/arena-edge-cache-path.conf'),
  'utf8',
);
const routingSource = readFileSync(join(projectRoot, 'deploy/nginx/arena-html-routing.conf'), 'utf8');
const htmlOwnerFormat = mapSource.match(/log_format arena_html_owner escape=json[\s\S]*?;/)?.[0];
assert.ok(htmlOwnerFormat, 'origin must define a structured HTML owner log');
assert.doesNotMatch(htmlOwnerFormat,
  /\$(?:uri|request_uri|args|http_cookie|http_authorization|http_referer|remote_addr|http_x_forwarded_for)/,
  'HTML ownership evidence must not contain URLs, client addresses, cookies or authorization values');
assert.match(mapSource, /map "\$request_method:\$status:\$sent_http_content_type" \$arena_html_owner_loggable/,
  'only successful HTML requests should enter the ownership log');
assert.match(routingSource, /access_log \/var\/www\/httpd-logs\/arena-html-owner\.log arena_html_owner/,
  'the canonical origin must emit ownership evidence');
const edgeStaticSource = readFileSync(
  join(projectRoot, 'deploy/nginx/arena-edge-static-cache.conf'),
  'utf8',
);
const cdnPublicStaticSource = readFileSync(
  join(projectRoot, 'deploy/nginx/arena-cdn-public-static.conf'),
  'utf8',
);
const cdnCardImageSource = readFileSync(
  join(projectRoot, 'deploy/nginx/arena-cdn-card-image-cache.conf'),
  'utf8',
);

assert.match(edgeCachePathSource, /max_size=4g/,
  'the smallest edge must keep cache capacity below its root filesystem size');
assert.match(edgeCachePathSource, /inactive=7d/,
  'inactive entries must expire within the regional cache budget');
assert.match(edgeCachePathSource, /min_free=8g/,
  'cache eviction must preserve an absolute filesystem reserve');
assert.match(cdnPublicStaticSource, /gzip_types[^;]*application\/javascript/,
  'the CDN server must compress textual frontend assets on every region');
const edgeCardMapSource = readFileSync(
  join(projectRoot, 'deploy/nginx/arena-card-local-maps.conf'),
  'utf8',
);

function parseLocationBlocks(source) {
  const blocks = [];
  const matcher = /location\s+(=|\^~|~\*|~)?\s*(?:"([^"]+)"|([^\s{]+))\s*\{/g;
  for (const match of source.matchAll(matcher)) {
    let depth = 1;
    let cursor = match.index + match[0].length;
    while (cursor < source.length && depth > 0) {
      if (source[cursor] === '{') depth += 1;
      if (source[cursor] === '}') depth -= 1;
      cursor += 1;
    }
    assert.equal(depth, 0, `unclosed nginx location ${match[2]}`);
    blocks.push({
      modifier: match[1] || '',
      pattern: match[2] || match[3],
      body: source.slice(match.index + match[0].length, cursor - 1),
    });
  }
  return blocks;
}

const locations = parseLocationBlocks(routingSource);
const nextAssetsLocation = locations.find(location => location.modifier === '^~' && location.pattern === '/_next/');
assert.ok(nextAssetsLocation, 'Next build assets must have a dedicated route');
assert.match(nextAssetsLocation.body, /gzip on;/, 'Next build assets must be compressed');
assert.match(nextAssetsLocation.body, /gzip_types[^;]*application\/javascript[^;]*text\/css/,
  'Next JavaScript and CSS must be compressed');
const regexLocations = locations
  .filter(location => location.modifier === '~' || location.modifier === '~*')
  .map(location => ({
    ...location,
    regex: new RegExp(location.pattern, location.modifier === '~*' ? 'i' : ''),
  }));

function matchingRegexLocations(pathname) {
  return regexLocations.filter(location => location.regex.test(pathname));
}

function firstMatchingRegexLocation(pathname) {
  return regexLocations.find(location => location.regex.test(pathname));
}

function substituteRouteParameters(route) {
  const defaults = {
    guideSlug: 'guide-1',
    streamerSlug: 'reqvam',
    date: '2026-11-23',
    archetypeId: '123',
    cardId: 'CATA_785',
    dbfId: '76521',
    slugAndDbfId: 'example-76521',
    additionalKind: 'anomalies',
    slug: 'invite_1',
    publicProfileId: '1',
    legacyPublicProfileId: 'p_0123456789abcdefghijkl',
    path: 'legacy/item',
  };
  return route.pattern.replace(/:([A-Za-z][A-Za-z0-9]*)(\*)?/g, (_match, name, catchAll) => {
    if (catchAll) return defaults[name] || 'legacy/item';
    const allowed = route.pathParameters?.[name]?.allowedValues;
    return allowed?.[0] || defaults[name] || 'example';
  });
}

function expectRegexAction(pathname, directive, message) {
  const match = firstMatchingRegexLocation(pathname);
  assert.ok(match?.body.includes(directive),
    `${message}: first matching regex for ${pathname} must contain ${directive}; got ${match?.pattern || 'none'}`);
}

assert.match(routingSource, /error_page\s+404\s+=\s+\/404\.html;/,
  'unknown HTML must use the Next error document and preserve its status');
assert.match(routingSource, /location\s+=\s+\/404\.html\s*\{[^}]*proxy_pass\s+http:\/\/127\.0\.0\.1:4321;/,
  'unknown HTML error document must come from Next');
assert.match(routingSource, /location\s+\/\s*\{[\s\S]*?return\s+404;/,
  'the final prefix location must return a real 404');
assert.doesNotMatch(routingSource, /location\s+\/\s*\{[\s\S]*?try_files[^}]*\/index\.html/,
  'the unknown catch-all must never fall back to the SPA shell');
assert.doesNotMatch(routingSource, /\$http_user_agent|Googlebot|YandexBot/i,
  'HTML routing must not vary content by crawler user-agent');
assert.match(edgeStaticSource, /proxy_cache_valid\s+200\s+301\s+302\s+30d;/,
  'edge proxies may cache successful immutable assets internally');
const edgeLocations = parseLocationBlocks(edgeStaticSource);
const edgeCardImageLocation = edgeLocations.find(location => (
  location.modifier === '^~' && location.pattern === '/api/card-image/'
));
const edgePublicResourceLocation = edgeLocations.find(location => (
  location.modifier === '^~' && location.pattern === '/api/public-resource/'
));
const edgeSitemapLocation = edgeLocations.find(location => (
  location.modifier === '=' && location.pattern === '/sitemap.xml'
));
const edgeRuntimeConfigLocation = edgeLocations.find(location => (
  location.modifier === '=' && location.pattern === '/runtime-config.js'
));
const runtimeConfigLocation = locations.find(location => (
  location.modifier === '=' && location.pattern === '/runtime-config.js'
));
assert.match(runtimeConfigLocation?.body || '', /try_files\s+\$uri\s+=404;/,
  'runtime config must remain a release-owned static file');
assert.match(runtimeConfigLocation?.body || '', /Cache-Control\s+"no-cache, no-store, must-revalidate"\s+always;/,
  'runtime config must be revalidated after every production switch');
assert.doesNotMatch(runtimeConfigLocation?.body || '', /immutable|max-age=2592000/,
  'runtime config must never inherit the generic immutable JavaScript policy');
assert.match(edgeRuntimeConfigLocation?.body || '', /proxy_cache_bypass\s+1;/,
  'regional edges must bypass their immutable asset cache for runtime config');
assert.match(edgeRuntimeConfigLocation?.body || '', /Cache-Control\s+"no-cache, no-store, must-revalidate"\s+always;/,
  'regional edges must preserve the runtime config no-store contract');
assert.doesNotMatch(edgeRuntimeConfigLocation?.body || '', /immutable|max-age=2592000/,
  'regional runtime config must never inherit immutable asset caching');
assert.match(edgeCardImageLocation?.body || '', /try_files\s+\$arena_card_image_blizzard_file\s+@arena_card_image_local_fallback;/,
  'card images must use the local Blizzard mirror before the origin fallback');
assert.match(edgeCardImageLocation?.body || '', /X-Proxy-Cache\s+LOCAL\s+always;/,
  'locally mirrored card images must identify the local delivery path');
const edgeCardOriginLocation = edgeLocations.find(location => (
  location.modifier === '' && location.pattern === '@arena_card_image_origin'
));
assert.match(edgeCardOriginLocation?.body || '', /proxy_cache\s+hs_arena_cache;/,
  'missing local card images must fall back to the regional origin cache');
assert.match(edgeCardOriginLocation?.body || '', /proxy_cache_key\s+"\$scheme:\$request_method:\$host:\$request_uri";/,
  'card-image fallback cache keys must include the immutable source-version query');
assert.doesNotMatch(edgeCardImageLocation?.body || '', /proxy_(?:no_cache|cache_bypass)/,
  'the dedicated card-image edge route must never inherit the generic API bypass');
assert.match(edgeCardMapSource, /\^\/api\/card-image\/\(\[A-Za-z0-9_\]\+\)\/\(thumb\|full\)\\\.webp\$/,
  'the local card-image map must only accept validated card IDs and variants');
assert.match(edgePublicResourceLocation?.body || '', /proxy_cache\s+hs_arena_cache;/,
  'public resources must override the generic API BYPASS location and use the regional cache');
assert.match(edgePublicResourceLocation?.body || '', /proxy_cache_valid\s+200\s+30d;/,
  'complete public-resource responses must use the regional cache');
assert.doesNotMatch(edgePublicResourceLocation?.body || '', /proxy_cache_valid\s+[^;]*206/,
  'partial responses must not share a cache key with complete public resources');
assert.match(edgePublicResourceLocation?.body || '', /proxy_cache_lock\s+on;/,
  'cold public-resource cache misses must be collapsed at each edge');
assert.doesNotMatch(edgePublicResourceLocation?.body || '', /proxy_(?:no_cache|cache_bypass)/,
  'the dedicated public-resource edge route must never inherit the generic API bypass');
assert.doesNotMatch(edgeStaticSource, /proxy_cache_valid\s+404|expires\s+30d/i,
  'edge proxies must not cache missing origin assets');
assert.match(edgeSitemapLocation?.body || '', /@arena_mutable_static_origin/,
  'the dynamic sitemap index must bypass the local static release');
assert.doesNotMatch(edgeSitemapLocation?.body || '', /root\s+\/srv\/arena\/static|X-Proxy-Cache\s+LOCAL/,
  'the dynamic sitemap index must preserve the origin XML content type and body');
assert.match(edgeStaticSource, /X-Proxy-Region\s+\$arena_proxy_region\s+always;/,
  'the shared edge contract must expose its configured region');
assert.match(edgeRegionMapSource, /geo\s+\$realip_remote_addr\s+\$arena_edge_socket_region\s*\{/,
  'the origin must first derive the RUM trust path from the immediate proxy socket');
assert.match(edgeRegionMapSource,
  /map\s+"\$arena_edge_socket_region:\$http_x_arena_edge_region"\s+\$arena_edge_region\s*\{/,
  'the origin must only combine an edge label with a trusted socket classification');
assert.match(edgeRegionMapSource, /"origin-tunnel:ru-moscow"\s+ru-moscow;/,
  'the Moscow label must only be accepted through the origin tunnel');
assert.match(edgeRegionMapSource, /"origin-tunnel:ru-novosibirsk"\s+ru-novosibirsk;/,
  'the Novosibirsk label must only be accepted through the origin tunnel');
assert.doesNotMatch(edgeRegionMapSource, /http_x_forwarded_for|proxy_add_x_forwarded_for/i,
  'the RUM region map must never inspect visitor forwarding headers');
assert.match(edgeRegionForwardSource,
  /proxy_set_header\s+X-Arena-Edge-Region\s+\$arena_proxy_region;/,
  'every edge must overwrite a browser-provided region before proxying');
assert.doesNotMatch(edgeRegionForwardSource, /\$http_x_arena_edge_region|X-Forwarded-For/i,
  'the edge region label must never derive from a browser forwarding header');
assert.match(edgeClientRegionMapSource,
  /geoip2\s+\/var\/lib\/GeoIP\/dbip-country-lite\.mmdb\s*\{/,
  'the edge must derive coarse geography from the managed DB-IP database');
assert.match(edgeClientRegionMapSource,
  /\$arena_geoip_country\s+source=\$remote_addr\s+country\s+iso_code;/,
  'the client country must use the immediate browser socket');
assert.match(edgeClientRegionMapSource,
  /\$arena_geoip_continent\s+source=\$remote_addr\s+continent\s+code;/,
  'the client continent must use the immediate browser socket');
assert.match(edgeClientRegionMapSource, /~\^RU:\s+russia;/,
  'Russia must remain separate from the wider European metric region');
for (const [continent, region] of [
  ['EU', 'europe'],
  ['NA', 'north-america'],
  ['SA', 'south-america'],
  ['AS', 'asia'],
  ['OC', 'oceania'],
  ['AF', 'africa'],
]) {
  assert.ok(edgeClientRegionMapSource.includes(`~^[A-Z][A-Z]:${continent}$ ${region};`),
    `${continent} must map to the bounded ${region} metric label`);
}
assert.match(edgeRegionForwardSource,
  /proxy_set_header\s+X-Arena-Client-Region\s+\$arena_proxy_client_region;/,
  'every edge must overwrite a browser-provided client region before proxying');
assert.doesNotMatch(edgeRegionForwardSource, /\$http_x_arena_client_region/i,
  'the forwarded client region must never reuse the browser header');
assert.match(edgeRegionMapSource,
  /map\s+"\$arena_edge_socket_region:\$http_x_arena_client_region"\s+\$arena_client_region\s*\{/,
  'the origin must combine a coarse client label with its trusted edge socket');

for (const prefix of ['/assets/', '/fonts/']) {
  assert.match(cdnPublicStaticSource, new RegExp(`location \\^~ ${prefix.replaceAll('/', '\\/')} \\{[\\s\\S]*?limit_except GET HEAD`),
    `${prefix} must allow only public read methods on the CDN hostname`);
}
assert.match(cdnPublicStaticSource, /proxy_set_header\s+Cookie\s+"";/,
  'public static misses must not forward browser cookies');
assert.match(cdnPublicStaticSource, /proxy_set_header\s+Authorization\s+"";/,
  'public static misses must not forward authorization credentials');
assert.match(cdnPublicStaticSource, /Access-Control-Allow-Origin\s+"https:\/\/arena\.hs-manacost\.ru"/,
  'cross-origin modules and fonts must be readable only by the Arena application');
assert.doesNotMatch(cdnPublicStaticSource, /runtime-config|location\s+[^\n{]*\/api(?:\/|\s|\$)/,
  'runtime configuration and API paths must stay outside the public CDN allowlist');
assert.doesNotMatch(cdnPublicStaticSource, /proxy_cache_key[^;]*(?:\$args|\$request_uri)/,
  'arbitrary query strings must not create unbounded public static cache keys');

const cdnCardLocations = parseLocationBlocks(cdnCardImageSource);
const cdnCardImageLocation = cdnCardLocations.find(location => (
  location.modifier === '^~' && location.pattern === '/api/card-image/'
));
const cdnCardTimewebLocation = cdnCardLocations.find(location => (
  location.modifier === '' && location.pattern === '@arena_cdn_card_image_timeweb'
));
const cdnCardOriginLocation = cdnCardLocations.find(location => (
  location.modifier === '' && location.pattern === '@arena_cdn_card_image_origin'
));
assert.match(cdnCardImageLocation?.body || '', /limit_except\s+GET\s+HEAD/,
  'the CDN card route must remain public read-only');
assert.match(cdnCardImageLocation?.body || '',
  /try_files\s+\$arena_card_image_blizzard_file\s+@arena_cdn_card_image_local_fallback;/,
  'the CDN hostname must use its synchronized Blizzard mirror before Timeweb');
assert.match(cdnCardImageLocation?.body || '', /X-Proxy-Cache\s+LOCAL\s+always;/,
  'locally mirrored CDN cards must expose the LOCAL delivery path');
assert.match(cdnCardTimewebLocation?.body || '',
  /proxy_pass\s+https:\/\/xa3umh5n3j\.cdn\.twcstorage\.ru;/,
  'a local CDN miss must retain Timeweb as the first remote fallback');
assert.match(cdnCardTimewebLocation?.body || '',
  /error_page\s+404\s+500\s+502\s+503\s+504\s+=\s+@arena_cdn_card_image_origin;/,
  'Timeweb misses and failures must fall back to the Arena origin without a browser retry');
assert.match(cdnCardTimewebLocation?.body || '', /proxy_cache_key\s+"\$request_method:\$request_uri";/,
  'remote CDN fallback keys must retain the immutable image-version query');
assert.match(cdnCardTimewebLocation?.body || '', /proxy_set_header\s+Cookie\s+"";/,
  'card-image CDN misses must not forward browser cookies');
assert.match(cdnCardTimewebLocation?.body || '', /proxy_set_header\s+Authorization\s+"";/,
  'card-image CDN misses must not forward authorization credentials');
assert.match(cdnCardOriginLocation?.body || '', /proxy_pass\s+https:\/\/arena\.hs-manacost\.ru;/,
  'the terminal card-image fallback must use the canonical public origin');

for (const machinePath of ['/sitemap.xml', '/sitemaps/static.xml', '/sitemaps/standard-cards.xml']) {
  const exact = locations.find(location => location.modifier === '=' && location.pattern === machinePath);
  assert.match(exact?.body || '', /proxy_pass\s+http:\/\/127\.0\.0\.1:3101;/,
    `${machinePath} must use the runtime sitemap resolver`);
  assert.match(exact?.body || '', /proxy_intercept_errors\s+off;/,
    `${machinePath} must preserve runtime status and cache validators`);
  assert.doesNotMatch(exact?.body || '', /try_files|add_header\s+Cache-Control/i,
    `${machinePath} must never fall back to a static or SPA response`);
}
const unknownSitemaps = locations.find(location => location.modifier === '^~' && location.pattern === '/sitemaps/');
assert.match(unknownSitemaps?.body || '', /proxy_pass\s+http:\/\/127\.0\.0\.1:3101;/,
  'unknown sitemap segments must reach the authoritative 404 resolver');
assert.match(unknownSitemaps?.body || '', /proxy_intercept_errors\s+off;/,
  'unknown sitemap 404 responses must pass through nginx');
assert.match(routingSource, /location\s+~\s+\^\/\(robots\\\.txt\|llms\\\.txt\|[0-9a-f]{32}\\\.txt\)\$/,
  'robots and llms controls remain strict static files');
assert.doesNotMatch(routingSource, /location\s+~[^\n]*sitemap\\\.xml[^\n]*\{[\s\S]*?try_files\s+\$uri/,
  'sitemap.xml must no longer be served as a build-time static URL set');

for (const path of ['/api', '/api/health/ready', '/health/live', '/metrics']) {
  if (path === '/api') {
    const exact = locations.find(location => location.modifier === '=' && location.pattern === '/api');
    assert.match(exact?.body || '', /proxy_pass\s+http:\/\/127\.0\.0\.1:3101;/, `${path} proxy`);
  } else {
    const prefix = locations.find(location => location.modifier === '^~'
      && path.startsWith(location.pattern));
    const exact = locations.find(location => location.modifier === '=' && location.pattern === path);
    assert.match(prefix?.body || exact?.body || '', /proxy_pass\s+http:\/\/127\.0\.0\.1:3101;/,
      `${path} must bypass HTML routing`);
  }
  const technicalLocation = path === '/api'
    ? locations.find(location => location.modifier === '=' && location.pattern === '/api')
    : locations.find(location => location.modifier === '^~' && path.startsWith(location.pattern))
      || locations.find(location => location.modifier === '=' && location.pattern === path);
  if (path.startsWith('/api/')) {
    assert.match(technicalLocation?.body || '', /X-Robots-Tag\s+\$arena_api_robots\s+always;/,
      `${path} must use the path-aware API robots policy`);
  } else {
    assert.match(technicalLocation?.body || '', /X-Robots-Tag\s+"noindex, nofollow"\s+always;/,
      `${path} must be server-side noindex for every upstream status`);
  }
  assert.match(technicalLocation?.body || '', /arena-security-headers\.conf/,
    `${path} must retain the shared security headers when adding robots policy`);
}
assert.match(mapSource, /map\s+\$uri\s+\$arena_api_robots\s*\{/,
  'API indexing must be classified from the normalized request path');
assert.match(mapSource,
  /~\^\/api\/\(\?:article-cover\$\|card-image\/\|public-resource\/\)\s+"";/,
  'only the closed public-media route list may suppress the noindex header');
assert.match(mapSource,
  /map\s+\$uri\s+\$arena_api_robots\s*\{[\s\S]*?default\s+"noindex, nofollow";/,
  'all unclassified API responses must remain noindex');
for (const apiLocation of locations.filter(location => (
  (location.modifier === '=' && location.pattern === '/api')
  || (location.modifier === '^~' && location.pattern === '/api/')
))) {
  assert.match(apiLocation.body, /proxy_set_header\s+X-Arena-Edge-Region\s+\$arena_edge_region;/,
    `${apiLocation.pattern} must overwrite the client region with the trusted origin map`);
  assert.match(apiLocation.body, /proxy_set_header\s+X-Arena-Client-Region\s+\$arena_client_region;/,
    `${apiLocation.pattern} must pass the trusted coarse client region`);
}

for (const path of ['/assets/app.js', '/uploads/example.png']) {
  const prefix = locations.find(location => location.modifier === '^~'
    && path.startsWith(location.pattern));
  assert.match(prefix?.body || '', /try_files\s+\$uri\s+=404;/, `${path} must stay a strict static file`);
}
assert.match(routingSource, /location\s+~\*\s+\\\.\(\?:css\|js[\s\S]*?try_files\s+\$uri\s+=404;/,
  'unknown paths with a file extension must never receive index.html');
const yandexVerification = locations.find(location => location.modifier === '='
  && location.pattern === '/yandex_eaea2c59052dad81.html');
assert.equal(existsSync(join(projectRoot, 'public/yandex_eaea2c59052dad81.html')), true,
  'the repository verification document must exist');
assert.match(yandexVerification?.body || '', /try_files\s+\$uri\s+=404;/,
  'the Yandex verification document must bypass the HTML 404 catch-all');

for (const removed of ['/decks', '/decks/legacy/item', '/jobs', '/jobs/archive', '/standard/patches', '/standard/patches/', '/standard/patches/?version=37.2.0']) {
  expectRegexAction(removed, 'return 410;', 'removed route');
  const location = firstMatchingRegexLocation(removed);
  assert.match(location?.body || '', /X-Robots-Tag\s+"noindex, nofollow"\s+always;/,
    `${removed} must be noindex`);
}

const adminRedirect = locations.find(location => location.modifier === '=' && location.pattern === '/admin');
const adminDocument = locations.find(location => location.modifier === '=' && location.pattern === '/admin/');
for (const location of [adminRedirect, adminDocument]) {
  assert.match(location?.body || '', /X-Robots-Tag\s+"noindex, nofollow"\s+always;/,
    'admin responses must carry a server-side noindex header');
}
assert.match(adminRedirect?.body || '', /return\s+301\s+\/admin\/\$is_args\$args;/,
  'admin slash normalization must preserve the query string in one redirect');
assert.match(adminDocument?.body || '', /proxy_pass\s+http:\/\/127\.0\.0\.1:4321;/,
  'canonical admin route must use Next');
assert.match(adminDocument?.body || '', /proxy_set_header\s+Cookie\s+\$http_cookie;/,
  'canonical admin route must forward the session cookie');
assert.match(adminDocument?.body || '', /Cache-Control\s+"no-cache, no-store, must-revalidate"\s+always;/,
  'admin HTML must never be cached');
assert.match(adminDocument?.body || '', /proxy_intercept_errors\s+off;/,
  'admin errors must preserve their upstream status');

const deckBuilderRedirect = locations.find(location => location.modifier === '=' && location.pattern === '/deck-builder');
const deckBuilderDocument = locations.find(location => location.modifier === '=' && location.pattern === '/deck-builder/');
for (const location of [deckBuilderRedirect, deckBuilderDocument]) {
  assert.match(location?.body || '', /X-Robots-Tag\s+"noindex, nofollow"\s+always;/,
    'deck-builder responses must carry a server-side noindex header');
}
assert.match(deckBuilderRedirect?.body || '', /return\s+301\s+\/deck-builder\/\$is_args\$args;/,
  'deck-builder slash normalization must preserve the query string in one redirect');
assert.match(deckBuilderDocument?.body || '', /proxy_pass\s+http:\/\/127\.0\.0\.1:4321;/,
  'canonical deck-builder route must use Next');
assert.match(deckBuilderDocument?.body || '', /proxy_set_header\s+Cookie\s+\$http_cookie;/,
  'canonical deck-builder route must forward the administrator session');
assert.match(deckBuilderDocument?.body || '', /Cache-Control\s+"no-cache, no-store, must-revalidate"\s+always;/,
  'deck-builder HTML must never be cached');
assert.match(deckBuilderDocument?.body || '', /proxy_intercept_errors\s+off;/,
  'deck-builder errors must preserve their upstream status');

const archetypesRedirect = locations.find(location => location.modifier === '=' && location.pattern === '/archetypes');
const archetypesDocument = locations.find(location => location.modifier === '=' && location.pattern === '/archetypes/');
const archetypesDetailRedirect = locations.find(location => location.pattern === '^/archetypes/(?:[1-9][0-9]*|wild)$');
const archetypesDetailDocument = locations.find(location => location.pattern === '^/archetypes/(?:[1-9][0-9]*|wild)/$');
for (const location of [archetypesRedirect, archetypesDocument, archetypesDetailRedirect, archetypesDetailDocument]) {
  assert.match(location?.body || '', /X-Robots-Tag\s+"noindex, nofollow"\s+always;/,
    'private archetype routes must remain noindex');
  assert.match(location?.body || '', /Cache-Control\s+"no-cache, no-store, must-revalidate"\s+always;/,
    'private archetype routes must never be cached');
}
for (const location of [archetypesDocument, archetypesDetailDocument]) {
  assert.match(location?.body || '', /proxy_pass\s+http:\/\/127\.0\.0\.1:4321;/,
    'archetype documents must use Next');
  assert.match(location?.body || '', /proxy_set_header\s+Cookie\s+\$http_cookie;/,
    'archetype documents must forward the administrator session');
  assert.match(location?.body || '', /proxy_intercept_errors\s+off;/,
    'archetype errors must preserve their upstream status');
}

const authQueryPolicy = inventory.queryPolicies.find(policy => policy.id === 'auth-state');
const adminQueryPolicy = inventory.queryPolicies.find(policy => policy.id === 'admin-state');
assert.match(mapSource, /map\s+\$request_uri\s+\$arena_auth_query_robots\s*\{/,
  'the query policy must use the immutable original URI, not an internally rewritten $uri');
const queryMapRules = [...mapSource.matchAll(/~\*([^\s]+)\s+"(noindex, (?:no)?follow)";/g)]
  .map(match => ({ regex: new RegExp(match[1], 'i'), robots: match[2] }));
assert.ok(queryMapRules.length >= 3, 'every inventory query-policy family must have a route-aware map rule');

function resolveQueryRobots(requestUri) {
  return queryMapRules.find(rule => rule.regex.test(requestUri))?.robots || '';
}

for (const policy of inventory.queryPolicies) {
  const expectedRobots = policy.indexPolicy === 'noindex-nofollow' ? 'noindex, nofollow' : 'noindex, follow';
  for (const pattern of policy.appliesTo) {
    if (pattern === '/admin') continue; // the admin location has a stronger unconditional nofollow header.
    const route = inventory.routes.find(candidate => candidate.pattern === pattern);
    assert.ok(route, `${policy.id} query route ${pattern} must exist`);
    const path = substituteRouteParameters(route);
    const canonicalPath = path === '/' ? '/' : `${path}/`;
    for (const parameter of policy.parameters) {
      assert.equal(resolveQueryRobots(`${canonicalPath}?${parameter}=example`), expectedRobots,
        `${policy.id}:${parameter} first query parameter`);
      assert.equal(resolveQueryRobots(`${canonicalPath}?utm_source=test&${parameter}=example`), expectedRobots,
        `${policy.id}:${parameter} later query parameter`);
    }
  }
}
for (const parameter of [...authQueryPolicy.parameters, ...adminQueryPolicy.parameters]) {
  assert.ok(mapSource.includes(parameter), `${parameter} must be present in the server-side query map`);
}
assert.equal(resolveQueryRobots('/?utm_source=test'), '', 'ordinary home query must not be noindex by accident');

for (const route of inventory.routes) {
  const path = substituteRouteParameters(route);
  if (route.kind === 'fallback') continue;
  if (route.kind === 'legacy') {
    expectRegexAction(path, 'return 410;', route.id);
    continue;
  }
  if (route.id === 'public-profile-nickname') {
    assert.equal(route.expectedStatus, 301, 'a nickname link redirects permanently to /id/<n>/');
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', route.id);
    const nicknameAlias = firstMatchingRegexLocation(`${path}/`);
    assert.match(nicknameAlias?.body || '', /limit_req zone=arena_public_profiles\b/,
      'nickname lookups share the per-client profile budget');
    assert.match(nicknameAlias?.body || '', /proxy_intercept_errors\s+off;/);
    continue;
  }
  if (route.id === 'standard-meta-legacy-detail') {
    // E9 S3b: the old archetype family is answered by nginx alone, with or without the slash; the
    // runtime checks below pin the target, the query string and the single hop.
    assert.equal(route.expectedStatus, 301, `${route.id} inventory redirect status`);
    expectRegexAction(path, 'return 301', `${route.id} permanent redirect`);
    expectRegexAction(`${path}/`, 'return 301', `${route.id} permanent redirect with the slash`);
    continue;
  }
  if (route.kind === 'external-redirect') {
    // A page moved to another site: nginx only adds the canonical slash (query kept) and hands the slash form to
    // Next.js, whose proxy answers the 301 to `redirectTarget` (apps/public-web/externalRedirects.mjs).
    assert.equal(route.expectedStatus, 301, `${route.id} inventory redirect status`);
    assert.match(route.redirectTarget || '', /^https:\/\/(?!hearthpulse\.net\/)/, `${route.id} leaves the site`);
    expectRegexAction(path, 'return 301', `${route.id} canonical slash`);
    assert.match(firstMatchingRegexLocation(path)?.body || '', /\$uri\/\$is_args\$args;/,
      `${route.id} must keep the query on the slash hop`);
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} reaches the Next.js proxy`);
    continue;
  }
  if (route.kind === 'redirect') {
    assert.equal(route.expectedStatus, 302, `${route.id} inventory redirect status`);
    expectRegexAction(path, 'proxy_pass http://127.0.0.1:3101;', route.id);
    const redirectResolver = firstMatchingRegexLocation(path);
    assert.match(redirectResolver?.body || '', /proxy_intercept_errors\s+off;/,
      `${route.id} must preserve the authoritative redirect or missing-link status`);
    assert.match(redirectResolver?.body || '', /X-Robots-Tag\s+"noindex, nofollow"\s+always;/,
      `${route.id} must stay noindex before the upstream responds`);
    continue;
  }
  if (route.id === 'home') {
    const root = locations.find(location => location.modifier === '=' && location.pattern === '/');
    assert.match(root?.body || '', /proxy_pass\s+http:\/\/127\.0\.0\.1:4321;/,
      'home document must come from Next.js');
    // A second, unconditional no-store would keep the home page out of the
    // back/forward cache; only the login query adds it.
    assert.doesNotMatch(root?.body || '', /add_header\s+(?:Cache-Control|Pragma|Expires)\s+"/,
      'the public home must keep the single Cache-Control header Next sends');
    for (const [header, variable] of [['Cache-Control', 'arena_home_cache_control'], ['Pragma', 'arena_home_pragma'],
      ['Expires', 'arena_home_expires']]) {
      assert.match(root?.body || '', new RegExp(`add_header\\s+${header}\\s+\\$${variable}\\s+always;`));
      assert.match(mapSource, new RegExp(`map \\$arena_home_login_query \\$${variable} \\{\\s+default "";`));
    }
    continue;
  }
  if (route.id === 'application-connect') {
    expectRegexAction(path, 'return 301', 'connect non-canonical route');
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', 'connect Next route');
    const resolver = firstMatchingRegexLocation(`${path}/`);
    assert.match(resolver?.body || '', /X-Robots-Tag\s+"noindex, nofollow"\s+always;/);
    assert.match(resolver?.body || '', /Cache-Control\s+"no-cache, no-store, must-revalidate"\s+always;/);
    assert.match(resolver?.body || '', /proxy_hide_header X-Robots-Tag;/);
    assert.match(resolver?.body || '', /proxy_intercept_errors\s+off;/);
    continue;
  }
  if (route.id === 'admin-panel') continue;
  if (route.id === 'deck-builder') continue;
  if (route.id === 'archetypes') continue;

  expectRegexAction(path, 'return 301', `${route.id} non-canonical route`);
  const redirect = firstMatchingRegexLocation(path);
  const redirectPath = path.startsWith('/standard/cards/')
    ? /\$arena_canonical_edge_path\$is_args\$args;/
    : /\$uri\/\$is_args\$args;/;
  assert.match(redirect?.body || '', redirectPath,
    `${route.id} must add the slash and preserve query in one redirect`);
  if (route.id === 'archetype-detail' || route.id === 'wild-archetype-decks') {
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} canonical route`);
    continue;
  }
  if (route.id === 'public-profile' || route.id === 'legacy-public-profile') {
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} canonical route`);
    const profileShell = firstMatchingRegexLocation(`${path}/`);
    assert.match(profileShell?.body || '', /X-Robots-Tag\s+\$arena_next_profile_robots_header\s+always;/,
      'public profiles must stay out of search indexes');
    assert.match(profileShell?.body || '', /proxy_hide_header X-Robots-Tag;/);
    assert.match(profileShell?.body || '', /proxy_intercept_errors\s+off;/);
    if (route.id === 'public-profile') {
      assert.match(profileShell?.body || '', /limit_req zone=arena_public_profiles burst=\d+ nodelay;/,
        'sequential public profile IDs must be rate-limited per client');
    }
    continue;
  }
  if (route.id === 'gallery') {
    const gallery = locations.find(location => location.modifier === '=' && location.pattern === '/gallery/');
    assert.match(gallery?.body || '', /proxy_pass http:\/\/127\.0\.0\.1:4321;/,
      'canonical gallery HTML must use Next');
    assert.match(gallery?.body || '', /add_header X-Robots-Tag \$arena_next_html_robots_header always;/,
      'gallery errors must be noindex');
    continue;
  }
  if (route.id.startsWith('mode-hub-')) {
    // A hub is an exact location: the section root only, never the pages below it.
    const hub = locations.find(location => location.modifier === '=' && location.pattern === `${path}/`);
    assert.match(hub?.body || '', /proxy_pass http:\/\/127\.0\.0\.1:4321;/, `${route.id} HTML must use Next`);
    assert.match(hub?.body || '', /add_header X-Robots-Tag \$arena_next_html_robots_header always;/,
      `${route.id} errors must be noindex`);
    continue;
  }
  if (route.id === 'bg-heroes') {
    const heroes = locations.find(location => location.modifier === '=' && location.pattern === '/heroes/');
    assert.match(heroes?.body || '', /proxy_pass http:\/\/127\.0\.0\.1:4321;/,
      'heroes listing HTML must use Next');
    assert.match(heroes?.body || '', /add_header X-Robots-Tag \$arena_next_html_robots_header always;/,
      'heroes listing errors must be noindex');
    continue;
  }
  if (['bg-library', 'bg-library-kind', 'bg-library-archive-root', 'bg-library-archive'].includes(route.id)) {
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} Next route`);
    const listing = firstMatchingRegexLocation(`${path}/`);
    assert.match(listing?.body || '', /add_header X-Robots-Tag \$arena_next_html_robots_header always;/,
      `${route.id} errors must be noindex`);
    continue;
  }
  if (['cosmetics', 'cosmetics-kind'].includes(route.id)) {
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} Next route`);
    const listing = firstMatchingRegexLocation(`${path}/`);
    assert.match(listing?.body || '', /add_header X-Robots-Tag \$arena_next_articles_robots_header always;/,
      `${route.id} filters and errors must retain their robots policy`);
    continue;
  }
  if (path.startsWith('/standard/cards') || ['/faq', '/privacy', '/terms', '/developers/api', '/articles', '/contests', '/streamers', '/leaderboards', '/classes', '/tierlist', '/legendaries', '/standard/matchups', '/standard/meta', '/standard/meta/wild', '/standard/fun-decks', '/standard/patches', '/standard/assemble', '/standard/radar', '/standard/vicious-gold', '/standard/archetypes', '/standard/archetypes/wild', '/standard/deck-builder', '/standard/decks', '/standard/decks/deathknight'].includes(path)) {
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} Next route`);
    continue;
  }
  if (['guides-archive', 'guides-archive-detail', 'constructed-archetype-detail', 'standard-meta-legacy-detail', 'streamer-detail',
    'meta-report-archive', 'meta-report-detail', 'tierlist-class'].includes(route.id)) {
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} Next route`);
    continue;
  }
  if (['bg-hero-detail', 'bg-library-detail', 'bg-library-additional-detail',
    'bg-library-archive-detail'].includes(route.id)) {
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} Next route`);
    const resolver = firstMatchingRegexLocation(`${path}/`);
    assert.match(resolver?.body || '', /add_header X-Robots-Tag \$arena_next_html_robots_header always;/,
      `${route.id} errors must remain noindex`);
    assert.match(resolver?.body || '', /proxy_hide_header X-Robots-Tag;/,
      `${route.id} must avoid duplicate upstream robots headers`);
    assert.match(resolver?.body || '', /proxy_intercept_errors\s+off;/,
      `${route.id} 404/503 HTML and Retry-After must pass through nginx`);
    continue;
  }
  if (['cosmetics-detail', 'bg-tier-list', 'bg-lobby', 'bg-build-detail'].includes(route.id)) {
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} Next route`);
    const resolver = firstMatchingRegexLocation(`${path}/`);
    assert.doesNotMatch(resolver?.body || '', /try_files\s+[^;]*\/index\.html/,
      `${route.id} must not fall back to a static legacy shell`);
    assert.match(resolver?.body || '', /proxy_hide_header X-Robots-Tag;/,
      `${route.id} must avoid duplicate upstream robots headers`);
    assert.match(resolver?.body || '', /add_header X-Robots-Tag \$arena_next_articles_robots_header always;/,
      `${route.id} errors must remain noindex`);
    assert.match(resolver?.body || '', /proxy_intercept_errors\s+off;/,
      `${route.id} 404/503 HTML and Retry-After must pass through nginx`);
    continue;
  }
  if (['bg-strategies', 'bg-tier-builder'].includes(route.id)) {
    expectRegexAction(`${path}/`, 'proxy_pass http://127.0.0.1:4321;', `${route.id} Next route`);
    const resolver = firstMatchingRegexLocation(`${path}/`);
    assert.doesNotMatch(resolver?.body || '', /try_files\s+[^;]*\/index\.html/,
      `${route.id} must not fall back to a static legacy shell`);
    assert.match(resolver?.body || '', /proxy_hide_header X-Robots-Tag;/,
      `${route.id} must avoid duplicate upstream robots headers`);
    assert.match(resolver?.body || '', /add_header X-Robots-Tag \$arena_next_html_robots_header always;/,
      `${route.id} errors must remain noindex`);
    assert.match(resolver?.body || '', /proxy_intercept_errors\s+off;/,
      `${route.id} 404 HTML must pass through nginx`);
    continue;
  }
  expectRegexAction(`${path}/`, '@arena_spa_noindex;', `${route.id} canonical route`);
}

for (const kind of ['minions', 'spells', 'anomalies', 'dark-gifts', 'quests', 'rewards', 'darkmoon-prizes', 'trinkets', 'timewarped']) {
  expectRegexAction(`/library/${kind}/`, 'proxy_pass http://127.0.0.1:4321;', `${kind} library listing`);
  expectRegexAction(`/library/${kind}/sample-123/`, 'proxy_pass http://127.0.0.1:4321;', `${kind} library detail`);
}
for (const kind of ['minions', 'spells', 'anomalies', 'quests', 'rewards', 'darkmoon-prizes', 'trinkets']) {
  expectRegexAction(`/library/archive/${kind}/`, 'proxy_pass http://127.0.0.1:4321;', `${kind} archive listing`);
  expectRegexAction(`/library/archive/${kind}/sample-123/`, 'proxy_pass http://127.0.0.1:4321;', `${kind} archive detail`);
}

const standardCardsListing = firstMatchingRegexLocation('/standard/cards/standard/');
assert.match(standardCardsListing?.body || '', /proxy_pass http:\/\/127\.0\.0\.1:4321;/,
  'constructed-card format listings must use Next');
assert.match(mapSource, /map\s+\$status\s+\$arena_next_html_robots_header\s*\{/,
  'Next HTML errors need a status-dependent robots policy');
assert.match(standardCardsListing?.body || '', /add_header X-Robots-Tag \$arena_next_cards_robots_header always;/,
  'Next HTML errors must emit their robots policy as a response header');
assert.match(routingSource, /location \^~ \/_next\/\s*\{[^}]*proxy_pass http:\/\/127\.0\.0\.1:4321;/s,
  'Next static assets must reach the matching runtime');
const spaFallback = locations.find(location => location.pattern === '@arena_spa_noindex');
assert.match(spaFallback?.body || '', /X-Robots-Tag\s+"noindex, follow"\s+always;/,
  'the SPA fallback must be noindex until a materialized document exists');
assert.match(spaFallback?.body || '', /try_files\s+\/index\.html\s+=404;/,
  'the SPA fallback itself must fail closed when the application shell is missing');

expectRegexAction('/id/2147483647', 'return 301', 'maximum public profile ID');
expectRegexAction('/id/2147483647/', 'proxy_pass http://127.0.0.1:4321;', 'maximum canonical public profile ID');
expectRegexAction('/id/0/', 'proxy_pass http://127.0.0.1:4321;', 'invalid profile ID must reach Next 404');
expectRegexAction('/profiles/p_short/', 'proxy_pass http://127.0.0.1:4321;', 'invalid legacy profile ID must reach Next 404');

// The statistics section /me/ (docs/specs/player-stats-pages.md): private Next pages, never cached or indexed.
expectRegexAction('/me', 'return 301', 'the slash-less statistics section');
for (const mePath of ['/me/', '/me/battlegrounds/heroes/BG20_HERO_242/', '/me/standard/decks/AbCdEfGh12345678/', '/me/games/x/']) {
  expectRegexAction(mePath, 'proxy_pass http://127.0.0.1:4321;', `${mePath} reaches Next`);
  const me = firstMatchingRegexLocation(mePath);
  assert.match(me?.body || '', /X-Robots-Tag "noindex, nofollow" always;/, `${mePath} is never indexed`);
  assert.match(me?.body || '', /Cache-Control "no-cache, no-store, must-revalidate" always;/, `${mePath} is never cached`);
}

// Growth pages (docs/specs/embeds-and-oembed.md): replays, previews, embeds and the download landing reach Next.
expectRegexAction('/replay/abcDEF1234/', 'proxy_pass http://127.0.0.1:4321;', 'a shared web replay');
expectRegexAction('/replay/abcDEF1234', 'proxy_pass http://127.0.0.1:4321;', 'Next redirects the slash-less replay URL itself');
expectRegexAction('/og/replay/abcDEF1234/', 'proxy_pass http://127.0.0.1:4321;', 'a replay link preview');
expectRegexAction('/og/year/42/2026/', 'proxy_pass http://127.0.0.1:4321;', 'a year-in-review preview');
expectRegexAction('/embed/replay/abcDEF1234/', 'proxy_pass http://127.0.0.1:4321;', 'a replay embed');
expectRegexAction('/embed/deck/AAECAZ8F+Bo32Bf2X/BpOZBg==/', 'proxy_pass http://127.0.0.1:4321;', 'a deck embed with / and + in its code');
expectRegexAction('/embed/oembed/', 'proxy_pass http://127.0.0.1:4321;', 'the oEmbed endpoint');
for (const embedPath of ['/embed/replay/abcDEF1234/', '/embed/deck/AAECAZ8F+Bo32Bf2X/BpOZBg==/', '/embed/oembed/']) {
  const embed = firstMatchingRegexLocation(embedPath);
  assert.doesNotMatch(embed?.body || '', /arena-security-headers\.conf|X-Frame-Options "SAMEORIGIN"/,
    `${embedPath} must be frameable by other sites`);
  assert.match(embed?.body || '', /proxy_hide_header X-Frame-Options;/, `${embedPath} never forwards a frame ban`);
}
for (const outside of ['/replay/short/', '/embed/hearthpulse-login-v1.js', '/embed/other/', '/og/replay/abc/']) {
  assert.ok(!matchingRegexLocations(outside).some(location => location.body.includes('127.0.0.1:4321')),
    `${outside} is not a growth page`);
}
assert.ok(locations.some(location => location.modifier === '=' && location.pattern === '/download/'
  && location.body.includes('proxy_pass http://127.0.0.1:4321;')), 'the download landing reaches Next');

for (const invalidPath of [
  '/articlesevil',
  '/standard/cards/classic',
  '/standard/cards/standard/CATA-785',
  '/standard/cards/standard/A',
  `/standard/cards/standard/${'A'.repeat(81)}`,
  '/profiles/p_short',
  '/profiles/1',
  '/profiles/p_0123456789abcdefghijk',
  '/id/0',
  '/id/01',
  '/id/2147483648',
  '/id/not-a-number',
  '/heroes/0',
  '/heroes/not-a-number',
  '/library/weapons',
  '/library/minions/missing-numeric-id',
  '/admin/unknown',
  '/arena/draft',
  '/arena/draft/',
]) {
  const htmlMatch = matchingRegexLocations(invalidPath)
    .some(location => location.body.includes('return 301') || location.body.includes('@arena_spa_noindex;'));
  assert.equal(htmlMatch, false, `${invalidPath} must reach the real 404 catch-all`);
}

async function reserveAvailablePort() {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const address = server.address();
  assert.notEqual(address, null, 'temporary nginx test port must be allocated');
  assert.equal(typeof address, 'object', 'temporary nginx test must use a TCP port');
  await new Promise((resolveClose, rejectClose) => {
    server.close(error => (error ? rejectClose(error) : resolveClose()));
  });
  return address.port;
}

function requestNginx(port, path, method = 'GET', extraHeaders = {}) {
  return new Promise((resolveRequest, rejectRequest) => {
    const pending = request({
      host: '127.0.0.1',
      port,
      path,
      method,
      headers: { Host: 'arena.test', ...extraHeaders },
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        const rawBody = Buffer.concat(chunks);
        resolveRequest({
          status: response.statusCode,
          headers: response.headers,
          headersDistinct: response.headersDistinct,
          body: rawBody.toString('utf8'),
          rawBody,
        });
      });
    });
    pending.once('error', rejectRequest);
    pending.end();
  });
}

async function startCardSeoUpstream() {
  const responses = new Map([
    ['/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-cache' },
      body: '<!doctype html><title>Next home</title>',
    }],
    ['/admin/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next admin</title><p>next-admin-guard</p>',
    }],
    ['/deck-builder/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next deck builder</title><p>next-deck-builder-guard</p>',
    }],
    ...['/archetypes/', '/archetypes/856/', '/archetypes/wild/'].map(path => [path, {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next archetypes</title><p>next-archetypes-guard</p>',
    }]),
    ['/404.html', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next 404</title><h1>Страница не найдена</h1>',
    }],
    ['/api', {
      status: 200,
      headers: { 'Cache-Control': 'private, max-age=17' },
      body: '{"api":true}',
    }],
    ['/api/missing', {
      status: 404,
      headers: { 'Cache-Control': 'private, max-age=11' },
      body: '{"error":"missing"}',
    }],
    ['/health/live', {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: '{"status":"ok"}',
    }],
    ['/metrics', {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
      body: 'arena_requests_total 1\n',
    }],
    ['/sitemap.xml', {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=600',
        ETag: '"sitemap-index"',
        'X-Sitemap-Source': 'static',
      },
      body: '<?xml version="1.0"?><sitemapindex><sitemap><loc>https://arena.hs-manacost.ru/sitemaps/static.xml</loc></sitemap></sitemapindex>',
    }],
    ['/sitemaps/static.xml', {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=600',
        ETag: '"sitemap-static"',
        'Last-Modified': 'Tue, 21 Jul 2026 08:00:00 GMT',
        'X-Sitemap-Source': 'static',
      },
      body: '<?xml version="1.0"?><urlset><url><loc>https://arena.hs-manacost.ru/</loc></url></urlset>',
    }],
    ['/sitemaps/standard-cards.xml', {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=600',
        ETag: '"sitemap-cards"',
        'Last-Modified': 'Tue, 21 Jul 2026 08:05:00 GMT',
        'X-Sitemap-Source': 'catalog',
      },
      body: '<?xml version="1.0"?><urlset><url><loc>https://arena.hs-manacost.ru/standard/cards/standard/CARD_OK/</loc></url></urlset>',
    }],
    ['/sitemaps/unknown.xml', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: 'Sitemap not found',
    }],
    ['/r/summer', {
      status: 302,
      headers: {
        Location: '/contests?from=qa',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: '<p>referral-upstream-302</p>',
    }],
    ['/r/summer/', {
      status: 302,
      headers: {
        Location: '/contests?from=qa',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: '<p>referral-upstream-302</p>',
    }],
    ['/r/missing', {
      status: 404,
      headers: {
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: '<p>referral-upstream-404</p>',
    }],
    ['/standard/cards/standard/', {
      status: 200,
      headers: { 'Cache-Control': 'public, max-age=60' },
      body: '<!doctype html><title>Next card catalog</title>',
    }],
    ['/faq/', {
      status: 200,
      headers: { 'Cache-Control': 'public, max-age=60' },
      body: '<!doctype html><title>Next FAQ</title>',
    }],
    ['/connect/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next connect</title>',
    }],
    ['/connect/unknown/', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next connect missing</title>',
    }],
    ['/id/1/', {
      status: 200,
      headers: { 'X-Robots-Tag': 'index, follow', 'Cache-Control': 'public, max-age=60' },
      body: '<!doctype html><title>Next profile</title>',
    }],
    ['/id/999/', {
      status: 404,
      headers: { 'X-Robots-Tag': 'index, follow' },
      body: '<!doctype html><title>Next profile missing</title>',
    }],
    ['/id/503/', {
      status: 503,
      headers: { 'X-Robots-Tag': 'index, follow', 'Retry-After': '300' },
      body: '<!doctype html><title>Next profile unavailable</title>',
    }],
    ['/id/0/', {
      status: 404,
      body: '<!doctype html><title>Next invalid profile</title>',
    }],
    ['/id/1/unknown/', {
      status: 404,
      body: '<!doctype html><title>Next profile descendant missing</title>',
    }],
    ['/profiles/p_AbCdEfGhIjKlMnOpQrStUv/', {
      status: 200,
      body: '<!doctype html><title>Next legacy profile</title>',
    }],
    ['/profiles/p_short/', {
      status: 404,
      body: '<!doctype html><title>Next invalid legacy profile</title>',
    }],
    ['/developers/api/', {
      status: 200,
      headers: { 'Cache-Control': 'public, max-age=60' },
      body: '<!doctype html><title>Next developer API</title>',
    }],
    ['/articles/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next articles</title>',
    }],
    ['/contests/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next contests</title>',
    }],
    ['/classes/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next classes</title>',
    }],
    ['/tierlist/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next tierlist</title>',
    }],
    ['/battlegrounds/tier-list/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next BG tier list</title>',
    }],
    ['/battlegrounds/lobby/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next BG lobby</title>',
    }],
    ['/battlegrounds/tier-list/not-a-page/', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next BG tier list missing</title>',
    }],
    ['/battlegrounds/strategies/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next BG strategies</title>',
    }],
    ['/battlegrounds/tier-builder/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next BG tier builder</title>',
    }],
    ['/battlegrounds/strategies/not-a-page/', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next BG strategy missing</title>',
    }],
    ['/battlegrounds/tier-builder/not-a-page/', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next BG tier builder missing</title>',
    }],
    ['/legendaries/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next legendaries</title>',
    }],
    ['/standard/matchups/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next matchups</title>',
    }],
    ['/standard/meta/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next meta</title>',
    }],
    ['/reports/meta/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-cache' },
      body: '<!doctype html><title>Next meta reports</title>',
    }],
    ['/tierlist/mage/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-cache' },
      body: '<!doctype html><title>Next tierlist mage</title>',
    }],
    ['/tierlist/neutral/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-cache' },
      body: '<!doctype html><title>Next tierlist neutral</title>',
    }],
    ['/reports/meta/2026-11-23/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-cache' },
      body: '<!doctype html><title>Next meta report</title>',
    }],
    ['/standard/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-cache' },
      body: '<!doctype html><title>Next Standard hub</title>',
    }],
    ['/arena/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-cache' },
      body: '<!doctype html><title>Next Arena hub</title>',
    }],
    ['/battlegrounds/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-cache' },
      body: '<!doctype html><title>Next Battlegrounds hub</title>',
    }],
    ['/wild/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-cache' },
      body: '<!doctype html><title>Next Wild hub</title>',
    }],
    ['/standard/meta/wild/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next meta wild</title>',
    }],
    ['/standard/fun-decks/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next fun decks</title>',
    }],
    ['/standard/vicious-gold/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next Vicious Gold</title>',
    }],
    ['/standard/archetypes/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next archetypes</title>',
    }],
    ['/standard/archetypes/wild/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next Wild archetypes</title>',
    }],
    ['/standard/archetypes/standard/tempo-mage/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next archetype detail</title>',
    }],
    // A Standard archetype below the indexing threshold: the page says noindex in its meta,
    // and an upstream header (if the app ever sends one) must reach the client untouched.
    ['/standard/archetypes/standard/weak-mage/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, follow' },
      body: '<!doctype html><title>Next weak archetype detail</title>',
    }],
    ['/standard/archetypes/wild/tempo-mage/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next wild archetype detail</title>',
    }],
    ['/standard/archetypes/standard/missing-mage/', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next archetype missing</title>',
    }],
    ['/standard/archetypes/wild/missing-mage/', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next wild archetype missing</title>',
    }],
    ['/standard/decks/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next decks hub</title>',
    }],
    ['/standard/decks/paladin/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next paladin decks</title>',
    }],
    ['/standard/decks/necromancer/', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next decks class missing</title>',
    }],
    ['/guides-archive/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next guides archive</title>',
    }],
    ['/guides-archive/guide-1/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next guide detail</title>',
    }],
    ['/gallery/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next gallery</title>',
    }],
    ['/heroes/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<!doctype html><title>Next heroes</title>',
    }],
    ...['/cosmetics/', '/cosmetics/heroes/', '/cosmetics/coins/', '/cosmetics/pets/'].map(path => [path, {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: `<title>Next ${path}</title>`,
    }]),
    ['/cosmetics/heroes/HERO_QA_001/', {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'index, follow' },
      body: '<title>Next cosmetic detail</title>',
    }],
    ['/cosmetics/heroes/MISSING/', {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' },
      body: '<title>Missing cosmetic detail</title>',
    }],
    ['/cosmetics/heroes/UNAVAILABLE/', {
      status: 503,
      headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '300' },
      body: '<title>Cosmetic detail unavailable</title>',
    }],
    ...['/cosmetics/unknown/', '/cosmetics/unknown/ID/', '/cosmetics/heroes/ID/extra/'].map(path => [path, {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
      body: '<title>Invalid cosmetics path</title>',
    }]),
    ...['/library/', '/library/minions/', '/library/archive/', '/library/archive/minions/'].map(path => [path, {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
      body: `<title>Next ${path}</title>`,
    }]),
    ['/_next/static/test.js', {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Type': 'application/javascript',
      },
      body: 'window.nextRuntime = true;'.repeat(80),
    }],
    ['/standard/cards/standard/CARD_OK/', {
      status: 200,
      headers: {
        'X-Robots-Tag': 'index, follow, max-image-preview:large',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: '<!doctype html><title>Card OK</title><p>card-upstream-200</p>',
    }],
    ['/standard/cards/standard/MISSING_1/', {
      status: 404,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: '<!doctype html><title>Missing card</title><p>card-upstream-404</p>',
    }],
    ['/standard/cards/standard/blizzard%253A12345/', {
      status: 404,
      headers: { 'X-Robots-Tag': 'noindex, nofollow' },
      body: '<!doctype html><title>Invalid card</title>',
    }],
    ['/standard/cards/standard/OUTAGE_1/', {
      status: 503,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Retry-After': '300',
      },
      body: '<!doctype html><title>Catalog outage</title><p>card-upstream-503</p>',
    }],
    ['/heroes/76521/', {
      status: 200,
      headers: {
        'X-Robots-Tag': 'index, follow, max-image-preview:large',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: '<!doctype html><title>Hero OK</title><p>hero-upstream-200</p>',
    }],
    ['/heroes/999999/', {
      status: 404,
      headers: {
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: '<!doctype html><title>Missing hero</title><p>hero-upstream-404</p>',
    }],
    ['/heroes/888888/', {
      status: 503,
      headers: {
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Retry-After': '300',
      },
      body: '<!doctype html><title>Hero catalog outage</title><p>hero-upstream-503</p>',
    }],
    ['/library/minions/example-76521/', {
      status: 200,
      headers: {
        'X-Robots-Tag': 'index, follow, max-image-preview:large',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: '<!doctype html><title>BG card OK</title><p>bg-card-upstream-200</p>',
    }],
    ['/library/anomalies/example-76521/', {
      status: 200,
      headers: { 'X-Robots-Tag': 'index, follow, max-image-preview:large' },
      body: '<!doctype html><title>BG anomaly OK</title><p>bg-anomaly-upstream-200</p>',
    }],
    ['/library/archive/minions/example-76521/', {
      status: 200,
      headers: { 'X-Robots-Tag': 'index, follow, max-image-preview:large' },
      body: '<!doctype html><title>BG archive OK</title><p>bg-archive-upstream-200</p>',
    }],
    ['/library/anomalies/missing-999999/', {
      status: 404,
      headers: { 'X-Robots-Tag': 'noindex, nofollow' },
      body: '<!doctype html><title>Missing BG anomaly</title>',
    }],
    ['/library/archive/spells/outage-888888/', {
      status: 503,
      headers: { 'X-Robots-Tag': 'noindex, nofollow', 'Retry-After': '300' },
      body: '<!doctype html><title>BG archive outage</title>',
    }],
    ['/library/minions/missing-999999/', {
      status: 404,
      headers: {
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
      body: '<!doctype html><title>Missing BG card</title><p>bg-card-upstream-404</p>',
    }],
    ['/library/spells/outage-888888/', {
      status: 503,
      headers: {
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Retry-After': '300',
      },
      body: '<!doctype html><title>BG catalog outage</title><p>bg-card-upstream-503</p>',
    }],
  ]);
  for (const segment of ['blizzard:12345', 'blizzard%3A12345', 'blizzard%3a12345']) {
    responses.set(`/standard/cards/standard/${segment}/`, responses.get('/standard/cards/standard/CARD_OK/'));
  }
  let errorDocumentStatus = 404;
  const server = createHttpServer((incomingRequest, response) => {
    const incomingUrl = new URL(incomingRequest.url || '/', 'http://arena.test');
    const pathname = incomingUrl.pathname;
    const fixture = pathname === '/404.html' && errorDocumentStatus !== 404
      ? { status: errorDocumentStatus, headers: { 'Cache-Control': 'private, no-store' }, body: '<p>Next error document unavailable</p>' }
      : ['/', '/admin/', '/deck-builder/', '/archetypes/', '/archetypes/856/', '/archetypes/wild/', '/articles/', '/guides-archive/', '/guides-archive/guide-1/', '/contests/', '/classes/', '/tierlist/', '/tierlist/mage/', '/legendaries/', '/standard/matchups/', '/standard/meta/', '/standard/fun-decks/', '/standard/vicious-gold/', '/standard/archetypes/', '/standard/archetypes/wild/', '/standard/archetypes/standard/tempo-mage/', '/standard/archetypes/wild/tempo-mage/', '/standard/decks/', '/standard/decks/paladin/', '/library/', '/library/archive/minions/', '/standard/cards/standard/', '/standard/cards/wild/', '/standard/deck-builder/'].includes(pathname) && incomingUrl.searchParams.has('fail')
      ? { status: 503, headers: { 'Cache-Control': 'private, no-store' }, body: '<p>Next listing unavailable</p>' }
      : responses.get(pathname);
    if (!fixture) {
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(`unexpected upstream path: ${pathname}`);
      return;
    }
    response.writeHead(fixture.status, {
      'Content-Type': 'text/html; charset=utf-8',
      ...(pathname.startsWith('/api') ? {
        'X-Upstream-Edge-Region': String(incomingRequest.headers['x-arena-edge-region'] || ''),
      } : {}),
      ...fixture.headers,
      ...(['/admin/', '/deck-builder/', '/archetypes/', '/archetypes/856/', '/archetypes/wild/'].includes(pathname)
        ? { 'X-Fixture-Cookie-Forwarded': incomingRequest.headers.cookie === 'session=local' ? 'yes' : 'no' }
        : {}),
    });
    response.end(fixture.body);
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const address = server.address();
  assert.notEqual(address, null, 'card SEO mock upstream must bind a port');
  assert.equal(typeof address, 'object', 'card SEO mock upstream must use a TCP port');
  return { server, port: address.port, setErrorDocumentStatus: status => { errorDocumentStatus = status; } };
}

function stopHttpServer(server) {
  return new Promise((resolveClose, rejectClose) => {
    server.close(error => (error ? rejectClose(error) : resolveClose()));
  });
}

async function waitForNginx(port, processState) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (processState.exitCode !== null) {
      throw new Error(`temporary nginx exited before readiness: ${processState.diagnostics()}`);
    }
    try {
      const response = await requestNginx(port, '/');
      if (response.status === 200) return;
    } catch {
      // The worker may not have bound its socket yet.
    }
    await new Promise(resolveWait => setTimeout(resolveWait, 40));
  }
  throw new Error(`temporary nginx readiness timeout: ${processState.diagnostics()}`);
}

async function stopNginx(processState) {
  if (processState.exitCode !== null) return;
  processState.kill('SIGTERM');
  await Promise.race([
    processState.exitPromise,
    new Promise(resolveWait => setTimeout(resolveWait, 2_000)),
  ]);
  if (processState.exitCode === null) {
    processState.kill('SIGKILL');
    await processState.exitPromise;
  }
}

async function runNginxContractCheck() {
  const candidates = [process.env.NGINX_BIN, 'nginx', '/usr/sbin/nginx', '/usr/local/sbin/nginx']
    .filter(Boolean);
  let nginxBinary = null;
  let version = null;
  for (const candidate of candidates) {
    const attempt = spawnSync(candidate, ['-v'], { encoding: 'utf8' });
    if (attempt.error?.code === 'ENOENT') continue;
    nginxBinary = candidate;
    version = attempt;
    break;
  }
  if (!nginxBinary) {
    console.log('nginx binary unavailable; strict JS routing/directive model passed');
    return;
  }
  assert.equal(version?.status, 0, version?.stderr || version?.stdout || 'nginx -v failed');

  const root = mkdtempSync(join(tmpdir(), 'arena-nginx-contract-'));
  let nginxProcess = null;
  let upstream = null;
  try {
    upstream = await startCardSeoUpstream();
    const www = join(root, 'www');
    mkdirSync(www, { recursive: true });
    mkdirSync(join(www, 'assets'), { recursive: true });
    mkdirSync(join(www, 'tierlist'), { recursive: true });
    writeFileSync(join(www, 'index.html'), '<!doctype html><title>SPA</title>');
    writeFileSync(join(www, '404.html'), '<!doctype html><title>Vite 404 must not serve</title>');
    writeFileSync(join(www, 'assets', 'app.js'), 'window.arena = true;');
    writeFileSync(join(www, 'tierlist', 'index.html'), '<!doctype html><title>Tierlist</title>');
    copyFileSync(
      join(projectRoot, 'public/yandex_eaea2c59052dad81.html'),
      join(www, 'yandex_eaea2c59052dad81.html'),
    );
    copyFileSync(join(projectRoot, 'public/58284b575f81b49cc64477a6413fe046.txt'), join(www, '58284b575f81b49cc64477a6413fe046.txt'));

    const securitySnippet = join(root, 'arena-security-headers.conf');
    writeFileSync(securitySnippet, [
      'add_header X-Content-Type-Options "nosniff" always;',
      'add_header X-Frame-Options "SAMEORIGIN" always;',
    ].join('\n'));
    const testRouting = join(root, 'arena-html-routing.conf');
    const ownerLog = join(root, 'html-owner.log');
    writeFileSync(testRouting, routingSource
      .replaceAll('/etc/nginx/snippets/arena-security-headers.conf', securitySnippet)
      // One pass: a random port that starts with 4321 must not be rewritten again.
      .replace(/http:\/\/127\.0\.0\.1:(?:3101|4321)(?!\d)/g, `http://127.0.0.1:${upstream.port}`)
      .replaceAll('/var/www/httpd-logs/arena-html-owner.log', ownerLog)
      .replace('buffer=32k flush=5s ', ''));
    const testMap = join(root, 'arena-seo-map.conf');
    writeFileSync(testMap, mapSource.replace(/:4321(?!\d)/g, `:${upstream.port}`));
    const testEdgeRegionMap = join(root, 'arena-edge-region-map.conf');
    writeFileSync(testEdgeRegionMap, edgeRegionMapSource);

    const port = await reserveAvailablePort();
    const nginxConfig = join(root, 'nginx.conf');
    writeFileSync(nginxConfig, `
worker_processes 1;
pid ${join(root, 'nginx.pid')};
error_log ${join(root, 'error.log')};
events { worker_connections 16; }
http {
    access_log off;
    include ${testMap};
    include ${testEdgeRegionMap};
    server {
        listen 127.0.0.1:${port};
        server_name arena.test;
        set $root_path ${www};
        root $root_path;
        include ${testRouting};
        location = /_html_owner_fixture {
            default_type text/html;
            return 200 "<title>Static fixture</title>";
        }
    }
}
`);
    chmodSync(root, 0o755);
    const checked = spawnSync(nginxBinary, ['-t', '-p', root, '-c', nginxConfig], { encoding: 'utf8' });
    assert.equal(checked.status, 0, checked.stderr || checked.stdout || 'nginx -t failed');
    const stderr = [];
    const stdout = [];
    nginxProcess = spawn(nginxBinary, [
      '-p', root,
      '-c', nginxConfig,
      '-g', 'daemon off; master_process off;',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    nginxProcess.stdout.on('data', chunk => stdout.push(chunk));
    nginxProcess.stderr.on('data', chunk => stderr.push(chunk));
    nginxProcess.diagnostics = () => Buffer.concat([...stdout, ...stderr]).toString('utf8').trim();
    nginxProcess.exitPromise = new Promise(resolveExit => nginxProcess.once('exit', resolveExit));
    await waitForNginx(port, nginxProcess);

    const home = await requestNginx(port, '/');
    assert.equal(home.status, 200, 'canonical home must resolve');
    assert.match(home.body, /<title>Next home<\/title>/, 'home must return the Next document');
    assert.equal(home.headers['x-robots-tag'], undefined, 'ordinary home must remain indexable');
    for (const path of ['/', '/?utm_source=qa', '/?loginless=1']) {
      const publicHome = await requestNginx(port, path);
      assert.equal(publicHome.headers['cache-control'], 'private, no-cache',
        `${path} must keep the one restorable header of Next`);
      assert.equal(publicHome.headers.pragma, undefined, path);
      assert.equal(publicHome.headers.expires, undefined, path);
    }
    for (const path of ['/?login', '/?login=1', '/?utm_source=qa&login']) {
      const account = await requestNginx(port, path);
      assert.match(account.headers['cache-control'] || '', /no-store/, `${path} is the account page`);
      assert.equal(account.headers.pragma, 'no-cache', path);
      assert.equal(account.headers.expires, '0', path);
    }

    const connectRedirect = await requestNginx(port, '/connect?user_code=ABCD-2345');
    assert.equal(connectRedirect.status, 301);
    assert.match(connectRedirect.headers.location || '', /\/connect\/\?user_code=ABCD-2345$/);
    const connect = await requestNginx(port, '/connect/?user_code=ABCD-2345');
    assert.equal(connect.status, 200);
    assert.match(connect.body, /<title>Next connect<\/title>/);
    assert.equal(connect.headers['x-robots-tag'], 'noindex, nofollow');
    assert.match(connect.headers['cache-control'] || '', /no-store/);
    const connectMissing = await requestNginx(port, '/connect/unknown/');
    assert.equal(connectMissing.status, 404);
    assert.equal(connectMissing.headers['x-robots-tag'], 'noindex, nofollow');

    const profileRedirect = await requestNginx(port, '/id/1?from=qa');
    assert.equal(profileRedirect.status, 301);
    assert.match(profileRedirect.headers.location || '', /\/id\/1\/\?from=qa$/);
    const profile = await requestNginx(port, '/id/1/');
    assert.equal(profile.status, 200);
    assert.match(profile.body, /<title>Next profile<\/title>/);
    assert.equal(profile.headers['x-robots-tag'], 'noindex, follow');
    assert.match(profile.headers['cache-control'] || '', /no-store/);
    const missingProfile = await requestNginx(port, '/id/999/');
    assert.equal(missingProfile.status, 404);
    assert.equal(missingProfile.headers['x-robots-tag'], 'noindex, nofollow');
    const unavailableProfile = await requestNginx(port, '/id/503/');
    assert.equal(unavailableProfile.status, 503);
    assert.equal(unavailableProfile.headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal(unavailableProfile.headers['retry-after'], '300');
    assert.match(unavailableProfile.headers['cache-control'] || '', /no-store/);
    for (const path of ['/id/0/', '/id/1/unknown/', '/profiles/p_short/']) {
      const invalidProfile = await requestNginx(port, path);
      assert.equal(invalidProfile.status, 404, path);
      assert.equal(invalidProfile.headers['x-robots-tag'], 'noindex, nofollow', path);
    }
    const legacyProfile = await requestNginx(port, '/profiles/p_AbCdEfGhIjKlMnOpQrStUv/');
    assert.equal(legacyProfile.status, 200);
    assert.match(legacyProfile.body, /<title>Next legacy profile<\/title>/);
    assert.equal(legacyProfile.headers['x-robots-tag'], 'noindex, follow');
    const legacyRedirect = await requestNginx(port, '/profiles/p_AbCdEfGhIjKlMnOpQrStUv?from=qa');
    assert.equal(legacyRedirect.status, 301);
    assert.match(legacyRedirect.headers.location || '', /\/profiles\/p_AbCdEfGhIjKlMnOpQrStUv\/\?from=qa$/);

    const routeRedirect = await requestNginx(port, '/tierlist');
    assert.equal(routeRedirect.status, 301, 'known public route must normalize its slash');
    assert.match(routeRedirect.headers.location || '', /\/tierlist\/$/, 'slash redirect target');
    const materializedRoute = await requestNginx(port, '/tierlist/');
    assert.equal(materializedRoute.status, 200, 'canonical public route');
    assert.match(materializedRoute.body, /<title>Next tierlist<\/title>/, 'tier-list route must reach Next');
    assert.equal(materializedRoute.headers['x-robots-tag'], undefined,
      'materialized indexable route must not inherit fallback noindex');

    // The mode hubs: one 301 adds the slash and keeps the query; the section pages below them keep their own routes.
    for (const hub of ['/standard', '/arena', '/battlegrounds', '/wild']) {
      const hubRedirect = await requestNginx(port, `${hub}?utm_source=hub`);
      assert.equal(hubRedirect.status, 301, `${hub} normalizes its slash`);
      const target = new URL(hubRedirect.headers.location || '', 'http://arena.test');
      assert.equal(`${target.pathname}${target.search}`, `${hub}/?utm_source=hub`, `${hub} redirect target`);
      const hubPage = await requestNginx(port, `${hub}/`);
      assert.equal(hubPage.status, 200, `${hub}/ reaches Next`);
      assert.equal(hubPage.headers['x-robots-tag'], undefined, `${hub}/ stays indexable`);
    }
    assert.match((await requestNginx(port, '/standard/meta/')).body, /Next meta/, 'the Standard hub does not capture its sections');
    assert.match((await requestNginx(port, '/battlegrounds/tier-list/')).body, /Next BG tier list/,
      'the Battlegrounds hub does not capture its sections');
    for (const below of ['/arena/draft/', '/wild/decks/', '/standard/unknown/']) {
      assert.equal((await requestNginx(port, below)).status, 404, `${below} is not a hub`);
    }

    const bgTierList = await requestNginx(port, '/battlegrounds/tier-list/');
    assert.equal(bgTierList.status, 200);
    assert.match(bgTierList.body, /<title>Next BG tier list<\/title>/);
    assert.equal(bgTierList.headers['x-robots-tag'], undefined);
    const bgTierRedirect = await requestNginx(port, '/battlegrounds/tier-list');
    assert.equal(bgTierRedirect.status, 301);
    assert.match(bgTierRedirect.headers.location || '', /\/battlegrounds\/tier-list\/$/);
    const bgTierFilter = await requestNginx(port, '/battlegrounds/tier-list/?list=strategies&source=hsreplay');
    assert.equal(bgTierFilter.status, 200);
    assert.equal(bgTierFilter.headers['x-robots-tag'], 'noindex, follow');
    // The lobby picker is indexed; a lobby in its address is not, and a build page without its slash is one hop.
    const bgLobby = await requestNginx(port, '/battlegrounds/lobby/');
    assert.equal(bgLobby.status, 200);
    assert.match(bgLobby.body, /<title>Next BG lobby<\/title>/);
    assert.equal(bgLobby.headers['x-robots-tag'], undefined);
    const bgLobbyParty = await requestNginx(port, '/battlegrounds/lobby/?tribes=DEMON,DRAGON');
    assert.equal(bgLobbyParty.status, 200);
    assert.equal(bgLobbyParty.headers['x-robots-tag'], 'noindex, follow');
    const bgBuildRedirect = await requestNginx(port, '/battlegrounds/builds/demon-self-damage');
    assert.equal(bgBuildRedirect.status, 301);
    assert.match(bgBuildRedirect.headers.location || '', /\/battlegrounds\/builds\/demon-self-damage\/$/);
    const bgTierMissing = await requestNginx(port, '/battlegrounds/tier-list/not-a-page/');
    assert.equal(bgTierMissing.status, 404);
    assert.equal(bgTierMissing.headers['x-robots-tag'], 'noindex, nofollow');

    for (const [path, title] of [
      ['/battlegrounds/strategies', 'Next BG strategies'],
      ['/battlegrounds/tier-builder', 'Next BG tier builder'],
    ]) {
      const canonical = await requestNginx(port, `${path}/`);
      assert.equal(canonical.status, 200, path);
      assert.match(canonical.body, new RegExp(`<title>${title}<\\/title>`));
      assert.equal(canonical.headers['x-robots-tag'], undefined, path);
      const redirect = await requestNginx(port, path);
      assert.equal(redirect.status, 301, path);
      assert.equal(redirect.headers.location?.endsWith(`${path}/`), true, path);
      const missing = await requestNginx(port, `${path}/not-a-page/`);
      assert.equal(missing.status, 404, path);
      assert.equal(missing.headers['x-robots-tag'], 'noindex, nofollow', path);
    }

    for (const detailPath of ['/library/anomalies/example-76521/', '/library/archive/minions/example-76521/']) {
      const detail = await requestNginx(port, detailPath);
      assert.equal(detail.status, 200, `${detailPath} must resolve through Next`);
      assert.match(detail.body, /bg-(?:anomaly|archive)-upstream-200/, `${detailPath} Next response`);
      assert.equal(detail.headers['x-robots-tag'], undefined, `${detailPath} remains indexable`);
    }
    const missingAnomaly = await requestNginx(port, '/library/anomalies/missing-999999/');
    assert.equal(missingAnomaly.status, 404, 'missing additional detail remains a real 404');
    assert.equal(missingAnomaly.headers['x-robots-tag'], 'noindex, nofollow');
    const archiveOutage = await requestNginx(port, '/library/archive/spells/outage-888888/');
    assert.equal(archiveOutage.status, 503, 'archive catalog failure remains retryable');
    assert.equal(archiveOutage.headers['retry-after'], '300');
    assert.equal(archiveOutage.headers['x-robots-tag'], 'noindex, nofollow');
    const unsupportedArchive = await requestNginx(port, '/library/archive/dark-gifts/example-76521/');
    assert.equal(unsupportedArchive.status, 404, 'unsupported archive kind stays unavailable');

    for (const [path, expected] of [
      ['/', /Next home/],
      ['/standard/cards/standard/', /Next card catalog/],
      ['/faq/', /Next FAQ/],
      ['/developers/api/', /Next developer API/],
      ['/articles/', /Next articles/],
      ['/guides-archive/', /Next guides archive/],
      ['/guides-archive/guide-1/', /Next guide detail/],
      ['/contests/', /Next contests/],
      ['/classes/', /Next classes/],
      ['/tierlist/', /Next tierlist/],
      ['/legendaries/', /Next legendaries/],
      ['/standard/matchups/', /Next matchups/],
      ['/standard/meta/', /Next meta/],
      ['/reports/meta/', /Next meta reports/],
      ['/reports/meta/2026-11-23/', /Next meta report/],
      ['/tierlist/mage/', /Next tierlist mage/],
      ['/tierlist/neutral/', /Next tierlist neutral/],
      ['/standard/', /Next Standard hub/],
      ['/arena/', /Next Arena hub/],
      ['/battlegrounds/', /Next Battlegrounds hub/],
      ['/wild/', /Next Wild hub/],
      ['/standard/fun-decks/', /Next fun decks/],
      ['/standard/vicious-gold/', /Next Vicious Gold/],
      ['/standard/archetypes/', /Next archetypes/],
      ['/standard/archetypes/wild/', /Next Wild archetypes/],
      ['/standard/decks/', /Next decks hub/],
      ['/standard/decks/paladin/', /Next paladin decks/],
      ['/gallery/', /Next gallery/],
      ['/heroes/', /Next heroes/],
      ['/library/', /Next \/library\//],
      ['/library/minions/', /Next \/library\/minions\//],
      ['/library/archive/', /Next \/library\/archive\//],
      ['/library/archive/minions/', /Next \/library\/archive\/minions\//],
      ['/_next/static/test.js', /nextRuntime/],
    ]) {
      const nextResponse = await requestNginx(port, path);
      assert.equal(nextResponse.status, 200, `${path} must reach Next`);
      assert.match(nextResponse.body, expected);
      if (path !== '/_next/static/test.js') {
        assert.equal(nextResponse.headers['x-robots-tag'], undefined,
          `${path} must stay indexable on success`);
      }
    }
    // Meta reports: one 301 adds the slash and keeps the query; only a date-shaped segment reaches Next.
    for (const report of ['/reports/meta', '/reports/meta/2026-11-23']) {
      const reportRedirect = await requestNginx(port, `${report}?utm_source=report`);
      assert.equal(reportRedirect.status, 301, `${report} normalizes its slash`);
      const target = new URL(reportRedirect.headers.location || '', 'http://arena.test');
      assert.equal(`${target.pathname}${target.search}`, `${report}/?utm_source=report`, `${report} redirect target`);
    }
    for (const outside of ['/reports/', '/reports/meta/latest/', '/reports/meta/2026-11-23/extra/']) {
      assert.equal((await requestNginx(port, outside)).status, 404, `${outside} is not a meta report`);
    }
    // Tier-list class pages: one 301 adds the slash and keeps the query; only a known class slug reaches Next.
    for (const classPage of ['/tierlist/demon-hunter', '/tierlist/neutral']) {
      const classRedirect = await requestNginx(port, `${classPage}?utm_source=tab`);
      assert.equal(classRedirect.status, 301, `${classPage} normalizes its slash`);
      const classTarget = new URL(classRedirect.headers.location || '', 'http://arena.test');
      assert.equal(`${classTarget.pathname}${classTarget.search}`, `${classPage}/?utm_source=tab`, `${classPage} redirect target`);
    }
    for (const outside of ['/tierlist/unknown/', '/tierlist/unknown', '/tierlist/any/', '/tierlist/Mage/', '/tierlist/mage/extra/']) {
      const missing = await requestNginx(port, outside);
      assert.equal(missing.status, 404, `${outside} is not a class page`);
      assert.equal(missing.headers['x-robots-tag'], 'noindex, nofollow', `${outside} is not indexed`);
    }
    // The old class view /tierlist/?class=<id> is one 301 to the class page (#668), slash or not, other query keys
    // kept; the neutral cards' `any` is /tierlist/neutral/. «Все карты» (`__all__`), an empty or unknown class stays.
    for (const [from, to] of [
      ['/tierlist/?class=mage', '/tierlist/mage/'],
      ['/tierlist?class=mage', '/tierlist/mage/'],
      ['/tierlist/?class=any&x=1', '/tierlist/neutral/?x=1'],
      ['/tierlist/?class=any', '/tierlist/neutral/'],
      ['/tierlist/?utm_source=x&class=demon-hunter', '/tierlist/demon-hunter/?utm_source=x'],
      ['/tierlist/?a=1&class=death-knight&b=2', '/tierlist/death-knight/?a=1&b=2'],
      ['/tierlist?a=1&class=any', '/tierlist/neutral/?a=1'],
    ]) {
      const old = await requestNginx(port, from);
      assert.equal(old.status, 301, `${from} must redirect permanently`);
      const target = new URL(old.headers.location || '', 'http://arena.test');
      assert.equal(`${target.pathname}${target.search}`, to, `${from} redirect target`);
      assert.match(old.headers['cache-control'] || '', /no-store/, `${from} redirect is not cached`);
    }
    for (const [target, body] of [['/tierlist/mage/', /Next tierlist mage/], ['/tierlist/neutral/?x=1', /Next tierlist neutral/]]) {
      const landed = await requestNginx(port, target);
      assert.equal(landed.status, 200, `${target} is the end of the one hop`);
      assert.match(landed.body, body);
    }
    for (const path of ['/tierlist/?class=__all__', '/tierlist/?class=', '/tierlist/?class=unknown', '/tierlist/?class=Mage',
      '/tierlist/?class=mage-x', '/tierlist/?subclass=mage']) {
      const stays = await requestNginx(port, path);
      assert.equal(stays.status, 200, `${path} stays the tier list`);
      assert.match(stays.body, /Next tierlist<\/title>/, `${path} is the tier list`);
    }

    const compressedNextAsset = await requestNginx(port, '/_next/static/test.js', 'GET', {
      'Accept-Encoding': 'gzip',
    });
    assert.equal(compressedNextAsset.status, 200);
    assert.equal(compressedNextAsset.headers['content-encoding'], 'gzip');
    assert.match(compressedNextAsset.headers.vary || '', /Accept-Encoding/i);
    assert.match(gunzipSync(compressedNextAsset.rawBody).toString('utf8'), /nextRuntime/);
    assert.equal((await requestNginx(port, '/tierlist/?token=private-query', 'GET', {
      Cookie: 'session=private-cookie',
    })).status, 200);
    assert.equal((await requestNginx(port, '/_html_owner_fixture')).status, 200);
    // nginx writes a log line after it has sent the response, so a read right
    // after a response can miss that request. The single worker finishes the
    // line before it takes the next request: one more request makes every
    // earlier line readable.
    const ownerLogAfterBarrier = async () => {
      await requestNginx(port, '/_next/static/test.js');
      return readFileSync(ownerLog, 'utf8');
    };
    const ownerLogText = await ownerLogAfterBarrier();
    const ownerEvents = ownerLogText.trim().split('\n').map(line => JSON.parse(line));
    assert.ok(ownerEvents.some(event => event.owner === 'next' && event.status === 200));
    assert.ok(ownerEvents.some(event => event.owner === 'legacy_static' && event.status === 200));
    assert.ok(ownerEvents.every(event => event.event === 'html_renderer' && /^[a-f0-9]{32}$/.test(event.request_id)));
    assert.doesNotMatch(ownerLogText, /private-query|private-cookie|\/tierlist\//);
    // The barrier was a JavaScript response; after a second one its line would be readable.
    assert.equal((await ownerLogAfterBarrier()).trim().split('\n').length, ownerEvents.length,
      'JavaScript responses must not enter the HTML ownership log');
    // Archetype details (E9 S3b, #543): the page decides for Standard and Wild alike (its meta robots
    // follow the indexing rule), nginx keeps only every error out of the index.
    const standardArchetype = await requestNginx(port, '/standard/archetypes/standard/tempo-mage/');
    assert.equal(standardArchetype.status, 200, 'a Standard archetype must reach Next');
    assert.match(standardArchetype.body, /Next archetype detail/);
    assert.equal(standardArchetype.headers['x-robots-tag'], undefined,
      'nginx must not put noindex on a Standard archetype: its page decides');
    const weakArchetype = await requestNginx(port, '/standard/archetypes/standard/weak-mage/');
    assert.equal(weakArchetype.status, 200);
    assert.deepEqual(weakArchetype.headersDistinct['x-robots-tag'], ['noindex, follow'],
      'a header the app sends passes through once, not hidden and not doubled');
    const wildArchetype = await requestNginx(port, '/standard/archetypes/wild/tempo-mage/');
    assert.equal(wildArchetype.status, 200);
    assert.match(wildArchetype.body, /Next wild archetype detail/);
    assert.equal(wildArchetype.headers['x-robots-tag'], undefined,
      'nginx must not put noindex on a Wild archetype either: its page decides');
    // The Wild list (#543): its own address, one permanent hop from the address without the slash, query kept.
    const wildListRedirect = await requestNginx(port, '/standard/archetypes/wild?class=mage');
    assert.equal(wildListRedirect.status, 301);
    const wildListTarget = new URL(wildListRedirect.headers.location);
    assert.equal(`${wildListTarget.pathname}${wildListTarget.search}`, '/standard/archetypes/wild/?class=mage');
    const failedWildList = await requestNginx(port, '/standard/archetypes/wild/?fail=1');
    assert.equal(failedWildList.status, 503, 'Wild archetype list upstream errors must retain their status');
    assert.equal(failedWildList.headers['x-robots-tag'], 'noindex, nofollow', 'Wild archetype list errors must not be indexed');
    // Deck hub and class pages (#309): one permanent hop adds the slash and keeps the query; Next answers an
    // unknown class with its 404 and a missing catalog with its 503, both kept out of the index.
    for (const [from, to] of [['/standard/decks?utm_source=x', '/standard/decks/?utm_source=x'],
      ['/standard/decks/paladin?utm_source=x', '/standard/decks/paladin/?utm_source=x']]) {
      const decksRedirect = await requestNginx(port, from);
      assert.equal(decksRedirect.status, 301, `${from} normalizes its slash`);
      const target = new URL(decksRedirect.headers.location);
      assert.equal(`${target.pathname}${target.search}`, to);
    }
    for (const path of ['/standard/decks/?fail=1', '/standard/decks/paladin/?fail=1']) {
      const failedDecks = await requestNginx(port, path);
      assert.equal(failedDecks.status, 503, `${path} keeps the Next 503`);
      assert.equal(failedDecks.headers['x-robots-tag'], 'noindex, nofollow', `${path} is not indexed`);
    }
    const missingClass = await requestNginx(port, '/standard/decks/necromancer/');
    assert.equal(missingClass.status, 404, 'an unknown class reaches the Next 404');
    assert.match(missingClass.body, /Next decks class missing/);
    assert.equal(missingClass.headers['x-robots-tag'], 'noindex, nofollow', 'an unknown class is noindex, nofollow');
    for (const path of ['/standard/archetypes/standard/missing-mage/', '/standard/archetypes/wild/missing-mage/']) {
      const missing = await requestNginx(port, path);
      assert.equal(missing.status, 404, `${path} keeps the Next 404`);
      assert.match(missing.body, /missing/);
      assert.equal(missing.headers['x-robots-tag'], 'noindex, nofollow', `${path} 404 is noindex, nofollow`);
    }
    // Not a Standard or Wild format, an unsafe slug or a slug over 120 characters never reaches Next.
    for (const path of ['/standard/archetypes/arena/tempo-mage/', '/standard/archetypes/standard/Tempo-Mage/',
      `/standard/archetypes/standard/${'a'.repeat(121)}/`, '/standard/meta/arena/tempo-mage/',
      '/standard/meta/standard/Tempo-Mage', `/standard/meta/standard/${'a'.repeat(121)}`]) {
      const invalid = await requestNginx(port, path);
      assert.equal(invalid.status, 404, `${path} is a real 404`);
      assert.equal(invalid.headers['x-robots-tag'], 'noindex, nofollow', `${path} 404 is noindex, nofollow`);
      assert.equal(invalid.headers.location, undefined, `${path} must not redirect`);
    }
    // The old /standard/meta/<format>/<slug> family has one permanent hop to /standard/archetypes/...,
    // with or without the slash, and the query string travels with it.
    for (const [from, to] of [
      ['/standard/meta/standard/tempo-mage', '/standard/archetypes/standard/tempo-mage/'],
      ['/standard/meta/standard/tempo-mage/', '/standard/archetypes/standard/tempo-mage/'],
      ['/standard/meta/wild/tempo-mage', '/standard/archetypes/wild/tempo-mage/'],
      ['/standard/meta/wild/tempo-mage/', '/standard/archetypes/wild/tempo-mage/'],
      ['/standard/meta/standard/tempo-mage?utm_source=yandex&yclid=123', '/standard/archetypes/standard/tempo-mage/?utm_source=yandex&yclid=123'],
      ['/standard/meta/standard/tempo-mage/?utm_source=yandex', '/standard/archetypes/standard/tempo-mage/?utm_source=yandex'],
    ]) {
      const legacy = await requestNginx(port, from);
      assert.equal(legacy.status, 301, `${from} must redirect permanently`);
      const target = new URL(legacy.headers.location);
      assert.equal(`${target.pathname}${target.search}`, to, `${from} goes straight to the archetype URL`);
      assert.match(legacy.headers['cache-control'] || '', /no-store/, `${from} redirect stays easy to roll back`);
      assert.equal(legacy.headers['x-robots-tag'], 'noindex, follow', `${from} redirect is noindex`);
      // One hop: the target answers by itself and does not redirect again.
      const landed = await requestNginx(port, `${target.pathname}${target.search}`);
      assert.equal(landed.status, 200, `${from} lands on a page, not on a second redirect`);
      assert.equal(landed.headers.location, undefined);
    }
    // A well-formed slug that the app does not know redirects once and then gets the app's 404.
    const legacyMissing = await requestNginx(port, '/standard/meta/standard/missing-mage/');
    assert.equal(legacyMissing.status, 301);
    assert.equal(new URL(legacyMissing.headers.location).pathname, '/standard/archetypes/standard/missing-mage/');
    const legacyHead = await requestNginx(port, '/standard/meta/standard/tempo-mage', 'HEAD');
    assert.equal(legacyHead.status, 301);
    assert.equal(new URL(legacyHead.headers.location).pathname, '/standard/archetypes/standard/tempo-mage/');
    assert.equal(legacyHead.body, '');
    // Meta of Wild has its own path: the slash is added in one hop, the page is Next's, an
    // unknown segment is a real 404, and the old ?format=wild query is one hop with other keys kept.
    const wildNoSlash = await requestNginx(port, '/standard/meta/wild?utm_source=x');
    assert.equal(wildNoSlash.status, 301);
    assert.equal(new URL(wildNoSlash.headers.location).pathname + new URL(wildNoSlash.headers.location).search, '/standard/meta/wild/?utm_source=x');
    const wildPage = await requestNginx(port, '/standard/meta/wild/');
    assert.equal(wildPage.status, 200);
    assert.match(wildPage.body, /Next meta wild/);
    assert.equal(wildPage.headers['x-robots-tag'], undefined, 'the Wild meta page is indexable');
    assert.equal((await requestNginx(port, '/standard/meta/foo/')).status, 404);
    for (const [from, to] of [
      ['/standard/meta/?format=wild', '/standard/meta/wild/'],
      ['/standard/meta?format=wild', '/standard/meta/wild/'],
      ['/standard/meta?format=wild&rank=legend', '/standard/meta/wild/?rank=legend'],
      ['/standard/meta/?format=wild&utm_source=x', '/standard/meta/wild/?utm_source=x'],
      ['/standard/meta/?utm_source=x&format=wild', '/standard/meta/wild/?utm_source=x'],
      ['/standard/meta/?a=1&format=wild&b=2', '/standard/meta/wild/?a=1&b=2'],
    ]) {
      const old = await requestNginx(port, from);
      assert.equal(old.status, 301, `${from} must redirect permanently`);
      const target = new URL(old.headers.location);
      assert.equal(`${target.pathname}${target.search}`, to);
      assert.match(old.headers['cache-control'] || '', /no-store/);
    }
    for (const path of ['/standard/meta/?format=standard', '/standard/meta/?format=wilder', '/standard/meta/']) {
      assert.equal((await requestNginx(port, path)).status, 200, `${path} stays the Standard page`);
    }
    // The archetype URL without a slash still gets its slash in one hop, query kept, without noindex.
    const archetypeSlash = await requestNginx(port, '/standard/archetypes/standard/tempo-mage?period=7d');
    assert.equal(archetypeSlash.status, 301);
    const archetypeSlashTarget = new URL(archetypeSlash.headers.location);
    assert.equal(`${archetypeSlashTarget.pathname}${archetypeSlashTarget.search}`, '/standard/archetypes/standard/tempo-mage/?period=7d');
    assert.equal(archetypeSlash.headers['x-robots-tag'], undefined,
      'the slash redirect of an archetype carries no forced noindex');
    for (const path of ['/cosmetics/', '/cosmetics/heroes/', '/cosmetics/coins/', '/cosmetics/pets/']) {
      const listing = await requestNginx(port, path);
      assert.equal(listing.status, 200, `${path} must reach Next`);
      assert.match(listing.body, /Next \/cosmetics\//);
      assert.equal(listing.headers['x-robots-tag'], undefined);
    }
    const cosmeticsFilter = await requestNginx(port, '/cosmetics/heroes/?class=mage');
    assert.equal(cosmeticsFilter.status, 200);
    assert.equal(cosmeticsFilter.headers['x-robots-tag'], 'noindex, follow');
    const cosmeticsDetail = await requestNginx(port, '/cosmetics/heroes/HERO_QA_001/');
    assert.equal(cosmeticsDetail.status, 200);
    assert.match(cosmeticsDetail.body, /Next cosmetic detail/);
    assert.equal(cosmeticsDetail.headers['x-robots-tag'], undefined);
    const cosmeticsMissing = await requestNginx(port, '/cosmetics/heroes/MISSING/');
    assert.equal(cosmeticsMissing.status, 404);
    assert.equal(cosmeticsMissing.headers['x-robots-tag'], 'noindex, nofollow');
    const cosmeticsOutage = await requestNginx(port, '/cosmetics/heroes/UNAVAILABLE/');
    assert.equal(cosmeticsOutage.status, 503);
    assert.equal(cosmeticsOutage.headers['retry-after'], '300');
    assert.equal(cosmeticsOutage.headers['x-robots-tag'], 'noindex, nofollow');
    for (const path of ['/cosmetics/unknown/', '/cosmetics/unknown/ID/', '/cosmetics/heroes/ID/extra/']) {
      const invalid = await requestNginx(port, path);
      assert.equal(invalid.status, 404, `${path} must remain a Next 404`);
      assert.equal(invalid.headers['x-robots-tag'], 'noindex, nofollow');
    }
    const cosmeticsRedirect = await requestNginx(port, '/cosmetics/heroes/HERO_QA_001');
    assert.equal(cosmeticsRedirect.status, 301);
    assert.match(cosmeticsRedirect.headers.location || '', /\/cosmetics\/heroes\/HERO_QA_001\/$/);
    const guideFilter = await requestNginx(port, '/guides-archive/?q=arena');
    assert.equal(guideFilter.headers['x-robots-tag'], 'noindex, follow');
    // /articles/ is prerendered: its HTML is the same for every query, so a
    // paginated URL stays out of the index through Nginx.
    const articlesPage = await requestNginx(port, '/articles/?page=2');
    assert.equal(articlesPage.headers['x-robots-tag'], 'noindex, follow');
    assert.equal((await requestNginx(port, '/articles/')).headers['x-robots-tag'], undefined);
    for (const path of ['/guides-archive/guide-1/?fail=1', '/standard/archetypes/standard/tempo-mage/?fail=1', '/library/?fail=1', '/library/archive/minions/?fail=1']) {
      const failed = await requestNginx(port, path);
      assert.equal(failed.status, 503);
      assert.equal(failed.headers['x-robots-tag'], 'noindex, nofollow');
    }

    const galleryRedirect = await requestNginx(port, '/gallery');
    assert.equal(galleryRedirect.status, 301, 'gallery must retain its canonical slash redirect');
    assert.match(galleryRedirect.headers.location || '', /\/gallery\/$/);
    const galleryQuery = await requestNginx(port, '/gallery/?from=qa');
    assert.match(galleryQuery.body, /Next gallery/, 'gallery query must keep the Next owner');
    assert.match(galleryQuery.headers['cache-control'] || '', /no-store/,
      'request-time gallery HTML must not be cached at the edge');
    const heroesRedirect = await requestNginx(port, '/heroes');
    assert.equal(heroesRedirect.status, 301, 'heroes listing must retain its canonical slash redirect');
    assert.match(heroesRedirect.headers.location || '', /\/heroes\/$/);
    const heroesQuery = await requestNginx(port, '/heroes/?from=qa');
    assert.match(heroesQuery.body, /Next heroes/, 'heroes listing query must keep the Next owner');
    assert.match(heroesQuery.headers['cache-control'] || '', /no-store/,
      'heroes listing HTML must not be cached at the edge');

    const authState = await requestNginx(port, '/?login');
    assert.match(authState.body, /Next home/, 'login state must reach Next');
    assert.equal(authState.headers['x-robots-tag'], 'noindex, nofollow', 'auth state robots header');
    const failedHome = await requestNginx(port, '/?fail=1');
    assert.equal(failedHome.status, 503, 'home upstream errors must retain their status');
    assert.equal(failedHome.headers['x-robots-tag'], 'noindex, nofollow', 'home errors must not be indexed');
    const facetedState = await requestNginx(port, '/articles/?search=meta');
    assert.equal(facetedState.headers['x-robots-tag'], 'noindex, follow', 'faceted state robots header');
    const failedArticles = await requestNginx(port, '/articles/?fail=1');
    assert.equal(failedArticles.status, 503, 'article upstream errors must retain their status');
    assert.equal(failedArticles.headers['x-robots-tag'], 'noindex, nofollow', 'article errors must not be indexed');
    const failedContests = await requestNginx(port, '/contests/?fail=1');
    assert.equal(failedContests.status, 503, 'contest upstream errors must retain their status');
    assert.equal(failedContests.headers['x-robots-tag'], 'noindex, nofollow', 'contest errors must not be indexed');
    const failedClasses = await requestNginx(port, '/classes/?fail=1');
    assert.equal(failedClasses.status, 503, 'Arena class upstream errors must retain their status');
    assert.equal(failedClasses.headers['x-robots-tag'], 'noindex, nofollow', 'Arena class errors must not be indexed');
    const failedTierlist = await requestNginx(port, '/tierlist/?fail=1');
    assert.equal(failedTierlist.status, 503, 'Arena tier-list upstream errors must retain their status');
    assert.equal(failedTierlist.headers['x-robots-tag'], 'noindex, nofollow', 'Arena tier-list errors must not be indexed');
    const failedTierlistClass = await requestNginx(port, '/tierlist/mage/?fail=1');
    assert.equal(failedTierlistClass.status, 503, 'Arena tier-list class page upstream errors must retain their status');
    assert.equal(failedTierlistClass.headers['x-robots-tag'], 'noindex, nofollow', 'Arena tier-list class page errors must not be indexed');
    const failedLegendaries = await requestNginx(port, '/legendaries/?fail=1');
    assert.equal(failedLegendaries.status, 503, 'Arena legendaries upstream errors must retain their status');
    assert.equal(failedLegendaries.headers['x-robots-tag'], 'noindex, nofollow', 'Arena legendaries errors must not be indexed');
    const failedMatchups = await requestNginx(port, '/standard/matchups/?fail=1');
    assert.equal(failedMatchups.status, 503, 'Standard matchups upstream errors must retain their status');
    assert.equal(failedMatchups.headers['x-robots-tag'], 'noindex, nofollow', 'Standard matchups errors must not be indexed');
    const failedMeta = await requestNginx(port, '/standard/meta/?fail=1');
    assert.equal(failedMeta.status, 503, 'Standard meta upstream errors must retain their status');
    assert.equal(failedMeta.headers['x-robots-tag'], 'noindex, nofollow', 'Standard meta errors must not be indexed');
    const failedFunDecks = await requestNginx(port, '/standard/fun-decks/?fail=1');
    assert.equal(failedFunDecks.status, 503, 'Fun decks upstream errors must retain their status');
    assert.equal(failedFunDecks.headers['x-robots-tag'], 'noindex, nofollow', 'Fun decks errors must not be indexed');
    const failedGold = await requestNginx(port, '/standard/vicious-gold/?fail=1');
    assert.equal(failedGold.status, 503, 'Vicious Gold upstream errors must retain their status');
    assert.equal(failedGold.headers['x-robots-tag'], 'noindex, nofollow', 'Vicious Gold errors must not be indexed');

    const adminRedirectResponse = await requestNginx(port, '/admin');
    assert.equal(adminRedirectResponse.status, 301, 'admin slash redirect');
    assert.equal(adminRedirectResponse.headers['x-robots-tag'], 'noindex, nofollow', 'admin redirect robots');
    const adminResponse = await requestNginx(port, '/admin/', 'GET', { Cookie: 'session=local' });
    assert.equal(adminResponse.status, 200, 'admin document');
    assert.equal(adminResponse.headers['x-robots-tag'], 'noindex, nofollow', 'admin document robots');
    assert.match(adminResponse.headers['cache-control'] || '', /no-store/, 'admin document cache');
    assert.match(adminResponse.body, /next-admin-guard/, 'admin document owner');
    assert.equal(adminResponse.headers['x-fixture-cookie-forwarded'], 'yes', 'admin session cookie');
    const failedAdmin = await requestNginx(port, '/admin/?fail=1');
    assert.equal(failedAdmin.status, 503, 'admin upstream errors must retain status');
    assert.equal(failedAdmin.headers['x-robots-tag'], 'noindex, nofollow', 'admin error robots');
    assert.match(failedAdmin.headers['cache-control'] || '', /no-store/, 'admin error cache');

    const deckBuilderRedirectResponse = await requestNginx(port, '/deck-builder?code=AAECA123');
    assert.equal(deckBuilderRedirectResponse.status, 301, 'deck-builder slash redirect');
    assert.equal(deckBuilderRedirectResponse.headers['x-robots-tag'], 'noindex, nofollow', 'deck-builder redirect robots');
    const deckBuilderRedirectUrl = new URL(deckBuilderRedirectResponse.headers.location);
    assert.equal(`${deckBuilderRedirectUrl.pathname}${deckBuilderRedirectUrl.search}`, '/deck-builder/?code=AAECA123',
      'deck-builder slash redirect must preserve an imported code');
    const deckBuilderResponse = await requestNginx(port, '/deck-builder/', 'GET', { Cookie: 'session=local' });
    assert.equal(deckBuilderResponse.status, 200, 'deck-builder document');
    assert.equal(deckBuilderResponse.headers['x-robots-tag'], 'noindex, nofollow', 'deck-builder document robots');
    assert.match(deckBuilderResponse.headers['cache-control'] || '', /no-store/, 'deck-builder document cache');
    assert.match(deckBuilderResponse.body, /next-deck-builder-guard/, 'deck-builder document owner');
    assert.equal(deckBuilderResponse.headers['x-fixture-cookie-forwarded'], 'yes', 'deck-builder session cookie');
    const failedDeckBuilder = await requestNginx(port, '/deck-builder/?fail=1');
    assert.equal(failedDeckBuilder.status, 503, 'deck-builder upstream errors retain status');
    assert.equal(failedDeckBuilder.headers['x-robots-tag'], 'noindex, nofollow', 'deck-builder error robots');
    assert.match(failedDeckBuilder.headers['cache-control'] || '', /no-store/, 'deck-builder error cache');

    for (const path of ['/archetypes/', '/archetypes/856/', '/archetypes/wild/']) {
      const canonical = path.slice(0, -1);
      const redirected = await requestNginx(port, `${canonical}?archetype=Wild%20Mage`);
      assert.equal(redirected.status, 301, `${path} slash redirect`);
      assert.equal(new URL(redirected.headers.location).pathname, path);
      assert.equal(new URL(redirected.headers.location).searchParams.get('archetype'), 'Wild Mage');
      const page = await requestNginx(port, path, 'GET', { Cookie: 'session=local' });
      assert.equal(page.status, 200, `${path} document`);
      assert.equal(page.headers['x-robots-tag'], 'noindex, nofollow', `${path} robots`);
      assert.match(page.headers['cache-control'] || '', /no-store/, `${path} cache`);
      assert.match(page.body, /next-archetypes-guard/, `${path} Next owner`);
      assert.equal(page.headers['x-fixture-cookie-forwarded'], 'yes', `${path} session cookie`);
      const failed = await requestNginx(port, `${path}?fail=1`);
      assert.equal(failed.status, 503, `${path} upstream error`);
      assert.equal(failed.headers['x-robots-tag'], 'noindex, nofollow', `${path} error robots`);
      assert.match(failed.headers['cache-control'] || '', /no-store/, `${path} error cache`);
    }

    for (const encodedProfilePath of ['/id/%31', '/id/%31/']) {
      const encodedProfile = await requestNginx(port, encodedProfilePath);
      assert.equal(encodedProfile.status, 301,
        `${encodedProfilePath} must normalize to the canonical ASCII profile path`);
      assert.equal(new URL(encodedProfile.headers.location, 'http://arena.test').pathname, '/id/1/',
        `${encodedProfilePath} canonical profile target`);
    }
    const profileWithEncodedQuery = await requestNginx(port, '/id/1/?return_to=%2F');
    assert.equal(profileWithEncodedQuery.status, 200,
      'percent encoding in a profile query must not trigger pathname normalization');

    for (const technicalFixture of [
      { path: '/api', status: 200, body: /"api":true/, cache: /max-age=17/ },
      { path: '/api/missing', status: 404, body: /"error":"missing"/, cache: /max-age=11/ },
      { path: '/health/live', status: 200, body: /"status":"ok"/, cache: /no-store/ },
      { path: '/metrics', status: 200, body: /arena_requests_total/, cache: /no-store/ },
    ]) {
      const technical = await requestNginx(port, technicalFixture.path);
      assert.equal(technical.status, technicalFixture.status, `${technicalFixture.path} upstream status`);
      assert.match(technical.body, technicalFixture.body, `${technicalFixture.path} upstream body`);
      assert.match(technical.headers['cache-control'] || '', technicalFixture.cache,
        `${technicalFixture.path} upstream cache policy`);
      assert.equal(technical.headers['x-robots-tag'], 'noindex, nofollow',
        `${technicalFixture.path} technical robots policy`);
      assert.equal(technical.headers['x-content-type-options'], 'nosniff',
        `${technicalFixture.path} shared security headers`);
      if (technicalFixture.path.startsWith('/api')) {
        assert.equal(technical.headers['x-upstream-edge-region'], 'origin',
          `${technicalFixture.path} trusted edge region propagation`);
      }
    }

    for (const sitemapFixture of [
      { path: '/sitemap.xml', status: 200, etag: '"sitemap-index"', source: 'static' },
      { path: '/sitemaps/static.xml', status: 200, etag: '"sitemap-static"', source: 'static' },
      { path: '/sitemaps/standard-cards.xml', status: 200, etag: '"sitemap-cards"', source: 'catalog' },
      { path: '/sitemaps/unknown.xml', status: 404, etag: undefined, source: undefined },
    ]) {
      const sitemap = await requestNginx(port, sitemapFixture.path);
      assert.equal(sitemap.status, sitemapFixture.status, `${sitemapFixture.path} runtime status`);
      assert.equal(sitemap.headers.etag, sitemapFixture.etag, `${sitemapFixture.path} ETag passthrough`);
      assert.equal(sitemap.headers['x-sitemap-source'], sitemapFixture.source,
        `${sitemapFixture.path} diagnostic passthrough`);
      if (sitemapFixture.status === 200) {
        assert.match(sitemap.headers['content-type'] || '', /^application\/xml/i,
          `${sitemapFixture.path} XML content type`);
        assert.match(sitemap.headers['cache-control'] || '', /public, max-age=600/,
          `${sitemapFixture.path} cache policy passthrough`);
      } else {
        assert.match(sitemap.headers['cache-control'] || '', /no-store/,
          `${sitemapFixture.path} missing-segment cache policy`);
      }
    }

    const cardRedirect = await requestNginx(
      port,
      '/standard/cards/standard/CARD_OK?utm_source=contract',
    );
    assert.equal(cardRedirect.status, 301, 'card detail must normalize its slash once');
    const cardRedirectTarget = new URL(cardRedirect.headers.location);
    assert.equal(
      `${cardRedirectTarget.pathname}${cardRedirectTarget.search}`,
      '/standard/cards/standard/CARD_OK/?utm_source=contract',
      'card detail slash normalization must preserve the query string',
    );

    const validCard = await requestNginx(port, '/standard/cards/standard/CARD_OK/');
    assert.equal(validCard.status, 200, 'valid card SSR status must pass through nginx');
    assert.match(validCard.body, /card-upstream-200/, 'valid card SSR body must pass through nginx');
    assert.equal(
      validCard.headers['x-robots-tag'],
      'index, follow, max-image-preview:large',
      'valid card robots policy must pass through nginx',
    );

    for (const segment of ['blizzard:12345', 'blizzard%3A12345', 'blizzard%3a12345']) {
      const redirect = await requestNginx(port, `/standard/cards/standard/${segment}?period=7d`);
      assert.equal(redirect.status, 301);
      const target = new URL(redirect.headers.location);
      assert.equal(target.pathname, '/standard/cards/standard/blizzard%3A12345/');
      assert.equal(target.search, '?period=7d');
      const detail = await requestNginx(port, `/standard/cards/standard/${segment}/`);
      assert.equal(detail.status, 200);
      assert.match(detail.body, /card-upstream-200/, 'Blizzard details reach the authoritative resolver');
    }
    const doubleEncoded = await requestNginx(port, '/standard/cards/standard/blizzard%253A12345/');
    assert.equal(doubleEncoded.status, 404, 'double-encoded identity cannot become a valid card');

    const missingCard = await requestNginx(port, '/standard/cards/standard/MISSING_1/');
    assert.equal(missingCard.status, 404, 'missing card SSR status must pass through nginx');
    assert.match(missingCard.body, /card-upstream-404/, 'missing card SSR body must pass through nginx');
    assert.equal(missingCard.headers['x-robots-tag'], 'noindex, nofollow', 'missing card robots policy');
    assert.match(missingCard.headers['cache-control'] || '', /no-store/, 'missing card cache policy');

    const unavailableCard = await requestNginx(port, '/standard/cards/standard/OUTAGE_1/');
    assert.equal(unavailableCard.status, 503, 'card catalog outage status must pass through nginx');
    assert.match(unavailableCard.body, /card-upstream-503/, 'card catalog outage body must pass through nginx');
    assert.equal(unavailableCard.headers['x-robots-tag'], undefined, 'a transient 503 must not carry noindex');
    assert.equal(unavailableCard.headers['retry-after'], '300', 'outage retry policy must pass through nginx');
    assert.match(unavailableCard.headers['cache-control'] || '', /no-store/, 'outage cache policy');
    for (const path of ['/standard/cards/standard/?fail', '/standard/cards/wild/?fail']) {
      const unavailableListing = await requestNginx(port, path);
      assert.equal(unavailableListing.status, 503, path);
      assert.equal(unavailableListing.headers['x-robots-tag'], undefined, `${path} 503 must not carry noindex`);
    }
    const unavailableBuilder = await requestNginx(port, '/standard/deck-builder/?fail');
    assert.equal(unavailableBuilder.status, 503);
    assert.equal(unavailableBuilder.headers['x-robots-tag'], 'noindex, nofollow', 'only the card pages are exempt');

    const heroRedirect = await requestNginx(port, '/heroes/76521?utm_source=contract');
    assert.equal(heroRedirect.status, 301, 'hero detail must normalize its slash once');
    const heroRedirectTarget = new URL(heroRedirect.headers.location);
    assert.equal(
      `${heroRedirectTarget.pathname}${heroRedirectTarget.search}`,
      '/heroes/76521/?utm_source=contract',
      'hero detail slash normalization must preserve the query string',
    );

    const validHero = await requestNginx(port, '/heroes/76521/');
    assert.equal(validHero.status, 200, 'valid hero SSR status must pass through nginx');
    assert.match(validHero.body, /hero-upstream-200/, 'valid hero SSR body must pass through nginx');
    assert.equal(validHero.headers['x-robots-tag'], undefined,
      'valid hero uses Next metadata without a duplicate robots header');

    const missingHero = await requestNginx(port, '/heroes/999999/');
    assert.equal(missingHero.status, 404, 'missing hero SSR status must pass through nginx');
    assert.match(missingHero.body, /hero-upstream-404/, 'missing hero SSR body must pass through nginx');
    assert.equal(missingHero.headers['x-robots-tag'], 'noindex, nofollow', 'missing hero robots policy');
    assert.match(missingHero.headers['cache-control'] || '', /no-store/, 'missing hero cache policy');

    const unavailableHero = await requestNginx(port, '/heroes/888888/');
    assert.equal(unavailableHero.status, 503, 'hero catalog outage status must pass through nginx');
    assert.match(unavailableHero.body, /hero-upstream-503/, 'hero catalog outage body must pass through nginx');
    assert.equal(unavailableHero.headers['x-robots-tag'], 'noindex, nofollow', 'hero outage robots policy');
    assert.equal(unavailableHero.headers['retry-after'], '300', 'hero outage retry policy must pass through nginx');
    assert.match(unavailableHero.headers['cache-control'] || '', /no-store/, 'hero outage cache policy');

    const bgCardRedirect = await requestNginx(
      port,
      '/library/minions/example-76521?utm_source=contract',
    );
    assert.equal(bgCardRedirect.status, 301, 'BG card detail must normalize its slash once');
    const bgCardRedirectTarget = new URL(bgCardRedirect.headers.location);
    assert.equal(
      `${bgCardRedirectTarget.pathname}${bgCardRedirectTarget.search}`,
      '/library/minions/example-76521/?utm_source=contract',
      'BG card detail slash normalization must preserve the query string',
    );

    const validBgCard = await requestNginx(port, '/library/minions/example-76521/');
    assert.equal(validBgCard.status, 200, 'valid BG card SSR status must pass through nginx');
    assert.match(validBgCard.body, /bg-card-upstream-200/, 'valid BG card SSR body must pass through nginx');
    assert.equal(validBgCard.headers['x-robots-tag'], undefined,
      'valid BG card uses Next metadata without a duplicate robots header');

    const missingBgCard = await requestNginx(port, '/library/minions/missing-999999/');
    assert.equal(missingBgCard.status, 404, 'missing BG card SSR status must pass through nginx');
    assert.match(missingBgCard.body, /bg-card-upstream-404/, 'missing BG card SSR body must pass through nginx');
    assert.equal(missingBgCard.headers['x-robots-tag'], 'noindex, nofollow', 'missing BG card robots policy');
    assert.match(missingBgCard.headers['cache-control'] || '', /no-store/, 'missing BG card cache policy');

    const unavailableBgCard = await requestNginx(port, '/library/spells/outage-888888/');
    assert.equal(unavailableBgCard.status, 503, 'BG catalog outage status must pass through nginx');
    assert.match(unavailableBgCard.body, /bg-card-upstream-503/, 'BG catalog outage body must pass through nginx');
    assert.equal(unavailableBgCard.headers['x-robots-tag'], 'noindex, nofollow', 'BG outage robots policy');
    assert.equal(unavailableBgCard.headers['retry-after'], '300', 'BG outage retry policy must pass through nginx');
    assert.match(unavailableBgCard.headers['cache-control'] || '', /no-store/, 'BG outage cache policy');

    for (const referralPath of ['/r/summer', '/r/summer/']) {
      const referral = await requestNginx(port, referralPath);
      assert.equal(referral.status, 302, `${referralPath} must redirect without a client shell`);
      assert.equal(referral.headers.location, '/contests?from=qa', `${referralPath} redirect target`);
      assert.equal(referral.headers['x-robots-tag'], 'noindex, nofollow', `${referralPath} robots policy`);
      assert.match(referral.headers['cache-control'] || '', /no-store/, `${referralPath} cache policy`);
    }
    const missingReferral = await requestNginx(port, '/r/missing');
    assert.equal(missingReferral.status, 404, 'missing referral must preserve the upstream 404');
    assert.match(missingReferral.body, /referral-upstream-404/, 'missing referral response body');
    assert.equal(missingReferral.headers['x-robots-tag'], 'noindex, nofollow', 'missing referral robots policy');

    assert.equal((await requestNginx(port, '/decks/legacy')).status, 410, 'removed route must be gone');
    for (const removedDraftPath of ['/arena/draft', '/arena/draft/']) {
      const removedDraft = await requestNginx(port, removedDraftPath);
      assert.equal(removedDraft.status, 404, `${removedDraftPath} must be a real 404`);
      assert.equal(
        removedDraft.headers['x-robots-tag'],
        'noindex, nofollow',
        `${removedDraftPath} robots policy`,
      );
    }
    const indexNowKey = await requestNginx(port, '/58284b575f81b49cc64477a6413fe046.txt');
    assert.equal(indexNowKey.status, 200, 'the IndexNow key file is served as a static file');
    assert.equal(indexNowKey.body, '58284b575f81b49cc64477a6413fe046', 'the IndexNow key file holds its own name');
    const missingPage = await requestNginx(port, '/definitely-unknown');
    assert.equal(missingPage.status, 404, 'unknown HTML must be a real 404');
    assert.match(missingPage.body, /<title>Next 404<\/title>/, 'Next 404 document body');
    assert.doesNotMatch(missingPage.body, /Vite 404 must not serve/, 'Vite 404 artifact must be ignored');
    const directErrorDocument = await requestNginx(port, '/404.html');
    assert.equal(directErrorDocument.status, 404, 'direct error document URL must remain a real 404');
    assert.match(directErrorDocument.body, /<title>Next 404<\/title>/, 'direct error document uses Next');
    for (const missingAssetPath of ['/assets/missing.js', '/wallpaper/missing.webp']) {
      const missingAsset = await requestNginx(port, missingAssetPath);
      assert.equal(missingAsset.status, 404, `${missingAssetPath} must be a real 404`);
      assert.doesNotMatch(missingAsset.body, /Next 404/, `${missingAssetPath} must not render a dynamic HTML page`);
    }
    upstream.setErrorDocumentStatus(503);
    const failedMissingPage = await requestNginx(port, '/definitely-unknown');
    assert.equal(failedMissingPage.status, 503, 'Next 404 outage must not be disguised as a missing page');
    upstream.setErrorDocumentStatus(404);
    for (const headFixture of [
      { path: '/tierlist', status: 301 },
      { path: '/standard/matchups', status: 301 },
      { path: '/standard/meta', status: 301 },
      { path: '/standard/fun-decks', status: 301 },
      { path: '/standard/vicious-gold', status: 301 },
      { path: '/standard/archetypes', status: 301 },
      { path: '/heroes/76521/', status: 200 },
      { path: '/heroes/999999/', status: 404, robots: 'noindex, nofollow' },
      { path: '/heroes/888888/', status: 503, robots: 'noindex, nofollow' },
      { path: '/library/minions/example-76521/', status: 200 },
      { path: '/library/anomalies/example-76521/', status: 200 },
      { path: '/library/archive/minions/example-76521/', status: 200 },
      { path: '/library/anomalies/missing-999999/', status: 404, robots: 'noindex, nofollow' },
      { path: '/library/archive/spells/outage-888888/', status: 503, robots: 'noindex, nofollow' },
      { path: '/library/archive/dark-gifts/example-76521/', status: 404, robots: 'noindex, nofollow' },
      { path: '/library/minions/missing-999999/', status: 404, robots: 'noindex, nofollow' },
      { path: '/library/spells/outage-888888/', status: 503, robots: 'noindex, nofollow' },
      { path: '/decks/legacy', status: 410, robots: 'noindex, nofollow' },
      { path: '/arena/draft', status: 404, robots: 'noindex, nofollow' },
      { path: '/arena/draft/', status: 404, robots: 'noindex, nofollow' },
      { path: '/definitely-unknown', status: 404, robots: 'noindex, nofollow' },
    ]) {
      const head = await requestNginx(port, headFixture.path, 'HEAD');
      assert.equal(head.status, headFixture.status, `${headFixture.path} HEAD status`);
      assert.equal(head.body, '', `${headFixture.path} HEAD body`);
      if (headFixture.robots) assert.equal(head.headers['x-robots-tag'], headFixture.robots,
        `${headFixture.path} HEAD robots policy`);
    }
    const missingAsset = await requestNginx(port, '/assets/missing.js');
    assert.equal(missingAsset.status, 404, 'missing asset must stay 404');
    assert.doesNotMatch(
      missingAsset.headers['cache-control'] || '',
      /immutable/,
      'a missing asset must never receive the success-only immutable cache policy',
    );
    const existingAsset = await requestNginx(port, '/assets/app.js');
    assert.equal(existingAsset.status, 200, 'existing asset must resolve');
    assert.match(existingAsset.headers['cache-control'] || '', /immutable/, 'existing asset cache policy');
    assert.equal(
      (await requestNginx(port, '/yandex_eaea2c59052dad81.html')).status,
      200,
      'Yandex verification file must resolve',
    );

    console.log('nginx syntax and runtime HTTP contract passed for the temporary configuration');
  } finally {
    if (nginxProcess) await stopNginx(nginxProcess);
    if (upstream) await stopHttpServer(upstream.server);
    rmSync(root, { recursive: true, force: true });
  }
}

await runNginxContractCheck();
assert.equal(existsSync(join(projectRoot, 'deploy/nginx/README.md')), true, 'operator instructions must be versioned');
console.log(`nginx HTML routing contract passed (${inventory.routes.length} route templates)`);
