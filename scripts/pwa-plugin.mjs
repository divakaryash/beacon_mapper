import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export function serviceWorkerSource(base, version, assets) {
    return `const CACHE_PREFIX = ${JSON.stringify(`beacon-mapper-shell:${base}:`)};
const CACHE_NAME = CACHE_PREFIX + ${JSON.stringify(version)};
const BASE = ${JSON.stringify(base)};
const FILES = ${JSON.stringify(assets)};
const SHELL = BASE + 'index.html';
const ALLOWED = new Set(FILES);

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE_NAME).then(cache =>
        cache.addAll(FILES.map(url => new Request(url, { cache: 'reload' })))
    ));
    // A new version waits for existing tabs to close; never reload an active editor.
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys
        .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map(key => caches.delete(key))
    )));
});

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;

    if (request.mode === 'navigate') {
        event.respondWith(fetch(request).catch(async () => {
            const cache = await caches.open(CACHE_NAME);
            return (await cache.match(SHELL)) || Response.error();
        }));
        return;
    }

    // Exact build-file allowlist: never cache API requests, map images or query URLs.
    if (url.search || !ALLOWED.has(url.pathname)) return;
    event.respondWith(caches.open(CACHE_NAME).then(async cache =>
        (await cache.match(url.pathname)) || fetch(request)
    ));
});
`;
}

export function pwaPlugin() {
    let base;
    let publicDir;
    return {
        name: 'beacon-mapper-pwa',
        apply: 'build',
        enforce: 'post',
        configResolved(config) {
            base = config.base;
            publicDir = config.publicDir;
        },
        generateBundle(_, bundle) {
            const assets = Object.keys(bundle).filter(name => /\.(?:html|js|mjs|css)$/.test(name)).sort();
            const hash = createHash('sha256');
            for (const name of assets) {
                hash.update(name);
                hash.update(bundle[name].type === 'chunk' ? bundle[name].code : bundle[name].source);
            }
            const publicFiles = ['manifest.webmanifest', 'icons/atom-192.png', 'icons/atom-512.png', 'icons/atom-maskable-512.png', 'icons/apple-touch-icon-atom.png'];
            for (const name of publicFiles) hash.update(readFileSync(path.join(publicDir, name)));
            const files = [...assets, ...publicFiles].map(name => base + name);
            this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorkerSource(base, hash.digest('hex').slice(0, 16), files) });
        },
    };
}
