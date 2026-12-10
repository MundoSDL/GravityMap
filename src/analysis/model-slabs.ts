// src/analysis/model-slabs.ts
// Cuts a placed 3D model into stacked footprints ("slabs") for shadows and analysis (v0.20.0).
// Loaded on demand, the first time a model is placed. See `src/model/placed-model.ts` for the rest.
import * as polygonClippingNamespace from 'polygon-clipping';
import { localMetersToWgs84 } from '../geo/projection';
import { USER_MODEL_SOURCE, type PlacedModelMeta } from '../model/placed-model';
import type { BuildingProps, SiteModel } from '../model/types';

type PolygonClippingModule = typeof polygonClippingNamespace & {
  default?: typeof polygonClippingNamespace;
};
const polygonClipping: typeof polygonClippingNamespace =
  (polygonClippingNamespace as PolygonClippingModule).default ?? polygonClippingNamespace;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

type Pt = [number, number];
/** A polygon: the outline first, then any holes. */
export type LocalPoly = Pt[][];

export interface Slab {
  /** Heights above the base of the model, metres. */
  minZ: number;
  maxZ: number;
  polygons: LocalPoly[];
}

export interface SlabResult {
  slabs: Slab[];
  /** Highest point of the mesh. */
  height: number;
  /** Cell size of the grid the footprints were read on, metres. */
  cell: number;
}

const MIN_SLAB_THICKNESS = 0.2;
const MAX_BANDS = 24;

/** Visits every triangle of an indexed or plain triangle list. */
function forEachTriangle(
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | null,
  fn: (a: number, b: number, c: number) => void,
): void {
  const count = indices ? Math.floor(indices.length / 3) : Math.floor(positions.length / 9);
  for (let t = 0; t < count; t++) {
    if (indices) fn(indices[t * 3]!, indices[t * 3 + 1]!, indices[t * 3 + 2]!);
    else fn(t * 3, t * 3 + 1, t * 3 + 2);
  }
}

/** Clips a convex polygon of (x, y, z) points to the rectangle; z is carried along. */
function clipToCell(
  poly: Array<[number, number, number]>,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): Array<[number, number, number]> {
  let pts = poly;
  const edges: Array<{ axis: 0 | 1; value: number; keepGreater: boolean }> = [
    { axis: 0, value: x0, keepGreater: true },
    { axis: 0, value: x1, keepGreater: false },
    { axis: 1, value: y0, keepGreater: true },
    { axis: 1, value: y1, keepGreater: false },
  ];
  for (const e of edges) {
    if (pts.length === 0) return pts;
    const out: Array<[number, number, number]> = [];
    const inside = (p: [number, number, number]): boolean =>
      e.keepGreater ? p[e.axis]! >= e.value : p[e.axis]! <= e.value;
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i]!;
      const prev = pts[(i + pts.length - 1) % pts.length]!;
      const curIn = inside(cur);
      const prevIn = inside(prev);
      if (curIn !== prevIn) {
        const d = cur[e.axis]! - prev[e.axis]!;
        const f = d === 0 ? 0 : (e.value - prev[e.axis]!) / d;
        out.push([
          prev[0]! + (cur[0]! - prev[0]!) * f,
          prev[1]! + (cur[1]! - prev[1]!) * f,
          prev[2]! + (cur[2]! - prev[2]!) * f,
        ]);
      }
      if (curIn) out.push(cur);
    }
    pts = out;
  }
  return pts;
}

function polygonArea2D(pts: ReadonlyArray<readonly [number, number, number]>): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

/** Perpendicular distance from p to the line a–b. */
function lineDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / len;
}

function simplifyChain(pts: Pt[], tol: number): Pt[] {
  if (pts.length <= 2) return pts;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  let worst = -1;
  let worstD = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = lineDistance(pts[i]!, first, last);
    if (d > worstD) {
      worstD = d;
      worst = i;
    }
  }
  if (worst < 0 || worstD <= tol) return [first, last];
  const left = simplifyChain(pts.slice(0, worst + 1), tol);
  const right = simplifyChain(pts.slice(worst), tol);
  return [...left.slice(0, -1), ...right];
}

/** Douglas–Peucker on a closed ring (no repeated closing point); keeps at least three points. */
export function simplifyRing(ring: Pt[], tol: number): Pt[] {
  if (ring.length <= 4) return ring;
  // Split at the point farthest from the first, so both halves are real chains.
  let far = 1;
  let farD = -1;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i]![0] - ring[0]![0], ring[i]![1] - ring[0]![1]);
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  const a = simplifyChain(ring.slice(0, far + 1), tol);
  const b = simplifyChain([...ring.slice(far), ring[0]!], tol);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 ? out : ring;
}

