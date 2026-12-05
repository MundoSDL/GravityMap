// src/map/tile-layers.ts
// Site context from the map tiles (v0.9.0): streets, water, green space, boundaries and labels,
// each split into the sub-layers architects draw in a site analysis. They are drawn from the
// OpenFreeMap vector tiles the basemap already loads, so switching one on downloads nothing new
// (on the blank diagram basemap the same tiles are fetched once a sub-layer is on).
// Values were checked against live tiles on 2026-12-04 (see docs/ENDPOINTS.md).
import type * as maplibregl from 'maplibre-gl';
import { OPENFREEMAP_MAP_ATTRIBUTION } from '../data/sources';
import { isMapStyleReady } from '../style/solar-lighting';

export type TileGroupId = 'streets' | 'water' | 'green' | 'boundaries' | 'labels';

export type TileLayerId =
  // Streets & access
  | 'motorway'
  | 'main-road'
  | 'street'
  | 'service-road'
  | 'footpath'
  | 'cycleway'
  | 'steps'
  | 'ramp'
  | 'bridge'
  | 'tunnel'
  | 'tram'
  | 'subway'
  | 'railway'
  | 'railway-land'
  | 'ferry'
  | 'cable-car'
  | 'runway'
  | 'pier'
  // Water
  | 'sea'
  | 'lake'
  | 'pond'
  | 'river'
  | 'canal'
  | 'stream'
  | 'drain'
  | 'swimming-pool'
  // Green & open space
  | 'wood'
  | 'grass'
  | 'farmland'
  | 'wetland'
  | 'sand'
  | 'ice'
  | 'park'
  | 'recreation'
  | 'nature-reserve'
  | 'cemetery'
  | 'historic'
  // Boundaries
  | 'admin-boundary'
  | 'protected-area'
  // Labels
  | 'street-names'
  | 'water-names'
  | 'place-names'
  | 'park-names';

type Filter = maplibregl.ExpressionSpecification | boolean;

/** One MapLibre layer of a sub-layer: which tile layer it reads, how it draws, which features. */
export interface TilePart {
  sourceLayer: string;
  kind: 'fill' | 'line' | 'label';
  filter: maplibregl.ExpressionSpecification;
  /** Line width in pixels at zoom 16 (lines only). */
  width?: number;
  dashed?: boolean;
  /** Labels along lines (street and river names) rather than at a point. */
  alongLine?: boolean;
}

export interface TileLayerDef {
  id: TileLayerId;
  group: TileGroupId;
  /** Default colour; the user can change it in the layer list. */
  color: string;
  /** Fill opacity for areas. */
  opacity?: number;
  parts: TilePart[];
}

const cls = (...values: string[]): Filter => ['in', ['get', 'class'], ['literal', values]];
const sub = (...values: string[]): Filter => ['in', ['get', 'subclass'], ['literal', values]];
const all = (...filters: Filter[]): maplibregl.ExpressionSpecification =>
  ['all', ...filters] as maplibregl.ExpressionSpecification;
const isLine: Filter = ['==', ['geometry-type'], 'LineString'];
const isArea: Filter = ['==', ['geometry-type'], 'Polygon'];
const isPoint: Filter = ['==', ['geometry-type'], 'Point'];
const hasName: Filter = ['has', 'name'];

const line = (sourceLayer: string, filter: Filter, width = 1.5, dashed = false): TilePart => ({
  sourceLayer,
  kind: 'line',
  filter: all(isLine, filter),
  width,
  dashed,
});
const area = (sourceLayer: string, filter: Filter): TilePart => ({
  sourceLayer,
  kind: 'fill',
  filter: all(isArea, filter),
});
const label = (sourceLayer: string, filter: Filter, alongLine = false): TilePart => ({
  sourceLayer,
  kind: 'label',
  filter: all(alongLine ? isLine : isPoint, hasName, filter),
  alongLine,
});

const T = 'transportation';
const PROTECTED = ['nature_reserve', 'national_park', 'protected_area'];

