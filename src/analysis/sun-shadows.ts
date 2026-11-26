// src/analysis/sun-shadows.ts
// Cast-shadow polygons and the accumulated sun-hours grid. Split out of sun.ts
// because it is heavy (polygon-clipping, d3-contour, turf buffer) and only runs
// in the analysis worker, the report PDF and its main-thread fallback, so it
// must stay out of the initial bundle.
import { contours } from 'd3-contour';
import * as polygonClippingNamespace from 'polygon-clipping';
import * as SunCalc from 'suncalc';
import { localMetersToWgs84, wgs84ToLocalMeters } from '../geo/projection';
import { createBufferedBoundary } from '../geo/site-buffer';
import type { BuildingProps, SiteModel } from '../model/types';
import {
  MAX_SHADOW_LENGTH_M,
  computeSolarPosition,
  getTimezoneOffsetMs,
  localTimeToUtcDate,
  type SunHoursBandProps,
} from './sun';

type PolygonClippingModule = typeof polygonClippingNamespace & {
  default?: typeof polygonClippingNamespace;
};

const polygonClipping: typeof polygonClippingNamespace =
  (polygonClippingNamespace as PolygonClippingModule).default ?? polygonClippingNamespace;

const MAX_SUN_GRID_DIMENSION = 360;

interface LocalShadowPiece {
  multiPoly: polygonClippingNamespace.MultiPolygon;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function updateBboxWithPt(
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  x: number,
  y: number,
): void {
  if (x < bbox.minX) bbox.minX = x;
  if (y < bbox.minY) bbox.minY = y;
  if (x > bbox.maxX) bbox.maxX = x;
  if (y > bbox.maxY) bbox.maxY = y;
}

function closeLocalRing(
  pts: Array<polygonClippingNamespace.Pair>,
): polygonClippingNamespace.Ring {
  if (pts.length === 0) {
    return [];
  }
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  if (Math.abs(first[0] - last[0]) > 1e-7 || Math.abs(first[1] - last[1]) > 1e-7) {
    return [...pts, [first[0], first[1]]];
  }
  return pts;
}

function buildFallbackBoxMultiPolygon(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): polygonClippingNamespace.MultiPolygon {
  return [
    [
      [
        [minX, minY],
        [maxX, minY],
        [maxX, maxY],
        [minX, maxY],
        [minX, minY],
      ],
    ],
  ];
}

function unionMultiPolygonsTree(
  items: polygonClippingNamespace.MultiPolygon[],
): polygonClippingNamespace.MultiPolygon {
  if (items.length === 0) {
    return [];
  }
  if (items.length === 1) {
    return items[0]!;
  }

  let currentLevel = items;
  const CHUNK_SIZE = 16;

  while (currentLevel.length > 1) {
    const nextLevel: polygonClippingNamespace.MultiPolygon[] = [];
    for (let i = 0; i < currentLevel.length; i += CHUNK_SIZE) {
      const slice = currentLevel.slice(i, i + CHUNK_SIZE);
      if (slice.length === 1) {
        nextLevel.push(slice[0]!);
        continue;
      }
      try {
        const merged = polygonClipping.union(slice[0]!, ...slice.slice(1));
        nextLevel.push(merged);
      } catch {
        // Fallback: pairwise union with fallback to concatenation if an item has self-intersection
        let acc = slice[0]!;
        for (let j = 1; j < slice.length; j += 1) {
          const item = slice[j]!;
          try {
            acc = polygonClipping.union(acc, item);
          } catch {
            acc = [...acc, ...item];
          }
        }
        nextLevel.push(acc);
      }
    }
    currentLevel = nextLevel;
  }

  return currentLevel[0] ?? [];
}

/**
 * Computes a building's extruded shadow in local UTM meters (`+X` East, `+Y` North)
 * along with its axis-aligned local bounding box.
 */
function computeBuildingShadowLocal(
  building: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>,
  origin: SiteModel['origin'],
  tanAlt: number,
  ux: number,
  uy: number,
): LocalShadowPiece | null {
  if (!building || !building.geometry) {
    return null;
  }

  const height_m = Number(building.properties?.height_m ?? 0);
  const min_height_m = Math.max(0, Number(building.properties?.min_height_m ?? 0));
  const effectiveHeight = height_m - min_height_m;

  if (!Number.isFinite(effectiveHeight) || effectiveHeight <= 0 || tanAlt <= 1e-6) {
    return null;
  }

  const shadowLen = Math.min(MAX_SHADOW_LENGTH_M, effectiveHeight / tanAlt);
  if (shadowLen <= 1e-3) {
    return null;
  }

  const baseShiftLen =
    min_height_m > 0 ? Math.min(MAX_SHADOW_LENGTH_M, min_height_m / tanAlt) : 0;
  const baseDx = baseShiftLen * ux;
  const baseDy = baseShiftLen * uy;

  const dx = shadowLen * ux;
  const dy = shadowLen * uy;

  const rawPolygons: GeoJSON.Position[][][] =
    building.geometry.type === 'Polygon'
      ? [building.geometry.coordinates]
      : building.geometry.coordinates;

  const piecesToUnion: polygonClippingNamespace.MultiPolygon[] = [];
  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };

