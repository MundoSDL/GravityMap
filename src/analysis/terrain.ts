// src/analysis/terrain.ts
import { contours } from 'd3-contour';
import { localMetersToWgs84, wgs84ToLocalMeters, type UtmOrigin } from '../geo/projection';
import { createBufferedBoundary } from '../geo/site-buffer';
import type { TerrainGrid } from '../model/types';

export type ContourIntervalM = 0.5 | 1 | 2 | 5 | 10;

export interface ContourProps {
  layer: 'contour';
  id: string;
  elevation_m: number;
  isIndex: boolean; // every 5th contour (e.g. elevation_m % (interval * 5) === 0 within tolerance)
  label: string; // e.g. "240 m"
  source: { sourceId: 'aws-terrarium' };
}

export type SlopeClassId = 'flat' | 'gentle' | 'moderate' | 'steep';

export interface SlopePolygonProps {
  id: string;
  slopeClass: SlopeClassId; // 'flat' (0-5°), 'gentle' (5-15°), 'moderate' (15-30°), 'steep' (>30°)
  minDeg: number;
  maxDeg: number;
  label: string; // '0–5°', '5–15°', '15–30°', '>30°'
}

export interface DecodedTerrariumTile {
  z: number;
  x: number;
  y: number;
  size: number; // typically 256
  elevations: Float32Array; // size * size in meters
}

export interface LocalMetricBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TerrainAnalysisResult {
  terrainGrid: TerrainGrid;
  localBounds: LocalMetricBounds;
  slopeValues_deg: Float32Array;
  slopeClassDistribution: {
    flatPct: number; // 0-5°
    gentlePct: number; // 5-15°
    moderatePct: number; // 15-30°
    steepPct: number; // >30°
  };
  contours: Array<GeoJSON.Feature<GeoJSON.MultiLineString | GeoJSON.LineString, ContourProps>>;
  slopePolygons: Array<GeoJSON.Feature<GeoJSON.MultiPolygon | GeoJSON.Polygon, SlopePolygonProps>>;
}

const MAX_MERCATOR_LAT = 85.05112877980659;
const MAX_GRID_DIMENSION = 400;

/**
 * Decodes an AWS Terrarium RGBA pixel buffer into a `Float32Array` of elevations in meters.
 * Formula per Section 4.3: `elevation_m = (R * 256 + G + B / 256) - 32768`.
 */
export function decodeTerrariumRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Float32Array {
  const pixelCount = width * height;
  const elevations = new Float32Array(pixelCount);

  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4;
    const r = rgba[offset] ?? 0;
    const g = rgba[offset + 1] ?? 0;
    const b = rgba[offset + 2] ?? 0;
    elevations[i] = r * 256 + g + b / 256 - 32768;
  }

  return elevations;
}

/**
 * Selects the Terrarium tile zoom level and metric DEM grid cell size based on site area.
 * Per Section 6.6: zoom 15 and 2 m cell size for sites <= 1 km² (1,000,000 m²),
 * zoom 14 and 5 m cell size for larger sites.
 */
export function chooseTerrainZoomAndCellSize(areaM2: number): {
  zoom: number;
  cellSize_m: number;
} {
  if (areaM2 <= 1_000_000) {
    return { zoom: 15, cellSize_m: 2 };
  }
  return { zoom: 14, cellSize_m: 5 };
}

/**
 * Samples elevation in meters at `(lon, lat)` from decoded Terrarium tiles at `zoom`
 * using bilinear interpolation across the 4 surrounding pixel centers.
 */
export function sampleElevationFromTiles(
  lon: number,
  lat: number,
  zoom: number,
  tilesByKey: Map<string, DecodedTerrariumTile>,
): number {
  const n = Math.pow(2, zoom);
  const clampedLon = Math.max(-180, Math.min(180, lon));
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));

  const fx = ((clampedLon + 180) / 360) * n;
  const latRad = (clampedLat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const tileX = Math.max(0, Math.min(n - 1, Math.floor(fx)));
  const tileY = Math.max(0, Math.min(n - 1, Math.floor(fy)));

  const tile =
    tilesByKey.get(`${zoom}/${tileX}/${tileY}`) ?? tilesByKey.get(`${tileX}/${tileY}`);
  if (!tile || tile.elevations.length === 0) {
    return 0;
  }

  const size = tile.size;
  const px = Math.max(0, Math.min(size - 1, (fx - tileX) * (size - 1)));
  const py = Math.max(0, Math.min(size - 1, (fy - tileY) * (size - 1)));

  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const x1 = Math.min(size - 1, x0 + 1);
  const y1 = Math.min(size - 1, y0 + 1);

  const tx = px - x0;
  const ty = py - y0;

  const z00 = tile.elevations[y0 * size + x0] ?? 0;
  const z10 = tile.elevations[y0 * size + x1] ?? 0;
  const z01 = tile.elevations[y1 * size + x0] ?? 0;
  const z11 = tile.elevations[y1 * size + x1] ?? 0;

  const top = z00 * (1 - tx) + z10 * tx;
  const bottom = z01 * (1 - tx) + z11 * tx;
  return top * (1 - ty) + bottom * ty;
}

