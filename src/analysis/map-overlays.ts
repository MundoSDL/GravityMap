// src/analysis/map-overlays.ts
// Geometry for the analysis overlays drawn on the map (v0.8.0): traffic noise and sky view as a
// grid of cells over open ground, facade sunlight as coloured walls, and the wind rose as
// petals round the site. Pure local-metre maths; the site-tools worker projects it to WGS84.
import {
  buildingFacades,
  dailyWallRadiation,
  neighbourHeight,
  toNeighbours,
  type SunSample,
} from './facade-radiation';
import { pointInPolygon, type LocalBuilding, type LocalPolygon } from './metrics';
import { noiseAt, type NoiseRoad } from './noise';
import { obstaclesFrom, skyViewAt, type SkyViewObstacles } from './sky-view';
import type { WindRose } from '../model/types';

type Ring = Array<[number, number]>;

export interface GridCell {
  x: number;
  y: number;
  value: number;
}

export interface ValueGrid {
  /** Cell size in metres; each cell is centred on (x, y). */
  step: number;
  cells: GridCell[];
}

/** Cell size for about `maxCells` cells over the site's bounding box. */
export function gridStep(site: LocalPolygon, maxCells: number): number {
  const ring = site[0] ?? [];
  if (ring.length === 0) return 0;
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  return Math.max(2, Math.sqrt(area / Math.max(1, maxCells)));
}

/** Centres of the grid cells on open ground inside the site. */
export function gridCentres(
  site: LocalPolygon,
  obstacles: SkyViewObstacles,
  step: number,
): Array<[number, number]> {
  const ring = site[0] ?? [];
  if (ring.length === 0 || step <= 0) return [];
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const out: Array<[number, number]> = [];
  for (let y = minY + step / 2; y < maxY; y += step) {
    for (let x = minX + step / 2; x < maxX; x += step) {
      if (!pointInPolygon(x, y, site)) continue;
      if (obstacles.footprints.some((f) => pointInPolygon(x, y, f))) continue;
      out.push([x, y]);
    }
  }
  return out;
}

/** Daytime traffic noise in dB(A) on a grid over the site's open ground. */
export function noiseGrid(
  site: LocalPolygon,
  buildings: LocalBuilding[],
  roads: NoiseRoad[],
  maxCells = 900,
): ValueGrid {
  const step = gridStep(site, maxCells);
  const cells = gridCentres(site, obstaclesFrom(buildings), step).map(([x, y]) => ({
    x,
    y,
    value: noiseAt(x, y, roads),
  }));
  return { step, cells };
}

/** Sky view factor (0–1) on a grid over the site's open ground. */
export function skyViewGrid(
  site: LocalPolygon,
  buildings: LocalBuilding[],
  maxCells = 600,
): ValueGrid {
  const step = gridStep(site, maxCells);
  const obstacles = obstaclesFrom(buildings);
  const cells = gridCentres(site, obstacles, step).map(([x, y]) => ({
    x,
    y,
    value: skyViewAt(x, y, obstacles),
  }));
  return { step, cells };
}

export interface FacadeWall {
  start: [number, number];
  end: [number, number];
  /** Direction the wall faces, degrees clockwise from north. */
  normalDeg: number;
  /** Clear-sky direct sun on the wall over the day, kWh/m². */
  kwhPerM2: number;
  /** Share of the wall's height above any neighbour built against it (0–1). */
  exposed: number;
}

/**
 * Every outer wall of `buildings` with its daily direct sun. Walls built against a neighbour in
 * `context` keep only the share above it; fully shared walls are left out.
 */
export function facadeWalls(
  buildings: LocalBuilding[],
  samples: SunSample[],
  stepMin = 10,
  context: LocalBuilding[] = buildings,
): FacadeWall[] {
  const neighbours = toNeighbours(context);
  // Sun per direction is the same for every wall facing it: cache by whole degree.
  const cache = new Map<number, number>();
  const sunFor = (deg: number) => {
    const key = Math.round(deg) % 360;
    let v = cache.get(key);
    if (v === undefined) {
      v = dailyWallRadiation(key, samples, stepMin);
      cache.set(key, v);
    }
    return v;
  };
  const out: FacadeWall[] = [];
  for (const b of buildings) {
    if (b.height_m <= 0) continue;
    for (const f of buildingFacades(b.polygons, b.height_m)) {
      const exposed = Math.max(0, b.height_m - neighbourHeight(f, b, neighbours)) / b.height_m;
      if (exposed <= 0) continue;
      out.push({
        start: f.start,
        end: f.end,
        normalDeg: f.normalDeg,
        kwhPerM2: sunFor(f.normalDeg),
        exposed,
      });
    }
  }
  return out;
}

/** Buildings whose outline centre lies inside the site. */
export function buildingsInside(site: LocalPolygon, buildings: LocalBuilding[]): LocalBuilding[] {
  return buildings.filter((b) =>
    b.polygons.some((poly) => {
      const ring = poly[0] ?? [];
      if (ring.length === 0) return false;
      const x = ring.reduce((a, p) => a + p[0], 0) / ring.length;
      const y = ring.reduce((a, p) => a + p[1], 0) / ring.length;
      return pointInPolygon(x, y, site);
    }),
  );
}

export interface WindPetal {
  /** Closed ring in local metres, centred on the site. */
  ring: Ring;
  label: string;
  /** Share of all hours with wind from this direction, in %. */
  percent: number;
  /** True for the direction the wind blows from most. */
  prevailing: boolean;
}

/**
 * Wind rose petals round the site centre. Each petal points to where the wind comes from;
 * its length is the share of hours from that direction, the longest reaching `radiusM`.
 */
export function windPetals(
  rose: Pick<WindRose, 'sectors'>,
  centre: [number, number],
  radiusM: number,
  innerM = radiusM * 0.18,
): WindPetal[] {
  const totals = rose.sectors.map((s) => s.bins.reduce((a, b) => a + b, 0));
  const max = Math.max(...totals, 0);
  if (max <= 0 || rose.sectors.length === 0) return [];
  const width = (2 * Math.PI) / rose.sectors.length;
  const pt = (a: number, r: number): [number, number] => [
    centre[0] + r * Math.sin(a),
    centre[1] + r * Math.cos(a),
  ];
  return rose.sectors.map((s, i) => {
    const total = totals[i] ?? 0;
    const r = innerM + (radiusM - innerM) * (total / max);
    const mid = (s.direction_deg * Math.PI) / 180;
    const a0 = mid - width / 2 + 0.02;
    const a1 = mid + width / 2 - 0.02;
    const ring: Ring = [pt(a0, innerM)];
    const arc = 6;
    for (let k = 0; k <= arc; k++) ring.push(pt(a0 + ((a1 - a0) * k) / arc, r));
    ring.push(pt(a1, innerM));
    ring.push(ring[0]!);
    return { ring, label: s.label, percent: total, prevailing: total === max };
  });
}
