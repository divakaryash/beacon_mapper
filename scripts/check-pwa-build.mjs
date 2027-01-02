import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const dist = new URL('../dist/',import.meta.url);
const base='/beacon-mapper/';
const html=await readFile(new URL('index.html',dist),'utf8');
assert.ok(html.includes(`href="${base}manifest.webmanifest"`));
assert.ok(html.includes(`href="${base}icons/apple-touch-icon-atom.png"`));
assert.ok(html.includes('name="apple-mobile-web-app-capable" content="yes"'));
assert.ok(!html.includes('%BASE_URL%'));
const manifest=JSON.parse(await readFile(new URL('manifest.webmanifest',dist),'utf8'));
assert.equal(manifest.id,base);
assert.equal(manifest.scope,base);
assert.equal(manifest.start_url,`${base}all`);
assert.equal(manifest.display,'standalone');
assert.ok(manifest.icons.some(icon=>icon.sizes==='192x192'&&icon.purpose==='any'));
assert.ok(manifest.icons.some(icon=>icon.sizes==='512x512'&&icon.purpose==='any'));
for(const icon of [...manifest.icons,{src:'icons/apple-touch-icon-atom.png',sizes:'180x180'}]) {
  const bytes=await readFile(new URL(icon.src,dist));
  assert.equal(bytes.subarray(1,4).toString(),'PNG');
  assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`,icon.sizes);
}
const worker=await readFile(new URL('sw.js',dist),'utf8');
const files=vm.runInNewContext(`${worker}\nFILES`,{self:{addEventListener(){}}});
assert.ok(files.includes(`${base}index.html`));
assert.ok(files.includes(`${base}manifest.webmanifest`));
for(const file of files) {
  assert.ok(file.startsWith(base));
  assert.ok(!file.includes('?'));
  await readFile(new URL(file.slice(base.length),dist));
}
assert.doesNotMatch(worker,/\bskipWaiting\s*\(|clients\.claim\s*\(/);
const scripts=[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(match=>match[1]);
assert.ok(scripts.length);
for(const src of scripts) {
  assert.ok(src.startsWith(`${base}assets/`));
  const code=await readFile(new URL(src.slice(base.length),dist),'utf8');
  assert.ok(code.includes('beforeinstallprompt'));
  assert.ok(code.includes('appinstalled'));
  assert.ok(code.includes('sw.js'));
  assert.ok(code.includes('updateViaCache'));
}
console.log(`Production PWA checks passed: manifest, Apple metadata, icons, ${files.length} precache files, install events, and waiting-worker policy.`);
