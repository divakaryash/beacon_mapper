import { createSessionCache } from './sessionCache.js';
import { iwayRequest, iwayFloorConfigs } from './iwayApi.js';
const cache = createSessionCache({ limit: 24, ttl: 5 * 60 * 1000 });
const pending = new Map();
async function read(kind, args, signal, refresh = false) {
  signal?.throwIfAborted();
  const key = JSON.stringify([kind, ...args]);
  if (refresh) cache.delete(key);
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  let task = pending.get(key);
  if (!task) {
    task = (kind === 'annotations' ? iwayRequest(...args) : iwayFloorConfigs(...args))
      .then(value => cache.set(key, value)).finally(() => { if (pending.get(key) === task) pending.delete(key); });
    pending.set(key, task);
  }
  // A cancelled selection does not cancel a shared request needed by another consumer.
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason || new DOMException('Aborted', 'AbortError'));
    signal?.addEventListener('abort', abort, {once:true});
    task.then(value => { if (!signal?.aborted) resolve(value); }, reject)
      .finally(() => signal?.removeEventListener('abort', abort));
  });
}
export const cachedIwayRequest = (environment, key, building, signal, refresh) => read('annotations', [environment,key,building], signal, refresh);
export const cachedIwayFloorConfigs = (environment,key,venue,signal) => read('configs', [environment,key,venue], signal);
