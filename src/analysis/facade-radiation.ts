// src/analysis/facade-radiation.ts
// Phase 10 facade radiation rose: direct sunlight on building faces over one day, by the
// direction each face looks. Clear sky, direct beam only; neighbours' shade is not counted.
import { computeSolarPosition, localTimeToUtcDate } from './sun';
import {
  pointInPolygon,
  ringArea,
  type LocalBuilding,
  type LocalPolygon,
  type Ring,
} from './metrics';

/** Solar constant used by the clear-sky model, W/m². */
export const SOLAR_CONSTANT = 1353;
export const FACADE_SECTORS = 16;
export const FACADE_LABELS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
] as const;

const DEG = Math.PI / 180;

/** How far outside a wall to look for a neighbouring building, in metres. */
export const PROBE_M = 0.5;

/** Relative air mass for a sun altitude in degrees (Kasten & Young 1989). */
export function airMass(altitudeDeg: number): number {
  if (altitudeDeg <= 0) return Infinity;
  return 1 / (Math.sin(altitudeDeg * DEG) + 0.50572 * Math.pow(altitudeDeg + 6.07995, -1.6364));
}

/** Clear-sky direct normal irradiance in W/m² (Meinel & Meinel: 1353 × 0.7^(AM^0.678)). */
export function clearSkyDni(altitudeDeg: number): number {
  if (altitudeDeg <= 0) return 0;
  return SOLAR_CONSTANT * Math.pow(0.7, Math.pow(airMass(altitudeDeg), 0.678));
}

/**
 * Direct irradiance on a vertical wall, W/m². `normalDeg` is the direction the wall faces,
 * clockwise from north; the sun is given by altitude and bearing in degrees.
 */
export function wallIrradiance(normalDeg: number, altitudeDeg: number, bearingDeg: number): number {
  if (altitudeDeg <= 0) return 0;
  const cosInc = Math.cos(altitudeDeg * DEG) * Math.cos((bearingDeg - normalDeg) * DEG);
  return cosInc > 0 ? clearSkyDni(altitudeDeg) * cosInc : 0;
}

export interface SunSample {
  altitudeDeg: number;
  bearingDeg: number;
}

/** Sun positions every `stepMin` minutes over one local day at the site. */
export function sunSamplesForDay(
  dateIso: string,
  lat: number,
  lon: number,
  stepMin = 10,
): SunSample[] {
  const [y, m, d] = dateIso.split('-').map(Number);
  const { utcDate } = localTimeToUtcDate(y ?? 2026, m ?? 6, d ?? 21, 0, 0, lat, lon);
  const samples: SunSample[] = [];
  for (let t = stepMin / 2; t < 24 * 60; t += stepMin) {
    const pos = computeSolarPosition(new Date(utcDate.getTime() + t * 60_000), lat, lon);
    samples.push({ altitudeDeg: pos.altitude_deg, bearingDeg: pos.bearing_deg });
  }
  return samples;
}

/** Daily direct radiation on a wall facing `normalDeg`, in kWh/m² (samples evenly spaced). */
export function dailyWallRadiation(normalDeg: number, samples: SunSample[], stepMin = 10): number {
  let wh = 0;
  for (const s of samples)
    wh += wallIrradiance(normalDeg, s.altitudeDeg, s.bearingDeg) * (stepMin / 60);
  return wh / 1000;
}

/** Sector index (0 = N, clockwise) for a direction in degrees. */
export function sectorOf(deg: number): number {
  const width = 360 / FACADE_SECTORS;
  return Math.floor((((deg % 360) + 360 + width / 2) % 360) / width);
}

function signedArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j]![0] + ring[i]![0]) * (ring[i]![1] - ring[j]![1]);
  }
  return a / 2; // > 0 when the ring runs anticlockwise (x east, y north)
}

export interface Facade {
  normalDeg: number;
  areaM2: number;
  /** Wall length and its midpoint, used to find walls shared with a neighbour. */
  lengthM: number;
  mid: [number, number];
  /** The wall's ends on the outline, for drawing it on the map. */
  start: [number, number];
  end: [number, number];
}

