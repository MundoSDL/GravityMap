// src/model/roads.ts
import type { RoadClass } from './types';

/**
 * Default road widths in meters by road class when data doesn't specify one.
 */
export const DEFAULT_ROAD_WIDTH_M: Record<RoadClass, number> = {
  motorway: 14,
  primary: 10,
  secondary: 8,
  tertiary: 7,
  residential: 6,
  service: 4,
  path: 2,
  cycleway: 2.5,
  footway: 2,
  rail: 4,
  tram: 3.5,
  subway: 4,
  other: 5,
};

export interface MappedRoadClass {
  layer: 'road' | 'rail';
  roadClass: RoadClass;
}

/**
 * Maps raw transportation attributes (class, subclass, subtype) into a normalized
 * layer ('road' | 'rail') and standard RoadClass.
 */
export function mapRoadClass(
  rawClass?: string,
  rawSubclass?: string,
  rawSubtype?: string,
): MappedRoadClass {
  const c = (rawClass ?? '').toLowerCase().trim();
  const sc = (rawSubclass ?? '').toLowerCase().trim();
  const st = (rawSubtype ?? '').toLowerCase().trim();

  // Tram
  if (c === 'tram' || sc === 'tram' || st === 'tram') {
    return { layer: 'rail', roadClass: 'tram' };
  }

  // Subway / Metro
  if (c === 'subway' || sc === 'subway' || st === 'subway' || c === 'metro' || sc === 'metro') {
    return { layer: 'rail', roadClass: 'subway' };
  }

  // General Rail
  const RAIL_SET = new Set([
    'rail',
    'standard_gauge',
    'narrow_gauge',
    'light_rail',
    'funicular',
    'monorail',
    'train',
    'preserved',
    'miniature',
  ]);
  if (st === 'rail' || RAIL_SET.has(c) || RAIL_SET.has(sc)) {
    return { layer: 'rail', roadClass: 'rail' };
  }

  // Road classifications
  if (c === 'motorway' || c === 'motorway_link') {
    return { layer: 'road', roadClass: 'motorway' };
  }
  if (c === 'trunk' || c === 'trunk_link' || c === 'primary' || c === 'primary_link') {
    return { layer: 'road', roadClass: 'primary' };
  }
  if (c === 'secondary' || c === 'secondary_link') {
    return { layer: 'road', roadClass: 'secondary' };
  }
  if (c === 'tertiary' || c === 'tertiary_link') {
    return { layer: 'road', roadClass: 'tertiary' };
  }
  if (c === 'residential' || c === 'unclassified' || c === 'living_street') {
    return { layer: 'road', roadClass: 'residential' };
  }
  if (c === 'service' || c === 'driveway' || c === 'parking_aisle' || c === 'alley') {
    return { layer: 'road', roadClass: 'service' };
  }
  if (c === 'cycleway' || c === 'bicycle') {
    return { layer: 'road', roadClass: 'cycleway' };
  }
  if (
    c === 'footway' ||
    c === 'steps' ||
    c === 'pedestrian' ||
    c === 'sidewalk' ||
    c === 'crossing'
  ) {
    return { layer: 'road', roadClass: 'footway' };
  }
  if (c === 'path' || c === 'track' || c === 'bridleway' || c === 'trail') {
    return { layer: 'road', roadClass: 'path' };
  }

  return { layer: 'road', roadClass: 'other' };
}

/**
 * Resolves effective road width in meters, using numeric raw width if available
 * or falling back to the standard default for the road class.
 */
export function resolveRoadWidth(roadClass: RoadClass, rawWidth?: number | string | null): number {
  if (rawWidth != null && rawWidth !== '') {
    const w = Number(rawWidth);
    if (Number.isFinite(w) && w > 0) {
      return w;
    }
  }
  return DEFAULT_ROAD_WIDTH_M[roadClass] ?? 5;
}