/**
 * Computes the local metric bounding box `{ minX, minY, maxX, maxY }` (in meters relative to `origin`)
 * and WGS84 bbox `[minLon, minLat, maxLon, maxLat]` for a buffered site boundary.
 */
export function computeBufferedLocalBounds(
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
  origin: UtmOrigin,
  contextBuffer_m: number,
): { bbox: [number, number, number, number]; localBounds: LocalMetricBounds } {
  const { bbox } = createBufferedBoundary(boundary, contextBuffer_m);
  const [minLon, minLat, maxLon, maxLat] = bbox;

  const corners: Array<[number, number]> = [
    wgs84ToLocalMeters(minLon, minLat, origin),
    wgs84ToLocalMeters(maxLon, minLat, origin),
    wgs84ToLocalMeters(maxLon, maxLat, origin),
    wgs84ToLocalMeters(minLon, maxLat, origin),
  ];

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const [x, y] of corners) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  return {
    bbox,
    localBounds: { minX, minY, maxX, maxY },
  };
}

/**
 * Projects a WGS84 `[minLon, minLat, maxLon, maxLat]` bbox into `LocalMetricBounds` relative to `origin`.
 */
export function bboxToLocalBounds(
  bbox: [number, number, number, number],
  origin: UtmOrigin,
): LocalMetricBounds {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const corners: Array<[number, number]> = [
    wgs84ToLocalMeters(minLon, minLat, origin),
    wgs84ToLocalMeters(maxLon, minLat, origin),
    wgs84ToLocalMeters(maxLon, maxLat, origin),
    wgs84ToLocalMeters(minLon, maxLat, origin),
  ];

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const [x, y] of corners) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Assembles a metric `TerrainGrid` in local UTM coordinates for the buffered site boundary.
 * Grid rows are stored from `row = 0` (`minY` south) to `row = height - 1` (`maxY` north),
 * and columns from `col = 0` (`minX` west) to `col = width - 1` (`maxX` east),
 * matching `d3-contour` planar coordinates `(col + 0.5, row + 0.5)`.
 */
export function assembleMetricTerrainGrid(
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
  origin: UtmOrigin,
  contextBuffer_m: number,
  cellSize_m: number,
  sampleLonLatElevation: (lon: number, lat: number) => number,
): TerrainGrid {
  const { bbox, localBounds } = computeBufferedLocalBounds(boundary, origin, contextBuffer_m);
  const { minX, minY, maxX, maxY } = localBounds;

  const spanX = Math.max(cellSize_m * 4, maxX - minX);
  const spanY = Math.max(cellSize_m * 4, maxY - minY);

  const width = Math.min(MAX_GRID_DIMENSION, Math.max(4, Math.ceil(spanX / cellSize_m)));
  const height = Math.min(MAX_GRID_DIMENSION, Math.max(4, Math.ceil(spanY / cellSize_m)));
  const effectiveCellSize_m = ((spanX / width) + (spanY / height)) * 0.5;

  const totalCells = width * height;
  const values = new Float32Array(totalCells);

  let minElevation_m = Number.POSITIVE_INFINITY;
  let maxElevation_m = Number.NEGATIVE_INFINITY;
  let sumElevation = 0;

  for (let row = 0; row < height; row += 1) {
    const y = minY + ((row + 0.5) / height) * (maxY - minY);
    for (let col = 0; col < width; col += 1) {
      const x = minX + ((col + 0.5) / width) * (maxX - minX);
      const [lon, lat] = localMetersToWgs84(x, y, origin);
      const elev = sampleLonLatElevation(lon, lat);

      values[row * width + col] = elev;
      if (elev < minElevation_m) minElevation_m = elev;
      if (elev > maxElevation_m) maxElevation_m = elev;
      sumElevation += elev;
    }
  }

  const meanElevation_m = totalCells > 0 ? sumElevation / totalCells : 0;

  return {
    width,
    height,
    bbox,
    cellSize_m: Math.round(effectiveCellSize_m * 1000) / 1000,
    values,
    minElevation_m: Number.isFinite(minElevation_m) ? minElevation_m : 0,
    maxElevation_m: Number.isFinite(maxElevation_m) ? maxElevation_m : 0,
    meanElevation_m,
    meanSlope_deg: 0,
  };
}

