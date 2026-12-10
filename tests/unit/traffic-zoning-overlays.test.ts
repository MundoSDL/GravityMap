// tests/unit/traffic-zoning-overlays.test.ts
// v0.24.0: the two layers work out of the box in Amman and Trier (the global estimates), take
// official data from a registered feed for a city that has one, and say when that feed fails.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SiteModel } from '../../src/model/types';
import type { RegionalSource } from '../../src/data/regional/types';

const { createMetricRectanglePolygon } = await import('../../src/geo/area');
const { computeUtmOrigin } = await import('../../src/geo/projection');
const { siteModel } = await import('../../src/data/site-loader');
const { trafficData, trafficVisible, zoningData, zoningVisible, overlayBasis, overlayFailed } =
  await import('../../src/data/overlay-loader');
const { registerRegionalSource } = await import('../../src/data/regional/registry');

const settle = () => new Promise((r) => setTimeout(r, 0));

const CITIES = {
  amman: { lon: 35.9106, lat: 31.9539 },
  trier: { lon: 6.6414, lat: 49.7567 },
} as const;

function siteAt(lon: number, lat: number): SiteModel {
  const boundary = createMetricRectanglePolygon(lon, lat, 100, 100);
  const origin = computeUtmOrigin(boundary);
  const line = (cls: string, dLat: number) => ({
    type: 'Feature',
    properties: { layer: 'road', id: `${cls}${dLat}`, class: cls, width_m: 8, source: { sourceId: 'x' } },
    geometry: {
      type: 'LineString',
      coordinates: [
        [lon - 0.001, lat + dLat],
        [lon + 0.001, lat + dLat],
      ],
    },
  });
  const area = (layer: string, cls: string) => ({
    type: 'Feature',
    properties: { layer, id: cls, class: cls, source: { sourceId: 'x' } },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [lon - 0.001, lat - 0.001],
          [lon + 0.001, lat - 0.001],
          [lon + 0.001, lat + 0.001],
          [lon - 0.001, lat - 0.001],
        ],
      ],
    },
  });
  return {
    id: `site-${Math.random()}`,
    createdAt: '2026-12-10T12:00:00.000Z',
    boundary,
    contextBuffer_m: 100,
    origin,
    layers: {
      building: [],
      building_part: [],
      road: [line('primary', 0), line('residential', 0.0004), line('footway', 0.0008)],
      rail: [],
      water: [],
      waterway: [],
      green: [area('green', 'park')],
      landuse: [area('landuse', 'residential'), area('landuse', 'commercial')],
      parcel: [],
      contour: [],
      tree: [],
    },
    analysis: {},
    sourcesUsed: [],
  } as unknown as SiteModel;
}

describe('traffic and zoning layers', () => {
  const undo: Array<() => void> = [];
  afterEach(() => {
    while (undo.length) undo.pop()!();
    trafficVisible.value = false;
    zoningVisible.value = false;
    overlayBasis.value = {};
  });

  for (const [city, at] of Object.entries(CITIES)) {
    it(`works in ${city} from the road classes and mapped land use alone`, async () => {
      siteModel.value = siteAt(at.lon, at.lat);
      trafficVisible.value = true;
      zoningVisible.value = true;
      await settle();
      await settle();

      const traffic = trafficData.value!;
      expect(traffic.features.map((f) => f.properties.band)).toEqual([4, 1]); // footway left out
      expect(traffic.features.every((f) => f.properties.kind === 'road' && !f.properties.counted)).toBe(true);

      const zoning = zoningData.value!;
      expect(zoning.features.map((f) => f.properties.zone).sort()).toEqual([
        'commercial',
        'green',
        'residential',
      ]);
      expect(zoning.features.every((f) => !f.properties.official)).toBe(true);
      expect(overlayBasis.value.traffic).toEqual({ official: [], failed: [] });
    });
  }

  it('uses an official zoning plan where a registered feed covers the site', async () => {
    const plan = {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[[6.64, 49.75], [6.65, 49.75], [6.65, 49.76], [6.64, 49.75]]] },
      properties: { zone: 'mixed', code: 'MI', label: 'Mischgebiet' },
    };
    const feed: RegionalSource<'zoning'> = {
      id: 'trier-test',
      kind: 'zoning',
      name: 'Trier test plan',
      coverage: [[6.5, 49.7, 6.8, 49.85]],
      dataSourceId: 'test',
      fetch: async () => [plan as never],
    };
    undo.push(registerRegionalSource(feed));
    siteModel.value = siteAt(CITIES.trier.lon, CITIES.trier.lat);
    zoningVisible.value = true;
    await settle();
    await settle();
    const zoning = zoningData.value!;
    expect(zoning.features).toHaveLength(1);
    expect(zoning.features[0]!.properties).toMatchObject({ zone: 'mixed', official: true, code: 'MI' });
    expect(overlayBasis.value.zoning?.official.map((o) => o.id)).toEqual(['trier-test']);
  });

  it('falls back to the estimate and says so when the official feed fails', async () => {
    const feed: RegionalSource<'traffic'> = {
      id: 'amman-test',
      kind: 'traffic',
      name: 'Amman test counts',
      coverage: [[35.8, 31.8, 36.1, 32.1]],
      dataSourceId: 'test',
      fetch: vi.fn(async () => {
        throw new Error('HTTP 503');
      }),
    };
    undo.push(registerRegionalSource(feed));
    siteModel.value = siteAt(CITIES.amman.lon, CITIES.amman.lat);
    trafficVisible.value = true;
    await settle();
    await settle();
    expect(trafficData.value!.features.map((f) => f.properties.band)).toEqual([4, 1]);
    expect(overlayBasis.value.traffic?.failed.map((f) => f.id)).toEqual(['amman-test']);
    expect(overlayFailed.value.has('traffic')).toBe(false);
  });

  it('draws a counted road at its counted band', async () => {
    const feed: RegionalSource<'traffic'> = {
      id: 'amman-counts',
      kind: 'traffic',
      name: 'Amman test counts',
      coverage: [[35.8, 31.8, 36.1, 32.1]],
      dataSourceId: 'test',
      fetch: async () => [
        { lon: CITIES.amman.lon, lat: CITIES.amman.lat + 0.0004, aadt: 22_000, year: 2023, sourceId: 'amman-counts' },
      ],
    };
    undo.push(registerRegionalSource(feed));
    siteModel.value = siteAt(CITIES.amman.lon, CITIES.amman.lat);
    trafficVisible.value = true;
    await settle();
    await settle();
    const roads = trafficData.value!.features.filter((f) => f.properties.kind === 'road');
    // The residential street (estimate: band 4) was counted at 22,000 a day: band 1.
    expect(roads.filter((f) => f.properties.kind === 'road' && f.properties.counted)).toHaveLength(1);
    expect(roads.map((f) => f.properties.band)).toEqual([1, 1]);
  });
});
