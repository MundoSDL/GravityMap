// tests/unit/traffic-zoning.test.ts
// v0.24.0: traffic volume and zoning layers, and the per-region adapters behind them. Amman and
// Trier are the two cities the feature is built for; a made-up city stands in for "any other".
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Feature, LineString, Polygon } from 'geojson';
import {
  aadtBand,
  buildTraffic,
  countedShare,
  COUNT_SNAP_M,
  ROAD_CLASS_BAND,
  TRAFFIC_BANDS,
  type TrafficCount,
} from '../../src/analysis/traffic';
import {
  buildZoning,
  zonesPresent,
  zoneOfLandUse,
  ZONES,
  type OfficialZone,
} from '../../src/analysis/zoning';
import {
  arcgisQueryUrl,
  featurePoint,
  geojsonFeatures,
  trafficFeed,
  wfsGetFeatureUrl,
  zoningFeed,
} from '../../src/data/regional/generic';
import {
  loadRegional,
  registerRegionalSource,
  sourcesFor,
} from '../../src/data/regional/registry';
import type { BBox, RegionalSource } from '../../src/data/regional/types';
import {
  DEFAULT_LAYER_ORDER,
  LAYER_SECTION,
  mapZOrder,
  mapLayersOf,
  normalizeLayerOrder,
} from '../../src/state/layers';
import { DEFAULT_NAME, LAYER_ABOUT } from '../../src/ui/LayerList';
import { t } from '../../src/i18n/index';

const TRIER: BBox = [6.63, 49.75, 6.65, 49.765];
const AMMAN: BBox = [35.9, 31.94, 35.93, 31.96];
const OTHER_CITY: BBox = [-3.72, 40.4, -3.68, 40.43]; // Madrid

type Road = Feature<LineString, { class: string; name?: string }>;
const road = (cls: string, coords: number[][], name?: string): Road => ({
  type: 'Feature',
  properties: { class: cls, ...(name ? { name } : {}) },
  geometry: { type: 'LineString', coordinates: coords },
});
// ~111 m of street going east from the given point.
const street = (lon: number, lat: number, cls = 'secondary') =>
  road(cls, [
    [lon, lat],
    [lon + 0.001, lat],
  ]);

describe('traffic bands', () => {
  it('bands a counted volume at the band edges', () => {
    expect(aadtBand(45_000)).toBe(0);
    expect(aadtBand(30_000)).toBe(0);
    expect(aadtBand(29_999)).toBe(1);
    expect(aadtBand(10_000)).toBe(1);
    expect(aadtBand(3_000)).toBe(2);
    expect(aadtBand(1_000)).toBe(3);
    expect(aadtBand(999)).toBe(4);
    expect(aadtBand(0)).toBe(4);
  });

  it('gives every road class a typical band, busiest roads the busiest band', () => {
    expect(ROAD_CLASS_BAND.motorway).toBe(0);
    expect(ROAD_CLASS_BAND.primary).toBe(1);
    expect(ROAD_CLASS_BAND.secondary).toBe(2);
    expect(ROAD_CLASS_BAND.tertiary).toBe(3);
    expect(ROAD_CLASS_BAND.residential).toBe(4);
    expect(TRAFFIC_BANDS.map((b) => b.band)).toEqual([0, 1, 2, 3, 4]);
    // Busier bands are drawn wider.
    const widths = TRAFFIC_BANDS.map((b) => b.width);
    expect([...widths].sort((a, b) => b - a)).toEqual(widths);
  });
});