/** Every sub-layer, grouped, in the default list order (top of each group first). */
export const TILE_LAYERS: readonly TileLayerDef[] = [
  // --- Streets & access ---
  {
    id: 'motorway',
    group: 'streets',
    color: '#d9633f',
    parts: [line(T, cls('motorway', 'trunk'), 4)],
  },
  {
    id: 'main-road',
    group: 'streets',
    color: '#e8a05f',
    parts: [line(T, cls('primary', 'secondary', 'tertiary'), 3)],
  },
  { id: 'street', group: 'streets', color: '#9c9184', parts: [line(T, cls('minor'), 2)] },
  {
    id: 'service-road',
    group: 'streets',
    color: '#b5ab9e',
    parts: [line(T, cls('service', 'track'), 1.2)],
  },
  {
    id: 'footpath',
    group: 'streets',
    color: '#7a6c5d',
    parts: [line(T, all(cls('path'), ['!', sub('cycleway', 'steps')]), 1.2, true)],
  },
  {
    id: 'cycleway',
    group: 'streets',
    color: '#3f8f5a',
    parts: [line(T, all(cls('path'), sub('cycleway')), 1.4, true)],
  },
  { id: 'steps', group: 'streets', color: '#5c4f43', parts: [line(T, sub('steps'), 2.5, true)] },
  {
    id: 'ramp',
    group: 'streets',
    color: '#b06a2c',
    parts: [line(T, ['==', ['get', 'ramp'], 1], 2.5)],
  },
  {
    id: 'bridge',
    group: 'streets',
    color: '#3d3d3d',
    parts: [line(T, ['==', ['get', 'brunnel'], 'bridge'], 3)],
  },
  {
    id: 'tunnel',
    group: 'streets',
    color: '#8a8a8a',
    parts: [line(T, ['==', ['get', 'brunnel'], 'tunnel'], 2.5, true)],
  },
  {
    id: 'tram',
    group: 'streets',
    color: '#7b5ea7',
    parts: [line(T, all(cls('transit'), sub('tram', 'light_rail')), 1.8)],
  },
  {
    id: 'subway',
    group: 'streets',
    color: '#4f3f86',
    parts: [line(T, all(cls('transit'), sub('subway')), 1.8, true)],
  },
  { id: 'railway', group: 'streets', color: '#4a4a4a', parts: [line(T, cls('rail'), 1.8, true)] },
  {
    id: 'railway-land',
    group: 'streets',
    color: '#cfc6db',
    opacity: 0.6,
    parts: [area('landuse', cls('railway'))],
  },
  { id: 'ferry', group: 'streets', color: '#3b82b5', parts: [line(T, cls('ferry'), 1.5, true)] },
  {
    id: 'cable-car',
    group: 'streets',
    color: '#5f5f5f',
    parts: [line(T, cls('aerialway'), 1.5, true)],
  },
  {
    id: 'runway',
    group: 'streets',
    color: '#8d8d8d',
    opacity: 0.6,
    parts: [
      line('aeroway', cls('runway', 'taxiway'), 4),
      area('aeroway', cls('runway', 'taxiway', 'apron')),
    ],
  },
  {
    id: 'pier',
    group: 'streets',
    color: '#9c8b75',
    opacity: 0.7,
    parts: [line(T, cls('pier'), 2.5), area(T, cls('pier'))],
  },
  // --- Water ---
  {
    id: 'sea',
    group: 'water',
    color: '#9cc3dc',
    opacity: 0.85,
    parts: [area('water', cls('ocean'))],
  },
  {
    id: 'lake',
    group: 'water',
    color: '#a9cfe6',
    opacity: 0.85,
    parts: [area('water', cls('lake'))],
  },
  {
    id: 'pond',
    group: 'water',
    color: '#b9daec',
    opacity: 0.85,
    parts: [area('water', cls('pond'))],
  },
  {
    id: 'river',
    group: 'water',
    color: '#5d9cc8',
    opacity: 0.85,
    parts: [area('water', cls('river')), line('waterway', cls('river'), 3)],
  },
  { id: 'canal', group: 'water', color: '#4f8fb8', parts: [line('waterway', cls('canal'), 2.5)] },
  { id: 'stream', group: 'water', color: '#6fa8cf', parts: [line('waterway', cls('stream'), 1.4)] },
  {
    id: 'drain',
    group: 'water',
    color: '#86b6d6',
    parts: [line('waterway', cls('drain', 'ditch'), 1, true)],
  },
  {
    id: 'swimming-pool',
    group: 'water',
    color: '#5fc4e2',
    opacity: 0.9,
    parts: [area('water', cls('swimming_pool'))],
  },
  // --- Green & open space ---
  {
    id: 'wood',
    group: 'green',
    color: '#9dbf8a',
    opacity: 0.7,
    parts: [area('landcover', cls('wood'))],
  },
  {
    id: 'grass',
    group: 'green',
    color: '#c8dfa8',
    opacity: 0.7,
    parts: [
      area('landcover', all(cls('grass'), ['!', sub('park', 'garden', 'recreation_ground')])),
    ],
  },
  {
    id: 'farmland',
    group: 'green',
    color: '#e6dba4',
    opacity: 0.7,
    parts: [area('landcover', cls('farmland'))],
  },
  {
    id: 'wetland',
    group: 'green',
    color: '#b4d3c4',
    opacity: 0.7,
    parts: [area('landcover', cls('wetland'))],
  },
  {
    id: 'sand',
    group: 'green',
    color: '#ead9a8',
    opacity: 0.7,
    parts: [area('landcover', cls('sand'))],
  },
  {
    id: 'ice',
    group: 'green',
    color: '#e4eff4',
    opacity: 0.8,
    parts: [area('landcover', cls('ice'))],
  },
  {
    id: 'park',
    group: 'green',
    color: '#a8d08d',
    opacity: 0.7,
    parts: [area('landcover', sub('park', 'garden'))],
  },
  {
    id: 'recreation',
    group: 'green',
    color: '#bcd98f',
    opacity: 0.7,
    parts: [
      area('landcover', sub('recreation_ground')),
      area('landuse', cls('pitch', 'playground', 'stadium')),
    ],
  },
  {
    id: 'nature-reserve',
    group: 'green',
    color: '#6f9f5f',
    opacity: 0.3,
    parts: [area('park', cls(...PROTECTED))],
  },
  {
    id: 'cemetery',
    group: 'green',
    color: '#b7c4ad',
    opacity: 0.7,
    parts: [area('landuse', cls('cemetery'))],
  },
  {
    id: 'historic',
    group: 'green',
    color: '#c9a77c',
    opacity: 0.35,
    parts: [area('park', cls('historic', 'world_heritage_convention'))],
  },
  // --- Boundaries ---
  {
    id: 'admin-boundary',
    group: 'boundaries',
    color: '#8b5a8c',
    parts: [line('boundary', ['<=', ['to-number', ['get', 'admin_level']], 10], 1.6, true)],
  },
  {
    id: 'protected-area',
    group: 'boundaries',
    color: '#4f7f3f',
    // The reserves' outlines: an area drawn as a line.
    parts: [{ ...area('park', cls(...PROTECTED)), kind: 'line', width: 1.6, dashed: true }],
  },
  // --- Labels ---
  {
    id: 'street-names',
    group: 'labels',
    color: '#3f3a34',
    parts: [label('transportation_name', true, true)],
  },
  {
    id: 'water-names',
    group: 'labels',
    color: '#2f6f9f',
    parts: [label('water_name', true), label('waterway', true, true)],
  },
  {
    id: 'place-names',
    group: 'labels',
    color: '#222222',
    parts: [
      label(
        'place',
        cls('city', 'town', 'village', 'suburb', 'quarter', 'neighbourhood', 'hamlet'),
      ),
    ],
  },
  { id: 'park-names', group: 'labels', color: '#3f6f2f', parts: [label('park', true)] },
];

