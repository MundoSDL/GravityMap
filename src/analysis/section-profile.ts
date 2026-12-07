// src/analysis/section-profile.ts
// Site sections (v0.14.0): what a vertical cut along a line meets. The ground along the line,
// the buildings it cuts through, the buildings seen behind it, and where it crosses the site.
// Pure maths in local metres (+X east, +Y north); the panel draws it and the 3D view builds the
// isometric cut faces from it.
import { getEffectiveBuildingHeightForSite } from '../geo/jordan';
import { wgs84ToLocalMeters } from '../geo/projection';
import type { BuildingProps, SiteModel } from '../model/types';
import { bboxToLocalBounds, computeBufferedLocalBounds } from './terrain';
import { sampleTerrainElevationAtLocalXY } from '../three/meshes';

export type XY = [number, number];

export interface LocalBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SectionBuilding {
  id: string;
  /** Outer rings and holes of every part, in local metres. */
  rings: XY[][];
  /** Outer ring points only (for what is seen behind the cut). */
  outline: XY[];
  /** Ground elevation it stands on (the lowest ground under its corners), m above sea level. */
  groundZ: number;
  /** Height of its underside above the ground (raised parts), metres. */
  minH: number;
  /** Height of its top above the ground, metres. */
  topH: number;
  isSite: boolean;
}

export interface SectionScene {
  buildings: SectionBuilding[];
  siteRings: XY[][];
  bounds: LocalBounds;
  /** Ground elevation in m above sea level; 0 everywhere without terrain. */
  groundAt: (x: number, y: number) => number;
  hasTerrain: boolean;
  /** Ground sample spacing worth using, metres. */
  cellSize: number;
}

export interface ProfileCut {
  id: string;
  s0: number;
  s1: number;
  groundZ: number;
  minH: number;
  topH: number;
  isSite: boolean;
}

export interface ProfileBeyond extends ProfileCut {
  /** Distance behind the cut, metres. */
  d: number;
}

export interface SectionProfile {
  length: number;
  /** [distance along the line, ground elevation] from A to A′. */
  ground: Array<[number, number]>;
  cuts: ProfileCut[];
  /** Buildings behind the cut, farthest first. */
  beyond: ProfileBeyond[];
  /** Stretches of the line inside the site. */
  site: Array<[number, number]>;
  /** Lowest ground shown (profile or a building's foot), m above sea level. */
  minZ: number;
  /** Highest ground on the profile, m above sea level. */
  maxGroundZ: number;
  /** Highest point drawn (ground or roof), metres above minZ at relief 1. */
  topRel: number;
  hasTerrain: boolean;
}

const cross = (ax: number, ay: number, bx: number, by: number): number => ax * by - ay * bx;

/**
 * Where a line (from `a`, unit direction `u`) is inside the rings (even–odd, so holes count),
 * as [t0, t1] stretches clipped to 0…length.
 */
export function insideIntervals(a: XY, u: XY, length: number, rings: readonly XY[][]): Array<[number, number]> {
  const ts: number[] = [];
  for (const ring of rings) {
    const n = ring.length;
    if (n < 3) continue;
    for (let i = 0; i < n; i += 1) {
      const p = ring[i]!;
      const q = ring[(i + 1) % n]!;
      const ex = q[0] - p[0];
      const ey = q[1] - p[1];
      if (ex === 0 && ey === 0) continue;
      const denom = cross(u[0], u[1], ex, ey);
      if (Math.abs(denom) < 1e-12) continue;
      const px = p[0] - a[0];
      const py = p[1] - a[1];
      const t = cross(px, py, ex, ey) / denom;
      const w = cross(px, py, u[0], u[1]) / denom;
      if (w >= 0 && w < 1) ts.push(t);
    }
  }
  ts.sort((x, y) => x - y);
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < ts.length; i += 2) {
    const t0 = Math.max(0, ts[i]!);
    const t1 = Math.min(length, ts[i + 1]!);
    if (t1 - t0 > 0.05) {
      const last = out[out.length - 1];
      if (last && t0 - last[1] < 0.05) last[1] = Math.max(last[1], t1);
      else out.push([t0, t1]);
    }
  }
  return out;
}

/** The part of segment a→b inside a rectangle (Liang–Barsky); null if it misses it. */
export function clipSegmentToBounds(a: XY, b: XY, r: LocalBounds): [XY, XY] | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  const edges: Array<[number, number]> = [
    [-dx, a[0] - r.minX],
    [dx, r.maxX - a[0]],
    [-dy, a[1] - r.minY],
    [dy, r.maxY - a[1]],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  if (t1 - t0 < 1e-9) return null;
  return [
    [a[0] + dx * t0, a[1] + dy * t0],
    [a[0] + dx * t1, a[1] + dy * t1],
  ];
}

