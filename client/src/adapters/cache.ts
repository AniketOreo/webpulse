// Cache controller: the same request can be served with any of five strategies, and the
// policy engine picks the strategy for the current network state.
import { NetError, simFetch } from '../pulse/sim';
import type { CacheStrategy } from '../pulse/types';

export const DATA_CACHE = 'webpulse-data-v1';
export const MEDIA_CACHE = 'webpulse-media-v1';

interface SimpleCache {
  match(url: string): Promise<Response | undefined>;
  put(url: string, res: Response): Promise<void>;
}

// Cache Storage needs a secure context (https or localhost). Fall back to memory elsewhere.
const memory = new Map<string, Map<string, Blob>>();
export async function openCache(name: string): Promise<SimpleCache> {
  if (typeof caches !== 'undefined') {
    const c = await caches.open(name);
    return { match: (u) => c.match(u), put: (u, r) => c.put(u, r) };
  }
  if (!memory.has(name)) memory.set(name, new Map());
  const m = memory.get(name)!;
  return {
    async match(u) {
      const b = m.get(u);
      return b ? new Response(b) : undefined;
    },
    async put(u, r) {
      m.set(u, await r.blob());
    },
  };
}

export async function clearAll() {
  memory.clear();
  if (typeof caches !== 'undefined') await Promise.all([caches.delete(DATA_CACHE), caches.delete(MEDIA_CACHE)]);
}

export type Source = 'network' | 'cache';

/** Fetch JSON with a caching strategy. */
export async function fetchJson<T = unknown>(url: string, strategy: CacheStrategy, timeout = 8000): Promise<{ data: T; source: Source }> {
  const cache = await openCache(DATA_CACHE);
  const fromNetwork = async () => {
    const res = await simFetch(url, { timeout });
    const text = await res.text();
    if (strategy !== 'network-only') await cache.put(url, new Response(text, { headers: { 'content-type': 'application/json' } }));
    return { data: JSON.parse(text) as T, source: 'network' as Source };
  };
  const fromCache = async () => {
    const hit = await cache.match(url);
    return hit ? { data: (await hit.json()) as T, source: 'cache' as Source } : null;
  };

  switch (strategy) {
    case 'network-only':
      return fromNetwork();
    case 'network-first':
      try {
        return await fromNetwork();
      } catch (e) {
        const hit = await fromCache();
        if (hit) return hit;
        throw e;
      }
    case 'stale-while-revalidate': {
      const hit = await fromCache();
      if (hit) {
        fromNetwork().catch(() => undefined);
        return hit;
      }
      return fromNetwork();
    }
    case 'cache-first': {
      const hit = await fromCache();
      return hit ?? fromNetwork();
    }
    case 'cache-only': {
      const hit = await fromCache();
      if (hit) return hit;
      throw new NetError('offline', 'not in cache');
    }
  }
}

/** Read a cached JSON response without touching the network. */
export async function peekJson<T = unknown>(url: string): Promise<T | null> {
  const hit = await (await openCache(DATA_CACHE)).match(url);
  return hit ? ((await hit.json()) as T) : null;
}
