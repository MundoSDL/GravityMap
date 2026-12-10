// src/analysis/building-edits.ts
// The geometry behind "demolish or replace a building" (v0.20.0), with no state: which features go
// when a building is demolished, what a drawn footprint must look like, and the feature a new
// building becomes. Every tool, the 3D view and every export read the loaded site, so changing
// the site is all it takes for them to follow.
import { area } from '@turf/area';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import type { BuildingProps } from '../model/types';
import {
  MAX_NEW_HEIGHT_M,
  MAX_RING_POINTS,
  MIN_NEW_AREA_M2,
  USER_BUILDING_SOURCE,
  type LonLat,
  type NewBuilding,
} from '../state/building-edits';

export type BuildingFeature = Feature<Polygon | MultiPolygon, BuildingProps>;

function ringContains(ring: readonly number[][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi! > y !== yj! > y && x < ((xj! - xi!) * (y - yi!)) / (yj! - yi!) + xi!) inside = !inside;
  }
  return inside;
}

/** True when the point lies inside the outline of the polygon or multipolygon (holes ignored). */
export function featureContainsPoint(
  feature: Feature<Polygon | MultiPolygon>,
  x: number,
  y: number,
): boolean {
  const g = feature.geometry;
  if (!g) return false;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some((p) => {
    const outer = p[0];
    return outer !== undefined && outer.length >= 4 && ringContains(outer, x, y);
  });
}

/** A point on the feature to test against another outline: the mean of its outer ring. */
export function featureCentre(feature: Feature<Polygon | MultiPolygon>): [number, number] | null {
  const g = feature.geometry;
  if (!g) return null;
  const outer = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0]?.[0];
  if (!outer || outer.length < 4) return null;
  const pts = outer.slice(0, -1);
  const x = pts.reduce((a, p) => a + p[0]!, 0) / pts.length;
  const y = pts.reduce((a, p) => a + p[1]!, 0) / pts.length;
  return [x, y];
}

export interface DemolitionSplit {
  buildings: BuildingFeature[];
  parts: BuildingFeature[];
  /** What was taken off: the building (or part) itself first, then the parts that sat inside it. */
  removed: BuildingFeature[];
}

/**
 * Takes the building with `id` out of the loaded features. A building's parts (the pieces drawn
 * inside its outline) go with it, since they are no more than its upper storeys. Nothing changes
 * when the id is not there.
 */
export function demolish(
  buildings: readonly BuildingFeature[],
  parts: readonly BuildingFeature[],
  id: string,
): DemolitionSplit {
  const target = buildings.find((f) => f.properties.id === id);
  if (target) {
    const inside = parts.filter((p) => {
      const c = featureCentre(p);
      return c !== null && featureContainsPoint(target, c[0], c[1]);
    });
    const gone = new Set(inside.map((p) => p.properties.id));
    return {
      buildings: buildings.filter((f) => f !== target),
      parts: parts.filter((p) => !gone.has(p.properties.id)),
      removed: [target, ...inside],
    };
  }
  const part = parts.find((f) => f.properties.id === id);
  if (part) {
    return {
      buildings: [...buildings],
      parts: parts.filter((p) => p !== part),
      removed: [part],
    };
  }
  return { buildings: [...buildings], parts: [...parts], removed: [] };
}

function orient(a: LonLat, b: LonLat, c: LonLat): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsCross(a: LonLat, b: LonLat, c: LonLat, d: LonLat): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

/** True when two edges of the ring that do not touch each other cross. */
export function ringSelfIntersects(ring: readonly LonLat[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i += 1) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    for (let j = i + 1; j < n; j += 1) {
      // Edges that share a corner are neighbours.
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      if (segmentsCross(a, b, ring[j]!, ring[(j + 1) % n]!)) return true;
    }
  }
  return false;
}

/** Signed area of a ring in degrees squared: positive when counter-clockwise. */
function signedArea(ring: readonly LonLat[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const [x0, y0] = ring[i]!;
    const [x1, y1] = ring[(i + 1) % ring.length]!;
    s += x0 * y1 - x1 * y0;
  }
  return s / 2;
}

/** Metres a clicked point must be from the one before it to count as a new corner. */
export const MIN_CORNER_GAP_M = 0.3;

function metresBetween(a: LonLat, b: LonLat): number {
  const kx = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((b[0] - a[0]) * kx, b[1] - a[1]) * 111_320;
}

/** Drops corners that sit on the one before (a double-click adds one twice) and a repeated first corner. */
export function cleanRing(points: readonly LonLat[]): LonLat[] {
  const out: LonLat[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && metresBetween(last, p) < MIN_CORNER_GAP_M) continue;
    out.push([p[0], p[1]]);
  }
  while (out.length > 1 && metresBetween(out[0]!, out[out.length - 1]!) < MIN_CORNER_GAP_M) out.pop();
  return out;
}

export type RingProblem = 'editsErrTooFew' | 'editsErrTooSmall' | 'editsErrCrossing';

export interface CheckedRing {
  ring: LonLat[];
  problem: RingProblem | null;
}

/** Cleans a drawn footprint, makes it counter-clockwise and says what is wrong with it, if anything. */
export function checkFootprint(points: readonly LonLat[]): CheckedRing {
  let ring = cleanRing(points);
  if (ring.length < 3) return { ring, problem: 'editsErrTooFew' };
  if (ring.length > MAX_RING_POINTS) ring = ring.slice(0, MAX_RING_POINTS);
  if (ringSelfIntersects(ring)) return { ring, problem: 'editsErrCrossing' };
  if (signedArea(ring) < 0) ring = [...ring].reverse();
  const m2 = ringAreaM2(ring);
  if (!(m2 >= MIN_NEW_AREA_M2)) return { ring, problem: 'editsErrTooSmall' };
  return { ring, problem: null };
}

export function ringAreaM2(ring: readonly LonLat[]): number {
  if (ring.length < 3) return 0;
  const closed = [...ring, ring[0]!];
  return area({ type: 'Polygon', coordinates: [closed] });
}

/** The outer ring of the largest polygon of a feature, open (first corner not repeated), counter-clockwise. */
export function footprintRing(feature: Feature<Polygon | MultiPolygon>): LonLat[] | null {
  const g = feature.geometry;
  if (!g) return null;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let best: LonLat[] | null = null;
  let bestArea = 0;
  for (const p of polys) {
    const outer = p[0];
    if (!outer || outer.length < 4) continue;
    const ring = outer.slice(0, -1).map((c): LonLat => [c[0]!, c[1]!]);
    const a = ringAreaM2(ring);
    if (a > bestArea) {
      best = ring;
      bestArea = a;
    }
  }
  if (!best) return null;
  return signedArea(best) < 0 ? [...best].reverse() : best;
}

/** The map feature for a building drawn by the user. Its height counts as measured: it is the user's own. */
export function newBuildingFeature(b: NewBuilding): BuildingFeature {
  const height = Math.min(MAX_NEW_HEIGHT_M, Math.max(0.1, b.height_m));
  return {
    type: 'Feature',
    properties: {
      layer: 'building',
      id: b.id,
      height_m: height,
      height_source: 'measured',
      min_height_m: 0,
      use: b.use,
      ...(b.name ? { name: b.name } : {}),
      source: { sourceId: USER_BUILDING_SOURCE, originalId: b.id },
    },
    geometry: { type: 'Polygon', coordinates: [[...b.ring, b.ring[0]!]] },
  };
}
