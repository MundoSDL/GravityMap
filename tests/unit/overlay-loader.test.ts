// tests/unit/overlay-loader.test.ts
// v0.8.0: worked-out map overlays follow building height overrides, and a failed calculation
// shows on its row and can be retried.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteModel } from '../../src/model/types';

const noiseMap = vi.fn();
vi.mock('../../src/ui/analysis/tools-worker', () => ({
  toolsWorker: () => ({ noiseMap, skyViewMap: vi.fn(), facadeSunMap: vi.fn() }),
}));

const { createMetricRectanglePolygon } = await import('../../src/geo/area');
const { computeUtmOrigin, localMetersToWgs84 } = await import('../../src/geo/projection');
const { buildingHeightOverrides, setBuildingHeightOverride, siteModel } =
  await import('../../src/data/site-loader');
const { noiseMapData, noiseMapVisible, overlayFailed, retryOverlay } =
  await import('../../src/data/overlay-loader');

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function settle() {
  return new Promise((r) => setTimeout(r, 0));
}

describe('overlay loader', () => {
  beforeEach(() => {
    noiseMap.mockReset();
    noiseMapVisible.value = false;
    buildingHeightOverrides.value = {};
    const boundary = createMetricRectanglePolygon(6.6414, 49.7567, 100, 100);
    const origin = computeUtmOrigin(boundary);
    const ring = [
      [-10, -10],
      [10, -10],
      [10, 10],
      [-10, 10],
      [-10, -10],
    ].map(([x, y]) => localMetersToWgs84(x!, y!, origin));
    siteModel.value = {
      id: `site-${Math.random()}`,
      createdAt: '2026-12-03T12:00:00.000Z',
      boundary,
      contextBuffer_m: 100,
      origin,
      layers: {
        building: [
          {
            type: 'Feature',
            properties: { id: 'b-1', height_m: 9, height_source: 'global_default' },
            geometry: { type: 'Polygon', coordinates: [ring] },
          } as unknown as SiteModel['layers']['building'][number],
        ],
        building_part: [],
        road: [],
        rail: [],
        water: [],
        waterway: [],
        green: [],
        landuse: [],
        parcel: [],
        contour: [],
        tree: [],
      },
      analysis: {},
      sourcesUsed: [],
    };
  });

  it('marks a failed overlay and works it out again on retry', async () => {
    noiseMap.mockRejectedValueOnce(new Error('worker crashed')).mockResolvedValue(EMPTY);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    noiseMapVisible.value = true;
    await settle();
    await settle();
    expect(overlayFailed.value.has('noise')).toBe(true);
    expect(noiseMapData.value).toBeNull();

    retryOverlay('noise');
    await settle();
    await settle();
    expect(noiseMap).toHaveBeenCalledTimes(2);
    expect(overlayFailed.value.has('noise')).toBe(false);
    expect(noiseMapData.value).toEqual(EMPTY);
  });

  it('works an overlay out again with the new height when a building is overridden', async () => {
    noiseMap.mockResolvedValue(EMPTY);
    noiseMapVisible.value = true;
    await settle();
    await settle();
    expect(noiseMap).toHaveBeenCalledTimes(1);

    setBuildingHeightOverride('b-1', 24);
    await settle();
    await settle();
    expect(noiseMap).toHaveBeenCalledTimes(2);
    const sent = noiseMap.mock.calls[1]![0] as {
      layers: { building: Array<{ properties: { height_m: number } }> };
    };
    expect(sent.layers.building[0]!.properties.height_m).toBe(24);
  });
});

describe('overlay loader and shadow updates', () => {
  it('does not work overlays out again when only analysis results change', async () => {
    const { windPetalData } = await import('../../src/data/overlay-loader');
    noiseMap.mockReset().mockResolvedValue(EMPTY);
    noiseMapVisible.value = true;
    await settle();
    await settle();
    const calls = noiseMap.mock.calls.length;
    const petals = windPetalData.value;

    // What a shadow result does: a new siteModel with the same site and buildings.
    for (let i = 0; i < 5; i++) {
      siteModel.value = { ...siteModel.value!, analysis: { ...siteModel.value!.analysis } };
    }
    await settle();
    await settle();
    expect(noiseMap).toHaveBeenCalledTimes(calls);
    expect(noiseMapData.value).toEqual(EMPTY);
    expect(windPetalData.value).toBe(petals);
  });
});