/** Groups in list order, top first. Labels sit over everything; the rest under the site layers. */
export const TILE_GROUPS: readonly TileGroupId[] = [
  'labels',
  'boundaries',
  'streets',
  'water',
  'green',
];

export const TILE_LAYER_IDS: readonly TileLayerId[] = TILE_LAYERS.map((d) => d.id);

const BY_ID = new Map(TILE_LAYERS.map((d) => [d.id, d]));

export function tileLayerDef(id: TileLayerId): TileLayerDef {
  return BY_ID.get(id)!;
}

export function isTileLayerId(v: unknown): v is TileLayerId {
  return typeof v === 'string' && BY_ID.has(v as TileLayerId);
}

export function tileLayersOf(group: TileGroupId): TileLayerId[] {
  return TILE_LAYERS.filter((d) => d.group === group).map((d) => d.id);
}

/** The basemap's own vector source, used when the style has one, so no tile is loaded twice. */
export const BASEMAP_TILE_SOURCE_ID = 'openmaptiles';
/** Our copy of that source, for the blank diagram basemap. */
export const OWN_TILE_SOURCE_ID = 'gravitymap-source-omt';
export const OPENFREEMAP_TILEJSON = 'https://tiles.openfreemap.org/planet';
export const TILE_FONT = ['Noto Sans Regular'];

