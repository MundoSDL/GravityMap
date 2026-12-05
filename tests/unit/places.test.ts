// @vitest-environment jsdom
// tests/unit/places.test.ts
// v0.10.0: facilities, businesses and utilities from Overture places and infrastructure, drawn
// over the site layers, and counted along the 5, 10 and 15-minute walk.
import type * as maplibregl from 'maplibre-gl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clipAndDedupePlaces,
  infrastructureCategory,
  normalizeOvertureInfrastructure,
  normalizeOverturePlaces,
  placeCategory,
  type PlaceFeature,
} from '../../src/data/adapters/overture-places';
import { countPlacesByWalk } from '../../src/analysis/walk-places';
import type { WalkshedSegment } from '../../src/analysis/walkshed';
import { placesArea } from '../../src/data/places-loader';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import { computeUtmOrigin } from '../../src/geo/projection';
import {
  PLACES_SOURCE_ID,
  TILE_LAYERS,
  placeIconId,
  syncTileLayers,
  tileMapLayerIds,
  type TileLayerId,
  type TileLayerLook,
} from '../../src/map/tile-layers';
import type { SiteModel } from '../../src/model/types';
import { mapZOrder, resetLayerList } from '../../src/state/layers';
import { tileLayersOf } from '../../src/map/tile-layers';
import { humanizeKind } from '../../src/map/place-interactions';
import DxfParser from 'dxf-parser';
import { serializeSiteToDxfString } from '../../src/export/dxf';
import { serializeSiteToSvgString } from '../../src/export/svg';
import { DEFAULT_EXPORT_2D_OPTIONS } from '../../src/export/types';
import { localMetersToWgs84 } from '../../src/geo/projection';
import { SOFT_CONTEXT_PRESET } from '../../src/style/presets';
import { tileExportOverlay, tileOverlaySources } from '../../src/ui/export-tiles';
import type { ExportOverlay } from '../../src/export/overlays';

vi.mock('../../src/style/solar-lighting', async (orig) => ({
  ...(await orig<typeof import('../../src/style/solar-lighting')>()),
  isMapStyleReady: () => true,
}));

beforeEach(() => resetLayerList());

describe('categories', () => {
  it('sorts Overture place categories into facilities and businesses', () => {
    expect(placeCategory(['health_care', 'outpatient_care_facility', 'dental_clinic'])).toBe('health');
    expect(placeCategory(['education', 'library'])).toBe('education');
    expect(placeCategory(['cultural_and_historic', 'place_of_worship'])).toBe('worship');
    expect(placeCategory(['cultural_and_historic', 'historic_site'])).toBe('culture');
    expect(placeCategory(['arts_and_entertainment', 'museum'])).toBe('culture');
    expect(placeCategory(['arts_and_entertainment', 'stadium_arena'])).toBe('sport');
    expect(placeCategory(['arts_and_entertainment', 'nightlife_venue'])).toBe('food-drink');
    expect(placeCategory(['services_and_business', 'financial_service'])).toBe('finance');
    expect(placeCategory(['services_and_business', 'legal_service'])).toBe('offices');
    expect(placeCategory(['travel_and_transportation', 'travel_service'])).toBe('offices');
    expect(placeCategory(['travel_and_transportation', 'parking'])).toBe('transport');
    expect(placeCategory(['shopping'])).toBe('retail');
    expect(placeCategory(['lodging', 'hotel'])).toBe('lodging');
    expect(placeCategory(['geographic_entities', 'land_feature'])).toBeNull();
    expect(placeCategory([])).toBeNull();
  });

  it('sorts infrastructure into utilities and transit stops', () => {
    expect(infrastructureCategory('power', 'power_line')).toBe('power-line');
    expect(infrastructureCategory('power', 'power_tower')).toBe('pylon');
    expect(infrastructureCategory('utility', 'utility_pole')).toBe('pylon');
    expect(infrastructureCategory('power', 'transformer')).toBe('substation');
    expect(infrastructureCategory('power', 'plant')).toBe('power-generation');
    expect(infrastructureCategory('communication', 'mobile_phone_tower')).toBe('telecom');
    expect(infrastructureCategory('utility', 'reservoir_covered')).toBe('water-utility');
    expect(infrastructureCategory('transit', 'bus_stop')).toBe('transit-stop');
    expect(infrastructureCategory('transit', 'railway_station')).toBe('transit-stop');
    // A bus's stopping position doubles its stop; benches and hydrants are not utilities here.
    expect(infrastructureCategory('transit', 'stop_position')).toBeNull();
    expect(infrastructureCategory('pedestrian', 'bench')).toBeNull();
    expect(infrastructureCategory('emergency', 'fire_hydrant')).toBeNull();
  });

  it('has a category row for every category, in its group', () => {
    const ids = new Set<string>(TILE_LAYERS.map((d) => d.id));
    for (const id of ['education', 'transit-stop', 'food-drink', 'lodging', 'power-line', 'water-utility'])
      expect(ids.has(id)).toBe(true);
    expect(tileLayersOf('facilities')).toContain('transit-stop');
    expect(tileLayersOf('businesses')).toContain('retail');
    expect(tileLayersOf('utilities')).toContain('substation');
  });
});