/** Grid cells (integer corners) of one band as polygons with holes, by merging runs into rectangles. */
function occupancyToPolygons(
  occ: Uint8Array,
  gw: number,
  gh: number,
): polygonClippingNamespace.MultiPolygon {
  const rects: polygonClippingNamespace.Polygon[] = [];
  let open = new Map<string, { i0: number; i1: number; j0: number }>();
  const close = (r: { i0: number; i1: number; j0: number }, j1: number): void => {
    rects.push([
      [
        [r.i0, r.j0],
        [r.i1, r.j0],
        [r.i1, j1],
        [r.i0, j1],
        [r.i0, r.j0],
      ],
    ]);
  };
  for (let j = 0; j <= gh; j++) {
    const next = new Map<string, { i0: number; i1: number; j0: number }>();
    if (j < gh) {
      let i = 0;
      while (i < gw) {
        if (!occ[j * gw + i]) {
          i++;
          continue;
        }
        const i0 = i;
        while (i < gw && occ[j * gw + i]) i++;
        const key = `${i0}:${i}`;
        const carried = open.get(key);
        if (carried) {
          next.set(key, carried);
          open.delete(key);
        } else {
          next.set(key, { i0, i1: i, j0: j });
        }
      }
    }
    for (const r of open.values()) close(r, j);
    open = next;
  }
  if (rects.length === 0) return [];
  if (rects.length === 1) return [rects[0]!];
  const [first, ...rest] = rects;
  return polygonClipping.union(first!, ...rest);
}

/**
 * Cuts a placed mesh (site-local metres, z up from the base) into stacked footprints.
 *
 * The mesh is read on a grid in plan: for every cell, the lowest and highest height of any
 * surface in it. The solid in that cell is taken as everything between the two, so a roof over a
 * floor fills in and a canopy with nothing under it stays a thin slab. The height is then split
 * into up to 24 bands; each band keeps the cells whose solid reaches it, and neighbouring bands with
 * the same footprint merge. The result is slightly generous at the edges, up to one grid cell
 * (25 cm to 1 m), so shadows err on the safe side.
 */
