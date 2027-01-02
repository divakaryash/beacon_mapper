import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSessionCache} from '../models/sessionCache.js';
import {cachedIwayRequest} from '../models/cachedIwayApi.js';

test('session cache reuses values, evicts least recently used entries, and expires them', () => {
  const cache = createSessionCache({limit:2});
  const value = {rooms:[]};
  cache.set('a',value);cache.set('b',2);
  assert.equal(cache.get('a'),value);
  cache.set('c',3);
  assert.equal(cache.get('b'),undefined);
  assert.equal(cache.get('a'),value);
  const expired = createSessionCache({ttl:0});
  expired.set('old',value);
  assert.equal(expired.get('old'),undefined);
});

test('API cache shares in-flight work, survives one consumer cancellation, and isolates credentials', async () => {
  const original = globalThis.fetch;
  let calls=0;
  const id='123456789012345678901234';
  globalThis.fetch = async () => {calls++;await new Promise(resolve=>setTimeout(resolve,5));return new Response(JSON.stringify({data:'floor-data'}));};
  try {
    const controller=new AbortController();
    const cancelled=cachedIwayRequest('dev','cache-test-key',id,controller.signal);
    const active=cachedIwayRequest('dev','cache-test-key',id);
    controller.abort();
    await assert.rejects(cancelled,{name:'AbortError'});
    assert.deepEqual(await active,{data:'floor-data'});
    await cachedIwayRequest('dev','cache-test-key',id);
    assert.equal(calls,1);
    await cachedIwayRequest('dev','other-test-key',id);
    assert.equal(calls,2);
    await cachedIwayRequest('dev','cache-test-key',id,undefined,true);
    assert.equal(calls,3);
  } finally {globalThis.fetch=original;}
});

test('failed API responses are retried rather than cached', async () => {
  const original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async()=>{calls++;return new Response('{}',{status:calls===1?500:200});};
  try {
    await assert.rejects(cachedIwayRequest('maps','retry-cache-test','abcdefabcdefabcdefabcdef'));
    await cachedIwayRequest('maps','retry-cache-test','abcdefabcdefabcdefabcdef');
    assert.equal(calls,2);
  } finally {globalThis.fetch=original;}
});
