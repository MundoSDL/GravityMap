// src/three/meshes.ts
import earcut from 'earcut';
import {
  bboxToLocalBounds,
  computeBufferedLocalBounds,
} from '../analysis/terrain';
import { getEffectiveBuildingHeightForSite } from '../geo/jordan';
import { wgs84ToLocalMeters } from '../geo/projection';
import { isUserModelFeature } from '../model/placed-model';
import type { BuildingProps, RoadProps, SiteModel, TerrainGrid } from '../model/types';

export interface BuildingPickRange {
  buildingId: string;
  props: BuildingProps;
  isInsideBoundary: boolean;
  startVertex: number;
  vertexCount: number;
  baseZ_m: number;
  topZ_m: number;
}

export interface ExtractedBuildingMeshData {
  buildingId: string;
  props: BuildingProps;
  isInsideBoundary: boolean;
  baseZ_m: number;
  topZ_m: number;
  /** Flat Float32Array [x0,y0,z0, x1,y1,z1, ...] in local meters (+X East, +Y North, +Z Up) */
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /** Triangle vertex indices (multiple of 3) */
  indices: Uint32Array;
  /** Outer ring in local meters [[x,y], ...] for 3D CAD curve export */
  outerRingLocal: Array<[number, number]>;
}

export interface TerrainMeshData {
  width: number;
  height: number;
  /** Flat Float32Array [x, y, z] in local meters (+X East, +Y North, +Z Up) */
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  minZ_m: number;
  maxZ_m: number;
  localBounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface RoadRibbonMeshData {
  roadId: string;
  props: RoadProps;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

const STORY_HEIGHT_M = 3.2;

/**
 * Signed area of a 2D ring: `> 0` indicates counter-clockwise (CCW), `< 0` indicates clockwise (CW).
 */
function computeSignedRingArea(ring: Array<[number, number]>): number {
  let sum = 0;
  for (let i = 0, n = ring.length; i < n; i += 1) {
    const p1 = ring[i]!;
    const p2 = ring[(i + 1) % n]!;
    sum += p1[0] * p2[1] - p2[0] * p1[1];
  }
  return sum * 0.5;
}

/**
 * Removes duplicate consecutive vertices and trailing closing vertex from a projected 2D ring.
 */
function cleanOpenRing2D(rawRing: Array<[number, number]>): Array<[number, number]> {
  const cleaned: Array<[number, number]> = [];
  for (const pt of rawRing) {
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) {
      cleaned.push(pt);
    }
  }
  if (cleaned.length >= 2) {
    const first = cleaned[0]!;
    const last = cleaned[cleaned.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-4) {
      cleaned.pop();
    }
  }
  return cleaned;
}

/**
 * Standard 2D ray-casting point-in-polygon check in local metric `(x, y)` coordinates.
 */
export function isLocalPointInRing(
  x: number,
  y: number,
  ring: Array<[number, number]>,
): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0];
    const yi = ring[i]![1];
    const xj = ring[j]![0];
    const yj = ring[j]![1];

    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Checks if a `[lon, lat]` coordinate lies inside a GeoJSON `Polygon` (outer ring minus holes).
 */
export function isLonLatInsidePolygon(
  lon: number,
  lat: number,
  polygon: GeoJSON.Polygon,
): boolean {
  const rings = polygon.coordinates;
  if (!rings || rings.length === 0) return false;
  const outer = rings[0] as Array<[number, number]> | undefined;
  if (!outer || outer.length < 3) return false;

  if (!isLocalPointInRing(lon, lat, outer)) {
    return false;
  }

  for (let h = 1; h < rings.length; h += 1) {
    const hole = rings[h] as Array<[number, number]> | undefined;
    if (hole && hole.length >= 3 && isLocalPointInRing(lon, lat, hole)) {
      return false;
    }
  }

  return true;
}