const pt = (lon: number, lat: number): GeoJSON.Point => ({ type: 'Point', coordinates: [lon, lat] });

describe('normalizing', () => {
  it('keeps open, likely places with their name and most specific kind', () => {
    const tax = (h: string[]) => JSON.stringify({ primary: h.at(-1), hierarchy: h });
    const out = normalizeOverturePlaces([
      { type: 'Feature', geometry: pt(6.64, 49.75), properties: { id: 'a', '@name': 'Zahnarzt', confidence: 0.9, taxonomy: tax(['health_care', 'outpatient_care_facility', 'dental_clinic']) } },
      { type: 'Feature', geometry: pt(6.64, 49.75), properties: { id: 'b', confidence: 0.9, operating_status: 'permanently_closed', taxonomy: tax(['shopping']) } },
      { type: 'Feature', geometry: pt(6.64, 49.75), properties: { id: 'c', confidence: 0.2, taxonomy: tax(['shopping']) } },
      { type: 'Feature', geometry: pt(6.64, 49.75), properties: { id: 'd', confidence: 0.6, names: '{"primary":"Café"}', basic_category: 'food_and_drink' } },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]!.properties).toEqual({ cat: 'health', id: 'place:a', name: 'Zahnarzt', kind: 'dental_clinic' });
    expect(out[1]!.properties).toMatchObject({ cat: 'food-drink', name: 'Café' });
  });

  it('keeps power lines as lines and turns utility areas into points', () => {
    const square: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]],
    };
    const out = normalizeOvertureInfrastructure([
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { id: 'l', subtype: 'power', class: 'power_line' } },
      { type: 'Feature', geometry: square, properties: { id: 's', subtype: 'power', class: 'substation', '@name': 'UW Trier' } },
      { type: 'Feature', geometry: pt(0, 0), properties: { id: 'b', subtype: 'transit', class: 'bus_stop', '@name': 'Hauptmarkt' } },
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { id: 'w', subtype: 'barrier', class: 'wall' } },
    ]);
    expect(out.map((f) => [f.properties.cat, f.geometry.type])).toEqual([
      ['power-line', 'LineString'],
      ['substation', 'Point'],
      ['transit-stop', 'Point'],
    ]);
    expect((out[1]!.geometry as GeoJSON.Point).coordinates).toEqual([1, 1]);
  });

  it('keeps each place once and only inside the area', () => {
    const f = (id: string, lon: number): PlaceFeature => ({
      type: 'Feature',
      geometry: pt(lon, 49.75),
      properties: { cat: 'retail', id },
    });
    const out = clipAndDedupePlaces([f('a', 6.64), f('a', 6.64), f('b', 7.5)], [6.6, 49.7, 6.7, 49.8]);
    expect(out.map((x) => x.properties.id)).toEqual(['a']);
  });
});