  for (const poly of rawPolygons) {
    const localRings: polygonClippingNamespace.Polygon = [];

    for (const ring of poly) {
      if (!ring || ring.length < 3) continue;
      const shiftedPts: Array<polygonClippingNamespace.Pair> = [];

      for (const coord of ring) {
        const lon = coord[0];
        const lat = coord[1];
        if (typeof lon !== 'number' || typeof lat !== 'number') continue;
        const [lx, ly] = wgs84ToLocalMeters(lon, lat, origin);
        const sx = lx + baseDx;
        const sy = ly + baseDy;
        shiftedPts.push([sx, sy]);
        updateBboxWithPt(bounds, sx, sy);
        updateBboxWithPt(bounds, sx + dx, sy + dy);
      }

      const closedRing = closeLocalRing(shiftedPts);
      if (closedRing.length >= 4) {
        localRings.push(closedRing);

        // Build swept parallelogram quad for each edge of the ring
        for (let i = 0; i < closedRing.length - 1; i += 1) {
          const p1 = closedRing[i]!;
          const p2 = closedRing[i + 1]!;
          const ex = p2[0] - p1[0];
          const ey = p2[1] - p1[1];
          const edgeLen = Math.hypot(ex, ey);
          if (edgeLen < 1e-3) {
            continue;
          }
          const cross = ex * dy - ey * dx;
          const perpWidth = Math.abs(cross) / Math.max(edgeLen, shadowLen);

          // Skip degenerate/sliver quads thinner than 1 cm perpendicular to ray
          if (perpWidth < 1e-2) {
            continue;
          }

          const q1: polygonClippingNamespace.Pair = [p1[0] + dx, p1[1] + dy];
          const q2: polygonClippingNamespace.Pair = [p2[0] + dx, p2[1] + dy];

          const quadRing: polygonClippingNamespace.Ring =
            cross > 0 ? [p1, p2, q2, q1, p1] : [p1, q1, q2, p2, p1];

          piecesToUnion.push([[quadRing]]);
        }
      }
    }

    if (localRings.length > 0) {
      piecesToUnion.unshift([localRings]);
    }
  }

  if (piecesToUnion.length === 0 || !Number.isFinite(bounds.minX)) {
    return null;
  }

  const unioned = unionMultiPolygonsTree(piecesToUnion);
  if (unioned.length > 0) {
    return {
      multiPoly: unioned,
      ...bounds,
    };
  }

  return {
    multiPoly:
      piecesToUnion[0] ??
      buildFallbackBoxMultiPolygon(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY),
    ...bounds,
  };
}

function localMultiPolygonToWgs84(
  multiPoly: polygonClippingNamespace.MultiPolygon,
  origin: SiteModel['origin'],
): GeoJSON.Position[][][] {
  return multiPoly.map((poly) =>
    poly.map((ring) =>
      ring.map((pt) => localMetersToWgs84(pt[0], pt[1], origin)),
    ),
  );
}