describe('buildTraffic', () => {
  const roads = [
    street(6.64, 49.756, 'primary'),
    street(6.64, 49.757, 'residential'),
    street(6.64, 49.758, 'footway'),
    street(6.64, 49.759, 'rail'),
  ] as never[];

  it('estimates the driveable roads by class and leaves out footways and rail', () => {
    const fc = buildTraffic(roads);
    const lines = fc.features.filter((f) => f.properties.kind === 'road');
    expect(lines).toHaveLength(2);
    expect(lines.every((f) => f.properties.kind === 'road' && !f.properties.counted)).toBe(true);
    // Quietest first, so the busiest road is drawn on top.
    expect(lines.map((f) => f.properties.band)).toEqual([4, 1]);
    expect(countedShare(fc)).toBe(0);
  });

  it('takes the counted band for a road with a counting point on it', () => {
    const count: TrafficCount = {
      lon: 6.6405,
      lat: 49.757,
      aadt: 12_400,
      year: 2021,
      label: 'B 49',
      sourceId: 'test',
    };
    const fc = buildTraffic(roads, [count]);
    const counted = fc.features.filter(
      (f) => f.properties.kind === 'road' && f.properties.counted,
    );
    expect(counted).toHaveLength(1);
    expect(counted[0]!.properties).toMatchObject({ band: 1, aadt: 12_400, year: 2021 });
    // The estimate for that street was residential (band 4): the count overrides it.
    expect(fc.features.some((f) => f.properties.kind === 'count')).toBe(true);
    expect(countedShare(fc)).toBe(0.5);
  });

  it('ignores a counting point further than the snap distance from every road', () => {
    const farOff: TrafficCount = {
      lon: 6.6405,
      lat: 49.757 + (COUNT_SNAP_M + 25) / 110_540,
      aadt: 50_000,
      sourceId: 'test',
    };
    const fc = buildTraffic(roads, [farOff]);
    expect(fc.features.filter((f) => f.properties.kind === 'road' && f.properties.counted)).toHaveLength(0);
  });

  it('survives roads without properties or geometry', () => {
    const odd = [{ type: 'Feature', properties: null, geometry: null }] as never[];
    expect(buildTraffic(odd).features).toEqual([]);
  });
});

describe('zoning', () => {
  const square: Polygon = {
    type: 'Polygon',
    coordinates: [
      [
        [6.64, 49.756],
        [6.641, 49.756],
        [6.641, 49.757],
        [6.64, 49.756],
      ],
    ],
  };
  const area = (cls: string) =>
    ({
      type: 'Feature',
      properties: { layer: 'landuse', id: cls, class: cls, source: { sourceId: 'x' } },
      geometry: square,
    }) as never;

  it('sorts OpenStreetMap and Overture land-use classes into the nine zones', () => {
    expect(zoneOfLandUse('residential')).toBe('residential');
    expect(zoneOfLandUse('Retail')).toBe('commercial');
    expect(zoneOfLandUse('industrial')).toBe('industrial');
    expect(zoneOfLandUse('civic_admin')).toBe('civic');
    expect(zoneOfLandUse('recreation ground')).toBe('green');
    expect(zoneOfLandUse('farmland')).toBe('agricultural');
    expect(zoneOfLandUse('railway')).toBe('transport');
    expect(zoneOfLandUse('mixed-use')).toBe('mixed');
    expect(zoneOfLandUse('something_new')).toBe('other');
    expect(zoneOfLandUse(undefined)).toBe('other');
    expect(ZONES).toHaveLength(9);
  });

  it('draws the mapped land use, with mapped green space as green, marked not official', () => {
    const fc = buildZoning({ landuse: [area('residential'), area('retail')], green: [area('park')] });
    expect(fc.features.map((f) => f.properties.zone)).toEqual(['residential', 'commercial', 'green']);
    expect(fc.features.every((f) => !f.properties.official)).toBe(true);
    expect(zonesPresent(fc)).toEqual(['residential', 'commercial', 'green']);
  });

  it('draws an official plan alone where there is one', () => {
    const official: OfficialZone[] = [
      {
        type: 'Feature',
        geometry: square,
        properties: { zone: 'mixed', code: 'MU', label: 'Mischgebiet' },
      },
    ];
    const fc = buildZoning({ landuse: [area('residential')], green: [] }, official);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0]!.properties).toEqual({
      zone: 'mixed',
      official: true,
      code: 'MU',
      label: 'Mischgebiet',
    });
  });
});

