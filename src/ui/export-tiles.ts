// src/ui/export-tiles.ts
// The map-tile sub-layers that are on (v0.9.0), for the 2D exports: read from the tiles the map
// already holds, kept to the export area, in list order, coloured as on the map. Street, water,
// place and park names come out as text.
import type * as maplibregl from 'maplibre-gl';
import type { ExportOverlay, OverlayGeometry } from '../export/overlays';
import { t } from '../i18n/index';
import {
  TILE_GROUPS,
  activeTileSourceId,
  tileLayerDef,
  type TileLayerId,
  type TilePart,
} from '../map/tile-layers';
import { tileColor, tileNames, tileOrder, tileVisible } from '../state/tile-layers';
import { tileAboutKey, tileNameKey } from './LayerList';

type Bbox = [number, number, number, number];
type Feat = ExportOverlay['features'][number];

/** Reads the features of one tile layer; the map's querySourceFeatures in the app. */
export type TileQuery = (part: TilePart) => GeoJSON.Feature[];

const PX_TO_MM = 0.18;

function inBbox([x, y]: GeoJSON.Position, b: Bbox): boolean {
  return x! >= b[0] && x! <= b[2] && y! >= b[1] && y! <= b[3];
}

function touches(geometry: GeoJSON.Geometry, b: Bbox): boolean {
  const walk = (c: unknown): boolean =>
    Array.isArray(c) && typeof c[0] === 'number'
      ? inBbox(c as GeoJSON.Position, b)
      : Array.isArray(c) && c.some(walk);
  return 'coordinates' in geometry && walk(geometry.coordinates);
}

const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** A key that is the same for a feature repeated in the buffers of neighbouring tiles. */
function geometryKey(g: GeoJSON.Geometry): string {
  return JSON.stringify('coordinates' in g ? g.coordinates : null, (_k, v: unknown) =>
    typeof v === 'number' ? round(v) : v,
  );
}

function isDrawable(g: GeoJSON.Geometry | null): g is OverlayGeometry {
  return (
    !!g &&
    (g.type === 'Polygon' ||
      g.type === 'MultiPolygon' ||
      g.type === 'LineString' ||
      g.type === 'MultiLineString')
  );
}

function asLines(g: OverlayGeometry): OverlayGeometry {
  if (g.type === 'Polygon') return { type: 'MultiLineString', coordinates: g.coordinates };
  if (g.type === 'MultiPolygon')
    return { type: 'MultiLineString', coordinates: g.coordinates.flat() };
  return g;
}

/** Where a name goes: the point itself, or the middle of a line. */
function labelAnchor(g: GeoJSON.Geometry): [number, number] | null {
  if (g.type === 'Point') return [g.coordinates[0]!, g.coordinates[1]!];
  const line =
    g.type === 'LineString'
      ? g.coordinates
      : g.type === 'MultiLineString'
        ? g.coordinates[0]
        : null;
  if (!line || line.length === 0) return null;
  const mid = line[Math.floor(line.length / 2)]!;
  return [mid[0]!, mid[1]!];
}

function nameOf(p: GeoJSON.GeoJsonProperties): string | null {
  const n = p?.['name:latin'] ?? p?.name;
  return typeof n === 'string' && n.trim() ? n.trim() : null;
}

/** One sub-layer as an export overlay, or null when nothing of it is in the area. */
export function tileExportOverlay(
  id: TileLayerId,
  query: TileQuery,
  area: Bbox,
): ExportOverlay | null {
  const def = tileLayerDef(id);
  const color = tileColor(id);
  const features: Feat[] = [];
  const labels: NonNullable<ExportOverlay['labels']> = [];
  const seen = new Set<string>();
  // One name per ~150 m, so a street cut into many pieces is named once or twice, not each time.
  const named = new Set<string>();
  let fill = false;
  let widest = 0;
  let dashed = false;
  for (const part of def.parts) {
    if (part.kind === 'fill') fill = true;
    if (part.kind === 'line') {
      widest = Math.max(widest, part.width ?? 1.5);
      dashed ||= !!part.dashed;
    }
    for (const f of query(part)) {
      const g = f.geometry;
      if (!g || !touches(g, area)) continue;
      if (part.kind === 'label') {
        const text = nameOf(f.properties);
        const at = labelAnchor(g);
        if (!text || !at || !inBbox(at, area)) continue;
        const cell = `${text}|${Math.round(at[0] / 0.002)}|${Math.round(at[1] / 0.0014)}`;
        if (named.has(cell)) continue;
        named.add(cell);
        labels.push({ at, text });
        continue;
      }
      if (!isDrawable(g)) continue;
      // An area drawn as a line (protected areas, piers) exports as its outline, unfilled.
      const geometry = part.kind === 'line' ? asLines(g) : g;
      const key = `${part.kind}|${geometryKey(geometry)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      features.push({ type: 'Feature', properties: { color }, geometry });
    }
  }
  if (features.length === 0 && labels.length === 0) return null;
  const isLabels = def.group === 'labels';
  return {
    id: `tile-${id}`,
    label: tileNames.value[id] ?? t(tileNameKey(id)),
    dxfLayer: `CTX_${id.toUpperCase().replace(/-/g, '_')}`,
    legend: t(tileAboutKey(id)),
    features,
    fillOpacity: def.opacity ?? 0.7,
    // Areas come cut at tile edges; an outline would draw those cuts, so areas have none.
    strokeWidth_mm: fill && widest === 0 ? 0 : Math.max(0.1, widest * PX_TO_MM),
    dashed,
    placement: isLabels ? 'above' : 'below',
    ...(labels.length > 0 ? { labels, labelColor: color, labelSize_mm: 2 } : {}),
  };
}

/**
 * The sub-layers that are on, bottom first: ground cover, water, streets, boundaries (under the
 * site layers), then the labels (over them). Empty when the map has drawn none of them.
 */
export function currentTileExportOverlays(
  map: maplibregl.Map | null,
  area: Bbox | null,
): ExportOverlay[] {
  if (!map || !area || tileVisible.value.size === 0) return [];
  const source = activeTileSourceId(map);
  if (!source) return [];
  const query: TileQuery = (part) =>
    map.querySourceFeatures(source, { sourceLayer: part.sourceLayer, filter: part.filter });
  const out: ExportOverlay[] = [];
  for (const group of [...TILE_GROUPS].reverse()) {
    for (const id of [...tileOrder.value[group]].reverse()) {
      if (!tileVisible.value.has(id)) continue;
      const overlay = tileExportOverlay(id, query, area);
      if (overlay) out.push(overlay);
    }
  }
  return out;
}
