// Adaptive media: images come in three qualities, and offline any cached quality will do.
import { NetError, simFetch } from '../pulse/sim';
import type { CacheStrategy, Quality } from '../pulse/types';
import { MEDIA_CACHE, openCache } from './cache';

const ORDER: Quality[] = ['hd', 'md', 'ld'];
export const mediaUrl = (id: number, q: Quality) => `/api/media/${id}?q=${q}`;

export interface LoadedImage {
  url: string;
  quality: Quality;
  source: 'network' | 'cache';
}

async function anyCached(id: number, prefer: Quality) {
  const cache = await openCache(MEDIA_CACHE);
  for (const q of [prefer, ...ORDER.filter((x) => x !== prefer)]) {
    const hit = await cache.match(mediaUrl(id, q));
    if (hit) return { blob: await hit.blob(), quality: q };
  }
  return null;
}

/** True if this image is cached at quality `q` or better. */
async function cachedAtLeast(id: number, q: Quality) {
  const cache = await openCache(MEDIA_CACHE);
  for (const x of ORDER.slice(0, ORDER.indexOf(q) + 1)) if (await cache.match(mediaUrl(id, x))) return true;
  return false;
}

async function fromNetwork(id: number, q: Quality, store: boolean, timeout: number) {
  const res = await simFetch(mediaUrl(id, q), { timeout });
  const blob = await res.blob();
  if (store) await (await openCache(MEDIA_CACHE)).put(mediaUrl(id, q), new Response(blob, { headers: { 'content-type': 'image/png' } }));
  return { blob, quality: q };
}

export async function loadImage(id: number, q: Quality, strategy: CacheStrategy, timeout = 10000): Promise<LoadedImage> {
  const store = strategy !== 'network-only';
  let got: { blob: Blob; quality: Quality } | null = null;
  let source: 'network' | 'cache' = 'network';

  if (strategy === 'network-only') got = await fromNetwork(id, q, false, timeout);
  else if (strategy === 'network-first') {
    try {
      got = await fromNetwork(id, q, store, timeout);
    } catch (e) {
      got = await anyCached(id, q);
      source = 'cache';
      if (!got) throw e;
    }
  } else {
    // stale-while-revalidate, cache-first and cache-only all try the cache first
    got = await anyCached(id, q);
    source = 'cache';
    if (!got) {
      if (strategy === 'cache-only') throw new NetError('offline', 'image not cached');
      got = await fromNetwork(id, q, store, timeout);
      source = 'network';
    }
  }
  return { url: URL.createObjectURL(got.blob), quality: got.quality, source };
}

/** Download and cache an image unless an equal or better copy is already cached. */
export async function prefetchImage(id: number, q: Quality): Promise<boolean> {
  if (await cachedAtLeast(id, q)) return false;
  try {
    await fromNetwork(id, q, true, 8000);
    return true;
  } catch {
    return false;
  }
}