/**
 * Computes the unioned ground shadow `MultiPolygon` for a single building in WGS84 coordinates.
 * Returns `null` when the sun is at or below the horizon (`altitude_rad <= 0`) or building height <= 0.
 */
export function computeBuildingShadowPolygon(
  building: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>,
  origin: SiteModel['origin'],
  altitude_rad: number,
  bearing_rad: number,
): GeoJSON.Feature<GeoJSON.MultiPolygon> | null {
  if (!Number.isFinite(altitude_rad) || altitude_rad <= 0) {
    return null;
  }

  const tanAlt = Math.tan(altitude_rad);
  const ux = -Math.sin(bearing_rad);
  const uy = -Math.cos(bearing_rad);

  const piece = computeBuildingShadowLocal(building, origin, tanAlt, ux, uy);
  if (!piece || piece.multiPoly.length === 0) {
    return null;
  }

  return {
    type: 'Feature',
    id: `shadow:${building.properties?.id ?? building.id ?? 'building'}`,
    properties: {
      layer: 'shadow',
      buildingId: building.properties?.id ?? building.id ?? '',
    },
    geometry: {
      type: 'MultiPolygon',
      coordinates: localMultiPolygonToWgs84(piece.multiPoly, origin),
    },
  };
}

function bboxesOverlap(a: LocalShadowPiece, b: LocalShadowPiece): boolean {
  return !(
    a.maxX < b.minX - 1e-3 ||
    a.minX > b.maxX + 1e-3 ||
    a.maxY < b.minY - 1e-3 ||
    a.minY > b.maxY + 1e-3
  );
}

/**
 * Partitions building shadow pieces into connected components of overlapping bounding boxes.
 * Shadows in distinct connected components are guaranteed to be spatially disjoint, so their
 * boolean union is simply the concatenation of each component's unioned MultiPolygon.
 */
function clusterShadowPiecesByBbox(
  pieces: LocalShadowPiece[],
): Array<polygonClippingNamespace.MultiPolygon[]> {
  const n = pieces.length;
  if (n === 0) return [];
  if (n === 1) return [[pieces[0]!.multiPoly]];

  // Sort by minX for sweep-line early exit
  const sorted = [...pieces].sort((a, b) => a.minX - b.minX);
  const visited = new Uint8Array(n);
  const clusters: Array<polygonClippingNamespace.MultiPolygon[]> = [];
  const queue: number[] = [];

  for (let i = 0; i < n; i += 1) {
    if (visited[i]) continue;
    visited[i] = 1;
    queue.length = 0;
    queue.push(i);

    const cluster: polygonClippingNamespace.MultiPolygon[] = [];

    while (queue.length > 0) {
      const currIdx = queue.pop()!;
      const curr = sorted[currIdx]!;
      cluster.push(curr.multiPoly);

      // Scan forward while b.minX <= curr.maxX
      for (let j = currIdx + 1; j < n; j += 1) {
        const candidate = sorted[j]!;
        if (candidate.minX > curr.maxX + 1e-3) {
          break;
        }
        if (!visited[j] && bboxesOverlap(curr, candidate)) {
          visited[j] = 1;
          queue.push(j);
        }
      }

      // Scan backward for any earlier piece whose maxX >= curr.minX
      for (let j = currIdx - 1; j >= 0; j -= 1) {
        if (visited[j]) continue;
        const candidate = sorted[j]!;
        if ( bboxesOverlap(curr, candidate)) {
          visited[j] = 1;
          queue.push(j);
        }
      }
    }

    clusters.push(cluster);
  }

  return clusters;
}

