import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SATELLITE_TILE_CACHE_PREFIX,
  loadSatelliteTile,
  registerSatelliteTileProtocol,
  resetSatelliteTileCacheForTests,
  satelliteTileUrl,
} from '../../src/map/satellite-tile-cache';
import { TILE_CACHE_PREFIX, TILE_CACHE_TTL_MS } from '../../src/storage/tile-cache';

const URL1 =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/15/1/2';

function imageResponse(bytes: number[], type = 'image/jpeg', status = 200): Response {
  return new Response(new Uint8Array(bytes), { status, headers: { 'content-type': type } });
}

describe('satellite tile cache', () => {
  beforeEach(() => {
    resetSatelliteTileCacheForTests();
    vi.restoreAllMocks();
  });

  it('keeps its entries under the tile prefix that "Clear my data" removes', () => {
    expect(SATELLITE_TILE_CACHE_PREFIX.startsWith(TILE_CACHE_PREFIX)).toBe(true);
  });

  it('uses plain URLs until the protocol is registered, then routes through it', () => {
    expect(satelliteTileUrl(URL1)).toBe(URL1);
    const addProtocol = vi.fn();
    registerSatelliteTileProtocol(addProtocol);
    registerSatelliteTileProtocol(addProtocol);
    expect(addProtocol).toHaveBeenCalledTimes(1);
    expect(satelliteTileUrl(URL1)).toBe(`gmsat://${URL1}`);
  });

  it('downloads a tile once and serves the repeat from the cache', async () => {
    const fetchMock = vi.fn(async () => imageResponse([1, 2, 3]));
    vi.stubGlobal('fetch', fetchMock);
    const first = await loadSatelliteTile({ url: `gmsat://${URL1}` }, new AbortController());
    const second = await loadSatelliteTile({ url: `gmsat://${URL1}` }, new AbortController());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect([...new Uint8Array(first.data)]).toEqual([1, 2, 3]);
    expect([...new Uint8Array(second.data)]).toEqual([1, 2, 3]);
  });

  it('downloads again once a cached tile is older than 30 days', async () => {
    const fetchMock = vi.fn(async () => imageResponse([9]));
    vi.stubGlobal('fetch', fetchMock);
    const t0 = 1_000_000;
    await loadSatelliteTile({ url: URL1 }, new AbortController(), t0);
    await loadSatelliteTile({ url: URL1 }, new AbortController(), t0 + TILE_CACHE_TTL_MS + 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not keep failed or non-image responses', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(imageResponse([1], 'image/jpeg', 500))
      .mockResolvedValueOnce(imageResponse([1], 'text/xml'))
      .mockResolvedValueOnce(imageResponse([7]));
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadSatelliteTile({ url: URL1 }, new AbortController())).rejects.toThrow();
    await expect(loadSatelliteTile({ url: URL1 }, new AbortController())).rejects.toThrow();
    const ok = await loadSatelliteTile({ url: URL1 }, new AbortController());
    expect([...new Uint8Array(ok.data)]).toEqual([7]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('refuses hosts that are not satellite providers', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      loadSatelliteTile({ url: 'gmsat://https://example.com/x.jpg' }, new AbortController()),
    ).rejects.toThrow(/not allowed/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
