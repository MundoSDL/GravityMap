// src/analysis/metrics.ts
// Phase 10 Metrics tab: density figures for the drawn site, computed from the loaded context.
// The core works on local metric geometry (x east, y north, metres) so it can be tested with
// exact shapes; `computeSiteMetrics` projects a loaded SiteModel and calls it.
import * as polygonClippingNamespace from 'polygon-clipping';
import { wgs84ToLocalMeters } from '../geo/projection';
import type { BuildingProps, RoadProps, SiteModel } from '../model/types';

type PolygonClippingModule = typeof polygonClippingNamespace & {
  default?: typeof polygonClippingNamespace;
};
const polygonClipping: typeof polygonClippingNamespace =
  (polygonClippingNamespace as PolygonClippingModule).default ?? polygonClippingNamespace;

export type Ring = Array<[number, number]>;
/** A polygon as rings: the first is the outline, the rest are holes. */
export type LocalPolygon = Ring[];

/** Floor-to-floor height used when a building has a height but no floor count. */
export const STOREY_HEIGHT_M = 3;

export interface LocalBuilding {
  polygons: LocalPolygon[];
  height_m: number;
  floors?: number;
}

export interface LocalRoad {
  line: Ring;
}

export interface SiteMetrics {
  siteAreaM2: number;
  /** Buildings with any part inside the site. */
  buildingCount: number;
  /** Building footprint inside the site. */
  footprintM2: number;
  /** footprint / site area, 0–1. */
  coverage: number;
  /** Gross floor area inside the site: footprint × floors. */
  gfaM2: number;
  /** Floor area ratio: GFA / site area. */
  far: number;
  /** Footprint-weighted mean height of buildings inside the site, in metres. */
  meanHeightM: number;
  maxHeightM: number;
  /** Open (unbuilt) share of the site, 0–1. */
  openShare: number;
  /** Length of roads and paths inside the site, in metres. */
  roadLengthM: number;
}

export function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    a += (xj + xi) * (yj - yi);
  }
  return Math.abs(a / 2);
}

function multiPolygonArea(mp: polygonClippingNamespace.MultiPolygon): number {
  let total = 0;
  for (const poly of mp) {
    poly.forEach((ring, i) => {
      const a = ringArea(ring as Ring);
      total += i === 0 ? a : -a;
    });
  }
  return total;
}

function pointInRing(x: number, y: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(x: number, y: number, poly: LocalPolygon): boolean {
  if (!poly[0] || !pointInRing(x, y, poly[0])) return false;
  return !poly.slice(1).some((hole) => pointInRing(x, y, hole));
}

/** Length of a polyline that lies inside a polygon, sampled finely along each segment. */
function lengthInside(line: Ring, site: LocalPolygon): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) {
    const [x0, y0] = line[i - 1]!;
    const [x1, y1] = line[i]!;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len === 0) continue;
    const steps = Math.max(1, Math.ceil(len / 0.5));
    let inside = 0;
    for (let s = 0; s < steps; s++) {
      const f = (s + 0.5) / steps;
      if (pointInPolygon(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, site)) inside++;
    }
    total += (len * inside) / steps;
  }
  return total;
}

/** Floors of a building: the stated count, else its height divided by a 3 m storey (at least 1). */
export function buildingFloors(b: { height_m: number; floors?: number }): number {
  if (b.floors && b.floors > 0) return b.floors;
  return Math.max(1, Math.round(b.height_m / STOREY_HEIGHT_M));
}

export function computeMetricsLocal(
  site: LocalPolygon,
  buildings: LocalBuilding[],
  roads: LocalRoad[],
): SiteMetrics {
  const siteAreaM2 = ringArea(site[0] ?? []) - site.slice(1).reduce((a, h) => a + ringArea(h), 0);
  const siteMp: polygonClippingNamespace.MultiPolygon = [site as polygonClippingNamespace.Polygon];

  let buildingCount = 0;
  let footprintM2 = 0;
  let gfaM2 = 0;
  let heightArea = 0;
  let maxHeightM = 0;

  for (const b of buildings) {
    let inside = 0;
    for (const poly of b.polygons) {
      const clipped = polygonClipping.intersection(siteMp, [
        poly as polygonClippingNamespace.Polygon,
      ]);
      inside += multiPolygonArea(clipped);
    }
    if (inside <= 0.01) continue;
    buildingCount++;
    footprintM2 += inside;
    gfaM2 += inside * buildingFloors(b);
    heightArea += inside * b.height_m;
    maxHeightM = Math.max(maxHeightM, b.height_m);
  }

  const roadLengthM = roads.reduce((acc, r) => acc + lengthInside(r.line, site), 0);
  const coverage = siteAreaM2 > 0 ? Math.min(1, footprintM2 / siteAreaM2) : 0;

  return {
    siteAreaM2,
    buildingCount,
    footprintM2,
    coverage,
    gfaM2,
    far: siteAreaM2 > 0 ? gfaM2 / siteAreaM2 : 0,
    meanHeightM: footprintM2 > 0 ? heightArea / footprintM2 : 0,
    maxHeightM,
    openShare: 1 - coverage,
    roadLengthM,
  };
}

function toLocalPolygon(rings: GeoJSON.Position[][], origin: SiteModel['origin']): LocalPolygon {
  return rings.map((ring) =>
    ring.map(([lon, lat]) => wgs84ToLocalMeters(lon ?? 0, lat ?? 0, origin)),
  );
}

export interface LocalSite {
  site: LocalPolygon;
  buildings: LocalBuilding[];
  roads: Array<LocalRoad & { class: RoadProps['class'] }>;
}

/** A loaded site in local metres. Building parts are left out: their building already counts. */
export function siteToLocal(model: SiteModel): LocalSite {
  const site = toLocalPolygon(model.boundary.geometry.coordinates, model.origin);
  const buildings: LocalBuilding[] = [];
  for (const f of model.layers.building as Array<
    GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
  >) {
    const g = f.geometry;
    if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    buildings.push({
      polygons: polys.map((p) => toLocalPolygon(p, model.origin)),
      height_m: f.properties.height_m,
      floors: f.properties.floors,
    });
  }
  const roads: LocalSite['roads'] = [];
  for (const f of model.layers.road as Array<
    GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, RoadProps>
  >) {
    const g = f.geometry;
    if (!g) continue;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
    for (const line of lines) {
      roads.push({
        line: toLocalPolygon([line], model.origin)[0] ?? [],
        class: f.properties.class,
      });
    }
  }
  return { site, buildings, roads };
}

/** Metrics for a loaded site: buildings are clipped to the drawn boundary. */
export function computeSiteMetrics(model: SiteModel): SiteMetrics {
  const { site, buildings, roads } = siteToLocal(model);
  return computeMetricsLocal(site, buildings, roads);
}