/**
 * Everything a vertical cut along a→b meets. `look` 1 looks to the left of a→b, -1 to the right;
 * buildings up to `depth` metres that way are drawn behind the cut.
 */
export function computeSectionProfile(
  scene: SectionScene,
  a: XY,
  b: XY,
  look: 1 | -1,
  depth: number,
): SectionProfile {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u: XY = length > 0 ? [(b[0] - a[0]) / length, (b[1] - a[1]) / length] : [1, 0];

  const step = Math.max(0.5, scene.cellSize / 2);
  const n = Math.max(2, Math.min(600, Math.ceil(length / step) + 1));
  const ground: Array<[number, number]> = [];
  let minZ = Number.POSITIVE_INFINITY;
  let maxGroundZ = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i += 1) {
    const s = (length * i) / (n - 1);
    const z = scene.groundAt(a[0] + u[0] * s, a[1] + u[1] * s);
    ground.push([s, z]);
    if (z < minZ) minZ = z;
    if (z > maxGroundZ) maxGroundZ = z;
  }

  const cuts: ProfileCut[] = [];
  const beyond: ProfileBeyond[] = [];
  for (const bld of scene.buildings) {
    const base = { id: bld.id, groundZ: bld.groundZ, minH: bld.minH, topH: bld.topH, isSite: bld.isSite };
    const hits = insideIntervals(a, u, length, bld.rings);
    if (hits.length > 0) {
      for (const [s0, s1] of hits) cuts.push({ ...base, s0, s1 });
      continue;
    }
    let sMin = Number.POSITIVE_INFINITY;
    let sMax = Number.NEGATIVE_INFINITY;
    let dMin = Number.POSITIVE_INFINITY;
    let dMax = Number.NEGATIVE_INFINITY;
    for (const [x, y] of bld.outline) {
      const wx = x - a[0];
      const wy = y - a[1];
      const s = wx * u[0] + wy * u[1];
      const d = look * cross(u[0], u[1], wx, wy);
      if (s < sMin) sMin = s;
      if (s > sMax) sMax = s;
      if (d < dMin) dMin = d;
      if (d > dMax) dMax = d;
    }
    if (dMax <= 0 || dMin >= depth) continue;
    const s0 = Math.max(0, sMin);
    const s1 = Math.min(length, sMax);
    if (s1 - s0 < 0.2) continue;
    beyond.push({ ...base, s0, s1, d: Math.max(0, dMin) });
  }
  beyond.sort((p, q) => q.d - p.d);

  for (const c of [...cuts, ...beyond]) {
    if (c.groundZ < minZ) minZ = c.groundZ;
  }
  if (!Number.isFinite(minZ)) minZ = 0;
  if (!Number.isFinite(maxGroundZ)) maxGroundZ = minZ;

  let topRel = maxGroundZ - minZ;
  for (const c of [...cuts, ...beyond]) topRel = Math.max(topRel, c.groundZ - minZ + c.topH);

  return {
    length,
    ground,
    cuts,
    beyond,
    site: insideIntervals(a, u, length, scene.siteRings),
    minZ,
    maxGroundZ,
    topRel,
    hasTerrain: scene.hasTerrain,
  };
}