function geometryToLocalMultiPolygon(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  origin: SiteModel['origin'],
): {
  multiPoly: polygonClippingNamespace.MultiPolygon;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const rawPolys: GeoJSON.Position[][][] =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;

  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };

  const multiPoly: polygonClippingNamespace.MultiPolygon = [];

  for (const poly of rawPolys) {
    const localPoly: polygonClippingNamespace.Polygon = [];
    for (const ring of poly) {
      const pts: Array<polygonClippingNamespace.Pair> = [];
      for (const coord of ring) {
        const lon = coord[0];
        const lat = coord[1];
        if (typeof lon !== 'number' || typeof lat !== 'number') continue;
        const [lx, ly] = wgs84ToLocalMeters(lon, lat, origin);
        pts.push([lx, ly]);
        updateBboxWithPt(bounds, lx, ly);
      }
      const closed = closeLocalRing(pts);
      if (closed.length >= 4) {
        localPoly.push(closed);
      }
    }
    if (localPoly.length > 0) {
      multiPoly.push(localPoly);
    }
  }

  return { multiPoly, ...bounds };
}

/**
 * Computes the union of all building shadows across the site, clipped to the buffered site boundary.
 * Returns `[]` when `altitude_rad <= 0` or no shadows are cast.
 */
export function computeSiteShadows(
  buildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>>,
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
  origin: SiteModel['origin'],
  contextBuffer_m: number,
  altitude_rad: number,
  bearing_rad: number,
): Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>> {
  if (!Number.isFinite(altitude_rad) || altitude_rad <= 0 || buildings.length === 0) {
    return [];
  }

  const tanAlt = Math.tan(altitude_rad);
  if (tanAlt <= 1e-6) {
    return [];
  }

  const ux = -Math.sin(bearing_rad);
  const uy = -Math.cos(bearing_rad);

  const { bufferedPolygon } = createBufferedBoundary(boundary, contextBuffer_m);
  const clipEnv = geometryToLocalMultiPolygon(bufferedPolygon.geometry, origin);

  const pieces: LocalShadowPiece[] = [];
  for (const building of buildings) {
    const piece = computeBuildingShadowLocal(building, origin, tanAlt, ux, uy);
    if (!piece) continue;
    // Skip shadows completely outside the buffered boundary bbox
    if (
      piece.maxX < clipEnv.minX ||
      piece.minX > clipEnv.maxX ||
      piece.maxY < clipEnv.minY ||
      piece.minY > clipEnv.maxY
    ) {
      continue;
    }
    pieces.push(piece);
  }

  if (pieces.length === 0) {
    return [];
  }

  const clusters = clusterShadowPiecesByBbox(pieces);
  const allUnionedPolygons: polygonClippingNamespace.MultiPolygon = [];

  for (const cluster of clusters) {
    const mergedCluster = unionMultiPolygonsTree(cluster);
    for (const poly of mergedCluster) {
      allUnionedPolygons.push(poly);
    }
  }

  if (allUnionedPolygons.length === 0) {
    return [];
  }

  let clippedMultiPoly: polygonClippingNamespace.MultiPolygon = allUnionedPolygons;
  if (clipEnv.multiPoly.length > 0) {
    try {
      clippedMultiPoly = polygonClipping.intersection(
        allUnionedPolygons,
        clipEnv.multiPoly,
      );
    } catch {
      clippedMultiPoly = allUnionedPolygons;
    }
  }

  if (clippedMultiPoly.length === 0) {
    return [];
  }

  const wgsCoords = localMultiPolygonToWgs84(clippedMultiPoly, origin);

  if (wgsCoords.length === 1 && wgsCoords[0]) {
    return [
      {
        type: 'Feature',
        id: 'site-shadows',
        properties: { layer: 'shadows' },
        geometry: {
          type: 'Polygon',
          coordinates: wgsCoords[0],
        },
      },
    ];
  }

  return [
    {
      type: 'Feature',
      id: 'site-shadows',
      properties: { layer: 'shadows' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: wgsCoords,
      },
    },
  ];
}