/**
 * Computes cell-by-cell terrain slope in degrees using Horn's (1981) 3×3 finite-difference method
 * and classifies cells into 4 architectural slope bands (`0–5°`, `5–15°`, `15–30°`, `>30°`).
 */
export function computeHornSlopeGrid(grid: TerrainGrid): {
  slopeValues_deg: Float32Array;
  meanSlope_deg: number;
  distribution: {
    flatPct: number;
    gentlePct: number;
    moderatePct: number;
    steepPct: number;
  };
} {
  const { width, height, cellSize_m, values } = grid;
  const totalCells = width * height;
  const slopeValues_deg = new Float32Array(totalCells);

  if (totalCells === 0 || cellSize_m <= 0) {
    return {
      slopeValues_deg,
      meanSlope_deg: 0,
      distribution: { flatPct: 100, gentlePct: 0, moderatePct: 0, steepPct: 0 },
    };
  }

  const denom = 8 * cellSize_m;
  const radToDeg = 180 / Math.PI;

  let sumSlope = 0;
  let flatCount = 0;
  let gentleCount = 0;
  let moderateCount = 0;
  let steepCount = 0;

  for (let r = 0; r < height; r += 1) {
    const rS = Math.max(0, r - 1);
    const rN = Math.min(height - 1, r + 1);

    for (let c = 0; c < width; c += 1) {
      const cW = Math.max(0, c - 1);
      const cE = Math.min(width - 1, c + 1);

      const zNW = values[rN * width + cW] ?? 0;
      const zN = values[rN * width + c] ?? 0;
      const zNE = values[rN * width + cE] ?? 0;
      const zW = values[r * width + cW] ?? 0;
      const zE = values[r * width + cE] ?? 0;
      const zSW = values[rS * width + cW] ?? 0;
      const zS = values[rS * width + c] ?? 0;
      const zSE = values[rS * width + cE] ?? 0;

      const dzdx = (zNE + 2 * zE + zSE - (zNW + 2 * zW + zSW)) / denom;
      const dzdy = (zNW + 2 * zN + zNE - (zSW + 2 * zS + zSE)) / denom;

      const slopeDeg = Math.atan(Math.sqrt(dzdx * dzdx + dzdy * dzdy)) * radToDeg;
      slopeValues_deg[r * width + c] = slopeDeg;
      sumSlope += slopeDeg;

      if (slopeDeg < 5) {
        flatCount += 1;
      } else if (slopeDeg < 15) {
        gentleCount += 1;
      } else if (slopeDeg < 30) {
        moderateCount += 1;
      } else {
        steepCount += 1;
      }
    }
  }

  const meanSlope_deg = sumSlope / totalCells;
  const toPct = (count: number) => Math.round((count / totalCells) * 1000) / 10;

  return {
    slopeValues_deg,
    meanSlope_deg,
    distribution: {
      flatPct: toPct(flatCount),
      gentlePct: toPct(gentleCount),
      moderatePct: toPct(moderateCount),
      steepPct: toPct(steepCount),
    },
  };
}

function isOnOuterGridFrame(gx: number, gy: number, width: number, height: number): boolean {
  const eps = 0.02;
  return gx <= eps || gx >= width - eps || gy <= eps || gy >= height - eps;
}

function areBothOnSameBorder(
  p1: [number, number],
  p2: [number, number],
  width: number,
  height: number,
): boolean {
  const eps = 0.51;
  if (p1[0] <= eps && p2[0] <= eps) return true;
  if (p1[0] >= width - eps && p2[0] >= width - eps) return true;
  if (p1[1] <= eps && p2[1] <= eps) return true;
  if (p1[1] >= height - eps && p2[1] >= height - eps) return true;
  return false;
}

