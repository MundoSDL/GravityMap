// src/analysis/traffic.ts
// Road traffic as a map layer (v0.24.0). Two kinds of fact meet here:
//  - official counts (vehicles per day at a counting point), which an adapter in
//    `src/data/regional/` brings for the places that publish them, and
//  - the estimate that works everywhere: a typical volume band for each road class, read from
//    the roads already loaded with the site (OpenStreetMap / Overture).
// An estimate is never shown as a count: each road carries `counted`, and the legend says which
// it is. A road near a counting point takes the band of the counted volume instead.
import type { Feature, FeatureCollection, LineString, MultiLineString, Point } from 'geojson';
import type { RoadClass, RoadProps } from '../model/types';

/** Volume bands, busiest first: vehicles per day, both directions. */
export const TRAFFIC_BANDS = [
  { band: 0, minAadt: 30_000, color: '#7a2e17', width: 6 },
  { band: 1, minAadt: 10_000, color: '#c9572e', width: 4.5 },
  { band: 2, minAadt: 3_000, color: '#e8a07a', width: 3.2 },
  { band: 3, minAadt: 1_000, color: '#c9b79c', width: 2.2 },
  { band: 4, minAadt: 0, color: '#9aa39a', width: 1.4 },
] as const;

export type TrafficBand = (typeof TRAFFIC_BANDS)[number]['band'];

/** The typical band of each road class: the estimate used where nothing is counted. */
export const ROAD_CLASS_BAND: Partial<Record<RoadClass, TrafficBand>> = {
  motorway: 0,
  primary: 1,
  secondary: 2,
  tertiary: 3,
  residential: 4,
  service: 4,
};

/** The band for a counted volume (vehicles per day). */
export function aadtBand(aadt: number): TrafficBand {
  for (const b of TRAFFIC_BANDS) if (aadt >= b.minAadt) return b.band;
  return 4;
}

/** A counting point: vehicles per day (annual average where known) at a place. */
export interface TrafficCount {
  lon: number;
  lat: number;
  aadt: number;
  /** Year the count was made, when the source says. */
  year?: number;
  /** Station or road name from the source. */
  label?: string;
  /** Which source it came from (its `RegionalSource.id`). */
  sourceId: string;
}

export interface TrafficRoadProps {
  kind: 'road';
  band: TrafficBand;
  class: RoadClass;
  /** True when the band comes from a counting point, false when it is the class estimate. */
  counted: boolean;
  aadt?: number;
  year?: number;
  name?: string;
}

export interface TrafficCountProps {
  kind: 'count';
  band: TrafficBand;
  aadt: number;
  year?: number;
  label?: string;
  sourceId: string;
}

export type TrafficProps = TrafficRoadProps | TrafficCountProps;

/** A count this far from a road (metres) is taken to be on it. */
export const COUNT_SNAP_M = 35;

type RoadFeature = Feature<LineString | MultiLineString, RoadProps>;

function lines(g: LineString | MultiLineString): number[][][] {
  return g.type === 'LineString' ? [g.coordinates] : g.coordinates;
}

/** Distance in metres from a point to a polyline, on a local flat approximation. */
export function distanceToPolylineM(lon: number, lat: number, line: number[][]): number {
  const kx = 111_320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110_540;
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1]![0]! - lon) * kx;
    const ay = (line[i - 1]![1]! - lat) * ky;
    const bx = (line[i]![0]! - lon) * kx;
    const by = (line[i]![1]! - lat) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

/**
 * Traffic for the roads of a site. Every driveable road gets the typical band of its class;
 * a road with a counting point on it (within COUNT_SNAP_M, the nearest one) takes the counted
 * band instead and is marked counted. The counting points come back as points to draw.
 * Footways, cycleways, paths, rail and tram carry no road traffic and are left out.
 */
export function buildTraffic(
  roads: ReadonlyArray<RoadFeature>,
  counts: ReadonlyArray<TrafficCount> = [],
): FeatureCollection<LineString | MultiLineString | Point, TrafficProps> {
  const features: Array<Feature<LineString | MultiLineString | Point, TrafficProps>> = [];
  const used = new Set<TrafficCount>();
  for (const road of roads) {
    const cls = road.properties?.class;
    const band = cls ? ROAD_CLASS_BAND[cls] : undefined;
    if (!cls || band === undefined || !road.geometry) continue;
    let nearest: TrafficCount | null = null;
    let nearestM = COUNT_SNAP_M;
    for (const c of counts) {
      for (const line of lines(road.geometry)) {
        const d = distanceToPolylineM(c.lon, c.lat, line);
        if (d <= nearestM) {
          nearestM = d;
          nearest = c;
        }
      }
    }
    if (nearest) used.add(nearest);
    const name = road.properties?.name;
    features.push({
      type: 'Feature',
      geometry: road.geometry,
      properties: nearest
        ? {
            kind: 'road',
            band: aadtBand(nearest.aadt),
            class: cls,
            counted: true,
            aadt: nearest.aadt,
            ...(nearest.year !== undefined ? { year: nearest.year } : {}),
            ...(name ? { name } : {}),
          }
        : { kind: 'road', band, class: cls, counted: false, ...(name ? { name } : {}) },
    });
  }
  // Busier roads on top: draw order follows the band, busiest last.
  features.sort((a, b) => (b.properties.band as number) - (a.properties.band as number));
  for (const c of counts) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: {
        kind: 'count',
        band: aadtBand(c.aadt),
        aadt: c.aadt,
        ...(c.year !== undefined ? { year: c.year } : {}),
        ...(c.label ? { label: c.label } : {}),
        sourceId: c.sourceId,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Share of the drawn road length (by feature count) that rests on a count. */
export function countedShare(fc: FeatureCollection<Feature['geometry'], TrafficProps>): number {
  const roads = fc.features.filter((f) => f.properties.kind === 'road');
  if (roads.length === 0) return 0;
  return roads.filter((f) => (f.properties as TrafficRoadProps).counted).length / roads.length;
}
