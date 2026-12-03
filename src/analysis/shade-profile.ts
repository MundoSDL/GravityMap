// src/analysis/shade-profile.ts
// Phase 10 shadow comparison and hour-by-hour view. A point on open ground is in shade when a
// building edge on the line towards the sun rises above the sun: height / distance > tan(altitude).
// Flat ground; the buildings' lower edges (overhangs) and terrain are not counted.
import type { LocalBuilding, LocalPolygon } from './metrics';
import { obstaclesFrom, samplePoints, type SkyViewObstacles } from './sky-view';

const DEG = Math.PI / 180;

/** Shadows longer than this are ignored, in metres (as for the map shadows). */
export const MAX_SHADE_DISTANCE_M = 500;

export interface SunAt {
  /** Label of the moment, e.g. local minutes from midnight. */
  minutes: number;
  altitudeDeg: number;
  bearingDeg: number;
}

/** True when the point is in a building's shadow (or the sun is down). */
export function shadedAt(
  x: number,
  y: number,
  obstacles: SkyViewObstacles,
  altitudeDeg: number,
  bearingDeg: number,
): boolean {
  if (altitudeDeg <= 0) return true;
  const tanAlt = Math.tan(altitudeDeg * DEG);
  const dx = Math.sin(bearingDeg * DEG);
  const dy = Math.cos(bearingDeg * DEG);
  for (const e of obstacles.edges) {
    const ex = e.x1 - e.x0;
    const ey = e.y1 - e.y0;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const wx = e.x0 - x;
    const wy = e.y0 - y;
    const t = (wx * ey - wy * ex) / den;
    const u = (wx * dy - wy * dx) / den;
    if (t <= 1e-6 || u < 0 || u > 1 || t > MAX_SHADE_DISTANCE_M) continue;
    if (e.h / t > tanAlt) return true;
  }
  return false;
}

export interface ShadeProfile {
  /** Number of sample points on open ground. */
  points: number;
  /** Share of open ground in shade at each moment, 0–1, in the order given. */
  hours: Array<{ minutes: number; shaded: number }>;
}

export interface ShadeComparison {
  points: number;
  /** Shares of open ground, 0–1: in shade at A only, at B only, at both, at neither. */
  onlyA: number;
  onlyB: number;
  both: number;
  neither: number;
}

function shadeFlags(
  pts: Array<[number, number]>,
  obstacles: SkyViewObstacles,
  sun: SunAt,
): boolean[] {
  return pts.map(([x, y]) => shadedAt(x, y, obstacles, sun.altitudeDeg, sun.bearingDeg));
}

export function computeShadeProfile(
  site: LocalPolygon,
  buildings: LocalBuilding[],
  suns: SunAt[],
  maxPoints = 300,
): ShadeProfile {
  const obstacles = obstaclesFrom(buildings);
  const pts = samplePoints(site, obstacles, maxPoints);
  return {
    points: pts.length,
    hours: suns.map((sun) => {
      const flags = shadeFlags(pts, obstacles, sun);
      return {
        minutes: sun.minutes,
        shaded: pts.length ? flags.filter(Boolean).length / pts.length : 0,
      };
    }),
  };
}

export function compareShade(
  site: LocalPolygon,
  buildings: LocalBuilding[],
  a: SunAt,
  b: SunAt,
  maxPoints = 300,
): ShadeComparison {
  const obstacles = obstaclesFrom(buildings);
  const pts = samplePoints(site, obstacles, maxPoints);
  const fa = shadeFlags(pts, obstacles, a);
  const fb = shadeFlags(pts, obstacles, b);
  const n = pts.length || 1;
  let onlyA = 0;
  let onlyB = 0;
  let both = 0;
  fa.forEach((sa, i) => {
    const sb = fb[i];
    if (sa && sb) both++;
    else if (sa) onlyA++;
    else if (sb) onlyB++;
  });
  const shadedSum = onlyA + onlyB + both;
  return {
    points: pts.length,
    onlyA: onlyA / n,
    onlyB: onlyB / n,
    both: both / n,
    neither: pts.length ? (pts.length - shadedSum) / n : 0,
  };
}