interface PreparedBuildingLocal {
  height_m: number;
  min_height_m: number;
  effectiveHeight_m: number;
  rings: Array<Array<[number, number]>>;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function prepareBuildingsLocal(
  buildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>>,
  origin: SiteModel['origin'],
): PreparedBuildingLocal[] {
  const prepared: PreparedBuildingLocal[] = [];

  for (const b of buildings) {
    if (!b || !b.geometry) continue;
    const height_m = Number(b.properties?.height_m ?? 0);
    const min_height_m = Math.max(0, Number(b.properties?.min_height_m ?? 0));
    const effectiveHeight_m = height_m - min_height_m;
    if (!Number.isFinite(effectiveHeight_m) || effectiveHeight_m <= 0) continue;

    const rawPolys: GeoJSON.Position[][][] =
      b.geometry.type === 'Polygon' ? [b.geometry.coordinates] : b.geometry.coordinates;

    const rings: Array<Array<[number, number]>> = [];
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const poly of rawPolys) {
      for (const ring of poly) {
        if (!ring || ring.length < 3) continue;
        const localRing: Array<[number, number]> = [];
        for (const pt of ring) {
          const lon = pt[0];
          const lat = pt[1];
          if (typeof lon !== 'number' || typeof lat !== 'number') continue;
          const [lx, ly] = wgs84ToLocalMeters(lon, lat, origin);
          localRing.push([lx, ly]);
          if (lx < minX) minX = lx;
          if (ly < minY) minY = ly;
          if (lx > maxX) maxX = lx;
          if (ly > maxY) maxY = ly;
        }
        const closed = closeLocalRing(localRing);
        if (closed.length >= 4) {
          rings.push(closed);
        }
      }
    }

    if (rings.length > 0 && Number.isFinite(minX)) {
      prepared.push({
        height_m,
        min_height_m,
        effectiveHeight_m,
        rings,
        minX,
        minY,
        maxX,
        maxY,
      });
    }
  }

  return prepared;
}

/**
 * Rasterizes a convex 4-vertex parallelogram `[p1, p2, q2, q1]` onto `shadowMask` (`1` = shadowed).
 */
function rasterizeConvexQuadToMask(
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  q2x: number,
  q2y: number,
  q1x: number,
  q1y: number,
  minX: number,
  minY: number,
  invStepX: number,
  invStepY: number,
  stepY: number,
  width: number,
  height: number,
  shadowMask: Uint8Array,
): void {
  const quadMinY = Math.min(p1y, p2y, q2y, q1y);
  const quadMaxY = Math.max(p1y, p2y, q2y, q1y);

  const rStart = Math.max(0, Math.floor((quadMinY - minY) * invStepY));
  const rEnd = Math.min(height - 1, Math.floor((quadMaxY - minY) * invStepY));
  if (rStart > rEnd) {
    return;
  }

  const vx = [p1x, p2x, q2x, q1x];
  const vy = [p1y, p2y, q2y, q1y];

  for (let r = rStart; r <= rEnd; r += 1) {
    const y = minY + (r + 0.5) * stepY;
    let xMin = Number.POSITIVE_INFINITY;
    let xMax = Number.NEGATIVE_INFINITY;

    for (let e = 0; e < 4; e += 1) {
      const next = (e + 1) & 3;
      const yA = vy[e]!;
      const yB = vy[next]!;
      const xA = vx[e]!;
      const xB = vx[next]!;

      if ((yA <= y && yB >= y) || (yB <= y && yA >= y)) {
        const dy = yB - yA;
        if (Math.abs(dy) < 1e-9) {
          if (xA < xMin) xMin = xA;
          if (xA > xMax) xMax = xA;
          if (xB < xMin) xMin = xB;
          if (xB > xMax) xMax = xB;
        } else {
          const xHit = xA + ((y - yA) / dy) * (xB - xA);
          if (xHit < xMin) xMin = xHit;
          if (xHit > xMax) xMax = xHit;
        }
      }
    }

    if (xMin <= xMax) {
      const cStart = Math.max(0, Math.floor((xMin - minX) * invStepX - 0.5));
      const cEnd = Math.min(width - 1, Math.floor((xMax - minX) * invStepX - 0.5 + 1e-9));
      const rowOffset = r * width;
      for (let c = cStart; c <= cEnd; c += 1) {
        const cellX = minX + (c + 0.5) / invStepX;
        if (cellX >= xMin - 1e-6 && cellX <= xMax + 1e-6) {
          shadowMask[rowOffset + c] = 1;
        }
      }
    }
  }
}

