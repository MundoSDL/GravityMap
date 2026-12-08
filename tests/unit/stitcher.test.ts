import { area } from '@turf/area';
import { lineString, polygon } from '@turf/helpers';
import { PbfWriter } from 'pbf';
import { describe, expect, it } from 'vitest';

import {
  clipPolygonsToArea,
  deduplicateFeaturesById,
  stitchLineFragments,
  stitchPolygonFragments,
} from '../../src/data/tiles/stitcher';
import {
  decodeVectorTileLayers,
  getCoveringTiles,
  lonLatToTileXY,
  tileXYToBBox,
} from '../../src/data/tiles/tile-math';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import { computeUtmOrigin, localMetersToWgs84, wgs84ToLocalMeters } from '../../src/geo/projection';
import { createBufferedBoundary, featureIntersectsSite } from '../../src/geo/site-buffer';
import {
  buildTileCacheKey,
  clearTileCache,
  getCachedTileBuffer,
  setCachedTileBuffer,
  TILE_CACHE_TTL_MS,
} from '../../src/storage/tile-cache';

const TRIER_LON = 6.6414;
const TRIER_LAT = 49.7567;

describe('Phase 2 — Polygon & Line Stitching, UTM Projection, Tile Math & Cache', () => {
  it('stitches a 40x40m building split across 4 adjacent tiles into 1 Polygon with area within 0.5% of original (Section 6.3)', () => {
    const fullBuilding = createMetricRectanglePolygon(TRIER_LON, TRIER_LAT, 40, 40);
    const originalAreaM2 = area(fullBuilding);
    expect(originalAreaM2).toBeGreaterThan(1590);
    expect(originalAreaM2).toBeLessThan(1610);

    const ring = fullBuilding.geometry.coordinates[0];
    if (!ring || ring.length < 4) {
      throw new Error('Expected valid building ring');
    }

    const minLon = ring[0]?.[0] ?? 0;
    const minLat = ring[0]?.[1] ?? 0;
    const maxLon = ring[2]?.[0] ?? 0;
    const maxLat = ring[2]?.[1] ?? 0;
    const midLon = (minLon + maxLon) / 2;
    const midLat = (minLat + maxLat) / 2;

    const makeQuad = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ): GeoJSON.Feature<GeoJSON.Polygon> =>
      polygon(
        [
          [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y1],
            [x0, y0],
          ],
        ],
        { id: 'bldg-split-4', height: 14.5, class: 'commercial' },
        { id: 'bldg-split-4' },
      );

    // 4 quadrants simulating a building clipped across 4 meeting vector tiles
    const sw = makeQuad(minLon, minLat, midLon, midLat);
    const se = makeQuad(midLon, minLat, maxLon, midLat);
    const ne = makeQuad(midLon, midLat, maxLon, maxLat);
    const nw = makeQuad(minLon, midLat, midLon, maxLat);

    const stitched = stitchPolygonFragments([sw, se, ne, nw]);

    expect(stitched).toHaveLength(1);
    const unified = stitched[0];
    expect(unified).toBeDefined();
    expect(unified?.geometry.type).toBe('Polygon');
    expect(unified?.properties?.['id']).toBe('bldg-split-4');
    expect(unified?.properties?.['height']).toBe(14.5);

    if (unified) {
      const stitchedAreaM2 = area(unified);
      const relativeDiff = Math.abs(stitchedAreaM2 - originalAreaM2) / originalAreaM2;
      expect(relativeDiff).toBeLessThan(0.005); // Within 0.5%
    }
  });

  it('stitches two LineString road fragments meeting at a tile boundary into a single continuous LineString', () => {
    const seg1 = lineString(
      [
        [6.639, 49.755],
        [6.6402, 49.7558],
        [TRIER_LON, TRIER_LAT],
      ],
      { id: 'road-1', class: 'primary' },
      { id: 'road-1' },
    );

    const seg2 = lineString(
      [
        [TRIER_LON, TRIER_LAT],
        [6.6428, 49.7575],
        [6.644, 49.7582],
      ],
      { id: 'road-1', class: 'primary' },
      { id: 'road-1' },
    );

    const stitched = stitchLineFragments([seg1, seg2]);
    expect(stitched).toHaveLength(1);
    const road = stitched[0];
    expect(road?.geometry.type).toBe('LineString');
    if (road && road.geometry.type === 'LineString') {
      expect(road.geometry.coordinates).toHaveLength(5);
      expect(road.geometry.coordinates[0]).toEqual([6.639, 49.755]);
      expect(road.geometry.coordinates[4]).toEqual([6.644, 49.7582]);
    }
  });

  it('deduplicates features by stable ID while preserving features without IDs', () => {
    const f1 = polygon(
      [
        [
          [6.64, 49.75],
          [6.641, 49.75],
          [6.641, 49.751],
          [6.64, 49.751],
          [6.64, 49.75],
        ],
      ],
      { id: 'dup-1' },
    );
    const f2 = polygon(
      [
        [
          [6.64, 49.75],
          [6.641, 49.75],
          [6.641, 49.751],
          [6.64, 49.751],
          [6.64, 49.75],
        ],
      ],
      { id: 'dup-1' },
    );
    const fNoId = polygon([
      [
        [6.642, 49.752],
        [6.643, 49.752],
        [6.643, 49.753],
        [6.642, 49.753],
        [6.642, 49.752],
      ],
    ]);

    const deduped = deduplicateFeaturesById([f1, f2, fNoId]);
    expect(deduped).toHaveLength(2);
  });

  it('computes EPSG:32632 UTM origin for Trier and round-trips local meters <-> WGS84 within 1e-6 deg', () => {
    const siteBoundary = createMetricRectanglePolygon(TRIER_LON, TRIER_LAT, 200, 200);
    const origin = computeUtmOrigin(siteBoundary);

    expect(origin.utmEpsg).toBe('EPSG:32632');
    expect(Number.isInteger(origin.easting)).toBe(true);
    expect(Number.isInteger(origin.northing)).toBe(true);
    expect(origin.lon).toBeCloseTo(TRIER_LON, 5);
    expect(origin.lat).toBeCloseTo(TRIER_LAT, 5);

    const testLon = 6.6435;
    const testLat = 49.7581;
    const [localX, localY] = wgs84ToLocalMeters(testLon, testLat, origin);

    expect(Math.abs(localX)).toBeLessThan(500);
    expect(Math.abs(localY)).toBeLessThan(500);

    const [roundLon, roundLat] = localMetersToWgs84(localX, localY, origin);
    expect(Math.abs(roundLon - testLon)).toBeLessThan(1e-6);
    expect(Math.abs(roundLat - testLat)).toBeLessThan(1e-6);

    const { bufferedPolygon, bbox } = createBufferedBoundary(siteBoundary, 100);
    expect(bbox[0]).toBeLessThan(TRIER_LON);
    expect(bbox[2]).toBeGreaterThan(TRIER_LON);
    expect(featureIntersectsSite(siteBoundary, bufferedPolygon)).toBe(true);
  });

  it('computes covering Web Mercator tiles at zoom 14 around Trier', () => {
    const centerTile = lonLatToTileXY(TRIER_LON, TRIER_LAT, 14);
    expect(centerTile).toEqual({ x: 8494, y: 5573 });

    const tileBbox = tileXYToBBox(centerTile.x, centerTile.y, 14);
    expect(tileBbox[0]).toBeLessThanOrEqual(TRIER_LON);
    expect(tileBbox[2]).toBeGreaterThanOrEqual(TRIER_LON);
    expect(tileBbox[1]).toBeLessThanOrEqual(TRIER_LAT);
    expect(tileBbox[3]).toBeGreaterThanOrEqual(TRIER_LAT);

    const tiles = getCoveringTiles(
      [TRIER_LON - 0.001, TRIER_LAT - 0.001, TRIER_LON + 0.001, TRIER_LAT + 0.001],
      14,
    );
    expect(tiles.length).toBeGreaterThanOrEqual(1);
    expect(tiles).toContainEqual({ z: 14, x: 8494, y: 5573 });
  });

  it('caches tile ArrayBuffers with a 30-day TTL and evicts expired tiles', async () => {
    await clearTileCache();
    const key = buildTileCacheKey('overture-buildings', '2026-10-21.0', 14, 8494, 5573);
    const payload = new Uint8Array([10, 20, 30, 40]).buffer;
    const t0 = 1_700_000_000_000;

    await setCachedTileBuffer(key, payload, t0);

    const hit = await getCachedTileBuffer(key, t0 + 1000);
    expect(hit).not.toBeNull();
    expect(Array.from(new Uint8Array(hit!))).toEqual([10, 20, 30, 40]);

    const expired = await getCachedTileBuffer(key, t0 + TILE_CACHE_TTL_MS + 1);
    expect(expired).toBeNull();
  });

  it('decodes a Mapbox Vector Tile PBF buffer into GeoJSON features with preserved IDs', () => {
    const zigzag = (n: number): number => (n << 1) ^ (n >> 31);
    const cmd = (id: number, count: number): number => (id & 0x7) | (count << 3);

    // Build a minimal valid MVT v2 buffer containing a 'building' polygon
    const geom = [
      cmd(1, 1), // MoveTo(1)
      zigzag(512),
      zigzag(512),
      cmd(2, 3), // LineTo(3)
      zigzag(512),
      zigzag(0),
      zigzag(0),
      zigzag(512),
      zigzag(-512),
      zigzag(0),
      cmd(7, 1), // ClosePath(1)
    ];

    const featurePbf = new PbfWriter();
    featurePbf.writeVarintField(1, 42); // id = 42
    featurePbf.writePackedVarint(2, [0, 0]); // key 0 -> val 0
    featurePbf.writeVarintField(3, 3); // Polygon
    featurePbf.writePackedVarint(4, geom);
    const featureBytes = featurePbf.finish();

    const valPbf = new PbfWriter();
    valPbf.writeDoubleField(3, 18.0); // double_value = 18.0
    const valBytes = valPbf.finish();

    const layerPbf = new PbfWriter();
    layerPbf.writeVarintField(15, 2); // version = 2
    layerPbf.writeStringField(1, 'building'); // name = 'building'
    layerPbf.writeBytesField(2, featureBytes); // features
    layerPbf.writeStringField(3, 'height'); // keys[0] = 'height'
    layerPbf.writeBytesField(4, valBytes); // values[0] = 18.0
    layerPbf.writeVarintField(5, 4096); // extent = 4096
    const layerBytes = layerPbf.finish();

    const tilePbf = new PbfWriter();
    tilePbf.writeBytesField(3, layerBytes); // layers
    const tileBuffer = tilePbf.finish();

    const decoded = decodeVectorTileLayers(tileBuffer, { z: 14, x: 8494, y: 5573 }, ['building']);
    const buildings = decoded['building'];
    expect(buildings).toBeDefined();
    expect(buildings).toHaveLength(1);
    expect(buildings?.[0]?.id).toBe(42);
    expect(buildings?.[0]?.properties?.['id']).toBe('42');
    expect(buildings?.[0]?.properties?.['height']).toBe(18);
    expect(buildings?.[0]?.geometry.type).toBe('Polygon');
  });
});

describe('clipPolygonsToArea', () => {
  const area = polygon([[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]);

  it('cuts a large polygon to the area and keeps its properties', () => {
    const big = polygon([[[-5, -5], [5, -5], [5, 5], [-5, 5], [-5, -5]]], { id: 'land', class: 'forest' });
    const [out] = clipPolygonsToArea([big], area);
    expect(out!.properties).toEqual({ id: 'land', class: 'forest' });
    expect(out!.geometry.type).toBe('Polygon');
    expect(Math.round(area_(out!) / 1e6)).toBe(Math.round(area_(area) / 1e6));
  });

  it('drops polygons outside the area and passes lines through', () => {
    const outside = polygon([[[2, 2], [3, 2], [3, 3], [2, 3], [2, 2]]]);
    const line = lineString([[-5, 0.5], [5, 0.5]]);
    const out = clipPolygonsToArea([outside, line], area);
    expect(out).toEqual([line]);
  });
});

function area_(f: GeoJSON.Feature): number {
  return area(f);
}
