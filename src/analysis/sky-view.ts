// src/analysis/sky-view.ts
// Phase 10 sky view factor: the share of sky a horizontal point at ground level sees, from the
// loaded buildings. Rays are cast round the horizon; each ray's horizon elevation β is the
// steepest building edge it meets, and SVF = 1 − mean(sin² β) (Johnson & Watson 1984).
import { pointInPolygon, type LocalBuilding, type LocalPolygon, type Ring } from './metrics';

export interface SkyViewOptions {
  /** Rays round the horizon. */
  rays?: number;
  /** Buildings further than this do not count, in metres. */
  maxDistanceM?: number;
}

interface Edge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  h: number;
}

export interface SkyViewObstacles {
  edges: Edge[];
  /** Footprints, to skip points that fall inside a building. */
  footprints: LocalPolygon[];
}

export function obstaclesFrom(buildings: LocalBuilding[]): SkyViewObstacles {
  const edges: Edge[] = [];
  const footprints: LocalPolygon[] = [];
  for (const b of buildings) {
    if (b.height_m <= 0) continue;
    for (const poly of b.polygons) {
      footprints.push(poly);
      for (const ring of poly) {
        for (let i = 1; i < ring.length; i++) {
          const [x0, y0] = ring[i - 1]!;
          const [x1, y1] = ring[i]!;
          edges.push({ x0, y0, x1, y1, h: b.height_m });
        }
      }
    }
  }
  return { edges, footprints };
}

/** Distance along the ray (ox,oy)+t(dx,dy) to the segment, or Infinity. */
function rayHit(ox: number, oy: number, dx: number, dy: number, e: Edge): number {
  const ex = e.x1 - e.x0;
  const ey = e.y1 - e.y0;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-12) return Infinity;
  const wx = e.x0 - ox;
  const wy = e.y0 - oy;
  const t = (wx * ey - wy * ex) / den;
  const u = (wx * dy - wy * dx) / den;
  return t > 1e-6 && u >= 0 && u <= 1 ? t : Infinity;
}

/** Sky view factor at one point, 0 (no sky) to 1 (open horizon). */
export function skyViewAt(
  x: number,
  y: number,
  obstacles: SkyViewObstacles,
  opts: SkyViewOptions = {},
): number {
  const rays = opts.rays ?? 72;
  const maxD = opts.maxDistanceM ?? 150;
  const near = obstacles.edges.filter(
    (e) =>
      Math.min(e.x0, e.x1) <= x + maxD &&
      Math.max(e.x0, e.x1) >= x - maxD &&
      Math.min(e.y0, e.y1) <= y + maxD &&
      Math.max(e.y0, e.y1) >= y - maxD,
  );
  let sum = 0;
  for (let r = 0; r < rays; r++) {
    const a = ((r + 0.5) / rays) * 2 * Math.PI;
    const dx = Math.sin(a);
    const dy = Math.cos(a);
    let tanMax = 0;
    for (const e of near) {
      const t = rayHit(x, y, dx, dy, e);
      if (t <= maxD) tanMax = Math.max(tanMax, e.h / t);
    }
    sum += (tanMax * tanMax) / (1 + tanMax * tanMax); // sin²(atan(tan β))
  }
  return 1 - sum / rays;
}

export interface SkyViewResult {
  /** Mean over sample points on open ground inside the site. */
  mean: number;
  min: number;
  max: number;
  /** Share of points in each band: < 0.4 enclosed, 0.4–0.7 partly open, > 0.7 open. */
  bands: { enclosed: number; partly: number; open: number };
  points: Array<{ x: number; y: number; svf: number }>;
}

/** Thresholds for the sky view bands. */
export const SVF_ENCLOSED = 0.4;
export const SVF_OPEN = 0.7;

/** Grid points on open ground inside the site, at most about `maxPoints` of them. */
export function samplePoints(
  site: LocalPolygon,
  obstacles: SkyViewObstacles,
  maxPoints = 300,
): Array<[number, number]> {
  const outline: Ring = site[0] ?? [];
  const xs = outline.map((p) => p[0]);
  const ys = outline.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const step = Math.max(2, Math.sqrt(((maxX - minX) * (maxY - minY)) / maxPoints));
  const pts: Array<[number, number]> = [];
  for (let y = minY + step / 2; y < maxY; y += step) {
    for (let x = minX + step / 2; x < maxX; x += step) {
      if (!pointInPolygon(x, y, site)) continue;
      if (obstacles.footprints.some((f) => pointInPolygon(x, y, f))) continue;
      pts.push([x, y]);
    }
  }
  return pts;
}

export function computeSiteSkyView(
  site: LocalPolygon,
  buildings: LocalBuilding[],
  opts: SkyViewOptions & { maxPoints?: number } = {},
): SkyViewResult {
  const obstacles = obstaclesFrom(buildings);
  const points = samplePoints(site, obstacles, opts.maxPoints).map(([x, y]) => ({
    x,
    y,
    svf: skyViewAt(x, y, obstacles, opts),
  }));
  if (points.length === 0) {
    return { mean: 0, min: 0, max: 0, bands: { enclosed: 0, partly: 0, open: 0 }, points };
  }
  const svfs = points.map((p) => p.svf);
  const n = svfs.length;
  return {
    mean: svfs.reduce((a, b) => a + b, 0) / n,
    min: Math.min(...svfs),
    max: Math.max(...svfs),
    bands: {
      enclosed: svfs.filter((v) => v < SVF_ENCLOSED).length / n,
      partly: svfs.filter((v) => v >= SVF_ENCLOSED && v <= SVF_OPEN).length / n,
      open: svfs.filter((v) => v > SVF_OPEN).length / n,
    },
    points,
  };
}
