// @vitest-environment jsdom
// tests/unit/tile-layers.test.ts
// v0.9.0: layer groups and site context from the map tiles already loaded. Sub-layers are off
// until switched on, drawn under the site layers (labels over them), saved with the project,
// and exported to SVG and DXF as their own layers, names as text.
import DxfParser from 'dxf-parser';
import type * as maplibregl from 'maplibre-gl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { serializeSiteToDxfString } from '../../src/export/dxf';
import { serializeSiteToSvgString } from '../../src/export/svg';
import { DEFAULT_EXPORT_2D_OPTIONS } from '../../src/export/types';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import { computeUtmOrigin, localMetersToWgs84 } from '../../src/geo/projection';
import { DE } from '../../src/i18n/de';
import { AR } from '../../src/i18n/ar';
import { t } from '../../src/i18n/index';
import {
  BASEMAP_TILE_SOURCE_ID,
  OWN_TILE_SOURCE_ID,
  TILE_GROUPS,
  TILE_LAYERS,
  hideBasemapPoiLabels,
  syncTileLayers,
  tileMapLayerIds,
  type TileLayerId,
  type TileLayerLook,
} from '../../src/map/tile-layers';
import type { SiteModel } from '../../src/model/types';
import {
  DEFAULT_LAYER_ORDER,
  LAYER_SECTION,
  LAYER_SECTIONS,
  applyLayerList,
  layerOrder,
  mapZOrder,
  moveLayerInSection,
  resetLayerList,
  sectionLayers,
  snapshotLayerList,
} from '../../src/state/layers';
import {
  applyTileLayers,
  moveTileLayerTo,
  normalizeTileOrder,
  resetTileLayers,
  setTileColor,
  tileLooks,
  tileOrder,
  tileVisible,
  toggleTileGroup,
  toggleTileLayer,
} from '../../src/state/tile-layers';
import { SOFT_CONTEXT_PRESET } from '../../src/style/presets';
import { tileAboutKey, tileNameKey } from '../../src/ui/LayerList';
import { tileExportOverlay, type TileQuery } from '../../src/ui/export-tiles';

vi.mock('../../src/style/solar-lighting', async (orig) => ({
  ...(await orig<typeof import('../../src/style/solar-lighting')>()),
  isMapStyleReady: () => true,
}));

beforeEach(() => resetTileLayers());

describe('tile sub-layer catalogue', () => {
  it('has unique ids, a group each and a name and note in English, German and Arabic', () => {
    const ids = TILE_LAYERS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(40);
    for (const id of ids) {
      for (const key of [tileNameKey(id), tileAboutKey(id)]) {
        expect(t(key), key).not.toBe(key);
        expect(DE[key], key).toBeTruthy();
        expect(AR[key], key).toBeTruthy();
      }
    }
    for (const g of TILE_GROUPS) expect(TILE_LAYERS.some((d) => d.group === g)).toBe(true);
  });

  it('starts with every sub-layer off', () => {
    expect(tileVisible.value.size).toBe(0);
    expect(Object.values(tileLooks.value).every((l) => !l.visible)).toBe(true);
  });
});

describe('site and analysis groups', () => {
  beforeEach(() => resetLayerList());

  it('puts every layer in one of the sun, wind, buildings, site, satellite and other groups', () => {
    expect(LAYER_SECTIONS).toEqual(['sun', 'wind', 'buildings', 'site', 'satellite', 'other']);
    expect(sectionLayers('satellite')).toEqual(['surface-temp', 'ndvi', 'land-cover']);
    for (const id of DEFAULT_LAYER_ORDER) expect(LAYER_SECTIONS).toContain(LAYER_SECTION[id]);
    expect(sectionLayers('sun')).toEqual(['sun-path', 'facade-sun', 'shadow-compare', 'shadow', 'sun-hours']);
    expect(sectionLayers('wind')).toEqual(['wind']);
    expect(sectionLayers('buildings')).toEqual([
      'building-height',
      'building-floors',
      'building-use',
      'building-age',
      'building',
    ]);
    for (const key of ['layerGroupSun', 'layerGroupWind', 'layerGroupBuildings', 'layerGroupSite', 'layerGroupSatellite', 'layerGroupOther'] as const) {
      expect(DE[key], key).toBeTruthy();
      expect(AR[key], key).toBeTruthy();
    }
  });

  it('moves a layer within its group and leaves the other groups where they draw', () => {
    const before = [...layerOrder.value];
    moveLayerInSection('sun-hours', 0);
    expect(sectionLayers('sun')[0]).toBe('sun-hours');
    // Layers of the other groups keep their exact places in the draw order.
    layerOrder.value.forEach((id, i) => {
      if (LAYER_SECTION[id] !== 'sun') expect(id).toBe(before[i]);
    });
    // Sun-hours now draws where the sun path did, over the buildings.
    expect(layerOrder.value.indexOf('sun-hours')).toBeLessThan(layerOrder.value.indexOf('building'));
  });

  it('moves down with the arrow key step and stops at the end of the group', () => {
    moveLayerInSection('road', 1);
    expect(sectionLayers('site').slice(0, 2)).toEqual(['rail', 'road']);
    moveLayerInSection('road', 99);
    expect(sectionLayers('site').at(-1)).toBe('road');
  });
});

