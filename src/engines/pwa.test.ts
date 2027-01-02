import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { serviceWorkerSource } from '../../scripts/pwa-plugin.mjs';

function worker() {
    const handlers = new Map();
    const deleted = [];
    const added = [];
    let offline = false;
    const shell = new Response('<html>app shell</html>');
    const context = {
        URL, Response,
        Request: class { constructor(url) { this.url = url; } },
        self: { location: { origin: 'https://app.test' }, addEventListener: (type, handler) => handlers.set(type, handler) },
        caches: {
            open: async () => ({
                addAll: async requests => added.push(...requests.map(request => request.url)),
                match: async url => url === '/beacon-mapper/index.html' ? shell.clone() : undefined,
            }),
            keys: async () => ['another-app', 'beacon-mapper-shell:/beacon-mapper/:old', 'beacon-mapper-shell:/other/:old', 'beacon-mapper-shell:/beacon-mapper/:new'],
            delete: async name => { deleted.push(name); return true; },
        },
        fetch: async () => {
            if (offline) throw new Error('Offline');
            return new Response('network', { status: 403 });
        },
    };
    vm.runInNewContext(serviceWorkerSource('/beacon-mapper/', 'new', ['/beacon-mapper/index.html', '/beacon-mapper/assets/app.js']), context);
    return { handlers, added, deleted, offline: () => { offline = true; } };
}

test('PWA worker caches only its build files and removes only its own old versions', async () => {
    const w = worker();
    let promise;
    w.handlers.get('install')({ waitUntil: value => { promise = value; } });
    await promise;
    assert.deepEqual(w.added, ['/beacon-mapper/index.html', '/beacon-mapper/assets/app.js']);
    w.handlers.get('activate')({ waitUntil: value => { promise = value; } });
    await promise;
    assert.deepEqual(w.deleted, ['beacon-mapper-shell:/beacon-mapper/:old']);
});

test('PWA leaves APIs, external maps, POSTs and query URLs untouched', () => {
    const w = worker();
    for (const [url, method] of [
        ['https://app.test/beacon-mapper/api/buildings', 'GET'],
        ['https://maps.test/floor.png', 'GET'],
        ['https://app.test/beacon-mapper/assets/app.js', 'POST'],
        ['https://app.test/beacon-mapper/assets/app.js?token=private', 'GET'],
        ['https://app.test/another-app/assets/app.js', 'GET'],
    ]) {
        w.handlers.get('fetch')({ request: { url, method, mode: 'cors' }, respondWith: () => assert.fail(`Intercepted ${url}`) });
    }
});

test('PWA preserves navigation authorization errors and uses the shell only when offline', async () => {
    const w = worker();
    let response;
    const event = { request: { url: 'https://app.test/beacon-mapper/maps/Test%20Venue', method: 'GET', mode: 'navigate' }, respondWith: value => { response = value; } };
    w.handlers.get('fetch')(event);
    assert.equal((await response).status, 403);
    w.offline();
    w.handlers.get('fetch')(event);
    assert.equal(await (await response).text(), '<html>app shell</html>');
});

test('PWA manifest and Apple icon match the deployed base and expected dimensions', async () => {
    const root = new URL('../../', import.meta.url);
    const manifest = JSON.parse(await readFile(new URL('public/manifest.webmanifest', root), 'utf8'));
    assert.equal(manifest.start_url, '/beacon-mapper/all');
    assert.equal(manifest.scope, '/beacon-mapper/');
    assert.equal(manifest.display, 'standalone');
    for (const icon of [...manifest.icons, { src: 'icons/apple-touch-icon-atom.png', sizes: '180x180' }]) {
        const bytes = await readFile(new URL(`public/${icon.src}`, root));
        assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
        assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, icon.sizes);
    }
});

test('browser tabs use the browser default while installed PWA and Apple icons retain the atom artwork', async () => {
    const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
    assert.doesNotMatch(html, /rel="(?:shortcut )?icon"/);
    assert.match(html, /rel="apple-touch-icon"[^>]+apple-touch-icon-atom\.png/);
});


test('Vite serves manifest and Apple icon at one base path on nested development routes', async () => {
    const { createServer: createHttpServer } = await import('node:http');
    const { createServer } = await import('vite');
    // Supply an unbound HMR server: transforming HTML needs no listening socket.
    const transport = createHttpServer();
    const server = await createServer({configFile:false, base:'/beacon-mapper/', appType:'custom',
        server:{middlewareMode:true, hmr:{server:transport}}});
    try {
        const source=await readFile(new URL('../../index.html',import.meta.url),'utf8');
        for(const route of ['/beacon-mapper/all','/beacon-mapper/dev/Test%20Venue']) {
            const html=await server.transformIndexHtml(route,source);
            assert.match(html,/href="\/beacon-mapper\/manifest\.webmanifest"/);
            assert.match(html,/href="\/beacon-mapper\/icons\/apple-touch-icon-atom\.png"/);
            assert.doesNotMatch(html,/beacon-mapper\/beacon-mapper/);
        }
    } finally { await server.close(); }
});