/**
 * Samples the terrain elevation (in raw meters above sea level) at local metric `(x_m, y_m)`
 * using bilinear interpolation across the `TerrainGrid`.
 * Returns `0` when `terrain` is undefined or empty.
 */
export function sampleTerrainElevationAtLocalXY(
  x_m: number,
  y_m: number,
  terrain: TerrainGrid | undefined,
  origin: SiteModel['origin'],
): number {
  if (
    !terrain ||
    terrain.width < 2 ||
    terrain.height < 2 ||
    terrain.values.length < terrain.width * terrain.height
  ) {
    return 0;
  }

  const bbox: [number, number, number, number] = [
    terrain.bbox[0] ?? 0,
    terrain.bbox[1] ?? 0,
    terrain.bbox[2] ?? 0,
    terrain.bbox[3] ?? 0,
  ];
  const { minX, minY, maxX, maxY } = bboxToLocalBounds(bbox, origin);
  const spanX = Math.max(1e-6, maxX - minX);
  const spanY = Math.max(1e-6, maxY - minY);

  const u = Math.max(0, Math.min(1, (x_m - minX) / spanX));
  const v = Math.max(0, Math.min(1, (y_m - minY) / spanY));

  const gx = u * (terrain.width - 1);
  const gy = v * (terrain.height - 1);

  const c0 = Math.floor(gx);
  const r0 = Math.floor(gy);
  const c1 = Math.min(terrain.width - 1, c0 + 1);
  const r1 = Math.min(terrain.height - 1, r0 + 1);

  const tx = gx - c0;
  const ty = gy - r0;

  const z00 = terrain.values[r0 * terrain.width + c0] ?? terrain.minElevation_m;
  const z10 = terrain.values[r0 * terrain.width + c1] ?? terrain.minElevation_m;
  const z01 = terrain.values[r1 * terrain.width + c0] ?? terrain.minElevation_m;
  const z11 = terrain.values[r1 * terrain.width + c1] ?? terrain.minElevation_m;

  const bottom = z00 * (1 - tx) + z10 * tx;
  const top = z01 * (1 - tx) + z11 * tx;
  return bottom * (1 - ty) + top * ty;
}

/**
 * Builds a 3D triangulated terrain mesh in local metric CAD coordinates (`+X` East, `+Y` North, `+Z` Up),
 * with elevations shifted relative to `terrain.minElevation_m` so the lowest point on the site sits at `Z = 0 m`,
 * plus a solid `-2.5 m` architectural perimeter skirt per `OPENSITE_BUILD_PLAN.md` §6.6 step 6.
 */