function gridCoordToWgs84(
  gx: number,
  gy: number,
  width: number,
  height: number,
  localBounds: LocalMetricBounds,
  origin: UtmOrigin,
): [number, number] {
  const { minX, minY, maxX, maxY } = localBounds;
  const x = minX + (gx / width) * (maxX - minX);
  const y = minY + (gy / height) * (maxY - minY);
  return localMetersToWgs84(x, y, origin);
}

/**
 * Extracts open/closed contour polylines from a `d3-contour` MultiPolygon ring
 * while stripping all synthetic outer bounding-box closure edges.
 */
function extractContourLinesFromRing(
  ring: number[][],
  width: number,
  height: number,
  localBounds: LocalMetricBounds,
  origin: UtmOrigin,
): number[][][] {
  if (ring.length < 2) {
    return [];
  }

  const pts: Array<[number, number]> = [];
  for (const pt of ring) {
    const gx = pt[0];
    const gy = pt[1];
    if (typeof gx === 'number' && typeof gy === 'number') {
      pts.push([gx, gy]);
    }
  }

  if (pts.length < 2) {
    return [];
  }

  const touchesFrame = pts.some(([gx, gy]) => isOnOuterGridFrame(gx, gy, width, height));

  if (!touchesFrame) {
    // Purely interior closed contour loop (e.g. hilltop contour)
    const wgsLine = pts.map(([gx, gy]) =>
      gridCoordToWgs84(gx, gy, width, height, localBounds, origin),
    );
    return wgsLine.length >= 2 ? [wgsLine] : [];
  }

  // Ring touches the outer grid frame: break into valid interior segments
  // and stitch contiguous interior segments across the ring closure seam.
  const validSegments: Array<Array<[number, number]>> = [];
  let currentChain: Array<[number, number]> = [];

  for (let i = 0; i < pts.length - 1; i += 1) {
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;

    const p1Frame = isOnOuterGridFrame(p1[0], p1[1], width, height);
    const p2Frame = isOnOuterGridFrame(p2[0], p2[1], width, height);
    const borderEdge =
      p1Frame || p2Frame || areBothOnSameBorder(p1, p2, width, height);

    if (borderEdge) {
      if (currentChain.length >= 2) {
        validSegments.push(currentChain);
      }
      currentChain = [];
    } else {
      if (currentChain.length === 0) {
        currentChain.push(p1, p2);
      } else {
        currentChain.push(p2);
      }
    }
  }

  if (currentChain.length >= 2) {
    validSegments.push(currentChain);
  }

  // If the first and last chains meet at the ring's start/end vertex, merge them
  if (validSegments.length >= 2) {
    const firstChain = validSegments[0]!;
    const lastChain = validSegments[validSegments.length - 1]!;
    const firstPt = firstChain[0]!;
    const lastPt = lastChain[lastChain.length - 1]!;
    if (
      Math.abs(firstPt[0] - lastPt[0]) < 1e-6 &&
      Math.abs(firstPt[1] - lastPt[1]) < 1e-6
    ) {
      const merged = [...lastChain, ...firstChain.slice(1)];
      validSegments[0] = merged;
      validSegments.pop();
    }
  }

  return validSegments
    .filter((chain) => chain.length >= 2)
    .map((chain) =>
      chain.map(([gx, gy]) =>
        gridCoordToWgs84(gx, gy, width, height, localBounds, origin),
      ),
    );
}

/**
 * Generates WGS84 elevation contour `MultiLineString` features at `interval_m` (`0.5, 1, 2, 5, 10 m`)
 * using marching squares (`d3-contour`), marking every 5th interval as an index contour (`isIndex: true`).
 */