describe('walk counts', () => {
  const seg = (ax: number, ay: number, bx: number, by: number, band: number): WalkshedSegment => ({
    line: [
      [ax, ay],
      [bx, by],
    ],
    band,
  });
  const segments = [seg(0, 0, 200, 0, 0), seg(200, 0, 800, 0, 1), seg(800, 0, 1200, 0, 2)];

  it('counts a place in the first band whose streets pass near it, and in the longer ones', () => {
    const counts = countPlacesByWalk(segments, [
      { at: [100, 20], cat: 'health' },
      { at: [500, -40], cat: 'health' },
      { at: [1000, 30], cat: 'retail' },
      { at: [1000, 300], cat: 'retail' }, // 300 m off the street: not counted
    ]);
    expect(counts.health).toEqual([1, 2, 2]);
    expect(counts.retail).toEqual([0, 0, 1]);
  });

  it('takes the shorter walk where two bands meet', () => {
    const counts = countPlacesByWalk(segments, [{ at: [205, 10], cat: 'education' }]);
    expect(counts.education).toEqual([1, 1, 1]);
  });
});

describe('on the map', () => {
  it('draws facilities, businesses and utilities over the site layers and under the names', () => {
    const z = mapZOrder(['building']);
    const building = z.indexOf('gravitymap-layer-building-fill');
    const education = z.indexOf(tileMapLayerIds('education')[0]!);
    const pylon = z.indexOf(tileMapLayerIds('pylon')[0]!);
    const names = z.indexOf(tileMapLayerIds('street-names')[0]!);
    expect(education).toBeGreaterThan(building);
    expect(pylon).toBeGreaterThan(building);
    expect(education).toBeGreaterThan(pylon);
    expect(names).toBeGreaterThan(education);
  });

  function fakeMap(withPlaces: boolean, images: string[] = []) {
    const sources = new Map<string, unknown>([['openmaptiles', { type: 'vector' }]]);
    if (withPlaces) sources.set(PLACES_SOURCE_ID, { type: 'geojson' });
    const layers = new Map<string, maplibregl.LayerSpecification>();
    const map = {
      getSource: (id: string) => sources.get(id),
      addSource: vi.fn(),
      getLayer: (id: string) => layers.get(id),
      addLayer: vi.fn((spec: maplibregl.LayerSpecification) => layers.set(spec.id, spec)),
      hasImage: (id: string) => images.includes(id),
      setLayoutProperty: vi.fn(),
      getPaintProperty: () => undefined,
      setPaintProperty: vi.fn(),
    };
    return { map: map as unknown as maplibregl.Map, layers };
  }
  const looks = (on: TileLayerId[]) =>
    Object.fromEntries(
      TILE_LAYERS.map((d) => [d.id, { visible: on.includes(d.id), color: d.color }]),
    ) as Record<TileLayerId, TileLayerLook>;

  it('waits for the places to load before drawing them', () => {
    const { map, layers } = fakeMap(false);
    expect(syncTileLayers(map, looks(['health']))).toBe(false);
    expect(layers.size).toBe(0);
  });

  it('draws the dot at once and the icon once its image is made', () => {
    const [dot, icon] = tileMapLayerIds('health');
    const first = fakeMap(true);
    syncTileLayers(first.map, looks(['health']));
    expect(first.layers.get(dot!)).toMatchObject({ type: 'circle', source: PLACES_SOURCE_ID });
    expect(first.layers.has(icon!)).toBe(false);
    const withIcon = fakeMap(true, [placeIconId('health')]);
    syncTileLayers(withIcon.map, looks(['health']));
    expect(withIcon.layers.get(icon!)).toMatchObject({ type: 'symbol' });
    expect((withIcon.layers.get(dot!) as { 'source-layer'?: string })['source-layer']).toBeUndefined();
  });

  it('shows a category in words in the popup', () => {
    expect(humanizeKind('dental_clinic')).toBe('Dental clinic');
    expect(humanizeKind(undefined)).toBe('');
  });
});

describe('area read for places', () => {
  it('covers the 15-minute walk around a small site', () => {
    const boundary = createMetricRectanglePolygon(6.6414, 49.7567, 100, 100);
    const model = { boundary, origin: computeUtmOrigin(boundary), contextBuffer_m: 100 } as SiteModel;
    const [w, s, e, n] = placesArea(model);
    // 1.4 km each way: about 0.0126° of latitude.
    expect(n - s).toBeGreaterThan(0.025);
    expect(e - w).toBeGreaterThan(0.038);
    expect(w).toBeLessThan(6.6414);
    expect(n).toBeGreaterThan(49.7567);
  });
});