/** Outer walls of a building: each outline edge with its outward direction and wall area. */
export function buildingFacades(polygons: LocalPolygon[], heightM: number): Facade[] {
  const out: Facade[] = [];
  for (const poly of polygons) {
    const ring = poly[0];
    if (!ring || ring.length < 4 || ringArea(ring) === 0) continue;
    const ccw = signedArea(ring) > 0;
    for (let i = 1; i < ring.length; i++) {
      const [x0, y0] = ring[i - 1]!;
      const [x1, y1] = ring[i]!;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      // Outward normal: right of the direction of travel for an anticlockwise ring.
      const nx = ccw ? dy : -dy;
      const ny = ccw ? -dx : dx;
      const normalDeg = (((Math.atan2(nx, ny) / DEG) % 360) + 360) % 360;
      out.push({
        normalDeg,
        areaM2: len * heightM,
        lengthM: len,
        mid: [(x0 + x1) / 2 + (nx / len) * PROBE_M, (y0 + y1) / 2 + (ny / len) * PROBE_M],
        start: [x0, y0],
        end: [x1, y1],
      });
    }
  }
  return out;
}

export interface FacadeRose {
  /** Daily direct radiation for a wall facing each sector's centre, kWh/m². */
  kwhPerM2: number[];
  /** Wall area of the site's buildings facing each sector, m². */
  wallAreaM2: number[];
  /** Area-weighted mean over all walls, kWh/m² a day. */
  meanKwhPerM2: number;
  /** Sum over all walls, kWh a day. */
  totalKwh: number;
}

export interface Neighbour {
  polygons: LocalPolygon[];
  height_m: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function toNeighbours(buildings: LocalBuilding[]): Neighbour[] {
  return buildings.map((b) => {
    const pts = b.polygons.flatMap((p) => p[0] ?? []);
    return {
      polygons: b.polygons,
      height_m: b.height_m,
      minX: Math.min(...pts.map((q) => q[0])),
      minY: Math.min(...pts.map((q) => q[1])),
      maxX: Math.max(...pts.map((q) => q[0])),
      maxY: Math.max(...pts.map((q) => q[1])),
    };
  });
}

/** Height of the tallest neighbour touching a wall from outside, 0 if the wall is free. */
export function neighbourHeight(f: Facade, self: LocalBuilding, neighbours: Neighbour[]): number {
  const [x, y] = f.mid;
  let h = 0;
  for (const n of neighbours) {
    if (n.polygons === self.polygons) continue;
    if (x < n.minX || x > n.maxX || y < n.minY || y > n.maxY) continue;
    if (n.polygons.some((poly) => pointInPolygon(x, y, poly))) h = Math.max(h, n.height_m);
  }
  return h;
}

/**
 * Facade rose for `buildings`. A wall built against a neighbour (from `context`, usually every
 * loaded building) counts only where it rises above that neighbour.
 */
export function computeFacadeRose(
  buildings: LocalBuilding[],
  samples: SunSample[],
  stepMin = 10,
  context: LocalBuilding[] = buildings,
): FacadeRose {
  const kwhPerM2 = FACADE_LABELS.map((_, i) =>
    dailyWallRadiation((i * 360) / FACADE_SECTORS, samples, stepMin),
  );
  const wallAreaM2 = new Array<number>(FACADE_SECTORS).fill(0);
  const neighbours = toNeighbours(context);
  let totalKwh = 0;
  let totalArea = 0;
  for (const b of buildings) {
    for (const f of buildingFacades(b.polygons, b.height_m)) {
      const exposed = Math.max(0, b.height_m - neighbourHeight(f, b, neighbours));
      if (exposed <= 0) continue;
      const area = f.lengthM * exposed;
      const s = sectorOf(f.normalDeg);
      wallAreaM2[s] = (wallAreaM2[s] ?? 0) + area;
      totalKwh += area * dailyWallRadiation(f.normalDeg, samples, stepMin);
      totalArea += area;
    }
  }
  return {
    kwhPerM2,
    wallAreaM2,
    meanKwhPerM2: totalArea > 0 ? totalKwh / totalArea : 0,
    totalKwh,
  };
}