describe('draw order', () => {
  it('puts tile context under the site layers and labels over them', () => {
    toggleTileLayer('street');
    const z = mapZOrder(['building', 'road']);
    const street = z.indexOf(tileMapLayerIds('street')[0]!);
    const names = z.indexOf(tileMapLayerIds('street-names')[0]!);
    const buildings = z.indexOf('gravitymap-layer-building-fill');
    expect(street).toBeGreaterThan(-1);
    expect(street).toBeLessThan(buildings);
    expect(names).toBeGreaterThan(buildings);
    expect(names).toBeLessThan(z.indexOf('gravitymap-site-boundary-line'));
  });

  it('draws a sub-layer moved to the top of its group above the others', () => {
    moveTileLayerTo('railway', 0);
    expect(tileOrder.value.streets[0]).toBe('railway');
    const z = mapZOrder([]);
    expect(z.indexOf(tileMapLayerIds('railway')[0]!)).toBeGreaterThan(
      z.indexOf(tileMapLayerIds('motorway')[0]!),
    );
  });
});

describe('state', () => {
  it('shows a whole group, then hides it again', () => {
    toggleTileGroup('water');
    const water = TILE_LAYERS.filter((d) => d.group === 'water').map((d) => d.id);
    expect(water.every((id) => tileVisible.value.has(id))).toBe(true);
    toggleTileGroup('water');
    expect(tileVisible.value.size).toBe(0);
  });

  it('keeps known sub-layers in their group and puts missing ones back in place', () => {
    const order = normalizeTileOrder({ water: ['river', 'bogus', 'lake', 'river', 'motorway'] });
    expect(order.water.indexOf('river')).toBeLessThan(order.water.indexOf('lake'));
    expect(order.water).not.toContain('motorway');
    expect(new Set(order.water).size).toBe(order.water.length);
    expect(order.water).toHaveLength(TILE_LAYERS.filter((d) => d.group === 'water').length);
  });

  it('round-trips through the saved layer list', () => {
    toggleTileLayer('park');
    setTileColor('park', '#123456');
    moveTileLayerTo('cemetery', 0);
    const saved = JSON.parse(JSON.stringify(snapshotLayerList()));
    resetTileLayers();
    applyLayerList(saved);
    expect(tileVisible.value.has('park')).toBe(true);
    expect(tileLooks.value.park.color).toBe('#123456');
    expect(tileOrder.value.green[0]).toBe('cemetery');
  });

  it('leaves the tile sub-layers alone when a list without them is applied', () => {
    toggleTileLayer('river');
    applyLayerList({ order: ['building'], names: {} });
    expect(tileVisible.value.has('river')).toBe(true);
  });

  it('ignores bad saved values', () => {
    applyTileLayers({ visible: ['river', 'nope', 3], colors: { river: 'red' }, names: { river: '  ' } });
    expect([...tileVisible.value]).toEqual(['river']);
    expect(tileLooks.value.river.color).toBe(TILE_LAYERS.find((d) => d.id === 'river')!.color);
  });
});

function fakeMap(withBasemapSource: boolean) {
  const sources = new Map<string, { type: string }>();
  if (withBasemapSource) sources.set(BASEMAP_TILE_SOURCE_ID, { type: 'vector' });
  const layers = new Map<string, maplibregl.LayerSpecification>();
  const map = {
    getSource: (id: string) => sources.get(id),
    addSource: vi.fn((id: string, spec: { type: string }) => sources.set(id, spec)),
    getLayer: (id: string) => layers.get(id),
    addLayer: vi.fn((spec: maplibregl.LayerSpecification) => layers.set(spec.id, spec)),
    setLayoutProperty: vi.fn((id: string, _p: string, v: string) => {
      const l = layers.get(id) as { layout?: Record<string, unknown> };
      l.layout = { ...l.layout, visibility: v };
    }),
    getPaintProperty: () => undefined,
    setPaintProperty: vi.fn(),
  };
  return { map: map as unknown as maplibregl.Map, layers, sources, raw: map };
}