export function generateElevationContours(
  grid: TerrainGrid,
  origin: UtmOrigin,
  localBounds: LocalMetricBounds,
  interval_m: ContourIntervalM,
): Array<GeoJSON.Feature<GeoJSON.MultiLineString | GeoJSON.LineString, ContourProps>> {
  const { width, height, minElevation_m, maxElevation_m, values } = grid;
  if (
    width < 2 ||
    height < 2 ||
    interval_m <= 0 ||
    !Number.isFinite(minElevation_m) ||
    !Number.isFinite(maxElevation_m) ||
    maxElevation_m <= minElevation_m
  ) {
    return [];
  }

  const firstStep = Math.floor(minElevation_m / interval_m) + 1;
  const lastStep = Math.ceil(maxElevation_m / interval_m) - 1;

  const thresholds: number[] = [];
  for (let step = firstStep; step <= lastStep; step += 1) {
    const elev = Math.round(step * interval_m * 100) / 100;
    if (elev > minElevation_m && elev < maxElevation_m) {
      thresholds.push(elev);
    }
  }

  if (thresholds.length === 0) {
    return [];
  }

  const contourGenerator = contours().size([width, height]).thresholds(thresholds);
  const contourMultiPolygons = contourGenerator(Array.from(values));

  const features: Array<
    GeoJSON.Feature<GeoJSON.MultiLineString | GeoJSON.LineString, ContourProps>
  > = [];

  for (const mp of contourMultiPolygons) {
    const elevation_m = Math.round(mp.value * 100) / 100;
    const lines: number[][][] = [];

    for (const polygon of mp.coordinates) {
      for (const ring of polygon) {
        const extracted = extractContourLinesFromRing(
          ring,
          width,
          height,
          localBounds,
          origin,
        );
        if (extracted.length > 0) {
          lines.push(...extracted);
        }
      }
    }

    if (lines.length === 0) {
      continue;
    }

    const stepIndex = Math.round(elevation_m / interval_m);
    const isIndex = Math.abs(stepIndex % 5) === 0;
    const formattedElev = Number.isInteger(elevation_m)
      ? String(elevation_m)
      : elevation_m.toFixed(1);

    features.push({
      type: 'Feature',
      id: `contour:${elevation_m}`,
      properties: {
        layer: 'contour',
        id: `contour:${elevation_m}`,
        elevation_m,
        isIndex,
        label: `${formattedElev} m`,
        source: { sourceId: 'aws-terrarium' },
      },
      geometry: {
        type: 'MultiLineString',
        coordinates: lines,
      },
    });
  }

  return features;
}

const SLOPE_CLASS_DEFS: Array<{
  threshold: number;
  slopeClass: SlopeClassId;
  minDeg: number;
  maxDeg: number;
  label: string;
}> = [
  { threshold: 5, slopeClass: 'gentle', minDeg: 5, maxDeg: 15, label: '5–15°' },
  { threshold: 15, slopeClass: 'moderate', minDeg: 15, maxDeg: 30, label: '15–30°' },
  { threshold: 30, slopeClass: 'steep', minDeg: 30, maxDeg: 90, label: '>30°' },
];

/**
 * Generates WGS84 `MultiPolygon` slope-class zone overlays (`5–15°`, `15–30°`, `>30°`)
 * from the computed cell slope array.
 */
export function generateSlopeClassPolygons(
  slopeValues_deg: Float32Array,
  width: number,
  height: number,
  origin: UtmOrigin,
  localBounds: LocalMetricBounds,
): Array<GeoJSON.Feature<GeoJSON.MultiPolygon | GeoJSON.Polygon, SlopePolygonProps>> {
  if (width < 2 || height < 2 || slopeValues_deg.length < width * height) {
    return [];
  }

  const thresholds = SLOPE_CLASS_DEFS.map((d) => d.threshold);
  const generator = contours().size([width, height]).thresholds(thresholds);
  const rawPolygons = generator(Array.from(slopeValues_deg));

  const features: Array<
    GeoJSON.Feature<GeoJSON.MultiPolygon | GeoJSON.Polygon, SlopePolygonProps>
  > = [];

  for (let i = 0; i < rawPolygons.length; i += 1) {
    const mp = rawPolygons[i];
    const def = SLOPE_CLASS_DEFS[i];
    if (!mp || !def || mp.coordinates.length === 0) {
      continue;
    }

    const wgsCoordinates = mp.coordinates.map((polygon) =>
      polygon.map((ring) =>
        ring.map((pt) =>
          gridCoordToWgs84(pt[0] ?? 0, pt[1] ?? 0, width, height, localBounds, origin),
        ),
      ),
    );

    features.push({
      type: 'Feature',
      id: `slope:${def.slopeClass}`,
      properties: {
        id: `slope:${def.slopeClass}`,
        slopeClass: def.slopeClass,
        minDeg: def.minDeg,
        maxDeg: def.maxDeg,
        label: def.label,
      },
      geometry: {
        type: 'MultiPolygon',
        coordinates: wgsCoordinates,
      },
    });
  }

  return features;
}