describe('export', () => {
  const AREA: [number, number, number, number] = [6.63, 49.75, 6.65, 49.76];

  it('exports a category as named dots over the site layers, once each', () => {
    const query = () => [
      { type: 'Feature' as const, geometry: pt(6.64, 49.755), properties: { cat: 'health', id: 'place:a', name: 'Praxis' } },
      { type: 'Feature' as const, geometry: pt(6.64, 49.755), properties: { cat: 'health', id: 'place:a', name: 'Praxis' } },
      { type: 'Feature' as const, geometry: pt(7.5, 49.755), properties: { cat: 'health', id: 'place:b' } },
    ];
    const o = tileExportOverlay('health', query, AREA)!;
    expect(o.points).toEqual([{ at: [6.64, 49.755], name: 'Praxis' }]);
    expect(o.features).toHaveLength(0);
    expect(o.placement).toBe('above');
    expect(o.dxfLayer).toBe('CTX_HEALTH');
    expect(o.pointColor).toBe(TILE_LAYERS.find((d) => d.id === 'health')!.color);
  });

  it('credits Overture places, Overture base and OpenFreeMap by where each row comes from', () => {
    const o = (id: string) => ({ id: `tile-${id}` }) as ExportOverlay;
    expect(tileOverlaySources([o('health'), o('pylon'), o('street')]).sort()).toEqual([
      'openfreemap',
      'overture-base',
      'overture-places',
    ]);
    expect(tileOverlaySources([o('noise')])).toEqual([]);
  });

  function site(): SiteModel {
    const boundary = createMetricRectanglePolygon(6.6414, 49.7567, 200, 200);
    const empty = { building: [], building_part: [], road: [], rail: [], water: [], waterway: [], green: [], landuse: [], parcel: [], contour: [], tree: [] };
    return {
      id: 'site-places',
      createdAt: '2026-12-05T12:00:00.000Z',
      boundary,
      contextBuffer_m: 100,
      origin: computeUtmOrigin(boundary),
      layers: empty as unknown as SiteModel['layers'],
      analysis: {},
      sourcesUsed: [],
    };
  }

  function dots(model: SiteModel): ExportOverlay {
    const at = localMetersToWgs84(10, 10, model.origin);
    return {
      id: 'tile-health',
      label: 'Health',
      dxfLayer: 'CTX_HEALTH',
      legend: 'Hospitals, clinics, doctors, dentists and pharmacies.',
      features: [],
      fillOpacity: 0.7,
      strokeWidth_mm: 0,
      placement: 'above',
      points: [{ at: [at[0], at[1]], name: 'Praxis <Dr. A & B>' }],
      pointColor: '#dc2626',
      pointSize_mm: 1.6,
    };
  }

  it('draws dots as circles in SVG with the name as a tooltip', () => {
    const model = site();
    const svg = serializeSiteToSvgString(model, SOFT_CONTEXT_PRESET, DEFAULT_EXPORT_2D_OPTIONS, {
      overlays: [dots(model)],
    });
    expect(svg).toContain('id="overlay-tile-health"');
    expect(svg).toMatch(/<circle [^>]*r="0\.8"[^>]*fill="#dc2626"/);
    expect(svg).toContain('<title>Praxis &lt;Dr. A &amp; B&gt;</title>');
  });

  it('writes dots as CIRCLE entities on their own DXF layer, sized for the scale', () => {
    const model = site();
    const dxf = serializeSiteToDxfString(
      model,
      SOFT_CONTEXT_PRESET,
      { ...DEFAULT_EXPORT_2D_OPTIONS, format: 'dxf' },
      { overlays: [dots(model)] },
    );
    const parsed = new DxfParser().parseSync(dxf) as unknown as {
      tables: { layer: { layers: Record<string, unknown> } };
      entities: Array<{ type: string; layer: string; radius?: number }>;
    };
    expect(Object.keys(parsed.tables.layer.layers)).toContain('CTX_HEALTH');
    const circles = parsed.entities.filter((e) => e.layer === 'CTX_HEALTH' && e.type === 'CIRCLE');
    expect(circles).toHaveLength(1);
    expect(circles[0]!.radius).toBeCloseTo((0.8 * DEFAULT_EXPORT_2D_OPTIONS.scale) / 1000, 5);
  });
});