export function deriveSlabs(
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | null,
  options: { maxBands?: number } = {},
): SlabResult | null {
  const vertexCount = Math.floor(positions.length / 3);
  if (vertexCount < 3) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < vertexCount; i++) {
    const x = positions[i * 3]!;
    const y = positions[i * 3 + 1]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  const extent = Math.max(maxX - minX, maxY - minY);
  if (!(extent > 0)) return null;

  const cell = Math.max(clamp(extent / 200, 0.25, 1), extent / 500);
  // The grid starts a little before the model, off the model's own lines, so a wall that sits
  // exactly on a grid line does not mark its neighbour as well.
  const ox = minX - cell * 1.37;
  const oy = minY - cell * 1.37;
  const gw = Math.ceil((maxX - ox) / cell) + 2;
  const gh = Math.ceil((maxY - oy) / cell) + 2;
  const zlo = new Float32Array(gw * gh).fill(Infinity);
  const zhi = new Float32Array(gw * gh).fill(-Infinity);

  const mark = (i: number, j: number, zA: number, zB: number): void => {
    if (i < 0 || j < 0 || i >= gw || j >= gh) return;
    const k = j * gw + i;
    const lo = Math.min(zA, zB);
    const hi = Math.max(zA, zB);
    if (lo < zlo[k]!) zlo[k] = lo;
    if (hi > zhi[k]!) zhi[k] = hi;
  };

  const shrink = cell * 1e-3;
  forEachTriangle(positions, indices, (ia, ib, ic) => {
    if (ia >= vertexCount || ib >= vertexCount || ic >= vertexCount) return;
    const ax = positions[ia * 3]!;
    const ay = positions[ia * 3 + 1]!;
    const az = positions[ia * 3 + 2]!;
    const bx = positions[ib * 3]!;
    const by = positions[ib * 3 + 1]!;
    const bz = positions[ib * 3 + 2]!;
    const cx = positions[ic * 3]!;
    const cy = positions[ic * 3 + 1]!;
    const cz = positions[ic * 3 + 2]!;
    const area = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;

    if (area < cell * cell * 1e-4) {
      // A wall seen edge-on: walk along its edges.
      const edges: Array<[number, number, number, number, number, number]> = [
        [ax, ay, az, bx, by, bz],
        [bx, by, bz, cx, cy, cz],
        [cx, cy, cz, ax, ay, az],
      ];
      for (const [x0, y0, z0, x1, y1, z1] of edges) {
        const len = Math.hypot(x1 - x0, y1 - y0);
        const steps = Math.max(1, Math.ceil(len / (cell * 0.5)));
        for (let s = 0; s <= steps; s++) {
          const f = s / steps;
          const z = z0 + (z1 - z0) * f;
          mark(
            Math.floor((x0 + (x1 - x0) * f - ox) / cell),
            Math.floor((y0 + (y1 - y0) * f - oy) / cell),
            z,
            z,
          );
        }
      }
      return;
    }

    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - ox) / cell));
    const i1 = Math.min(gw - 1, Math.floor((Math.max(ax, bx, cx) - ox) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - oy) / cell));
    const j1 = Math.min(gh - 1, Math.floor((Math.max(ay, by, cy) - oy) / cell));
    const tri: Array<[number, number, number]> = [
      [ax, ay, az],
      [bx, by, bz],
      [cx, cy, cz],
    ];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x0 = ox + i * cell + shrink;
        const y0 = oy + j * cell + shrink;
        const clipped = clipToCell(tri, x0, x0 + cell - 2 * shrink, y0, y0 + cell - 2 * shrink);
        if (clipped.length < 3) continue;
        if (polygonArea2D(clipped) < cell * cell * 1e-6) continue;
        let lo = Infinity;
        let hi = -Infinity;
        for (const p of clipped) {
          if (p[2]! < lo) lo = p[2]!;
          if (p[2]! > hi) hi = p[2]!;
        }
        mark(i, j, lo, hi);
      }
    }
  });

  let base = Infinity;
  let top = -Infinity;
  for (let k = 0; k < zlo.length; k++) {
    if (zhi[k]! < zlo[k]!) continue;
    if (zlo[k]! < base) base = zlo[k]!;
    if (zhi[k]! > top) top = zhi[k]!;
  }
  if (!Number.isFinite(base) || !Number.isFinite(top)) return null;

  const span = Math.max(top - base, 0);
  const maxBands = clamp(Math.round(options.maxBands ?? MAX_BANDS), 1, MAX_BANDS);
  const thickness = clamp(span / 16, 0.75, 4);
  const bands = span < 1e-6 ? 1 : clamp(Math.ceil(span / thickness), 1, maxBands);
  const step = span / bands;

  // Which bands each cell's solid reaches. A surface exactly on the line between two bands
  // belongs to the lower one, so a flat roof never lands in two slabs.
  const occupancy: Uint8Array[] = Array.from({ length: bands }, () => new Uint8Array(gw * gh));
  const bandLo = new Float32Array(bands).fill(Infinity);
  const bandHi = new Float32Array(bands).fill(-Infinity);
  const counts = new Int32Array(bands);
  for (let k = 0; k < zlo.length; k++) {
    if (zhi[k]! < zlo[k]!) continue;
    let bHi = 0;
    let bLo = 0;
    if (step > 0) {
      bHi = clamp(Math.ceil((zhi[k]! - base) / step - 1e-6) - 1, 0, bands - 1);
      bLo = Math.min(clamp(Math.floor((zlo[k]! - base) / step + 1e-6), 0, bands - 1), bHi);
    }
    for (let b = bLo; b <= bHi; b++) {
      occupancy[b]![k] = 1;
      counts[b]!++;
      if (zlo[k]! < bandLo[b]!) bandLo[b] = zlo[k]!;
      if (zhi[k]! > bandHi[b]!) bandHi[b] = zhi[k]!;
    }
  }

  interface Group {
    z0: number;
    z1: number;
    occ: Uint8Array;
    lo: number;
    hi: number;
  }
  const groups: Group[] = [];
  for (let b = 0; b < bands; b++) {
    if (counts[b] === 0) continue;
    const z0 = base + b * step;
    const z1 = b === bands - 1 ? top : base + (b + 1) * step;
    const occ = occupancy[b]!;
    const prev = groups[groups.length - 1];
    if (prev && prev.z1 === z0 && sameCells(prev.occ, occ)) {
      prev.z1 = z1;
      prev.lo = Math.min(prev.lo, bandLo[b]!);
      prev.hi = Math.max(prev.hi, bandHi[b]!);
    } else {
      groups.push({ z0, z1, occ, lo: bandLo[b]!, hi: bandHi[b]! });
    }
  }

  const slabs: Slab[] = [];
  const tol = 0.7;
  for (const g of groups) {
    const minZ = Math.max(g.z0, g.lo);
    let maxZ = Math.min(g.z1, g.hi);
    let lowZ = minZ;
    if (maxZ - lowZ < MIN_SLAB_THICKNESS) {
      // A thin roof or canopy: keep a little thickness under its top.
      maxZ = Math.max(maxZ, lowZ);
      lowZ = Math.max(0, maxZ - MIN_SLAB_THICKNESS);
      if (maxZ - lowZ < MIN_SLAB_THICKNESS) maxZ = lowZ + MIN_SLAB_THICKNESS;
    }
    const merged = occupancyToPolygons(g.occ, gw, gh);
    const polygons: LocalPoly[] = [];
    for (const poly of merged) {
      const rings: Pt[][] = [];
      poly.forEach((ring, idx) => {
        const open = ring.slice(0, -1) as Pt[];
        const simple = simplifyRing(open, tol);
        const metres: Pt[] = simple.map(([gx, gy]) => [ox + gx * cell, oy + gy * cell]);
        // Drop specks and slivers of a few cells; a hole is only kept if it is bigger.
        const area = ringArea(metres);
        if (area < cell * cell * (idx === 0 ? 1.5 : 3)) return;
        rings.push(metres);
      });
      if (rings.length > 0 && ringArea(rings[0]!) >= cell * cell * 1.5) polygons.push(rings);
    }
    if (polygons.length > 0) slabs.push({ minZ: lowZ, maxZ, polygons });
  }
  if (slabs.length === 0) return null;
  return { slabs, height: top, cell };
}

