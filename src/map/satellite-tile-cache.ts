// src/map/satellite-tile-cache.ts
// Keeps satellite / aerial imagery tiles on the device, so imagery you have already looked at
// shows again at once, also after a reload or a basemap or provider switch, without downloading
// it a second time. MapLibre fetches raster tiles itself and keeps nothing between visits (and
// the providers' HTTP caching headers are short), so the tiles go through a small custom
// protocol that checks IndexedDB first.
import { del, get, keys, set } from 'idb-keyval';
import { TILE_CACHE_PREFIX, TILE_CACHE_TTL_MS, type CachedTileEntry } from '../storage/tile-cache';

/** Protocol name MapLibre sees in the tile URLs, e.g. `gmsat://https://server…/tile/{z}/{y}/{x}`. */
export const SATELLITE_TILE_PROTOCOL = 'gmsat';
const PROTOCOL_PREFIX = `${SATELLITE_TILE_PROTOCOL}://`;

/** Inside `gravitymap:tile:`, so "Clear my data" and the storage table already cover it. */
export const SATELLITE_TILE_CACHE_PREFIX = `${TILE_CACHE_PREFIX}sat:`;

/** Most satellite tiles kept. About 100 MB at typical JPEG sizes; the excess is dropped. */
export const SATELLITE_TILE_MAX_ENTRIES = 4000;
const PRUNE_EVERY_WRITES = 100;
const MEMORY_FALLBACK_MAX = 300;

/** Only tiles from the satellite providers' own hosts are ever fetched through the protocol. */
const ALLOWED_URL_PREFIXES: readonly string[] = [
  'https://server.arcgisonline.com/',
  'https://tiles.maps.eox.at/',
  'https://geo4.service24.rlp.de/',
];

let protocolRegistered = false;
let writesSincePrune = 0;
/** Bounded fallback for browsers where IndexedDB is unavailable (private mode). */
const memoryFallback = new Map<string, CachedTileEntry>();

export function isSatelliteTileCacheActive(): boolean {
  return protocolRegistered;
}

/**
 * The URL MapLibre should request for a provider tile template: routed through the cache once
 * the protocol is registered, and the plain URL otherwise (tests, or if registration failed).
 */
export function satelliteTileUrl(url: string): string {
  return protocolRegistered ? `${PROTOCOL_PREFIX}${url}` : url;
}

export function satelliteCacheKey(url: string): string {
  return `${SATELLITE_TILE_CACHE_PREFIX}${url}`;
}

async function readCached(key: string, now: number): Promise<ArrayBuffer | null> {
  if (typeof indexedDB !== 'undefined') {
    try {
      const entry = await get<CachedTileEntry>(key);
      if (entry && entry.data instanceof ArrayBuffer) {
        if (now - entry.cachedAt <= TILE_CACHE_TTL_MS) return entry.data;
        await del(key);
      }
      return null;
    } catch {
      // Fall through to the in-memory fallback.
    }
  }
  const entry = memoryFallback.get(key);
  if (!entry) return null;
  if (now - entry.cachedAt > TILE_CACHE_TTL_MS) {
    memoryFallback.delete(key);
    return null;
  }
  return entry.data;
}

async function pruneIfNeeded(): Promise<void> {
  try {
    const ours = (await keys()).filter(
      (k): k is string => typeof k === 'string' && k.startsWith(SATELLITE_TILE_CACHE_PREFIX),
    );
    for (const k of ours.slice(0, Math.max(0, ours.length - SATELLITE_TILE_MAX_ENTRIES))) {
      await del(k);
    }
  } catch {
    // Pruning is best effort.
  }
}

async function writeCached(key: string, data: ArrayBuffer, now: number): Promise<void> {
  const entry: CachedTileEntry = { cachedAt: now, data };
  if (typeof indexedDB !== 'undefined') {
    try {
      await set(key, entry);
      writesSincePrune += 1;
      if (writesSincePrune >= PRUNE_EVERY_WRITES) {
        writesSincePrune = 0;
        void pruneIfNeeded();
      }
      return;
    } catch {
      // Quota or unavailable: fall through to memory.
    }
  }
  if (memoryFallback.size >= MEMORY_FALLBACK_MAX) {
    const oldest = memoryFallback.keys().next().value;
    if (oldest !== undefined) memoryFallback.delete(oldest);
  }
  memoryFallback.set(key, entry);
}

/** MapLibre protocol handler: cached tile if there is one, otherwise download and keep it. */
export async function loadSatelliteTile(
  params: { url: string },
  abortController: AbortController,
  now: number = Date.now(),
): Promise<{ data: ArrayBuffer }> {
  const url = params.url.startsWith(PROTOCOL_PREFIX)
    ? params.url.slice(PROTOCOL_PREFIX.length)
    : params.url;
  if (!ALLOWED_URL_PREFIXES.some((p) => url.startsWith(p))) {
    throw new Error(`Satellite tile host not allowed: ${url}`);
  }

  const key = satelliteCacheKey(url);
  const cached = await readCached(key, now);
  if (cached) return { data: cached.slice(0) };

  const res = await fetch(url, { signal: abortController.signal });
  if (!res.ok) throw new Error(`Satellite tile request failed (${res.status})`);
  // A WMS error comes back as XML with status 200; never keep that as a tile.
  const type = res.headers.get('content-type') ?? '';
  if (!type.startsWith('image/')) throw new Error(`Satellite tile is not an image (${type})`);
  const data = await res.arrayBuffer();
  await writeCached(key, data.slice(0), now);
  return { data };
}

/**
 * Registers the `gmsat:` protocol once. `addProtocol` is MapLibre's; it is passed in so this
 * module stays free of a runtime MapLibre import.
 */
export function registerSatelliteTileProtocol(
  addProtocol: (
    name: string,
    load: (
      params: { url: string },
      abortController: AbortController,
    ) => Promise<{ data: ArrayBuffer }>,
  ) => void,
): void {
  if (protocolRegistered) return;
  addProtocol(SATELLITE_TILE_PROTOCOL, (params, abortController) =>
    loadSatelliteTile(params, abortController),
  );
  protocolRegistered = true;
}

/** Test helper. */
export function resetSatelliteTileCacheForTests(): void {
  protocolRegistered = false;
  writesSincePrune = 0;
  memoryFallback.clear();
}
