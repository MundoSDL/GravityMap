// tests/unit/analysis-layers-sync.test.ts
// v0.8.0: a shadow update re-syncs every analysis source. Unchanged data (the noise and sky view
// grids above all) must not be sent to MapLibre again, or re-tiling it holds up the new shadows.
import { describe, expect, it, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { upsertGeoJSONSource } from '../../src/map/analysis-layers';

function fakeMap() {
  const sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
  const map = {
    getSource: (id: string) => sources.get(id),
    addSource: vi.fn((id: string) => sources.set(id, { setData: vi.fn() })),
    removeSource: (id: string) => sources.delete(id),
  };
  return { map: map as unknown as maplibregl.Map, sources, addSource: map.addSource };
}

const cell = (value: number): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { value },
  geometry: { type: 'Point', coordinates: [0, 0] },
});

describe('upsertGeoJSONSource', () => {
  it('sends the same features only once', () => {
    const { map, sources } = fakeMap();
    const grid = [cell(1), cell(2)];
    upsertGeoJSONSource(map, 'noise', grid);
    upsertGeoJSONSource(map, 'noise', grid);
    upsertGeoJSONSource(map, 'noise', grid);
    expect(sources.get('noise')!.setData).not.toHaveBeenCalled();

    upsertGeoJSONSource(map, 'noise', [cell(3)]);
    expect(sources.get('noise')!.setData).toHaveBeenCalledTimes(1);
  });

  it('sends an empty source once, then again only after it had data', () => {
    const { map, sources } = fakeMap();
    upsertGeoJSONSource(map, 'wind', []);
    upsertGeoJSONSource(map, 'wind', []);
    expect(sources.get('wind')!.setData).not.toHaveBeenCalled();
    upsertGeoJSONSource(map, 'wind', [cell(1)]);
    upsertGeoJSONSource(map, 'wind', []);
    expect(sources.get('wind')!.setData).toHaveBeenCalledTimes(2);
  });

  it('adds the source again after a style change dropped it', () => {
    const { map, sources, addSource } = fakeMap();
    const grid = [cell(1)];
    upsertGeoJSONSource(map, 'sky', grid);
    sources.delete('sky');
    upsertGeoJSONSource(map, 'sky', grid);
    expect(addSource).toHaveBeenCalledTimes(2);
  });
});