function polygonsOf(geom: GeoJSON.Geometry | null | undefined): GeoJSON.Position[][][] {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

/** The loaded site in the form the sections read: local rings, heights and the ground. */
export function buildSectionScene(model: SiteModel): SectionScene {
  const origin = model.origin;
  const terrain = model.terrain;
  const hasTerrain = Boolean(
    terrain && terrain.width >= 2 && terrain.height >= 2 && terrain.values.length >= terrain.width * terrain.height,
  );
  const groundAt = (x: number, y: number) =>
    hasTerrain ? sampleTerrainElevationAtLocalXY(x, y, terrain, origin) : 0;
  const toLocal = (p: GeoJSON.Position): XY => wgs84ToLocalMeters(p[0] ?? 0, p[1] ?? 0, origin);

  const bounds = hasTerrain
    ? bboxToLocalBounds(
        [terrain!.bbox[0] ?? 0, terrain!.bbox[1] ?? 0, terrain!.bbox[2] ?? 0, terrain!.bbox[3] ?? 0],
        origin,
      )
    : computeBufferedLocalBounds(model.boundary, origin, model.contextBuffer_m).localBounds;

  const siteRings = polygonsOf(model.boundary.geometry).flatMap((poly) => poly.map((r) => r.map(toLocal)));

  const buildings: SectionBuilding[] = [];
  const features = [...(model.layers.building ?? []), ...(model.layers.building_part ?? [])] as Array<
    GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
  >;
  for (const f of features) {
    const props = f.properties;
    if (!props) continue;
    const polys = polygonsOf(f.geometry);
    if (polys.length === 0) continue;
    const rings: XY[][] = [];
    const outline: XY[] = [];
    let groundZ = Number.POSITIVE_INFINITY;
    let cx = 0;
    let cy = 0;
    for (const poly of polys) {
      poly.forEach((ring, i) => {
        const local = ring.map(toLocal);
        rings.push(local);
        if (i === 0) {
          for (const p of local) {
            outline.push(p);
            cx += p[0];
            cy += p[1];
            const z = groundAt(p[0], p[1]);
            if (z < groundZ) groundZ = z;
          }
        }
      });
    }
    if (outline.length < 3) continue;
    cx /= outline.length;
    cy /= outline.length;
    const minH = typeof props.min_height_m === 'number' && Number.isFinite(props.min_height_m)
      ? Math.max(0, props.min_height_m)
      : 0;
    const height = getEffectiveBuildingHeightForSite(props, origin.lat, origin.lon);
    const topH = minH + Math.max(1, height - minH);
    buildings.push({
      id: props.id,
      rings,
      outline,
      groundZ: Number.isFinite(groundZ) ? groundZ : 0,
      minH,
      topH,
      isSite: insideIntervalsPoint([cx, cy], siteRings),
    });
  }

  return {
    buildings,
    siteRings,
    bounds,
    groundAt,
    hasTerrain,
    cellSize: hasTerrain ? Math.max(1, terrain!.cellSize_m) : 10,
  };
}

/** Even–odd point in rings. */
export function insideIntervalsPoint(p: XY, rings: readonly XY[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/**
 * The isometric cut: where two lines cross, and for each the half-line that borders the quarter
 * taken away. `quarter` gives the side of line 1 and line 2 the removed quarter lies on.
 */
export interface IsoCutFrame {
  p: XY;
  /** Unit normals; side(x) = n·(x − p). */
  n1: XY;
  n2: XY;
  /** Half-line ends along each line, at the loaded area's edge, bordering the removed quarter. */
  face1: [XY, XY];
  face2: [XY, XY];
}

export function isoCutFrame(
  a1: XY,
  b1: XY,
  a2: XY,
  b2: XY,
  quarter: [1 | -1, 1 | -1],
  bounds: LocalBounds,
): IsoCutFrame | null {
  const l1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
  const l2 = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]);
  if (l1 === 0 || l2 === 0) return null;
  const d1: XY = [(b1[0] - a1[0]) / l1, (b1[1] - a1[1]) / l1];
  const d2: XY = [(b2[0] - a2[0]) / l2, (b2[1] - a2[1]) / l2];
  const den = cross(d1[0], d1[1], d2[0], d2[1]);
  if (Math.abs(den) < Math.sin((15 * Math.PI) / 180)) return null;
  const t = cross(a2[0] - a1[0], a2[1] - a1[1], d2[0], d2[1]) / den;
  const p: XY = [a1[0] + d1[0] * t, a1[1] + d1[1] * t];
  if (p[0] <= bounds.minX || p[0] >= bounds.maxX || p[1] <= bounds.minY || p[1] >= bounds.maxY) return null;
  const n1: XY = [-d1[1], d1[0]];
  const n2: XY = [-d2[1], d2[0]];
  const far = 2 * Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  // Along line 1, the half where line 2's side matches the quarter; and the other way round.
  const s1 = quarter[1] * Math.sign(n2[0] * d1[0] + n2[1] * d1[1]);
  const s2 = quarter[0] * Math.sign(n1[0] * d2[0] + n1[1] * d2[1]);
  const end1 = clipSegmentToBounds(p, [p[0] + d1[0] * s1 * far, p[1] + d1[1] * s1 * far], bounds);
  const end2 = clipSegmentToBounds(p, [p[0] + d2[0] * s2 * far, p[1] + d2[1] * s2 * far], bounds);
  if (!end1 || !end2) return null;
  return { p, n1, n2, face1: end1, face2: end2 };
}
