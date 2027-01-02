// Bounded, memory-only cache. Credentials and venue data are never persisted here.
export function createSessionCache({ limit = 12, ttl = Infinity } = {}) {
  const entries = new Map();
  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (Date.now() - entry.time >= ttl) { entries.delete(key); return undefined; }
      entries.delete(key); entries.set(key, entry);
      return entry.value;
    },
    set(key, value) {
      entries.delete(key); entries.set(key, { value, time: Date.now() });
      while (entries.size > limit) entries.delete(entries.keys().next().value);
      return value;
    },
    delete(key) { entries.delete(key); },
  };
}