/** MapLibre layer ids of one sub-layer, bottom to top. */
export function tileMapLayerIds(id: TileLayerId): string[] {
  return tileLayerDef(id).parts.map((_, i) => `gravitymap-tile-${id}-${i}`);
}

export interface TileLayerLook {
  visible: boolean;
  color: string;
}

function tileSourceId(map: maplibregl.Map): string | null {
  const own = map.getSource(BASEMAP_TILE_SOURCE_ID);
  if (own && own.type === 'vector') return BASEMAP_TILE_SOURCE_ID;
  return null;
}

function layerSpec(
  def: TileLayerDef,
  part: TilePart,
  layerId: string,
  source: string,
  look: TileLayerLook,
): maplibregl.AddLayerObject {
  const visibility = look.visible ? 'visible' : 'none';
  const base = { id: layerId, source, 'source-layer': part.sourceLayer, filter: part.filter };
  if (part.kind === 'fill') {
    return {
      ...base,
      type: 'fill',
      layout: { visibility },
      paint: { 'fill-color': look.color, 'fill-opacity': def.opacity ?? 0.7 },
    };
  }
  if (part.kind === 'line') {
    const w = part.width ?? 1.5;
    return {
      ...base,
      type: 'line',
      layout: { visibility, 'line-cap': part.dashed ? 'butt' : 'round', 'line-join': 'round' },
      paint: {
        'line-color': look.color,
        'line-width': [
          'interpolate',
          ['exponential', 1.6],
          ['zoom'],
          12,
          w * 0.35,
          16,
          w,
          19,
          w * 2.6,
        ],
        ...(part.dashed ? { 'line-dasharray': [2, 1.5] } : {}),
      },
    };
  }
  return {
    ...base,
    type: 'symbol',
    layout: {
      visibility,
      'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']],
      'text-font': TILE_FONT,
      'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 18, 14],
      ...(part.alongLine
        ? { 'symbol-placement': 'line', 'text-max-angle': 30 }
        : { 'text-max-width': 8 }),
    },
    paint: { 'text-color': look.color, 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 },
  };
}

/**
 * Adds, shows, hides and recolours the tile sub-layers. A sub-layer's MapLibre layers are added
 * the first time it is switched on, so nothing is drawn (or fetched, on the blank basemap) until
 * asked. Returns true when anything was added, so the caller can re-sort the layer stack.
 */
export function syncTileLayers(
  map: maplibregl.Map,
  looks: Record<TileLayerId, TileLayerLook>,
): boolean {
  if (!isMapStyleReady(map)) return false;
  let added = false;
  let source = tileSourceId(map);
  for (const def of TILE_LAYERS) {
    const look = looks[def.id];
    const ids = tileMapLayerIds(def.id);
    if (!look.visible && !ids.some((id) => map.getLayer(id))) continue;
    if (!source) {
      if (!map.getSource(OWN_TILE_SOURCE_ID)) {
        map.addSource(OWN_TILE_SOURCE_ID, {
          type: 'vector',
          url: OPENFREEMAP_TILEJSON,
          attribution: OPENFREEMAP_MAP_ATTRIBUTION,
        });
      }
      source = OWN_TILE_SOURCE_ID;
    }
    def.parts.forEach((part, i) => {
      const layerId = ids[i]!;
      if (!map.getLayer(layerId)) {
        map.addLayer(layerSpec(def, part, layerId, source!, look));
        added = true;
        return;
      }
      map.setLayoutProperty(layerId, 'visibility', look.visible ? 'visible' : 'none');
      const prop =
        part.kind === 'fill' ? 'fill-color' : part.kind === 'line' ? 'line-color' : 'text-color';
      if (map.getPaintProperty(layerId, prop) !== look.color) {
        map.setPaintProperty(layerId, prop, look.color);
      }
    });
  }
  return added;
}

/** The source the tile sub-layers read, if any of them has been drawn. */
export function activeTileSourceId(map: maplibregl.Map): string | null {
  for (const def of TILE_LAYERS) {
    const layer = map.getLayer(tileMapLayerIds(def.id)[0]!) as { source?: string } | undefined;
    if (layer?.source) return layer.source;
  }
  return null;
}