/**
 * Rasterizes a shifted footprint polygon (outer ring + optional hole rings) onto `shadowMask`
 * using even-odd scanline intersections.
 */
function rasterizeFootprintRingsToMask(
  rings: Array<Array<[number, number]>>,
  baseDx: number,
  baseDy: number,
  ringMinY: number,
  ringMaxY: number,
  minX: number,
  minY: number,
  invStepX: number,
  invStepY: number,
  stepY: number,
  width: number,
  height: number,
  shadowMask: Uint8Array,
): void {
  const rStart = Math.max(0, Math.floor((ringMinY - minY) * invStepY));
  const rEnd = Math.min(height - 1, Math.floor((ringMaxY - minY) * invStepY));
  if (rStart > rEnd) {
    return;
  }

  const xHits: number[] = [];

  for (let r = rStart; r <= rEnd; r += 1) {
    const y = minY + (r + 0.5) * stepY;
    xHits.length = 0;

    for (const ring of rings) {
      for (let i = 0; i < ring.length - 1; i += 1) {
        const p1 = ring[i]!;
        const p2 = ring[i + 1]!;
        const y1 = p1[1] + baseDy;
        const y2 = p2[1] + baseDy;

        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          const x1 = p1[0] + baseDx;
          const x2 = p2[0] + baseDx;
          const xHit = x1 + ((y - y1) / (y2 - y1)) * (x2 - x1);
          xHits.push(xHit);
        }
      }
    }

    if (xHits.length >= 2) {
      xHits.sort((a, b) => a - b);
      const rowOffset = r * width;
      for (let k = 0; k + 1 < xHits.length; k += 2) {
        const xLeft = xHits[k]!;
        const xRight = xHits[k + 1]!;
        const cStart = Math.max(0, Math.ceil((xLeft - minX) * invStepX - 0.5));
        const cEnd = Math.min(width - 1, Math.floor((xRight - minX) * invStepX - 0.5));
        for (let c = cStart; c <= cEnd; c += 1) {
          shadowMask[rowOffset + c] = 1;
        }
      }
    }
  }
}

const SUN_HOURS_BAND_DEFS: ReadonlyArray<{
  threshold: number;
  id: string;
  minHours: number;
  maxHours: number;
  label: string;
}> = [
  { threshold: 0.5, id: 'sunhours:0-2', minHours: 0, maxHours: 2, label: '0–2 h' },
  { threshold: 2, id: 'sunhours:2-4', minHours: 2, maxHours: 4, label: '2–4 h' },
  { threshold: 4, id: 'sunhours:4-6', minHours: 4, maxHours: 6, label: '4–6 h' },
  { threshold: 6, id: 'sunhours:6-8', minHours: 6, maxHours: 8, label: '6–8 h' },
  { threshold: 8, id: 'sunhours:8-10', minHours: 8, maxHours: 10, label: '8–10 h' },
  { threshold: 10, id: 'sunhours:10+', minHours: 10, maxHours: 24, label: '10+ h' },
];

/**
 * Computes a 2 m (default) daily direct sun-hours grid from sunrise to sunset (30-min steps)
 * and extracts WGS84 `d3-contour` vector band polygons.
 */