export function buildTerrainMeshData(
  terrain: TerrainGrid | undefined,
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
  origin: SiteModel['origin'],
  contextBuffer_m: number,
  flattenZ = false,
): TerrainMeshData {
  let localBounds: { minX: number; minY: number; maxX: number; maxY: number };
  let gridWidth: number;
  let gridHeight: number;

  if (
    terrain &&
    terrain.width >= 2 &&
    terrain.height >= 2 &&
    terrain.values.length >= terrain.width * terrain.height
  ) {
    const bbox: [number, number, number, number] = [
      terrain.bbox[0] ?? 0,
      terrain.bbox[1] ?? 0,
      terrain.bbox[2] ?? 0,
      terrain.bbox[3] ?? 0,
    ];
    localBounds = bboxToLocalBounds(bbox, origin);
    gridWidth = terrain.width;
    gridHeight = terrain.height;
  } else {
    localBounds = computeBufferedLocalBounds(boundary, origin, contextBuffer_m).localBounds;
    gridWidth = 16;
    gridHeight = 16;
  }

  const { minX, minY, maxX, maxY } = localBounds;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);

  const baseReferenceZ =
    !flattenZ && terrain && Number.isFinite(terrain.minElevation_m)
      ? terrain.minElevation_m
      : 0;

  const topVertexCount = gridWidth * gridHeight;
  const positionsList: number[] = [];
  const normalsList: number[] = [];
  const uvsList: number[] = [];
  const indicesList: number[] = [];

  let minZ_m = Number.POSITIVE_INFINITY;
  let maxZ_m = Number.NEGATIVE_INFINITY;

  // 1. Top surface grid vertices
  const zGrid = new Float32Array(topVertexCount);
  for (let r = 0; r < gridHeight; r += 1) {
    const v = gridHeight > 1 ? r / (gridHeight - 1) : 0;
    const y = minY + v * spanY;
    for (let c = 0; c < gridWidth; c += 1) {
      const u = gridWidth > 1 ? c / (gridWidth - 1) : 0;
      const x = minX + u * spanX;

      let z = 0;
      if (!flattenZ && terrain && terrain.values.length >= topVertexCount) {
        const rawElev = terrain.values[r * gridWidth + c] ?? baseReferenceZ;
        z = rawElev - baseReferenceZ;
      }

      zGrid[r * gridWidth + c] = z;
      if (z < minZ_m) minZ_m = z;
      if (z > maxZ_m) maxZ_m = z;

      positionsList.push(x, y, z);
      normalsList.push(0, 0, 1); // refined below via central differences
      uvsList.push(u, v);
    }
  }

  if (!Number.isFinite(minZ_m)) minZ_m = 0;
  if (!Number.isFinite(maxZ_m)) maxZ_m = 0;

  // Compute smooth unit-length surface normals on top grid
  const dxStep = gridWidth > 1 ? spanX / (gridWidth - 1) : 1;
  const dyStep = gridHeight > 1 ? spanY / (gridHeight - 1) : 1;

  for (let r = 0; r < gridHeight; r += 1) {
    const rPrev = Math.max(0, r - 1);
    const rNext = Math.min(gridHeight - 1, r + 1);
    const dy = Math.max(1e-6, (rNext - rPrev) * dyStep);

    for (let c = 0; c < gridWidth; c += 1) {
      const cPrev = Math.max(0, c - 1);
      const cNext = Math.min(gridWidth - 1, c + 1);
      const dx = Math.max(1e-6, (cNext - cPrev) * dxStep);

      const zL = zGrid[r * gridWidth + cPrev] ?? 0;
      const zR = zGrid[r * gridWidth + cNext] ?? 0;
      const zB = zGrid[rPrev * gridWidth + c] ?? 0;
      const zT = zGrid[rNext * gridWidth + c] ?? 0;

      const dzdx = (zR - zL) / dx;
      const dzdy = (zT - zB) / dy;

      let nx = -dzdx;
      let ny = -dzdy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx3 = (r * gridWidth + c) * 3;
      normalsList[idx3] = nx;
      normalsList[idx3 + 1] = ny;
      normalsList[idx3 + 2] = nz;
    }
  }

  // 2. Top surface triangles (2 CCW triangles per grid cell)
  for (let r = 0; r < gridHeight - 1; r += 1) {
    for (let c = 0; c < gridWidth - 1; c += 1) {
      const i00 = r * gridWidth + c;
      const i10 = r * gridWidth + (c + 1);
      const i01 = (r + 1) * gridWidth + c;
      const i11 = (r + 1) * gridWidth + (c + 1);

      indicesList.push(i00, i10, i11);
      indicesList.push(i00, i11, i01);
    }
  }

  // 3. Perimeter skirt (-2.5 m below minZ_m) so the terrain slab reads as a solid architectural model base
  const skirtBottomZ = minZ_m - 2.5;
  const addSkirtQuad = (
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    nx: number,
    ny: number,
  ) => {
    const baseVertex = positionsList.length / 3;
    positionsList.push(
      x0,
      y0,
      skirtBottomZ,
      x1,
      y1,
      skirtBottomZ,
      x1,
      y1,
      z1,
      x0,
      y0,
      z0,
    );
    for (let k = 0; k < 4; k += 1) {
      normalsList.push(nx, ny, 0);
    }
    uvsList.push(0, 0, 1, 0, 1, 1, 0, 1);
    indicesList.push(
      baseVertex,
      baseVertex + 1,
      baseVertex + 2,
      baseVertex,
      baseVertex + 2,
      baseVertex + 3,
    );
  };

  // South edge (r = 0, c: 0 -> gridWidth - 1), normal (0, -1, 0)
  for (let c = 0; c < gridWidth - 1; c += 1) {
    const i0 = c * 3;
    const i1 = (c + 1) * 3;
    addSkirtQuad(
      positionsList[i0]!,
      positionsList[i0 + 1]!,
      positionsList[i0 + 2]!,
      positionsList[i1]!,
      positionsList[i1 + 1]!,
      positionsList[i1 + 2]!,
      0,
      -1,
    );
  }

  // East edge (c = gridWidth - 1, r: 0 -> gridHeight - 1), normal (1, 0, 0)
  for (let r = 0; r < gridHeight - 1; r += 1) {
    const i0 = (r * gridWidth + (gridWidth - 1)) * 3;
    const i1 = ((r + 1) * gridWidth + (gridWidth - 1)) * 3;
    addSkirtQuad(
      positionsList[i0]!,
      positionsList[i0 + 1]!,
      positionsList[i0 + 2]!,
      positionsList[i1]!,
      positionsList[i1 + 1]!,
      positionsList[i1 + 2]!,
      1,
      0,
    );
  }

  // North edge (r = gridHeight - 1, c: gridWidth - 1 -> 0), normal (0, 1, 0)
  for (let c = gridWidth - 1; c > 0; c -= 1) {
    const i0 = ((gridHeight - 1) * gridWidth + c) * 3;
    const i1 = ((gridHeight - 1) * gridWidth + (c - 1)) * 3;
    addSkirtQuad(
      positionsList[i0]!,
      positionsList[i0 + 1]!,
      positionsList[i0 + 2]!,
      positionsList[i1]!,
      positionsList[i1 + 1]!,
      positionsList[i1 + 2]!,
      0,
      1,
    );
  }

  // West edge (c = 0, r: gridHeight - 1 -> 0), normal (-1, 0, 0)
  for (let r = gridHeight - 1; r > 0; r -= 1) {
    const i0 = r * gridWidth * 3;
    const i1 = (r - 1) * gridWidth * 3;
    addSkirtQuad(
      positionsList[i0]!,
      positionsList[i0 + 1]!,
      positionsList[i0 + 2]!,
      positionsList[i1]!,
      positionsList[i1 + 1]!,
      positionsList[i1 + 2]!,
      -1,
      0,
    );
  }

  return {
    width: gridWidth,
    height: gridHeight,
    positions: new Float32Array(positionsList),
    normals: new Float32Array(normalsList),
    uvs: new Float32Array(uvsList),
    indices: new Uint32Array(indicesList),
    minZ_m,
    maxZ_m,
    localBounds,
  };
}