function sameCells(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function ringArea(ring: ReadonlyArray<readonly [number, number]>): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j]![0] + ring[i]![0]) * (ring[j]![1] - ring[i]![1]);
  }
  return Math.abs(a / 2);
}

/** Area of a polygon (outline minus holes), square metres. */
export function polygonArea(poly: LocalPoly): number {
  return poly.reduce((acc, ring, i) => acc + (i === 0 ? ringArea(ring) : -ringArea(ring)), 0);
}

export interface SlabStats {
  /** The widest footprint of the model: the union of all its slabs. */
  footprintM2: number;
  /** Volume of the stacked slabs, cubic metres. */
  volumeM3: number;
  height: number;
}

export function slabStats(result: SlabResult): SlabStats {
  let volume = 0;
  for (const s of result.slabs) {
    const area = s.polygons.reduce((a, p) => a + polygonArea(p), 0);
    volume += area * (s.maxZ - s.minZ);
  }
  const all: polygonClippingNamespace.MultiPolygon = result.slabs.flatMap((s) =>
    s.polygons.map((p) => p as unknown as polygonClippingNamespace.Polygon),
  );
  let footprint = 0;
  if (all.length > 0) {
    const [first, ...rest] = all;
    const union = polygonClipping.union(first!, ...rest);
    for (const poly of union) {
      poly.forEach((ring, i) => {
        const a = ringArea(ring as Pt[]);
        footprint += i === 0 ? a : -a;
      });
    }
  }
  return { footprintM2: footprint, volumeM3: volume, height: result.height };
}

// ---------------------------------------------------------------------------
// Into the site model
// ---------------------------------------------------------------------------

/** Footprint slabs as building features (WGS84), one per polygon of every slab. */
export function slabsToFeatures(
  meta: Pick<PlacedModelMeta, 'id' | 'name' | 'raise_m'>,
  result: SlabResult,
  origin: SiteModel['origin'],
): Array<GeoJSON.Feature<GeoJSON.Polygon, BuildingProps>> {
  const features: Array<GeoJSON.Feature<GeoJSON.Polygon, BuildingProps>> = [];
  result.slabs.forEach((slab, k) => {
    slab.polygons.forEach((poly, p) => {
      const rings = poly.map((ring) => {
        const coords = ring.map(([x, y]) => localMetersToWgs84(x, y, origin));
        const first = coords[0]!;
        return [...coords, first];
      });
      const minH = Math.max(0, slab.minZ + meta.raise_m);
      const key = `${meta.id}:${k}.${p}`;
      features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: rings },
        properties: {
          layer: 'building',
          id: `${USER_MODEL_SOURCE}:${key}`,
          height_m: Math.round((slab.maxZ + meta.raise_m) * 100) / 100,
          height_source: 'measured',
          min_height_m: Math.round(minH * 100) / 100,
          use: 'other',
          name: meta.name,
          source: { sourceId: USER_MODEL_SOURCE, originalId: key },
        },
      });
    });
  });
  return features;
}

/** Up to `max` points on the outlines of the lowest slab, plus its middle: where the model touches the ground. */
export function groundSamplesOf(result: SlabResult, max = 24): Array<[number, number]> {
  const lowest = result.slabs[0];
  if (!lowest) return [];
  const pts: Array<[number, number]> = [];
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const poly of lowest.polygons) {
    for (const [x, y] of poly[0] ?? []) {
      pts.push([x, y]);
      sx += x;
      sy += y;
      n++;
    }
  }
  if (n === 0) return [];
  const stride = Math.max(1, Math.ceil(pts.length / max));
  const out = pts.filter((_, i) => i % stride === 0);
  out.push([sx / n, sy / n]);
  return out;
}
