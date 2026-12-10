// src/export/export-3d-types.ts
import earcut from 'earcut';
import { bboxToLocalBounds, computeBufferedLocalBounds } from '../analysis/terrain';
import { wgs84ToLocalMeters, type UtmOrigin } from '../geo/projection';
import { featureIntersectsSite } from '../geo/site-buffer';
import { isUserModelFeature, userModelIdOf } from '../model/placed-model';
import type {
  BuildingProps,
  RoadProps,
  SiteModel,
  TerrainGrid,
  UserModelMesh,
} from '../model/types';
import { getCombinedAttribution } from './types';

export { getCombinedAttribution };

export type ExportFormat3D = 'obj' | 'stl' | 'glb' | '3dm' | 'skp';
export type ModelPrintScale3D = 1 | 200 | 500 | 1000 | 2000;

/** How the ground is shaped in 3D exports (v0.16.0). */
export type TerrainMode3D = 'smooth' | 'stepped' | 'flat';
export const TERRAIN_STEP_OPTIONS_M: readonly number[] = [0.5, 1, 2, 5];
export const DEFAULT_TERRAIN_STEP_M = 1;

export interface Export3DOptions {
  format: ExportFormat3D;
  clipMode: 'boundary' | 'buffer';
  /** Kept for older callers: true is the same as `terrainMode: 'flat'`. */
  flattenTerrain: boolean;
  /** Smooth ground, terraces of `terrainStep_m` (like a cardboard site model), or flat. */
  terrainMode?: TerrainMode3D;
  /** Height of one terrace when `terrainMode` is 'stepped', in metres. */
  terrainStep_m?: number;
  includeTerrain: boolean;
  includeBuildings: boolean;
  includeRoadsAndContours: boolean;
  /** For STL 3D printing: adds a closed manifold base plinth under the site */
  watertightBasePlate: boolean;
  /** Base plate thickness in model meters (default 4 m) */
  basePlateThickness_m: number;
  /** Scale for STL 3D printing: 1 = 1:1 meters, 500 = 1:500 in mm, 1000 = 1:1000 in mm */
  stlScaleRatio: ModelPrintScale3D;
  projectTitle?: string;
}

export const DEFAULT_EXPORT_3D_OPTIONS: Export3DOptions = {
  format: '3dm',
  clipMode: 'buffer',
  flattenTerrain: false,
  includeTerrain: true,
  includeBuildings: true,
  includeRoadsAndContours: true,
  watertightBasePlate: true,
  basePlateThickness_m: 4,
  stlScaleRatio: 1,
};

export function resolveExport3DOptions(
  options?: Partial<Export3DOptions>,
): Export3DOptions {
  const merged = { ...DEFAULT_EXPORT_3D_OPTIONS, ...options };
  const mode: TerrainMode3D =
    merged.terrainMode === 'stepped' || merged.terrainMode === 'flat' || merged.terrainMode === 'smooth'
      ? merged.terrainMode
      : merged.flattenTerrain
        ? 'flat'
        : 'smooth';
  const step = Number(merged.terrainStep_m);
  return {
    ...merged,
    terrainMode: mode,
    terrainStep_m: Number.isFinite(step) && step > 0 ? step : DEFAULT_TERRAIN_STEP_M,
    flattenTerrain: mode === 'flat',
  };
}

/** How heights are read off the ground: `true` = flat, `{ step_m }` = terraced, `false` = smooth. */
export type TerrainShape = boolean | { step_m: number };

export function terrainShapeOf(options: Export3DOptions): TerrainShape {
  if (options.terrainMode === 'flat' || options.flattenTerrain) return true;
  if (options.terrainMode === 'stepped') return { step_m: options.terrainStep_m ?? DEFAULT_TERRAIN_STEP_M };
  return false;
}