/**
 * Extrudes a single GeoJSON `Polygon` or `MultiPolygon` building feature into a closed,
 * watertight 3D mesh (walls + roof cap + floor cap) in local metric CAD coordinates
 * (`+X` East, `+Y` North, `+Z` Up).
 *
 * Key architectural rules (`OPENSITE_BUILD_PLAN.md` §6.6 step 7 & §6.10):
 * - Samples terrain elevation at every footprint vertex and uses the **minimum** vertex terrain
 *   elevation (`minVertexTerrainZ - baseReferenceZ + min_height_m`) so buildings sit solidly on
 *   sloped hills (like Trier Petrisberg or Amman's Jabal Amman) without floating corners.
 * - Triangulates concave footprints and courtyard holes via `earcut`.
 * - Maps wall UV coordinates at `1.0 unit = 3.2 m` (`1 floor`), enabling realistic procedural
 *   facade window rows and Jordanian limestone courses.
 */
export function buildExtrudedBuildingMeshData(
  feature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>,
  origin: SiteModel['origin'],
  terrain: TerrainGrid | undefined,
  siteBoundaryPolygon: GeoJSON.Polygon,
  options?: { flattenZ?: boolean; zeroBaseToMinTerrain?: boolean },
): ExtractedBuildingMeshData | null {
  if (!feature || !feature.geometry || !feature.properties) {
    return null;
  }

  const flattenZ = options?.flattenZ ?? false;
  const zeroBaseToMinTerrain = options?.zeroBaseToMinTerrain ?? true;

  const rawPolygons: GeoJSON.Position[][][] =
    feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates]
      : feature.geometry.type === 'MultiPolygon'
        ? feature.geometry.coordinates
        : [];

  if (rawPolygons.length === 0) {
    return null;
  }

  const baseReferenceZ =
    !flattenZ &&
    zeroBaseToMinTerrain &&
    terrain &&
    Number.isFinite(terrain.minElevation_m)
      ? terrain.minElevation_m
      : 0;

  // Project all polygon rings to local meters and collect all outer vertices to find min terrain elevation
  interface ProjectedPolygon {
    outer: Array<[number, number]>;
    holes: Array<Array<[number, number]>>;
  }

  const projectedPolygons: ProjectedPolygon[] = [];
  let minVertexTerrainZ = Number.POSITIVE_INFINITY;
  let sumLon = 0;
  let sumLat = 0;
  let lonLatCount = 0;

  for (const polyCoords of rawPolygons) {
    const rawOuter = polyCoords[0];
    if (!rawOuter || rawOuter.length < 4) continue;

    const localOuterRaw: Array<[number, number]> = [];
    for (const pt of rawOuter) {
      const lon = pt[0] ?? 0;
      const lat = pt[1] ?? 0;
      sumLon += lon;
      sumLat += lat;
      lonLatCount += 1;
      localOuterRaw.push(wgs84ToLocalMeters(lon, lat, origin));
    }

    let cleanedOuter = cleanOpenRing2D(localOuterRaw);
    if (cleanedOuter.length < 3) continue;

    // Enforce CCW winding on outer ring so outward wall normal is (+dy, -dx)
    if (computeSignedRingArea(cleanedOuter) < 0) {
      cleanedOuter = [...cleanedOuter].reverse();
    }

    for (const [x, y] of cleanedOuter) {
      if (!flattenZ && terrain) {
        const elev = sampleTerrainElevationAtLocalXY(x, y, terrain, origin);
        if (elev < minVertexTerrainZ) {
          minVertexTerrainZ = elev;
        }
      }
    }

    const cleanedHoles: Array<Array<[number, number]>> = [];
    for (let h = 1; h < polyCoords.length; h += 1) {
      const rawHole = polyCoords[h];
      if (!rawHole || rawHole.length < 4) continue;
      const localHoleRaw = rawHole.map((pt) =>
        wgs84ToLocalMeters(pt[0] ?? 0, pt[1] ?? 0, origin),
      );
      let cleanedHole = cleanOpenRing2D(localHoleRaw);
      if (cleanedHole.length < 3) continue;

      // Enforce CW winding on hole ring so wall normal points into the courtyard
      if (computeSignedRingArea(cleanedHole) > 0) {
        cleanedHole = [...cleanedHole].reverse();
      }
      cleanedHoles.push(cleanedHole);
    }

    projectedPolygons.push({
      outer: cleanedOuter,
      holes: cleanedHoles,
    });
  }

  if (projectedPolygons.length === 0) {
    return null;
  }

  if (!Number.isFinite(minVertexTerrainZ)) {
    minVertexTerrainZ = baseReferenceZ;
  }

  const props = feature.properties;
  const effectiveHeightM = getEffectiveBuildingHeightForSite(
    props,
    origin.lat,
    origin.lon,
  );
  const minHeightM =
    typeof props.min_height_m === 'number' && Number.isFinite(props.min_height_m)
      ? Math.max(0, props.min_height_m)
      : 0;

  const terrainOffsetZ = flattenZ ? 0 : minVertexTerrainZ - baseReferenceZ;
  const baseZ_m = terrainOffsetZ + minHeightM;
  const extrusionHeight = Math.max(1, effectiveHeightM - minHeightM);
  const topZ_m = baseZ_m + extrusionHeight;

  const centroidLon = lonLatCount > 0 ? sumLon / lonLatCount : origin.lon;
  const centroidLat = lonLatCount > 0 ? sumLat / lonLatCount : origin.lat;
  const isInsideBoundary = isLonLatInsidePolygon(
    centroidLon,
    centroidLat,
    siteBoundaryPolygon,
  );

  const positionsList: number[] = [];
  const normalsList: number[] = [];
  const uvsList: number[] = [];
  const indicesList: number[] = [];

  const vTop = extrusionHeight / STORY_HEIGHT_M;

  const emitWallRing = (ring: Array<[number, number]>) => {
    let cumulativeDist = 0;
    const n = ring.length;
    for (let i = 0; i < n; i += 1) {
      const p0 = ring[i]!;
      const p1 = ring[(i + 1) % n]!;
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const segLen = Math.hypot(dx, dy);
      if (segLen < 1e-5) continue;

      // Outward normal for CCW outer ring (and inward courtyard normal for CW hole ring)
      const nx = dy / segLen;
      const ny = -dx / segLen;

      const u0 = cumulativeDist / STORY_HEIGHT_M;
      const u1 = (cumulativeDist + segLen) / STORY_HEIGHT_M;
      cumulativeDist += segLen;

      const baseVertex = positionsList.length / 3;
      positionsList.push(
        p0[0],
        p0[1],
        baseZ_m,
        p1[0],
        p1[1],
        baseZ_m,
        p1[0],
        p1[1],
        topZ_m,
        p0[0],
        p0[1],
        topZ_m,
      );

      for (let k = 0; k < 4; k += 1) {
        normalsList.push(nx, ny, 0);
      }

      uvsList.push(u0, 0, u1, 0, u1, vTop, u0, vTop);

      indicesList.push(
        baseVertex,
        baseVertex + 1,
        baseVertex + 2,
        baseVertex,
        baseVertex + 2,
        baseVertex + 3,
      );
    }
  };

  for (const poly of projectedPolygons) {
    // 1. Vertical walls for outer ring + courtyard holes
    emitWallRing(poly.outer);
    for (const hole of poly.holes) {
      emitWallRing(hole);
    }

    // 2. Flatten coordinates for earcut triangulation of roof & floor caps
    const flatCoords: number[] = [];
    const holeIndices: number[] = [];
    const ringPoints2D: Array<[number, number]> = [];

    for (const pt of poly.outer) {
      flatCoords.push(pt[0], pt[1]);
      ringPoints2D.push(pt);
    }

    for (const hole of poly.holes) {
      holeIndices.push(flatCoords.length / 2);
      for (const pt of hole) {
        flatCoords.push(pt[0], pt[1]);
        ringPoints2D.push(pt);
      }
    }

    const triIndices = earcut(
      flatCoords,
      holeIndices.length > 0 ? holeIndices : undefined,
      2,
    );

    if (triIndices.length >= 3) {
      // 2a. Roof Cap (+Z normal)
      const roofBaseVertex = positionsList.length / 3;
      for (const [x, y] of ringPoints2D) {
        positionsList.push(x, y, topZ_m);
        normalsList.push(0, 0, 1);
        uvsList.push(x / 6.0, y / 6.0);
      }

      for (let t = 0; t < triIndices.length; t += 3) {
        const ia = triIndices[t]!;
        const ib = triIndices[t + 1]!;
        const ic = triIndices[t + 2]!;
        const pa = ringPoints2D[ia]!;
        const pb = ringPoints2D[ib]!;
        const pc = ringPoints2D[ic]!;

        // Ensure CCW triangle winding when viewed from +Z
        const crossZ =
          (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
        if (crossZ >= 0) {
          indicesList.push(
            roofBaseVertex + ia,
            roofBaseVertex + ib,
            roofBaseVertex + ic,
          );
        } else {
          indicesList.push(
            roofBaseVertex + ia,
            roofBaseVertex + ic,
            roofBaseVertex + ib,
          );
        }
      }

      // 2b. Bottom Cap (-Z normal for watertight STL/CAD solids)
      const floorBaseVertex = positionsList.length / 3;
      for (const [x, y] of ringPoints2D) {
        positionsList.push(x, y, baseZ_m);
        normalsList.push(0, 0, -1);
        uvsList.push(x / 6.0, y / 6.0);
      }

      for (let t = 0; t < triIndices.length; t += 3) {
        const ia = triIndices[t]!;
        const ib = triIndices[t + 1]!;
        const ic = triIndices[t + 2]!;
        const pa = ringPoints2D[ia]!;
        const pb = ringPoints2D[ib]!;
        const pc = ringPoints2D[ic]!;

        // Ensure CW triangle winding when viewed from +Z (which is CCW from -Z)
        const crossZ =
          (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
        if (crossZ >= 0) {
          indicesList.push(
            floorBaseVertex + ia,
            floorBaseVertex + ic,
            floorBaseVertex + ib,
          );
        } else {
          indicesList.push(
            floorBaseVertex + ia,
            floorBaseVertex + ib,
            floorBaseVertex + ic,
          );
        }
      }
    }
  }

  if (positionsList.length === 0 || indicesList.length === 0) {
    return null;
  }

  const primaryOuter = projectedPolygons[0]!.outer;
  const closedOuterRingLocal: Array<[number, number]> = [
    ...primaryOuter,
    primaryOuter[0]!,
  ];

  const effectiveProps: BuildingProps =
    effectiveHeightM !== props.height_m
      ? { ...props, height_m: effectiveHeightM }
      : props;

  return {
    buildingId: props.id,
    props: effectiveProps,
    isInsideBoundary,
    baseZ_m,
    topZ_m,
    positions: new Float32Array(positionsList),
    normals: new Float32Array(normalsList),
    uvs: new Float32Array(uvsList),
    indices: new Uint32Array(indicesList),
    outerRingLocal: closedOuterRingLocal,
  };
}

/**
 * Extrudes all `building` and `building_part` features in a `SiteModel` into 3D mesh data.
 */
export function buildAllSiteBuildingMeshes(
  model: SiteModel,
  options?: { flattenZ?: boolean; clipToSiteBoundary?: boolean; skipUserModels?: boolean },
): ExtractedBuildingMeshData[] {
  const buildingFeatures = (model.layers.building ?? []) as Array<
    GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
  >;
  const partFeatures = (model.layers.building_part ?? []) as Array<
    GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
  >;

  // The 3D view draws a placed model from its real mesh (`skipUserModels`); anything else that
  // extrudes the site, such as the exploded plates, uses its stepped footprints like any building.
  const allFeatures = [...buildingFeatures, ...partFeatures].filter(
    (f) => !(options?.skipUserModels && isUserModelFeature(f)),
  );
  const meshes: ExtractedBuildingMeshData[] = [];

  for (const feat of allFeatures) {
    const mesh = buildExtrudedBuildingMeshData(
      feat,
      model.origin,
      model.terrain,
      model.boundary.geometry,
      { flattenZ: options?.flattenZ ?? false, zeroBaseToMinTerrain: true },
    );
    if (!mesh) continue;
    if (options?.clipToSiteBoundary && !mesh.isInsideBoundary) {
      continue;
    }
    meshes.push(mesh);
  }

  return meshes;
}

/**
 * Builds draped 3D road ribbon meshes slightly above the terrain surface (`+0.18 m`)
 * so streets and boulevards are clearly legible in the 3D viewport and 3D exports.
 */
export function buildDrapedRoadRibbonMeshes(
  model: SiteModel,
  options?: { flattenZ?: boolean },
): RoadRibbonMeshData[] {
  const flattenZ = options?.flattenZ ?? false;
  const baseReferenceZ =
    !flattenZ && model.terrain && Number.isFinite(model.terrain.minElevation_m)
      ? model.terrain.minElevation_m
      : 0;

  const roadFeatures = (model.layers.road ?? []) as Array<
    GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProps>
  >;

  const ribbons: RoadRibbonMeshData[] = [];

  for (const feat of roadFeatures) {
    if (!feat.geometry || !feat.properties) continue;
    const lines: GeoJSON.Position[][] =
      feat.geometry.type === 'LineString'
        ? [feat.geometry.coordinates]
        : feat.geometry.type === 'MultiLineString'
          ? feat.geometry.coordinates
          : [];

    const halfWidth = Math.max(1.2, Math.min(12, (feat.properties.width_m || 6) * 0.5));
    const positionsList: number[] = [];
    const normalsList: number[] = [];
    const uvsList: number[] = [];
    const indicesList: number[] = [];

    for (const line of lines) {
      if (line.length < 2) continue;
      const ptsLocal = line.map((pt) =>
        wgs84ToLocalMeters(pt[0] ?? 0, pt[1] ?? 0, model.origin),
      );

      let dist = 0;
      for (let i = 0; i < ptsLocal.length - 1; i += 1) {
        const p0 = ptsLocal[i]!;
        const p1 = ptsLocal[i + 1]!;
        const dx = p1[0] - p0[0];
        const dy = p1[1] - p0[1];
        const segLen = Math.hypot(dx, dy);
        if (segLen < 0.25) continue;

        const nx = -dy / segLen;
        const ny = dx / segLen;

        const z0 = flattenZ
          ? 0.15
          : sampleTerrainElevationAtLocalXY(
              p0[0],
              p0[1],
              model.terrain,
              model.origin,
            ) -
            baseReferenceZ +
            0.18;
        const z1 = flattenZ
          ? 0.15
          : sampleTerrainElevationAtLocalXY(
              p1[0],
              p1[1],
              model.terrain,
              model.origin,
            ) -
            baseReferenceZ +
            0.18;

        const baseVertex = positionsList.length / 3;
        positionsList.push(
          p0[0] + nx * halfWidth,
          p0[1] + ny * halfWidth,
          z0,
          p0[0] - nx * halfWidth,
          p0[1] - ny * halfWidth,
          z0,
          p1[0] - nx * halfWidth,
          p1[1] - ny * halfWidth,
          z1,
          p1[0] + nx * halfWidth,
          p1[1] + ny * halfWidth,
          z1,
        );

        for (let k = 0; k < 4; k += 1) {
          normalsList.push(0, 0, 1);
        }

        const v0 = dist / 10;
        const v1 = (dist + segLen) / 10;
        dist += segLen;
        uvsList.push(0, v0, 1, v0, 1, v1, 0, v1);

        indicesList.push(
          baseVertex,
          baseVertex + 1,
          baseVertex + 2,
          baseVertex,
          baseVertex + 2,
          baseVertex + 3,
        );
      }
    }

    if (positionsList.length > 0 && indicesList.length > 0) {
      ribbons.push({
        roadId: feat.properties.id,
        props: feat.properties,
        positions: new Float32Array(positionsList),
        normals: new Float32Array(normalsList),
        uvs: new Float32Array(uvsList),
        indices: new Uint32Array(indicesList),
      });
    }
  }

  return ribbons;
}