describe('generic feeds', () => {
  const json = (body: unknown, ok = true, status = 200) =>
    vi.fn(async () => ({ ok, status, json: async () => body }) as Response);

  it('builds an ArcGIS query for a WGS84 box', () => {
    const url = new URL(arcgisQueryUrl('https://gis.example.org/arcgis/rest/services/Zoning/MapServer/3/', TRIER));
    expect(url.pathname).toBe('/arcgis/rest/services/Zoning/MapServer/3/query');
    expect(url.searchParams.get('geometry')).toBe('6.63,49.75,6.65,49.765');
    expect(url.searchParams.get('inSR')).toBe('4326');
    expect(url.searchParams.get('f')).toBe('geojson');
  });

  it('builds a WFS 2.0 and a WFS 1.1 request with the latitude-first box', () => {
    const v2 = new URL(wfsGetFeatureUrl({ url: 'https://ows.example.org/wfs', typeName: 'x:plan' }, AMMAN));
    expect(v2.searchParams.get('TYPENAMES')).toBe('x:plan');
    expect(v2.searchParams.get('BBOX')).toBe('31.94,35.9,31.96,35.93,urn:ogc:def:crs:EPSG::4326');
    expect(v2.searchParams.get('COUNT')).toBe('2000');
    const v11 = new URL(
      wfsGetFeatureUrl({ url: 'https://ows.example.org/wfs', typeName: 'x:plan', version: '1.1.0' }, AMMAN),
    );
    expect(v11.searchParams.get('TYPENAME')).toBe('x:plan');
    expect(v11.searchParams.get('MAXFEATURES')).toBe('2000');
  });

  it('refuses an answer that is not GeoJSON, and reports a service error', () => {
    expect(() => geojsonFeatures({ hello: 1 })).toThrow(/GeoJSON/);
    expect(() => geojsonFeatures({ error: { message: 'Invalid token' } })).toThrow(/Invalid token/);
    expect(geojsonFeatures({ type: 'FeatureCollection', features: [{ type: 'Feature' }, 3] })).toHaveLength(1);
  });

  it('finds the point of a point or the middle of a road section', () => {
    expect(featurePoint({ type: 'Point', coordinates: [1, 2] })).toEqual([1, 2]);
    expect(
      featurePoint({ type: 'LineString', coordinates: [[0, 0], [1, 1], [2, 2]] }),
    ).toEqual([1, 1]);
    expect(featurePoint(null)).toBeNull();
  });

  it('turns a zoning layer into zones with the plan code, dropping what it cannot read', async () => {
    const fetchImpl = json({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
          properties: { ART: 'WA', TEXT: 'Allgemeines Wohngebiet' },
        },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { ART: 'WA' } },
        {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
          properties: { ART: '??' },
        },
      ],
    });
    const feed = zoningFeed({
      id: 'test-zoning',
      name: 'Test plan',
      coverage: [TRIER],
      dataSourceId: 'test',
      wfs: { url: 'https://ows.example.org/wfs', typeName: 'x:plan' },
      map: (p) =>
        p.ART === 'WA'
          ? { zone: 'residential', code: 'WA', label: String(p.TEXT) }
          : null,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const zones = await feed.fetch(TRIER);
    expect(zones).toHaveLength(1);
    expect(zones[0]!.properties).toEqual({ zone: 'residential', code: 'WA', label: 'Allgemeines Wohngebiet' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('turns a count layer into counting points, dropping counts that are not numbers', async () => {
    const fetchImpl = json({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [35.91, 31.95] },
          properties: { dtv: '18250', jahr: 2022, name: 'Street 40' },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [35.92, 31.95] },
          properties: { dtv: 'n/a' },
        },
      ],
    });
    const feed = trafficFeed({
      id: 'test-traffic',
      name: 'Test counts',
      coverage: [AMMAN],
      dataSourceId: 'test',
      arcgis: 'https://gis.example.org/arcgis/rest/services/Traffic/FeatureServer/0',
      map: (p) => ({ aadt: Number(p.dtv), year: Number(p.jahr) || undefined, label: String(p.name ?? '') }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const counts = await feed.fetch(AMMAN);
    expect(counts).toEqual([
      { lon: 35.91, lat: 31.95, aadt: 18250, year: 2022, label: 'Street 40', sourceId: 'test-traffic' },
    ]);
  });

  it('fails on an HTTP error', async () => {
    const feed = zoningFeed({
      id: 'down',
      name: 'Down',
      coverage: [TRIER],
      dataSourceId: 'test',
      wfs: { url: 'https://ows.example.org/wfs', typeName: 'x:plan' },
      map: () => null,
      fetchImpl: json({}, false, 503) as unknown as typeof fetch,
    });
    await expect(feed.fetch(TRIER)).rejects.toThrow('HTTP 503');
  });
});

describe('regional registry', () => {
  const unregister: Array<() => void> = [];
  afterEach(() => {
    while (unregister.length) unregister.pop()!();
  });
  const feed = (id: string, coverage: BBox[], result: unknown, fail = false): RegionalSource<'zoning'> => ({
    id,
    kind: 'zoning',
    name: id,
    coverage,
    dataSourceId: 'test',
    fetch: async () => {
      if (fail) throw new Error('down');
      return result as never;
    },
  });

  it('serves a place no feed covers with nothing, so the layers use the estimates', () => {
    const nowhere: BBox = [170, -45, 171, -44];
    expect(sourcesFor('zoning', nowhere)).toEqual([]);
    expect(sourcesFor('traffic', nowhere)).toEqual([]);
  });

  it('serves a site from the feeds whose coverage meets its box, and no other', () => {
    unregister.push(registerRegionalSource(feed('trier-plan', [[6.5, 49.7, 6.8, 49.85]], [])));
    expect(sourcesFor('zoning', TRIER).map((s) => s.id)).toEqual(['trier-plan']);
    expect(sourcesFor('zoning', AMMAN)).toEqual([]);
    expect(sourcesFor('zoning', OTHER_CITY)).toEqual([]);
    // A different kind of data is not served by a zoning feed.
    expect(sourcesFor('traffic', TRIER)).toEqual([]);
  });

  it('adding a city is only a registry entry', async () => {
    const madridZone: OfficialZone = {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
      properties: { zone: 'residential', code: 'R' },
    };
    unregister.push(registerRegionalSource(feed('madrid', [[-4, 40, -3.5, 40.6]], [madridZone])));
    const out = await loadRegional('zoning', OTHER_CITY);
    expect(out.items).toEqual([madridZone]);
    expect(out.used.map((u) => u.id)).toEqual(['madrid']);
    expect(out.failed).toEqual([]);
  });

  it('keeps the feeds that answer when another fails, and says which failed', async () => {
    const zone: OfficialZone = {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
      properties: { zone: 'civic' },
    };
    unregister.push(registerRegionalSource(feed('ok', [TRIER], [zone])));
    unregister.push(registerRegionalSource(feed('broken', [TRIER], [], true)));
    const out = await loadRegional('zoning', TRIER);
    expect(out.items).toHaveLength(1);
    expect(out.used.map((u) => u.id)).toEqual(['ok']);
    expect(out.failed.map((u) => u.id)).toEqual(['broken']);
  });
});

describe('layer list', () => {
  it('lists traffic and zoning once, each in its group, with names and map layers', () => {
    expect(LAYER_SECTION.traffic).toBe('other');
    expect(LAYER_SECTION.zoning).toBe('site');
    for (const id of ['traffic', 'zoning'] as const) {
      expect(DEFAULT_LAYER_ORDER.filter((l) => l === id)).toHaveLength(1);
      expect(t(DEFAULT_NAME[id])).not.toBe('');
      expect(t(LAYER_ABOUT[id])).not.toBe('');
    }
    const z = mapZOrder(DEFAULT_LAYER_ORDER);
    for (const id of [
      'gravitymap-layer-traffic-line',
      'gravitymap-layer-traffic-count',
      'gravitymap-layer-zoning-fill',
      'gravitymap-layer-zoning-line',
    ]) {
      expect(z.filter((x) => x === id)).toHaveLength(1);
    }
    // Traffic is drawn over the streets it describes, zoning over the land use under it.
    expect(z.indexOf('gravitymap-layer-traffic-line')).toBeGreaterThan(z.indexOf('gravitymap-layer-road-fill'));
    expect(z.indexOf('gravitymap-layer-zoning-fill')).toBeGreaterThan(z.indexOf('gravitymap-layer-landuse-fill'));
    expect(mapLayersOf('zoning')).toHaveLength(2);
  });

  it('adds both layers to a project saved before v0.24.0 without moving the others', () => {
    const saved: string[] = DEFAULT_LAYER_ORDER.filter((l) => l !== 'traffic' && l !== 'zoning');
    const order = normalizeLayerOrder(saved);
    expect(order.filter((l) => saved.includes(l))).toEqual(saved);
    expect(order).toContain('traffic');
    expect(order).toContain('zoning');
  });
});
