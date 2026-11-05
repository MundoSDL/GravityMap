// tests/unit/terrain.test.ts
import { describe, expect, it } from 'vitest';
import {
  assembleMetricTerrainGrid,
  chooseTerrainZoomAndCellSize,
  computeBufferedLocalBounds,
  computeHornSlopeGrid,
  decodeTerrariumRgba,
  generateElevationContours,
  generateSlopeClassPolygons,
  sampleElevationFromTiles,
  type DecodedTerrariumTile,
} from '../../src/analysis/terrain';
import { lonLatToTileXY } from '../../src/data/tiles/tile-math';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import {
  computeUtmOrigin,
  wgs84ToLocalMeters,
} from '../../src/geo/projection';
import type { TerrainGrid } from '../../src/model/types';
import { recomputeContoursOnly } from '../../src/workers/terrain.worker';

describe('Terrain Analysis Engine (Phase 3)', () => {
  describe('1. Terrarium RGB Decoding & Tile Sampling', () => {
    it('decodes exact elevations from AWS Terrarium RGB pixels', () => {
      // 3 pixels:
      // 0: Sea level 0 m -> R=128, G=0, B=0
      // 1: Trier Moselle valley ~136.5 m -> R=128, G=136, B=128
      // 2: Trier Petrisberg ~265.25 m -> R=129, G=9, B=64
      const rgba = new Uint8ClampedArray([
        128, 0, 0, 255,
        128, 136, 128, 255,
        129, 9, 64, 255,
      ]);

      const elevations = decodeTerrariumRgba(rgba, 3, 1);
      expect(elevations).toHaveLength(3);
      expect(elevations[0]).toBeCloseTo(0.0, 5);
      expect(elevations[1]).toBeCloseTo(136.5, 5);
      expect(elevations[2]).toBeCloseTo(265.25, 5);
    });

    it('chooses zoom 15 / 2m cell size for sites <= 1 km² and zoom 14 / 5m for larger sites', () => {
      expect(chooseTerrainZoomAndCellSize(250_000)).toEqual({ zoom: 15, cellSize_m: 2 });
      expect(chooseTerrainZoomAndCellSize(1_000_000)).toEqual({ zoom: 15, cellSize_m: 2 });
      expect(chooseTerrainZoomAndCellSize(1_500_000)).toEqual({ zoom: 14, cellSize_m: 5 });
    });

    it('performs bilinear interpolation across decoded Terrarium tile pixels', () => {
      const zoom = 15;
      const lon = 6.662;
      const lat = 49.754;
      const { x, y } = lonLatToTileXY(lon, lat, zoom);

      const size = 256;
      const elevations = new Float32Array(size * size);
      for (let py = 0; py < size; py += 1) {
        for (let px = 0; px < size; px += 1) {
          elevations[py * size + px] = 200 + px * 0.25 + py * 0.5;
        }
      }

      const tilesByKey = new Map<string, DecodedTerrariumTile>();
      tilesByKey.set(`${zoom}/${x}/${y}`, {
        z: zoom,
        x,
        y,
        size,
        elevations,
      });

      const sampled = sampleElevationFromTiles(lon, lat, zoom, tilesByKey);
      expect(sampled).toBeGreaterThan(200);
      expect(sampled).toBeLessThan(400);
    });
  });

  describe('2. Synthetic Petrisberg Hill in Trier (Phase 3 Acceptance Criterion)', () => {
    it('generates continuous labeled contours at 5m intervals with min/max within ±5m of 135m..265m NHN', () => {
      // Petrisberg in Trier: centered at (6.662, 49.754), rising from 135 m valley floor to 265 m NHN peak
      const centerLon = 6.662;
      const centerLat = 49.754;
      const boundary = createMetricRectanglePolygon(centerLon, centerLat, 500, 500);
      const origin = computeUtmOrigin(boundary);
      const contextBuffer_m = 100;
      const cellSize_m = 5;

      const valleyFloor_m = 135;
      const peakHeight_m = 265;
      const amplitude_m = peakHeight_m - valleyFloor_m; // 130 m
      const sigma_m = 115; // Gaussian standard deviation so edges decay to ~135 m

      const samplePetrisberg = (lon: number, lat: number): number => {
        const [x, y] = wgs84ToLocalMeters(lon, lat, origin);
        const r2 = x * x + y * y;
        return valleyFloor_m + amplitude_m * Math.exp(-r2 / (2 * sigma_m * sigma_m));
      };

      const grid = assembleMetricTerrainGrid(
        boundary,
        origin,
        contextBuffer_m,
        cellSize_m,
        samplePetrisberg,
      );

      // Verify min/max elevation within ±5 m of reference (135 m valley floor, 265 m Petrisberg peak)
      expect(Math.abs(grid.minElevation_m - 135)).toBeLessThanOrEqual(5);
      expect(Math.abs(grid.maxElevation_m - 265)).toBeLessThanOrEqual(5);
      expect(grid.meanElevation_m).toBeGreaterThan(135);
      expect(grid.meanElevation_m).toBeLessThan(265);

      const { localBounds } = computeBufferedLocalBounds(boundary, origin, contextBuffer_m);
      const contours5m = generateElevationContours(grid, origin, localBounds, 5);

      expect(contours5m.length).toBeGreaterThanOrEqual(20);

      // Check index contours at 150, 175, 200, 225, 250 m
      const expectedIndexElevations = [150, 175, 200, 225, 250];
      for (const expectedElev of expectedIndexElevations) {
        const feat = contours5m.find((c) => c.properties.elevation_m === expectedElev);
        expect(feat).toBeDefined();
        expect(feat?.properties.isIndex).toBe(true);
        expect(feat?.properties.label).toBe(`${expectedElev} m`);
        expect(feat?.properties.layer).toBe('contour');
        expect(feat?.properties.source.sourceId).toBe('aws-terrarium');
      }

      // Check intermediate contours (e.g. 155, 160, 205) are NOT index contours
      const nonIndexFeat = contours5m.find((c) => c.properties.elevation_m === 205);
      expect(nonIndexFeat).toBeDefined();
      expect(nonIndexFeat?.properties.isIndex).toBe(false);

      // Verify all contour coordinates are valid WGS84 near Trier and free of grid-border frame artifacts
      const [minLon, minLat, maxLon, maxLat] = grid.bbox;
      for (const contour of contours5m) {
        expect(contour.geometry.type).toBe('MultiLineString');
        const coords = contour.geometry.coordinates as number[][][];
        expect(coords.length).toBeGreaterThan(0);

        for (const ring of coords) {
          expect(ring.length).toBeGreaterThanOrEqual(4);
          for (const pt of ring) {
            const lon = pt[0]!;
            const lat = pt[1]!;
            expect(lon).toBeGreaterThan(6.64);
            expect(lon).toBeLessThan(6.68);
            expect(lat).toBeGreaterThan(49.74);
            expect(lat).toBeLessThan(49.77);

            // Ensure no synthetic frame segment lies on the outer bbox boundary
            const onOuterLon =
              Math.abs(lon - minLon) < 1e-6 || Math.abs(lon - maxLon) < 1e-6;
            const onOuterLat =
              Math.abs(lat - minLat) < 1e-6 || Math.abs(lat - maxLat) < 1e-6;
            expect(onOuterLon && onOuterLat).toBe(false);
          }
        }
      }

      // Verify recomputeContoursOnly works instantaneously for 10m interval
      const contours10m = recomputeContoursOnly(grid, origin, localBounds, 10);
      expect(contours10m.length).toBeGreaterThan(10);
      expect(contours10m.length).toBeLessThan(contours5m.length);
      const c200 = contours10m.find((c) => c.properties.elevation_m === 200);
      expect(c200?.properties.isIndex).toBe(true);
    });

    it('strips artificial outer grid-border closure segments for open contours crossing site edges', () => {
      const boundary = createMetricRectanglePolygon(6.662, 49.754, 200, 200);
      const origin = computeUtmOrigin(boundary);
      const contextBuffer_m = 50;

      // Monotonically rising slope from west to east (~150 m to ~210 m) so every contour crosses top & bottom edges
      const sampleInclinedSlope = (lon: number, lat: number): number => {
        const [x] = wgs84ToLocalMeters(lon, lat, origin);
        return 180 + x * 0.15;
      };

      const grid = assembleMetricTerrainGrid(
        boundary,
        origin,
        contextBuffer_m,
        10,
        sampleInclinedSlope,
      );

      const { localBounds } = computeBufferedLocalBounds(boundary, origin, contextBuffer_m);
      const openContours = generateElevationContours(grid, origin, localBounds, 5);
      expect(openContours.length).toBeGreaterThanOrEqual(4);

      for (const feat of openContours) {
        const lines = feat.geometry.coordinates as number[][][];
        expect(lines.length).toBe(1);
        const line = lines[0]!;
        expect(line.length).toBeGreaterThanOrEqual(2);
        // An open contour crossing from south to north should NOT loop back to its start point
        const start = line[0]!;
        const end = line[line.length - 1]!;
        const distDeg = Math.hypot(end[0]! - start[0]!, end[1]! - start[1]!);
        expect(distDeg).toBeGreaterThan(0.001);
      }
    });
  });

  describe("3. Horn's (1981) 3×3 Finite-Difference Slope Calculation", () => {
    it('computes 45.0° (±0.1°) slope for a 1:1 inclined plane in X and classifies interior cells as steep (>30°)', () => {
      const width = 20;
      const height = 20;
      const cellSize_m = 2;
      const values = new Float32Array(width * height);

      // z(c, r) = x = c * cellSize_m -> dz/dx = 1.0, dz/dy = 0.0 -> arctan(1.0) = 45.0 deg
      for (let r = 0; r < height; r += 1) {
        for (let c = 0; c < width; c += 1) {
          values[r * width + c] = c * cellSize_m;
        }
      }

      const grid: TerrainGrid = {
        width,
        height,
        bbox: [6.65, 49.75, 6.67, 49.76],
        cellSize_m,
        values,
        minElevation_m: 0,
        maxElevation_m: (width - 1) * cellSize_m,
        meanElevation_m: ((width - 1) * cellSize_m) / 2,
        meanSlope_deg: 0,
      };

      const { slopeValues_deg, meanSlope_deg, distribution } = computeHornSlopeGrid(grid);

      let interiorCells = 0;
      let steepInteriorCells = 0;

      for (let r = 1; r < height - 1; r += 1) {
        for (let c = 1; c < width - 1; c += 1) {
          const s = slopeValues_deg[r * width + c]!;
          expect(Math.abs(s - 45.0)).toBeLessThanOrEqual(0.1);
          interiorCells += 1;
          if (s > 30) {
            steepInteriorCells += 1;
          }
        }
      }

      expect(steepInteriorCells).toBe(interiorCells);
      expect(meanSlope_deg).toBeGreaterThan(40);
      expect(distribution.steepPct).toBeGreaterThanOrEqual(80);
    });

    it('computes 0.0° slope and 100% flat distribution for a horizontal plane', () => {
      const width = 16;
      const height = 16;
      const values = new Float32Array(width * height).fill(142.0);

      const grid: TerrainGrid = {
        width,
        height,
        bbox: [6.65, 49.75, 6.67, 49.76],
        cellSize_m: 2,
        values,
        minElevation_m: 142,
        maxElevation_m: 142,
        meanElevation_m: 142,
        meanSlope_deg: 0,
      };

      const { slopeValues_deg, meanSlope_deg, distribution } = computeHornSlopeGrid(grid);

      for (let i = 0; i < slopeValues_deg.length; i += 1) {
        expect(slopeValues_deg[i]).toBeCloseTo(0.0, 6);
      }
      expect(meanSlope_deg).toBeCloseTo(0.0, 6);
      expect(distribution).toEqual({
        flatPct: 100,
        gentlePct: 0,
        moderatePct: 0,
        steepPct: 0,
      });
    });

    it('generates MultiPolygon slope class overlays for gentle, moderate, and steep zones', () => {
      const boundary = createMetricRectanglePolygon(6.662, 49.754, 200, 200);
      const origin = computeUtmOrigin(boundary);
      const { localBounds } = computeBufferedLocalBounds(boundary, origin, 50);

      const width = 20;
      const height = 20;
      const slopeValues_deg = new Float32Array(width * height);
      for (let r = 0; r < height; r += 1) {
        for (let c = 0; c < width; c += 1) {
          slopeValues_deg[r * width + c] = (c / (width - 1)) * 40; // 0° to 40°
        }
      }

      const polygons = generateSlopeClassPolygons(
        slopeValues_deg,
        width,
        height,
        origin,
        localBounds,
      );

      expect(polygons.length).toBe(3);
      expect(polygons.map((p) => p.properties.slopeClass)).toEqual([
        'gentle',
        'moderate',
        'steep',
      ]);
    });
  });
});