function looks(on: TileLayerId[]): Record<TileLayerId, TileLayerLook> {
  return Object.fromEntries(
    TILE_LAYERS.map((d) => [d.id, { visible: on.includes(d.id), color: d.color }]),
  ) as Record<TileLayerId, TileLayerLook>;
}

describe('syncTileLayers', () => {
  it('adds nothing while every sub-layer is off', () => {
    const { map, raw } = fakeMap(true);
    expect(syncTileLayers(map, looks([]))).toBe(false);
    expect(raw.addLayer).not.toHaveBeenCalled();
  });

  it("reads the basemap's own tiles when it has them", () => {
    const { map, layers, raw } = fakeMap(true);
    expect(syncTileLayers(map, looks(['river']))).toBe(true);
    expect(raw.addSource).not.toHaveBeenCalled();
    const river = tileMapLayerIds('river').map((id) => layers.get(id) as { source: string });
    expect(river).toHaveLength(2);
    expect(river.every((l) => l.source === BASEMAP_TILE_SOURCE_ID)).toBe(true);
  });

  it('adds the tiles itself on the blank diagram basemap, with their credit', () => {
    const { map, sources } = fakeMap(false);
    syncTileLayers(map, looks(['street-names']));
    const own = sources.get(OWN_TILE_SOURCE_ID) as unknown as { url: string; attribution: string };
    expect(own.url).toBe('https://tiles.openfreemap.org/planet');
    expect(own.attribution).toContain('OpenStreetMap');
  });

  it('hides a sub-layer that is switched off again', () => {
    const { map, layers } = fakeMap(true);
    syncTileLayers(map, looks(['lake']));
    syncTileLayers(map, looks([]));
    const lake = layers.get(tileMapLayerIds('lake')[0]!) as { layout: { visibility: string } };
    expect(lake.layout.visibility).toBe('none');
  });
});

describe('basemap point-of-interest labels', () => {
  const sym = (id: string, sourceLayer: string): maplibregl.LayerSpecification =>
    ({ id, type: 'symbol', source: 'openmaptiles', 'source-layer': sourceLayer, layout: {} }) as maplibregl.LayerSpecification;

  it('hides the style\'s own landmark, shop and stop symbols and leaves street and place names', () => {
    const { map, layers, raw } = fakeMap(true);
    for (const l of [sym('poi_r20', 'poi'), sym('poi_transit', 'poi'), sym('label_city', 'place'), sym('highway-name-minor', 'transportation_name')]) {
      layers.set(l.id, l);
    }
    (raw as unknown as { getStyle: () => unknown }).getStyle = () => ({ layers: [...layers.values()] });
    syncTileLayers(map, looks([]));
    const vis = (id: string) => (layers.get(id) as { layout?: { visibility?: string } }).layout?.visibility;
    expect(vis('poi_r20')).toBe('none');
    expect(vis('poi_transit')).toBe('none');
    expect(vis('label_city')).toBeUndefined();
    expect(vis('highway-name-minor')).toBeUndefined();
    // Idempotent: nothing left to hide the second time.
    expect(hideBasemapPoiLabels(map)).toBe(0);
  });
});