/** Snaps a height above the lowest point to its terrace. */
export function stepHeight(z: number, step_m: number): number {
  if (!(step_m > 0) || !Number.isFinite(z)) return z;
  return Math.round(Math.round(z / step_m) * step_m * 1000) / 1000;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Triangle3D {
  v0: Vec3;
  v1: Vec3;
  v2: Vec3;
  normal: Vec3;
}

export interface ExtrudedBuildingMesh {
  id: string;
  layer: 'building' | 'building_part';
  isInSite: boolean;
  baseZ: number;
  topZ: number;
  outerRing2D: Array<[number, number]>;
  holes2D: Array<Array<[number, number]>>;
  vertices: Vec3[];
  /** Flat array of 0-based triangle vertex indices (length = 3 * numTriangles) */
  indices: number[];
  triangles: Triangle3D[];
  /** True for a model the user placed: its triangles are the shape; `outerRing2D` is only its outline. */
  freeform?: boolean;
}

export interface TerrainMeshData {
  cols: number;
  rows: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  baseElevation_m: number;
  /** Top surface vertices (length = cols * rows, row-major r * cols + c) */
  topVertices: Vec3[];
  /** Full mesh vertices (includes bottom plinth if watertightBasePlate is enabled) */
  vertices: Vec3[];
  /** Flat triangle indices into `vertices` */
  indices: number[];
  triangles: Triangle3D[];
  /** True when the ground is terraced: `topVertices` is then only the smooth grid, use `triangles`. */
  stepped?: boolean;
}

export interface Polyline3D {
  id: string;
  layer: 'road' | 'rail' | 'contour' | 'site_boundary';
  points: Vec3[];
  closed: boolean;
  width_m?: number;
  elevation_m?: number;
}

export interface FlatSurfaceMesh {
  id: string;
  layer: 'road' | 'water' | 'green';
  vertices: Vec3[];
  indices: number[];
  triangles: Triangle3D[];
}

export interface ExtractedSite3DGeometry {
  buildings: ExtrudedBuildingMesh[];
  terrain: TerrainMeshData | null;
  roadPolylines: Polyline3D[];
  contourPolylines: Polyline3D[];
  boundaryPolyline: Polyline3D | null;
  roadRibbons: FlatSurfaceMesh[];
  waterMeshes: FlatSurfaceMesh[];
  greenMeshes: FlatSurfaceMesh[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  baseElevation_m: number;
}

/**
 * Computes unit normal vector for triangle `(v0, v1, v2)`.
 * Returns `[0, 0, 1]` fallback if triangle is degenerate.
 */
export function computeTriangleUnitNormal(v0: Vec3, v1: Vec3, v2: Vec3): Vec3 {
  const ux = v1.x - v0.x;
  const uy = v1.y - v0.y;
  const uz = v1.z - v0.z;
  const vx = v2.x - v0.x;
  const vy = v2.y - v0.y;
  const vz = v2.z - v0.z;

  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;

  const len = Math.hypot(nx, ny, nz);
  if (len <= 1e-12 || !Number.isFinite(len)) {
    return { x: 0, y: 0, z: 1 };
  }
  return { x: nx / len, y: ny / len, z: nz / len };
}

/**
 * Computes signed 2D area of a planar ring (positive = CCW, negative = CW).
 */
export function computeSignedRingArea2D(ring: ReadonlyArray<[number, number]>): number {
  if (ring.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const p1 = ring[i]!;
    const p2 = ring[(i + 1) % ring.length]!;
    sum += p1[0] * p2[1] - p2[0] * p1[1];
  }
  return sum * 0.5;
}

/**
 * Cleans a projected 2D ring: strips closing duplicate vertex, removes consecutive
 * near-duplicate vertices, removes strictly collinear middle vertices, and enforces
 * the target winding (`ccw = true` for outer ring, `ccw = false` for holes).
 */
export function cleanRing2D(
  rawRing: ReadonlyArray<[number, number]>,
  wantCcw: boolean,
): Array<[number, number]> {
  if (rawRing.length < 3) return [];

  // Quantize to 0.1 mm to prevent floating-point jitter across shared vertices
  const quantize = (v: number): number => Math.round(v * 10000) / 10000;

  const pts: Array<[number, number]> = [];
  for (const pt of rawRing) {
    const x = quantize(pt[0]);
    const y = quantize(pt[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (pts.length > 0) {
      const prev = pts[pts.length - 1]!;
      if (Math.hypot(x - prev[0], y - prev[1]) < 1e-3) {
        continue;
      }
    }
    pts.push([x, y]);
  }

  // Strip closing vertex if equal to first
  while (pts.length > 1) {
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-3) {
      pts.pop();
    } else {
      break;
    }
  }

  if (pts.length < 3) return [];

  // Remove collinear or spike vertices iteratively
  let changed = true;
  let cleaned = pts;
  while (changed && cleaned.length >= 3) {
    changed = false;
    const next: Array<[number, number]> = [];
    const n = cleaned.length;
    for (let i = 0; i < n; i += 1) {
      const prev = cleaned[(i - 1 + n) % n]!;
      const curr = cleaned[i]!;
      const succ = cleaned[(i + 1) % n]!;
      const ux = curr[0] - prev[0];
      const uy = curr[1] - prev[1];
      const vx = succ[0] - curr[0];
      const vy = succ[1] - curr[1];
      const lenU = Math.hypot(ux, uy);
      const lenV = Math.hypot(vx, vy);
      if (lenU < 1e-3 || lenV < 1e-3) {
        changed = true;
        continue;
      }
      const cross = Math.abs(ux * vy - uy * vx) / (lenU * lenV);
      if (cross < 1e-4) {
        changed = true;
        continue;
      }
      next.push(curr);
    }
    cleaned = next;
  }

  if (cleaned.length < 3) return [];

  // Deduplicate any repeated vertex in the ring (pinch points) to guarantee a simple cycle
  const seenKeys = new Set<string>();
  const simpleRing: Array<[number, number]> = [];
  for (const pt of cleaned) {
    const key = `${pt[0].toFixed(4)},${pt[1].toFixed(4)}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      simpleRing.push(pt);
    }
  }

  if (simpleRing.length < 3) return [];

  const area = computeSignedRingArea2D(simpleRing);
  if (Math.abs(area) < 1e-3) return [];

  const isCcw = area > 0;
  if (isCcw !== wantCcw) {
    simpleRing.reverse();
  }
  return simpleRing;
}

/**
 * Samples relative terrain elevation (in meters above `terrain.minElevation_m`) at local `(x_m, y_m)`.
 * Returns `0` when the shape is flat (`true`) or when `terrain` is absent; snaps to terraces
 * when the shape is `{ step_m }`.
 */
export function sampleRelativeTerrainElevation(
  x_m: number,
  y_m: number,
  terrain: TerrainGrid | undefined,
  origin: UtmOrigin,
  shape: TerrainShape,
): number {
  if (shape === true || !terrain || terrain.values.length === 0) {
    return 0;
  }
  if (typeof shape === 'object') {
    return stepHeight(sampleRelativeTerrainElevation(x_m, y_m, terrain, origin, false), shape.step_m);
  }

  const rawBbox: [number, number, number, number] = [
    terrain.bbox[0] ?? 0,
    terrain.bbox[1] ?? 0,
    terrain.bbox[2] ?? 0,
    terrain.bbox[3] ?? 0,
  ];
  const bounds = bboxToLocalBounds(rawBbox, origin);
  const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
  const spanY = Math.max(1e-6, bounds.maxY - bounds.minY);

  const u = Math.max(0, Math.min(1, (x_m - bounds.minX) / spanX));
  const v = Math.max(0, Math.min(1, (y_m - bounds.minY) / spanY));

  const colF = u * Math.max(0, terrain.width - 1);
  const rowF = v * Math.max(0, terrain.height - 1);

  const c0 = Math.floor(colF);
  const r0 = Math.floor(rowF);
  const c1 = Math.min(terrain.width - 1, c0 + 1);
  const r1 = Math.min(terrain.height - 1, r0 + 1);

  const tx = colF - c0;
  const ty = rowF - r0;

  const z00 = terrain.values[r0 * terrain.width + c0] ?? terrain.minElevation_m;
  const z10 = terrain.values[r0 * terrain.width + c1] ?? terrain.minElevation_m;
  const z01 = terrain.values[r1 * terrain.width + c0] ?? terrain.minElevation_m;
  const z11 = terrain.values[r1 * terrain.width + c1] ?? terrain.minElevation_m;

  const south = z00 * (1 - tx) + z10 * tx;
  const north = z01 * (1 - tx) + z11 * tx;
  const absElev = south * (1 - ty) + north * ty;

  const rel = absElev - terrain.minElevation_m;
  return Number.isFinite(rel) ? Math.round(rel * 1000) / 1000 : 0;
}

/**
 * Extrudes a single 2D polygon (outer ring + optional holes) from `baseZ` to `topZ`
 * into a closed 2-manifold 3D prism mesh with outward-pointing unit normals.
 *
 * Uses the exact topological boundary edges of the `earcut` cap triangulation to construct
 * vertical walls so that `\partial(TopCap + BottomCap + Walls) = 0` holds identically.
 */
export function extrudePolygonToManifoldMesh(
  outerRing: ReadonlyArray<[number, number]>,
  holes: ReadonlyArray<ReadonlyArray<[number, number]>>,
  baseZ: number,
  topZ: number,
): { vertices: Vec3[]; indices: number[]; triangles: Triangle3D[] } | null {
  if (outerRing.length < 3 || topZ <= baseZ + 1e-4) {
    return null;
  }

  const flatCoords: number[] = [];
  const points2D: Array<[number, number]> = [];
  const holeIndices: number[] = [];

  for (const [x, y] of outerRing) {
    flatCoords.push(x, y);
    points2D.push([x, y]);
  }

  for (const hole of holes) {
    if (hole.length < 3) continue;
    holeIndices.push(points2D.length);
    for (const [x, y] of hole) {
      flatCoords.push(x, y);
      points2D.push([x, y]);
    }
  }

  const rawTriIndices = earcut(
    flatCoords,
    holeIndices.length > 0 ? holeIndices : undefined,
    2,
  );
  if (rawTriIndices.length < 3) {
    return null;
  }

  // Filter degenerate triangles and enforce CCW orientation in XY (upward normal +Z)
  const capTris: Array<[number, number, number]> = [];
  const directedEdgeSet = new Set<string>();

  for (let i = 0; i < rawTriIndices.length; i += 3) {
    const a = rawTriIndices[i]!;
    let b = rawTriIndices[i + 1]!;
    let c = rawTriIndices[i + 2]!;
    if (a === b || b === c || c === a) continue;

    const pa = points2D[a]!;
    const pb = points2D[b]!;
    const pc = points2D[c]!;

    const cross2 =
      (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
    if (Math.abs(cross2) <= 1e-7) continue;

    if (cross2 < 0) {
      const tmp = b;
      b = c;
      c = tmp;
    }

    const e1 = `${a}->${b}`;
    const e2 = `${b}->${c}`;
    const e3 = `${c}->${a}`;
    if (
      directedEdgeSet.has(e1) ||
      directedEdgeSet.has(e2) ||
      directedEdgeSet.has(e3)
    ) {
      continue;
    }
    directedEdgeSet.add(e1);
    directedEdgeSet.add(e2);
    directedEdgeSet.add(e3);
    capTris.push([a, b, c]);
  }

  if (capTris.length === 0) {
    return null;
  }

  const num2D = points2D.length;
  const vertices: Vec3[] = [];
  // 0 .. num2D - 1: top cap vertices (z = topZ)
  for (let i = 0; i < num2D; i += 1) {
    const pt = points2D[i]!;
    vertices.push({ x: pt[0], y: pt[1], z: topZ });
  }
  // num2D .. 2*num2D - 1: bottom cap vertices (z = baseZ)
  for (let i = 0; i < num2D; i += 1) {
    const pt = points2D[i]!;
    vertices.push({ x: pt[0], y: pt[1], z: baseZ });
  }

  const indices: number[] = [];
  const triangles: Triangle3D[] = [];

  const pushTri = (i0: number, i1: number, i2: number): void => {
    const v0 = vertices[i0]!;
    const v1 = vertices[i1]!;
    const v2 = vertices[i2]!;
    const normal = computeTriangleUnitNormal(v0, v1, v2);
    indices.push(i0, i1, i2);
    triangles.push({ v0, v1, v2, normal });
  };

  // 1. Top cap (CCW -> normal [0, 0, +1])
  for (const [a, b, c] of capTris) {
    pushTri(a, b, c);
  }

  // 2. Bottom cap (CW when viewed from +Z -> normal [0, 0, -1])
  for (const [a, b, c] of capTris) {
    pushTri(num2D + a, num2D + c, num2D + b);
  }

  // 3. Vertical walls along every unmatched boundary edge (u -> v) of the cap triangulation
  for (const [a, b, c] of capTris) {
    const triEdges: Array<[number, number]> = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [u, v] of triEdges) {
      if (!directedEdgeSet.has(`${v}->${u}`)) {
        const uTop = u;
        const vTop = v;
        const uBot = num2D + u;
        const vBot = num2D + v;
        // Quad: (uBot, vBot, vTop, uTop) has outward normal (dy, -dx, 0)
        pushTri(uBot, vBot, vTop);
        pushTri(uBot, vTop, uTop);
      }
    }
  }

  return { vertices, indices, triangles };
}

/**
 * Builds the 3D terrain surface mesh (and optional closed 2-manifold plinth down to
 * `zBottom = -basePlateThickness_m` when `watertightBasePlate` is true).
 */
export function buildTerrainMeshData(
  model: SiteModel,
  options: Export3DOptions,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  maxGridCells?: number,
): TerrainMeshData {
  const terrain = model.terrain;
  const baseElevation_m = terrain ? terrain.minElevation_m : 0;

  let cols = terrain ? terrain.width : 16;
  let rows = terrain ? terrain.height : 16;

  if (maxGridCells && maxGridCells >= 2) {
    cols = Math.min(cols, maxGridCells + 1);
    rows = Math.min(rows, maxGridCells + 1);
  }
  cols = Math.max(2, cols);
  rows = Math.max(2, rows);

  let minX = bounds.minX;
  let minY = bounds.minY;
  let maxX = bounds.maxX;
  let maxY = bounds.maxY;

  if (terrain && terrain.bbox.length >= 4 && options.clipMode === 'buffer') {
    const tBounds = bboxToLocalBounds(
      [
        terrain.bbox[0] ?? 0,
        terrain.bbox[1] ?? 0,
        terrain.bbox[2] ?? 0,
        terrain.bbox[3] ?? 0,
      ],
      model.origin,
    );
    minX = Math.min(minX, tBounds.minX);
    minY = Math.min(minY, tBounds.minY);
    maxX = Math.max(maxX, tBounds.maxX);
    maxY = Math.max(maxY, tBounds.maxY);
  }

  const quantize = (v: number): number => Math.round(v * 10000) / 10000;
  const shape = terrainShapeOf(options);
  if (typeof shape === 'object' && terrain) {
    // Terraces need finer cells than the smooth grid so their edges follow the slope.
    const limit = maxGridCells && maxGridCells >= 2 ? maxGridCells : 240;
    cols = Math.max(2, Math.min((cols - 1) * 3 + 1, limit + 1));
    rows = Math.max(2, Math.min((rows - 1) * 3 + 1, limit + 1));
  }
  minX = quantize(minX);
  minY = quantize(minY);
  maxX = quantize(Math.max(minX + 10, maxX));
  maxY = quantize(Math.max(minY + 10, maxY));

  const topVertices: Vec3[] = [];
  for (let r = 0; r < rows; r += 1) {
    const v = r / (rows - 1);
    const y = quantize(minY + v * (maxY - minY));
    for (let c = 0; c < cols; c += 1) {
      const u = c / (cols - 1);
      const x = quantize(minX + u * (maxX - minX));
      const z = sampleRelativeTerrainElevation(
        x,
        y,
        terrain,
        model.origin,
        typeof shape === 'object' ? false : shape,
      );
      topVertices.push({ x, y, z });
    }
  }

  if (typeof shape === 'object' && terrain) {
    return buildSteppedTerrain(
      { cols, rows, minX, minY, maxX, maxY, baseElevation_m, topVertices },
      shape.step_m,
      options.watertightBasePlate ? quantize(-Math.max(0.5, options.basePlateThickness_m || 4)) : null,
      (x, y) => sampleRelativeTerrainElevation(x, y, terrain, model.origin, false),
    );
  }

  const vertices: Vec3[] = [...topVertices];
  const indices: number[] = [];
  const triangles: Triangle3D[] = [];

  const pushTri = (i0: number, i1: number, i2: number): void => {
    const v0 = vertices[i0]!;
    const v1 = vertices[i1]!;
    const v2 = vertices[i2]!;
    const normal = computeTriangleUnitNormal(v0, v1, v2);
    indices.push(i0, i1, i2);
    triangles.push({ v0, v1, v2, normal });
  };

  // Top surface triangles (CCW when viewed from +Z)
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const v00 = r * cols + c;
      const v10 = r * cols + (c + 1);
      const v11 = (r + 1) * cols + (c + 1);
      const v01 = (r + 1) * cols + c;

      pushTri(v00, v10, v11);
      pushTri(v00, v11, v01);
    }
  }

  if (options.watertightBasePlate) {
    const thickness = Math.max(0.5, options.basePlateThickness_m || 4);
    const zBottom = quantize(-thickness);
    const botOffset = topVertices.length;

    for (const tv of topVertices) {
      vertices.push({ x: tv.x, y: tv.y, z: zBottom });
    }

    // Bottom surface triangles (CW when viewed from +Z -> downward normal [0, 0, -1])
    for (let r = 0; r < rows - 1; r += 1) {
      for (let c = 0; c < cols - 1; c += 1) {
        const b00 = botOffset + r * cols + c;
        const b10 = botOffset + r * cols + (c + 1);
        const b11 = botOffset + (r + 1) * cols + (c + 1);
        const b01 = botOffset + (r + 1) * cols + c;

        pushTri(b00, b11, b10);
        pushTri(b00, b01, b11);
      }
    }

    // Perimeter boundary edges in CCW order of the top grid
    const addSkirtSegment = (uTopIdx: number, vTopIdx: number): void => {
      const uBotIdx = botOffset + uTopIdx;
      const vBotIdx = botOffset + vTopIdx;
      pushTri(uBotIdx, vBotIdx, vTopIdx);
      pushTri(uBotIdx, vTopIdx, uTopIdx);
    };

    // 1. South edge (r = 0, c: 0 -> cols - 1)
    for (let c = 0; c < cols - 1; c += 1) {
      addSkirtSegment(c, c + 1);
    }
    // 2. East edge (c = cols - 1, r: 0 -> rows - 1)
    for (let r = 0; r < rows - 1; r += 1) {
      addSkirtSegment(r * cols + (cols - 1), (r + 1) * cols + (cols - 1));
    }
    // 3. North edge (r = rows - 1, c: cols - 1 -> 0)
    for (let c = cols - 1; c > 0; c -= 1) {
      addSkirtSegment((rows - 1) * cols + c, (rows - 1) * cols + (c - 1));
    }
    // 4. West edge (c = 0, r: rows - 1 -> 0)
    for (let r = rows - 1; r > 0; r -= 1) {
      addSkirtSegment(r * cols, (r - 1) * cols);
    }
  }

  return {
    cols,
    rows,
    minX,
    minY,
    maxX,
    maxY,
    baseElevation_m,
    topVertices,
    vertices,
    indices,
    triangles,
  };
}

/**
 * Terraced ground: every cell is flat at its terrace height, with vertical risers where
 * neighbouring cells differ, and (with a base) closed sides and bottom. Risers are split at
 * each terrace so that edges meet vertex to vertex.
 */
export function buildSteppedTerrain(
  grid: {
    cols: number;
    rows: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    baseElevation_m: number;
    topVertices: Vec3[];
  },
  step_m: number,
  bottomZ: number | null,
  heightAt: (x: number, y: number) => number,
): TerrainMeshData {
  const { cols, rows, minX, minY, maxX, maxY } = grid;
  const dx = (maxX - minX) / (cols - 1);
  const dy = (maxY - minY) / (rows - 1);
  const nodeX = (c: number) => Math.round((minX + c * dx) * 10000) / 10000;
  const nodeY = (r: number) => Math.round((minY + r * dy) * 10000) / 10000;

  // Terrace number of each cell from the ground height at its centre.
  const levels: number[] = [];
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const z = heightAt(minX + (c + 0.5) * dx, minY + (r + 0.5) * dy);
      levels.push(Math.max(0, Math.round(z / step_m)));
    }
  }
  const level = (r: number, c: number) => levels[r * (cols - 1) + c] ?? 0;

  const vertices: Vec3[] = [];
  const indices: number[] = [];
  const triangles: Triangle3D[] = [];
  const index = new Map<string, number>();
  const at = (r: number, c: number, l: number | 'b'): number => {
    const key = `${r},${c},${l}`;
    let i = index.get(key);
    if (i === undefined) {
      i = vertices.length;
      const z = l === 'b' ? (bottomZ ?? 0) : Math.round(l * step_m * 1000) / 1000;
      vertices.push({ x: nodeX(c), y: nodeY(r), z });
      index.set(key, i);
    }
    return i;
  };
  const tri = (i0: number, i1: number, i2: number) => {
    const v0 = vertices[i0]!;
    const v1 = vertices[i1]!;
    const v2 = vertices[i2]!;
    indices.push(i0, i1, i2);
    triangles.push({ v0, v1, v2, normal: computeTriangleUnitNormal(v0, v1, v2) });
  };
  /** Quad a-b-c-d, counter-clockwise as seen from the side it faces. */
  const quad = (a: number, b: number, c: number, d: number) => {
    tri(a, b, c);
    tri(a, c, d);
  };

  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const l = level(r, c);
      // Terrace top, facing up.
      quad(at(r, c, l), at(r, c + 1, l), at(r + 1, c + 1, l), at(r + 1, c, l));
      // Riser to the east neighbour (shared edge at node column c + 1).
      if (c < cols - 2) {
        const e = level(r, c + 1);
        for (let k = Math.min(l, e); k < Math.max(l, e); k += 1) {
          const s0 = at(r, c + 1, k);
          const n0 = at(r + 1, c + 1, k);
          const s1 = at(r, c + 1, k + 1);
          const n1 = at(r + 1, c + 1, k + 1);
          if (l > e) quad(s0, n0, n1, s1); // faces east, down to the lower cell
          else quad(n0, s0, s1, n1); // faces west
        }
      }
      // Riser to the north neighbour (shared edge at node row r + 1).
      if (r < rows - 2) {
        const n = level(r + 1, c);
        for (let k = Math.min(l, n); k < Math.max(l, n); k += 1) {
          const w0 = at(r + 1, c, k);
          const e0 = at(r + 1, c + 1, k);
          const w1 = at(r + 1, c, k + 1);
          const e1 = at(r + 1, c + 1, k + 1);
          if (l > n) quad(e0, w0, w1, e1); // faces north
          else quad(w0, e0, e1, w1); // faces south
        }
      }
    }
  }

  if (bottomZ !== null) {
    // Bottom, facing down.
    for (let r = 0; r < rows - 1; r += 1) {
      for (let c = 0; c < cols - 1; c += 1) {
        quad(at(r, c, 'b'), at(r + 1, c, 'b'), at(r + 1, c + 1, 'b'), at(r, c + 1, 'b'));
      }
    }
    // Outer sides, counter-clockwise round the edge: from node u to node v, beside a cell at level l.
    const side = (ur: number, uc: number, vr: number, vc: number, l: number) => {
      quad(at(ur, uc, 'b'), at(vr, vc, 'b'), at(vr, vc, 0), at(ur, uc, 0));
      for (let k = 0; k < l; k += 1) {
        quad(at(ur, uc, k), at(vr, vc, k), at(vr, vc, k + 1), at(ur, uc, k + 1));
      }
    };
    for (let c = 0; c < cols - 1; c += 1) side(0, c, 0, c + 1, level(0, c));
    for (let r = 0; r < rows - 1; r += 1) side(r, cols - 1, r + 1, cols - 1, level(r, cols - 2));
    for (let c = cols - 1; c > 0; c -= 1) side(rows - 1, c, rows - 1, c - 1, level(rows - 2, c - 1));
    for (let r = rows - 1; r > 0; r -= 1) side(r, 0, r - 1, 0, level(r - 1, 0));
  }

  return {
    cols,
    rows,
    minX,
    minY,
    maxX,
    maxY,
    baseElevation_m: grid.baseElevation_m,
    topVertices: grid.topVertices,
    vertices,
    indices,
    triangles,
    stepped: true,
  };
}

/** Convex outline (x, y) of a point set: the monotone chain. */
function convexHull2D(points: Array<[number, number]>): Array<[number, number]> {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: [number, number], a: [number, number], b: [number, number]): number =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Array<[number, number]> = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Array<[number, number]> = [];
  for (let i = pts.length - 1; i >= 0; i -= 1) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * A model the user placed, as one export mesh: standing on the lowest ground under it (read the
 * same way as the rest of the export, smooth, terraced or flat) with its raise already in.
 */
function userModelToBuildingMesh(
  um: UserModelMesh,
  model: SiteModel,
  options: Export3DOptions,
  isInSite: boolean,
): ExtrudedBuildingMesh | null {
  const vertexCount = Math.floor(um.positions.length / 3);
  if (vertexCount < 3 || um.indices.length < 3) return null;
  let ground = Infinity;
  for (const [x, y] of um.groundSamples) {
    ground = Math.min(
      ground,
      sampleRelativeTerrainElevation(x, y, model.terrain, model.origin, terrainShapeOf(options)),
    );
  }
  if (!Number.isFinite(ground)) ground = 0;
  const round = (v: number): number => Math.round(v * 1000) / 1000;
  const outlineStride = Math.max(1, Math.ceil(vertexCount / 50_000));

  const vertices: Vec3[] = new Array<Vec3>(vertexCount);
  let minZ = Infinity;
  let maxZ = -Infinity;
  const outline: Array<[number, number]> = [];
  for (let i = 0; i < vertexCount; i += 1) {
    const v: Vec3 = {
      x: round(um.positions[i * 3]!),
      y: round(um.positions[i * 3 + 1]!),
      z: round(um.positions[i * 3 + 2]! + ground),
    };
    vertices[i] = v;
    if (v.z < minZ) minZ = v.z;
    if (v.z > maxZ) maxZ = v.z;
    if (i % outlineStride === 0) outline.push([v.x, v.y]);
  }
  const indices: number[] = Array.from(um.indices);
  const triangles: Triangle3D[] = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const v0 = vertices[indices[t]!];
    const v1 = vertices[indices[t + 1]!];
    const v2 = vertices[indices[t + 2]!];
    if (!v0 || !v1 || !v2) return null;
    triangles.push({ v0, v1, v2, normal: computeTriangleUnitNormal(v0, v1, v2) });
  }
  return {
    id: `user-model:${um.id}:${um.name}`,
    layer: 'building',
    isInSite,
    baseZ: minZ,
    topZ: maxZ,
    outerRing2D: convexHull2D(outline),
    holes2D: [],
    vertices,
    indices,
    triangles,
    freeform: true,
  };
}

/**
 * Extracts all 3D metric geometry (buildings, terrain, roads, contours, water, green, site boundary)
 * from a `SiteModel` according to `Export3DOptions`.
 */
export function extractSite3DGeometry(
  model: SiteModel,
  rawOptions?: Partial<Export3DOptions>,
  maxTerrainCells?: number,
): ExtractedSite3DGeometry {
  const options = resolveExport3DOptions(rawOptions);
  const bufferMeters = options.clipMode === 'buffer' ? model.contextBuffer_m : 0;
  const { localBounds } = computeBufferedLocalBounds(
    model.boundary,
    model.origin,
    bufferMeters,
  );

  const buildings: ExtrudedBuildingMesh[] = [];
  const roadPolylines: Polyline3D[] = [];
  const contourPolylines: Polyline3D[] = [];
  const roadRibbons: FlatSurfaceMesh[] = [];
  const waterMeshes: FlatSurfaceMesh[] = [];
  const greenMeshes: FlatSurfaceMesh[] = [];

  let minX = localBounds.minX;
  let minY = localBounds.minY;
  let maxX = localBounds.maxX;
  let maxY = localBounds.maxY;

  const expandBounds = (x: number, y: number): void => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  // 1. Buildings & Building Parts
  if (options.includeBuildings) {
    const bldgFeatures = [
      ...(model.layers.building ?? []),
      ...(model.layers.building_part ?? []),
    ];

    let bldgCounter = 0;
    for (const feature of bldgFeatures) {
      if (!feature?.geometry) continue;
      // A placed model is exported as its real mesh (below), not as stepped footprints.
      if (isUserModelFeature(feature)) continue;
      if (
        options.clipMode === 'boundary' &&
        !featureIntersectsSite(feature, model.boundary)
      ) {
        continue;
      }

      const props = (feature.properties ?? {}) as Partial<BuildingProps>;
      const height_m = Math.max(1, Number(props.height_m ?? 9));
      const minHeight_m = Math.max(0, Number(props.min_height_m ?? 0));
      const effectiveHeight = Math.max(1, height_m - minHeight_m);
      const isInSite = featureIntersectsSite(feature, model.boundary);
      const layerType: 'building' | 'building_part' =
        props.layer === 'building_part' ? 'building_part' : 'building';

      const polygons: GeoJSON.Position[][][] =
        feature.geometry.type === 'Polygon'
          ? [feature.geometry.coordinates]
          : feature.geometry.type === 'MultiPolygon'
            ? feature.geometry.coordinates
            : [];

      for (const polyRings of polygons) {
        if (!polyRings || polyRings.length === 0) continue;
        const rawOuter = polyRings[0] ?? [];
        const projectedOuter = rawOuter.map((coord) =>
          wgs84ToLocalMeters(coord[0] ?? 0, coord[1] ?? 0, model.origin),
        );
        const outerRing2D = cleanRing2D(projectedOuter, true);
        if (outerRing2D.length < 3) continue;

        const holes2D: Array<Array<[number, number]>> = [];
        for (let h = 1; h < polyRings.length; h += 1) {
          const rawHole = polyRings[h] ?? [];
          const projectedHole = rawHole.map((coord) =>
            wgs84ToLocalMeters(coord[0] ?? 0, coord[1] ?? 0, model.origin),
          );
          const cleanedHole = cleanRing2D(projectedHole, false);
          if (cleanedHole.length >= 3) {
            holes2D.push(cleanedHole);
          }
        }

        // Compute centroid to sample terrain elevation
        let sumX = 0;
        let sumY = 0;
        for (const [px, py] of outerRing2D) {
          sumX += px;
          sumY += py;
          expandBounds(px, py);
        }
        const cx = sumX / outerRing2D.length;
        const cy = sumY / outerRing2D.length;

        const terrainZ = sampleRelativeTerrainElevation(
          cx,
          cy,
          model.terrain,
          model.origin,
          terrainShapeOf(options),
        );
        const baseZ = Math.round((terrainZ + minHeight_m) * 1000) / 1000;
        const topZ = Math.round((baseZ + effectiveHeight) * 1000) / 1000;

        const extruded = extrudePolygonToManifoldMesh(
          outerRing2D,
          holes2D,
          baseZ,
          topZ,
        );
        if (!extruded) continue;

        bldgCounter += 1;
        buildings.push({
          id: String(props.id ?? feature.id ?? `building-${bldgCounter}`),
          layer: layerType,
          isInSite,
          baseZ,
          topZ,
          outerRing2D,
          holes2D,
          vertices: extruded.vertices,
          indices: extruded.indices,
          triangles: extruded.triangles,
        });
      }
    }
  }

  // 1b. Models the user placed on the site, as their real meshes.
  if (options.includeBuildings && model.userModels) {
    const inSiteModels = new Set<string>();
    for (const f of model.layers.building ?? []) {
      const id = userModelIdOf(f);
      if (id && featureIntersectsSite(f, model.boundary)) inSiteModels.add(id);
    }
    for (const um of model.userModels) {
      const isInSite = inSiteModels.has(um.id);
      if (options.clipMode === 'boundary' && !isInSite) continue;
      const mesh = userModelToBuildingMesh(um, model, options, isInSite);
      if (!mesh) continue;
      for (const v of mesh.vertices) expandBounds(v.x, v.y);
      buildings.push(mesh);
    }
  }

  // 2. Roads & Contours
  if (options.includeRoadsAndContours) {
    const roadFeatures = [
      ...(model.layers.road ?? []),
      ...(model.layers.rail ?? []),
    ];
    let roadIdx = 0;
    for (const feature of roadFeatures) {
      if (!feature?.geometry) continue;
      if (
        options.clipMode === 'boundary' &&
        !featureIntersectsSite(feature, model.boundary)
      ) {
        continue;
      }
      const props = (feature.properties ?? {}) as Partial<RoadProps>;
      const width_m = Math.max(2, Number(props.width_m ?? 6));
      const layerType: 'road' | 'rail' = props.layer === 'rail' ? 'rail' : 'road';

      const lines: GeoJSON.Position[][] =
        feature.geometry.type === 'LineString'
          ? [feature.geometry.coordinates]
          : feature.geometry.type === 'MultiLineString'
            ? feature.geometry.coordinates
            : [];

      for (const coords of lines) {
        if (!coords || coords.length < 2) continue;
        const pts3d: Vec3[] = [];
        for (const coord of coords) {
          const [x, y] = wgs84ToLocalMeters(
            coord[0] ?? 0,
            coord[1] ?? 0,
            model.origin,
          );
          const z =
            sampleRelativeTerrainElevation(
              x,
              y,
              model.terrain,
              model.origin,
              terrainShapeOf(options),
            ) + 0.08;
          pts3d.push({ x, y, z });
        }
        if (pts3d.length < 2) continue;

        roadIdx += 1;
        const id = String(props.id ?? feature.id ?? `road-${roadIdx}`);
        roadPolylines.push({
          id,
          layer: layerType,
          points: pts3d,
          closed: false,
          width_m,
        });

        // Build flat ribbon mesh for OBJ / GLB
        const ribbonVerts: Vec3[] = [];
        const ribbonIndices: number[] = [];
        const ribbonTris: Triangle3D[] = [];
        const halfW = width_m * 0.5;

        for (let i = 0; i < pts3d.length - 1; i += 1) {
          const p0 = pts3d[i]!;
          const p1 = pts3d[i + 1]!;
          const dx = p1.x - p0.x;
          const dy = p1.y - p0.y;
          const len = Math.hypot(dx, dy);
          if (len < 1e-3) continue;
          const nx = (-dy / len) * halfW;
          const ny = (dx / len) * halfW;

          const baseIdx = ribbonVerts.length;
          const v0: Vec3 = { x: p0.x + nx, y: p0.y + ny, z: p0.z };
          const v1: Vec3 = { x: p0.x - nx, y: p0.y - ny, z: p0.z };
          const v2: Vec3 = { x: p1.x - nx, y: p1.y - ny, z: p1.z };
          const v3: Vec3 = { x: p1.x + nx, y: p1.y + ny, z: p1.z };
          ribbonVerts.push(v0, v1, v2, v3);

          ribbonIndices.push(baseIdx, baseIdx + 1, baseIdx + 2);
          ribbonTris.push({
            v0,
            v1,
            v2,
            normal: computeTriangleUnitNormal(v0, v1, v2),
          });
          ribbonIndices.push(baseIdx, baseIdx + 2, baseIdx + 3);
          ribbonTris.push({
            v0,
            v1: v2,
            v2: v3,
            normal: computeTriangleUnitNormal(v0, v2, v3),
          });
        }

        if (ribbonTris.length > 0) {
          roadRibbons.push({
            id,
            layer: 'road',
            vertices: ribbonVerts,
            indices: ribbonIndices,
            triangles: ribbonTris,
          });
        }
      }
    }

    // Contours
    const contourFeatures = model.layers.contour ?? [];
    let contourIdx = 0;
    const minElev = model.terrain?.minElevation_m ?? 0;
    for (const feature of contourFeatures) {
      if (!feature?.geometry) continue;
      const props = (feature.properties ?? {}) as {
        id?: string;
        elevation_m?: number;
      };
      const rawElev = Number(props.elevation_m ?? minElev);
      const shape = terrainShapeOf(options);
      const relElev = model.terrain ? rawElev - minElev : rawElev;
      const zElev = shape === true ? 0 : typeof shape === 'object' ? stepHeight(relElev, shape.step_m) : relElev;

      const lines: GeoJSON.Position[][] =
        feature.geometry.type === 'LineString'
          ? [feature.geometry.coordinates]
          : feature.geometry.type === 'MultiLineString'
            ? feature.geometry.coordinates
            : [];

      for (const coords of lines) {
        if (!coords || coords.length < 2) continue;
        const pts3d: Vec3[] = [];
        for (const coord of coords) {
          const [x, y] = wgs84ToLocalMeters(
            coord[0] ?? 0,
            coord[1] ?? 0,
            model.origin,
          );
          pts3d.push({ x, y, z: zElev });
        }
        if (pts3d.length < 2) continue;
        contourIdx += 1;
        contourPolylines.push({
          id: String(props.id ?? feature.id ?? `contour-${contourIdx}`),
          layer: 'contour',
          points: pts3d,
          closed: false,
          elevation_m: rawElev,
        });
      }
    }
  }

  // 3. Water & Green surface meshes
  const extractSurfaceLayer = (
    features: GeoJSON.Feature[],
    layerName: 'water' | 'green',
    zOffset: number,
    target: FlatSurfaceMesh[],
  ): void => {
    let idx = 0;
    for (const feature of features) {
      if (!feature?.geometry) continue;
      if (
        options.clipMode === 'boundary' &&
        !featureIntersectsSite(feature, model.boundary)
      ) {
        continue;
      }
      const polygons: GeoJSON.Position[][][] =
        feature.geometry.type === 'Polygon'
          ? [feature.geometry.coordinates]
          : feature.geometry.type === 'MultiPolygon'
            ? feature.geometry.coordinates
            : [];

      for (const polyRings of polygons) {
        const rawOuter = polyRings[0] ?? [];
        const projectedOuter = rawOuter.map((coord) =>
          wgs84ToLocalMeters(coord[0] ?? 0, coord[1] ?? 0, model.origin),
        );
        const outer2D = cleanRing2D(projectedOuter, true);
        if (outer2D.length < 3) continue;

        const flat: number[] = [];
        for (const [x, y] of outer2D) {
          flat.push(x, y);
        }
        const tris = earcut(flat, undefined, 2);
        if (tris.length < 3) continue;

        const verts: Vec3[] = outer2D.map(([x, y]) => ({
          x,
          y,
          z:
            sampleRelativeTerrainElevation(
              x,
              y,
              model.terrain,
              model.origin,
              terrainShapeOf(options),
            ) + zOffset,
        }));
        const triangleList: Triangle3D[] = [];
        for (let i = 0; i < tris.length; i += 3) {
          const v0 = verts[tris[i]!]!;
          const v1 = verts[tris[i + 1]!]!;
          const v2 = verts[tris[i + 2]!]!;
          triangleList.push({
            v0,
            v1,
            v2,
            normal: computeTriangleUnitNormal(v0, v1, v2),
          });
        }

        idx += 1;
        target.push({
          id: `${layerName}-${idx}`,
          layer: layerName,
          vertices: verts,
          indices: tris,
          triangles: triangleList,
        });
      }
    }
  };

  extractSurfaceLayer(model.layers.water ?? [], 'water', 0.04, waterMeshes);
  extractSurfaceLayer(model.layers.green ?? [], 'green', 0.03, greenMeshes);

  // 4. Site boundary polyline
  let boundaryPolyline: Polyline3D | null = null;
  const boundaryRing = model.boundary?.geometry?.coordinates?.[0] ?? [];
  if (boundaryRing.length >= 3) {
    const pts: Vec3[] = boundaryRing.map((coord) => {
      const [x, y] = wgs84ToLocalMeters(
        coord[0] ?? 0,
        coord[1] ?? 0,
        model.origin,
      );
      const z =
        sampleRelativeTerrainElevation(
          x,
          y,
          model.terrain,
          model.origin,
          terrainShapeOf(options),
        ) + 0.15;
      return { x, y, z };
    });
    boundaryPolyline = {
      id: 'site_boundary',
      layer: 'site_boundary',
      points: pts,
      closed: true,
    };
  }

  // 5. Terrain mesh (or watertight base-plate plinth)
  const shouldBuildTerrain = options.includeTerrain || options.watertightBasePlate;
  const terrain = shouldBuildTerrain
    ? buildTerrainMeshData(
        model,
        options,
        { minX, minY, maxX, maxY },
        maxTerrainCells,
      )
    : null;

  return {
    buildings,
    terrain,
    roadPolylines,
    contourPolylines,
    boundaryPolyline,
    roadRibbons,
    waterMeshes,
    greenMeshes,
    bounds: { minX, minY, maxX, maxY },
    baseElevation_m: model.terrain?.minElevation_m ?? 0,
  };
}
