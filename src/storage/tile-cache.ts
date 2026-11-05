import { del, get, keys, set } from 'idb-keyval';

export const TILE_CACHE_PREFIX = 'gravitymap:tile:';
export const TILE_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface CachedTileEntry {
  cachedAt: number;
  data: ArrayBuffer;
}

const memoryTileCache = new Map<string, CachedTileEntry>();

function cloneBuffer(buffer: ArrayBuffer): ArrayBuffer {
  return buffer.slice(0);
}

/**
 * Builds a deterministic IndexedDB cache key for a vector/PMTiles tile (`archive URL/id + release + z/x/y`).
 */
export function buildTileCacheKey(
  archiveId: string,
  release: string,
  z: number,
  x: number,
  y: number,
): string {
  return `${TILE_CACHE_PREFIX}${archiveId}:${release}:${z}/${x}/${y}`;
}

/**
 * Retrieves a cached tile `ArrayBuffer` by key if present and not expired (30-day TTL).
 * Automatically evicts expired entries.
 */
export async function getCachedTileBuffer(
  key: string,
  nowMs: number = Date.now(),
): Promise<ArrayBuffer | null> {
  if (typeof indexedDB !== 'undefined') {
    try {
      const fromIdb = await get<CachedTileEntry>(key);
      if (fromIdb && fromIdb.data instanceof ArrayBuffer) {
        if (nowMs - fromIdb.cachedAt <= TILE_CACHE_TTL_MS) {
          memoryTileCache.set(key, {
            cachedAt: fromIdb.cachedAt,
            data: cloneBuffer(fromIdb.data),
          });
          return cloneBuffer(fromIdb.data);
        } else {
          await del(key);
          memoryTileCache.delete(key);
          return null;
        }
      }
    } catch {
      // Fall back to in-memory cache when IndexedDB is unavailable in headless/worker contexts
    }
  }

  const fromMemory = memoryTileCache.get(key);
  if (!fromMemory) {
    return null;
  }

  if (nowMs - fromMemory.cachedAt > TILE_CACHE_TTL_MS) {
    memoryTileCache.delete(key);
    return null;
  }

  return cloneBuffer(fromMemory.data);
}

/**
 * Stores a raw tile `ArrayBuffer` in IndexedDB (and the in-memory fallback cache) with the current timestamp.
 */
export async function setCachedTileBuffer(
  key: string,
  data: ArrayBuffer,
  nowMs: number = Date.now(),
): Promise<void> {
  const entry: CachedTileEntry = {
    cachedAt: nowMs,
    data: cloneBuffer(data),
  };

  memoryTileCache.set(key, entry);

  if (typeof indexedDB !== 'undefined') {
    try {
      await set(key, entry);
    } catch {
      // Fall back to in-memory cache
    }
  }
}

/**
 * Clears all cached tiles from IndexedDB and the in-memory fallback store.
 */
export async function clearTileCache(): Promise<void> {
  memoryTileCache.clear();

  if (typeof indexedDB !== 'undefined') {
    try {
      const allKeys = await keys();
      for (const k of allKeys) {
        if (typeof k === 'string' && k.startsWith(TILE_CACHE_PREFIX)) {
          await del(k);
        }
      }
    } catch {
      // Ignore errors in non-IndexedDB environments
    }
  }
}
