import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

const MAX_MERCATOR_LAT = 85.05112877980659;

/**
 * Converts WGS84 `(lon, lat)` and zoom level `z` into Web Mercator slippy tile `(x, y)` coordinates.
 */
export function lonLatToTileXY(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = Math.pow(2, z);
  const clampedLon = Math.max(-180, Math.min(180, lon));
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));

  const xRaw = Math.floor(((clampedLon + 180) / 360) * n);
  const latRad = (clampedLat * Math.PI) / 180;
  const yRaw = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );

  const x = Math.max(0, Math.min(n - 1, xRaw));
  const y = Math.max(0, Math.min(n - 1, yRaw));

  return { x, y };
}

/**
 * Converts a Web Mercator tile `(x, y, z)` to its `[minLon, minLat, maxLon, maxLat]` bounding box.
 */
export function tileXYToBBox(x: number, y: number, z: number): [number, number, number, number] {
  const n = Math.pow(2, z);
  const minLon = (x / n) * 360 - 180;
  const maxLon = ((x + 1) / n) * 360 - 180;

  const latRadNorth = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)));
  const latRadSouth = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n)));

  const maxLat = (latRadNorth * 180) / Math.PI;
  const minLat = (latRadSouth * 180) / Math.PI;

  return [minLon, minLat, maxLon, maxLat];
}

/**
 * Computes all Web Mercator slippy tiles at zoom `z` covering `[minLon, minLat, maxLon, maxLat]`.
 */
export function getCoveringTiles(bbox: [number, number, number, number], z: number): TileCoord[] {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  // In Web Mercator slippy tiles, y=0 is North (maxLat) and y=2^z-1 is South (minLat)
  const nw = lonLatToTileXY(minLon, maxLat, z);
  const se = lonLatToTileXY(maxLon, minLat, z);

  const startX = Math.min(nw.x, se.x);
  const endX = Math.max(nw.x, se.x);
  const startY = Math.min(nw.y, se.y);
  const endY = Math.max(nw.y, se.y);

  const tiles: TileCoord[] = [];
  for (let x = startX; x <= endX; x++) {
    for (let y = startY; y <= endY; y++) {
      tiles.push({ z, x, y });
    }
  }
  return tiles;
}

/**
 * Decodes a Mapbox Vector Tile (`ArrayBuffer` or `Uint8Array`) at `tile` (`z/x/y`)
 * into a dictionary of GeoJSON features keyed by source layer name.
 */
export function decodeVectorTileLayers(
  buffer: ArrayBuffer | Uint8Array,
  tile: TileCoord,
  layerNames?: string[],
): Record<string, GeoJSON.Feature[]> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    return {};
  }

  const vt = new VectorTile(new PbfReader(bytes));
  const result: Record<string, GeoJSON.Feature[]> = {};

  const targetLayers =
    layerNames && layerNames.length > 0 ? layerNames : Object.keys(vt.layers);

  for (const layerName of targetLayers) {
    const layer = vt.layers[layerName];
    if (!layer) {
      continue;
    }

    const features: GeoJSON.Feature[] = [];
    for (let i = 0; i < layer.length; i++) {
      const vf = layer.feature(i);
      const geojson = vf.toGeoJSON(tile.x, tile.y, tile.z);

      if (!geojson.properties) {
        geojson.properties = {};
      }

      if (geojson.id === undefined && vf.id !== undefined) {
        geojson.id = vf.id;
      }

      const propId = geojson.properties['id'];
      if (geojson.id === undefined && (typeof propId === 'string' || typeof propId === 'number')) {
        geojson.id = propId;
      } else if (propId === undefined && geojson.id !== undefined) {
        geojson.properties['id'] = String(geojson.id);
      }

      features.push(geojson);
    }

    result[layerName] = features;
  }

  return result;
}