describe('export', () => {
  const AREA: [number, number, number, number] = [6.63, 49.75, 6.65, 49.76];
  const inside: GeoJSON.LineString = {
    type: 'LineString',
    coordinates: [
      [6.64, 49.755],
      [6.645, 49.756],
    ],
  };
  const outside: GeoJSON.LineString = {
    type: 'LineString',
    coordinates: [
      [7.0, 50.0],
      [7.1, 50.1],
    ],
  };

  it('keeps features in the area once each, under the site layers', () => {
    toggleTileLayer('street');
    const query: TileQuery = () => [
      { type: 'Feature', properties: {}, geometry: inside },
      { type: 'Feature', properties: {}, geometry: inside }, // the same street from a neighbouring tile
      { type: 'Feature', properties: {}, geometry: outside },
    ];
    const o = tileExportOverlay('street', query, AREA)!;
    expect(o.features).toHaveLength(1);
    expect(o.placement).toBe('below');
    expect(o.dxfLayer).toBe('CTX_STREET');
    expect(o.label).toBe('Streets');
  });

  it('turns names into one label per street, over the site layers', () => {
    const query: TileQuery = () => [
      { type: 'Feature', properties: { name: 'Moselstraße' }, geometry: inside },
      { type: 'Feature', properties: { name: 'Moselstraße' }, geometry: inside },
      { type: 'Feature', properties: {}, geometry: inside },
    ];
    const o = tileExportOverlay('street-names', query, AREA)!;
    expect(o.features).toHaveLength(0);
    expect(o.labels).toEqual([{ at: [6.645, 49.756], text: 'Moselstraße' }]);
    expect(o.placement).toBe('above');
  });

  it('exports an area drawn as a line as its outline', () => {
    const square: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [6.64, 49.755],
          [6.641, 49.755],
          [6.641, 49.756],
          [6.64, 49.755],
        ],
      ],
    };
    const o = tileExportOverlay(
      'protected-area',
      () => [{ type: 'Feature', properties: {}, geometry: square }],
      AREA,
    )!;
    expect(o.features[0]!.geometry.type).toBe('MultiLineString');
  });

  it('is null when nothing is in the area', () => {
    expect(tileExportOverlay('street', () => [], AREA)).toBeNull();
  });

  function site(): SiteModel {
    const boundary = createMetricRectanglePolygon(6.6414, 49.7567, 200, 200);
    const origin = computeUtmOrigin(boundary);
    const empty = { building_part: [], road: [], rail: [], water: [], waterway: [], green: [], landuse: [], parcel: [], contour: [], tree: [] };
    const ring = [
      [-5, -5],
      [5, -5],
      [5, 5],
      [-5, 5],
      [-5, -5],
    ].map(([x, y]) => localMetersToWgs84(x!, y!, origin));
    return {
      id: 'site-tiles',
      createdAt: '2026-12-04T12:00:00.000Z',
      boundary,
      contextBuffer_m: 100,
      origin,
      layers: {
        ...empty,
        building: [
          {
            type: 'Feature',
            properties: { layer: 'building', id: 'b1', height_m: 9, height_source: 'measured', min_height_m: 0, source: { sourceId: 'x' } },
            geometry: { type: 'Polygon', coordinates: [ring] },
          },
        ],
      } as unknown as SiteModel['layers'],
      analysis: {},
      sourcesUsed: ['openfreemap'],
    };
  }

  it('draws tile context before the buildings and names after them in SVG', () => {
    const model = site();
    const o = model.origin;
    const a = localMetersToWgs84(-50, 0, o);
    const b = localMetersToWgs84(50, 0, o);
    const svg = serializeSiteToSvgString(model, SOFT_CONTEXT_PRESET, DEFAULT_EXPORT_2D_OPTIONS, {
      overlays: [
        {
          id: 'tile-street',
          label: 'Streets',
          dxfLayer: 'CTX_STREET',
          legend: 'Local and residential streets.',
          features: [{ type: 'Feature', properties: { color: '#9c9184' }, geometry: { type: 'LineString', coordinates: [a, b] } }],
          fillOpacity: 0.7,
          strokeWidth_mm: 0.36,
          placement: 'below',
        },
        {
          id: 'tile-street-names',
          label: 'Street names',
          dxfLayer: 'CTX_STREET_NAMES',
          legend: 'Names along streets and paths.',
          features: [],
          fillOpacity: 0.7,
          strokeWidth_mm: 0,
          placement: 'above',
          labels: [{ at: [a[0], a[1]], text: 'Moselstraße' }],
          labelColor: '#3f3a34',
          labelSize_mm: 2,
        },
      ],
    });
    const street = svg.indexOf('id="overlay-tile-street"');
    const buildings = svg.indexOf('id="building"');
    const names = svg.indexOf('id="overlay-tile-street-names"');
    expect(street).toBeGreaterThan(-1);
    expect(buildings).toBeGreaterThan(street);
    expect(names).toBeGreaterThan(buildings);
    expect(svg).toContain('>Moselstraße</text>');
  });

  it('writes names as TEXT on their own DXF layer', () => {
    const model = site();
    const at = localMetersToWgs84(20, 20, model.origin);
    const dxf = serializeSiteToDxfString(
      model,
      SOFT_CONTEXT_PRESET,
      { ...DEFAULT_EXPORT_2D_OPTIONS, format: 'dxf' },
      {
        overlays: [
          {
            id: 'tile-place-names',
            label: 'Place names',
            dxfLayer: 'CTX_PLACE_NAMES',
            legend: 'Towns, districts and neighbourhoods.',
            features: [],
            fillOpacity: 0.7,
            strokeWidth_mm: 0,
            placement: 'above',
            labels: [{ at: [at[0], at[1]], text: 'Altstadt' }],
            labelColor: '#222222',
          },
        ],
      },
    );
    const parsed = new DxfParser().parseSync(dxf) as unknown as {
      tables: { layer: { layers: Record<string, unknown> } };
      entities: Array<{ type: string; layer: string; text?: string }>;
    };
    expect(Object.keys(parsed.tables.layer.layers)).toContain('CTX_PLACE_NAMES');
    const text = parsed.entities.filter((e) => e.layer === 'CTX_PLACE_NAMES' && e.type === 'TEXT');
    expect(text.map((e) => e.text)).toEqual(['Altstadt']);
  });
});