export function computeSunHoursGrid(
  buildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>>,
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
  origin: SiteModel['origin'],
  contextBuffer_m: number,
  year: number,
  month: number,
  day: number,
  cellSize_m?: number,
): {
  width: number;
  height: number;
  bbox: GeoJSON.BBox;
  cellSize_m: number;
  maxPossibleHours: number;
  values: Float32Array;
  bandPolygons: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>;
} {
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

  for (const [cx, cy] of corners) {
    if (cx < minX) minX = cx;
    if (cy < minY) minY = cy;
    if (cx > maxX) maxX = cx;
    if (cy > maxY) maxY = cy;
  }

  const spanX = Math.max(8, maxX - minX);
  const spanY = Math.max(8, maxY - minY);
  const defaultCellSize = spanX * spanY > 1_500_000 ? 4 : 2;
  const targetCellSize = cellSize_m && cellSize_m > 0 ? cellSize_m : defaultCellSize;

  const width = Math.min(
    MAX_SUN_GRID_DIMENSION,
    Math.max(4, Math.ceil(spanX / targetCellSize)),
  );
  const height = Math.min(
    MAX_SUN_GRID_DIMENSION,
    Math.max(4, Math.ceil(spanY / targetCellSize)),
  );

  const stepX = spanX / width;
  const stepY = spanY / height;
  const invStepX = 1 / stepX;
  const invStepY = 1 / stepY;
  const effectiveCellSize_m = Math.round((stepX + stepY) * 0.5 * 1000) / 1000;

  // Build 30-minute daylight samples between sunrise and sunset
  const { utcDate: approxNoon, ianaTimezone } = localTimeToUtcDate(
    year,
    month,
    day,
    12,
    0,
    origin.lat,
    origin.lon,
  );
  const offsetMinutes = Math.round(
    getTimezoneOffsetMs(approxNoon, ianaTimezone) / 60000,
  );
  const sunTimes = SunCalc.getTimes(approxNoon, origin.lat, origin.lon, 0, offsetMinutes);

  const sampleVectors: Array<{ ux: number; uy: number; invTanAlt: number }> = [];
  const stepMs = 30 * 60 * 1000;

  if (
    sunTimes.sunrise instanceof Date &&
    sunTimes.sunset instanceof Date &&
    !Number.isNaN(sunTimes.sunrise.getTime()) &&
    !Number.isNaN(sunTimes.sunset.getTime()) &&
    sunTimes.sunset.getTime() > sunTimes.sunrise.getTime()
  ) {
    const startMs = sunTimes.sunrise.getTime() + 15 * 60 * 1000;
    const endMs = sunTimes.sunset.getTime();
    for (let tMs = startMs; tMs <= endMs; tMs += stepMs) {
      const pos = computeSolarPosition(new Date(tMs), origin.lat, origin.lon);
      if (pos.altitude_deg > 1) {
        sampleVectors.push({
          ux: -Math.sin(pos.bearing_rad),
          uy: -Math.cos(pos.bearing_rad),
          invTanAlt: 1 / Math.tan(pos.altitude_rad),
        });
      }
    }
  } else {
    // Polar day/night fallback: sample all 48 half-hour slots across the local civil day
    for (let mins = 15; mins < 24 * 60; mins += 30) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      const { utcDate } = localTimeToUtcDate(
        year,
        month,
        day,
        h,
        m,
        origin.lat,
        origin.lon,
      );
      const pos = computeSolarPosition(utcDate, origin.lat, origin.lon);
      if (pos.altitude_deg > 1) {
        sampleVectors.push({
          ux: -Math.sin(pos.bearing_rad),
          uy: -Math.cos(pos.bearing_rad),
          invTanAlt: 1 / Math.tan(pos.altitude_rad),
        });
      }
    }
  }

  const maxPossibleHours = sampleVectors.length * 0.5;
  const totalCells = width * height;
  const values = new Float32Array(totalCells);

  if (sampleVectors.length === 0) {
    return {
      width,
      height,
      bbox,
      cellSize_m: effectiveCellSize_m,
      maxPossibleHours: 0,
      values,
      bandPolygons: [],
    };
  }

  const preparedBuildings = prepareBuildingsLocal(buildings, origin);

  if (preparedBuildings.length === 0) {
    values.fill(maxPossibleHours);
  } else {
    const shadowMask = new Uint8Array(totalCells);

    for (const sample of sampleVectors) {
      shadowMask.fill(0);
      const { ux, uy, invTanAlt } = sample;

      for (const b of preparedBuildings) {
        const shadowLen = Math.min(
          MAX_SHADOW_LENGTH_M,
          b.effectiveHeight_m * invTanAlt,
        );
        if (shadowLen <= 1e-3) continue;

        const baseShift =
          b.min_height_m > 0
            ? Math.min(MAX_SHADOW_LENGTH_M, b.min_height_m * invTanAlt)
            : 0;
        const baseDx = baseShift * ux;
        const baseDy = baseShift * uy;
        const dx = shadowLen * ux;
        const dy = shadowLen * uy;

        const sweptMinX = Math.min(b.minX + baseDx, b.minX + baseDx + dx);
        const sweptMaxX = Math.max(b.maxX + baseDx, b.maxX + baseDx + dx);
        const sweptMinY = Math.min(b.minY + baseDy, b.minY + baseDy + dy);
        const sweptMaxY = Math.max(b.maxY + baseDy, b.maxY + baseDy + dy);

        if (
          sweptMaxX < minX ||
          sweptMinX > maxX ||
          sweptMaxY < minY ||
          sweptMinY > maxY
        ) {
          continue;
        }

        rasterizeFootprintRingsToMask(
          b.rings,
          baseDx,
          baseDy,
          b.minY + baseDy,
          b.maxY + baseDy,
          minX,
          minY,
          invStepX,
          invStepY,
          stepY,
          width,
          height,
          shadowMask,
        );

        for (const ring of b.rings) {
          for (let i = 0; i < ring.length - 1; i += 1) {
            const p1 = ring[i]!;
            const p2 = ring[i + 1]!;
            const p1x = p1[0] + baseDx;
            const p1y = p1[1] + baseDy;
            const p2x = p2[0] + baseDx;
            const p2y = p2[1] + baseDy;

            const cross = (p2x - p1x) * dy - (p2y - p1y) * dx;
            if (Math.abs(cross) < 1e-4) continue;

            rasterizeConvexQuadToMask(
              p1x,
              p1y,
              p2x,
              p2y,
              p2x + dx,
              p2y + dy,
              p1x + dx,
              p1y + dy,
              minX,
              minY,
              invStepX,
              invStepY,
              stepY,
              width,
              height,
              shadowMask,
            );
          }
        }
      }

      for (let idx = 0; idx < totalCells; idx += 1) {
        if (shadowMask[idx] === 0) {
          values[idx] = (values[idx] ?? 0) + 0.5;
        }
      }
    }
  }

  // Generate d3-contour MultiPolygon bands in WGS84
  const thresholds = SUN_HOURS_BAND_DEFS.map((d) => d.threshold);
  const contourGen = contours().size([width, height]).thresholds(thresholds);
  const rawContours = contourGen(Array.from(values));

  const bandPolygons: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>> =
    [];

  for (let i = 0; i < rawContours.length; i += 1) {
    const mp = rawContours[i];
    const def = SUN_HOURS_BAND_DEFS[i];
    if (!mp || !def || mp.coordinates.length === 0) {
      continue;
    }

    const wgsCoordinates = mp.coordinates.map((polygon) =>
      polygon.map((ring) =>
        ring.map((pt) => {
          const gx = pt[0] ?? 0;
          const gy = pt[1] ?? 0;
          const lx = minX + (gx / width) * spanX;
          const ly = minY + (gy / height) * spanY;
          return localMetersToWgs84(lx, ly, origin);
        }),
      ),
    );

    bandPolygons.push({
      type: 'Feature',
      id: def.id,
      properties: {
        layer: 'sunhours',
        id: def.id,
        minHours: def.minHours,
        maxHours: def.maxHours,
        label: def.label,
      },
      geometry: {
        type: 'MultiPolygon',
        coordinates: wgsCoordinates,
      },
    });
  }

  return {
    width,
    height,
    bbox,
    cellSize_m: effectiveCellSize_m,
    maxPossibleHours,
    values,
    bandPolygons,
  };
}
