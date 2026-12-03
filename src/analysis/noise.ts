// src/analysis/noise.ts
// Phase 10 traffic-noise estimate from road class. Each road is a line source with a typical
// daytime level at 10 m for its class; the level falls by 3 dB per doubling of distance
// (10·log10(d / 10 m)); a short piece of road counts for the angle it fills; roads add up by
// energy. No traffic counts, barriers, ground or
// building screening: a first look at which parts of a site are near busy roads.
import type { RoadClass } from '../model/types';
import type { LocalPolygon, Ring } from './metrics';
import { obstaclesFrom, samplePoints } from './sky-view';

/** Typical daytime level at 10 m from the road centre line, dB(A), by road class. */
export const ROAD_LEVEL_AT_10M: Partial<Record<RoadClass, number>> = {
  motorway: 78,
  primary: 72,
  secondary: 68,
  tertiary: 64,
  residential: 56,
  service: 50,
  tram: 62,
};

export const REFERENCE_DISTANCE_M = 10;
/** Distances closer than this are treated as this (the kerb). */
export const MIN_DISTANCE_M = 3;
/** Below this the result is shown as background. */
export const BACKGROUND_DB = 40;
/** Bands: quiet below 55 dB(A), loud from 65 dB(A) (WHO and EU day-level thresholds). */
export const NOISE_QUIET = 55;
export const NOISE_LOUD = 65;

export interface NoiseRoad {
  line: Ring;
  class: RoadClass;
}

/** Level at distance d from a line source with level `l10` at 10 m. */
export function lineSourceLevel(l10: number, distanceM: number): number {
  const d = Math.max(MIN_DISTANCE_M, distanceM);
  return l10 - 10 * Math.log10(d / REFERENCE_DISTANCE_M);
}

/** Energetic sum of levels in dB. */
export function addLevels(levels: number[]): number {
  if (levels.length === 0) return -Infinity;
  return 10 * Math.log10(levels.reduce((a, l) => a + Math.pow(10, l / 10), 0));
}

export function distanceToLine(x: number, y: number, line: Ring): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1]!;
    const [x1, y1] = line[i]!;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)));
  }
  return best;
}

/**
 * Level at a point from one straight piece of road. A piece of a line source gives the level of
 * an endless road at the same distance, less 10·log10(π / θ), where θ is the angle the piece
 * fills as seen from the point (θ = π for an endless road).
 */
export function segmentLevel(
  l10: number,
  x: number,
  y: number,
  a: [number, number],
  b: [number, number],
): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return -Infinity;
  // Along-road positions of the ends relative to the foot of the perpendicular, and the distance.
  const s0 = ((a[0] - x) * dx + (a[1] - y) * dy) / len;
  const s1 = s0 + len;
  const d = Math.max(MIN_DISTANCE_M, Math.abs(((a[0] - x) * dy - (a[1] - y) * dx) / len));
  const theta = Math.atan2(s1, d) - Math.atan2(s0, d);
  if (theta <= 0) return -Infinity;
  return lineSourceLevel(l10, d) + 10 * Math.log10(theta / Math.PI);
}

/** Level from one road (all its pieces), dB(A). */
export function roadLevel(x: number, y: number, road: NoiseRoad): number {
  const l10 = ROAD_LEVEL_AT_10M[road.class];
  if (l10 === undefined || road.line.length < 2) return -Infinity;
  const parts: number[] = [];
  for (let i = 1; i < road.line.length; i++) {
    parts.push(segmentLevel(l10, x, y, road.line[i - 1]!, road.line[i]!));
  }
  return addLevels(parts.filter((l) => l > -Infinity));
}

/** Level at a point from all roads with a known class level, at least the background. */
export function noiseAt(x: number, y: number, roads: NoiseRoad[]): number {
  const levels = roads.map((r) => roadLevel(x, y, r)).filter((l) => l > -Infinity);
  levels.push(BACKGROUND_DB);
  return addLevels(levels);
}

export interface NoiseResult {
  points: number;
  mean: number;
  max: number;
  min: number;
  bands: { quiet: number; moderate: number; loud: number };
  /** The road class that sets the loudest point. */
  loudestClass: RoadClass | null;
}

export function computeSiteNoise(
  site: LocalPolygon,
  buildings: Parameters<typeof obstaclesFrom>[0],
  roads: NoiseRoad[],
  maxPoints = 300,
): NoiseResult {
  const pts = samplePoints(site, obstaclesFrom(buildings), maxPoints);
  const empty = { points: 0, mean: 0, max: 0, min: 0, bands: { quiet: 0, moderate: 0, loud: 0 } };
  if (pts.length === 0) return { ...empty, loudestClass: null };
  const levels = pts.map(([x, y]) => noiseAt(x, y, roads));
  let maxI = 0;
  levels.forEach((l, i) => {
    if (l > (levels[maxI] ?? -Infinity)) maxI = i;
  });
  // Loudest road at the loudest point.
  const [mx, my] = pts[maxI]!;
  let loudestClass: RoadClass | null = null;
  let loudest = -Infinity;
  for (const r of roads) {
    const l = roadLevel(mx, my, r);
    if (l > loudest) {
      loudest = l;
      loudestClass = r.class;
    }
  }
  const n = levels.length;
  return {
    points: n,
    mean: levels.reduce((a, b) => a + b, 0) / n,
    max: Math.max(...levels),
    min: Math.min(...levels),
    bands: {
      quiet: levels.filter((l) => l < NOISE_QUIET).length / n,
      moderate: levels.filter((l) => l >= NOISE_QUIET && l < NOISE_LOUD).length / n,
      loud: levels.filter((l) => l >= NOISE_LOUD).length / n,
    },
    loudestClass,
  };
}
