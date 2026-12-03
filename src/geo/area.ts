import { area } from '@turf/area';
import { bbox } from '@turf/bbox';
import { centroid } from '@turf/centroid';
import { earthRadius, polygon } from '@turf/helpers';

export const MAX_SITE_AREA_M2 = 9_000_000;

export interface FormattedArea {
  m2Formatted: string;
  haFormatted: string;
  primaryLabel: string;
  exceedsMaxLimit: boolean;
}

/**
 * Calculates geodesic area in square meters for a Polygon or MultiPolygon feature.
 * Returns 0 if the feature is null.
 */
export function calculateAreaM2(
  feature: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null,
): number {
  if (!feature) {
    return 0;
  }
  return area(feature);
}

/**
 * Converts square meters to hectares (1 ha = 10,000 m²).
 */
export function calculateAreaHa(areaM2: number): number {
  return areaM2 / 10000;
}

/**
 * Formats an area in square meters into locale-independent m² and ha strings,
 * and checks whether it exceeds the 9 km² (9,000,000 m²) maximum site limit.
 */
export function formatArea(areaM2: number): FormattedArea {
  const safeArea = Math.max(0, areaM2);
  const roundedM2 = Math.round(safeArea);
  const m2WithCommas = roundedM2.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const m2Formatted = `${m2WithCommas} m²`;

  const ha = calculateAreaHa(safeArea);
  const haFormatted = `${ha.toFixed(2)} ha`;
  const primaryLabel = `${m2Formatted} (${haFormatted})`;
  const exceedsMaxLimit = areaM2 > MAX_SITE_AREA_M2;

  return {
    m2Formatted,
    haFormatted,
    primaryLabel,
    exceedsMaxLimit,
  };
}

/**
 * Computes the centroid of a polygon feature as `{ lon, lat }`.
 */
export function getPolygonCentroid(feature: GeoJSON.Feature<GeoJSON.Polygon>): {
  lon: number;
  lat: number;
} {
  const centerFeature = centroid(feature);
  const coords = centerFeature.geometry.coordinates;
  return {
    lon: coords[0] ?? 0,
    lat: coords[1] ?? 0,
  };
}

/**
 * Computes the bounding box `[minLon, minLat, maxLon, maxLat]` of a polygon feature.
 */
export function getPolygonBBox(
  feature: GeoJSON.Feature<GeoJSON.Polygon>,
): [number, number, number, number] {
  const b = bbox(feature);
  return [b[0], b[1], b[2], b[3]];
}

/**
 * Degrees per metre north–south and east–west at a latitude, using WGS84 ellipsoidal radii of
 * curvature ($R_M$ and $R_N$) normalized to Turf's authalic spherical radius, so geodesic areas
 * of shapes built with it match their metric dimensions within ±0.1%.
 */
function degreesPerMetre(centerLat: number): { lat: number; lon: number } {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;

  const phi = (centerLat * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const denom = 1 - e2 * sinPhi * sinPhi;

  // WGS84 meridional (R_M) and prime-vertical (R_N) radii of curvature
  const rM = (a * (1 - e2)) / Math.pow(denom, 1.5);
  const rN = a / Math.sqrt(denom);

  // Align local Gaussian curvature radius with Turf's spherical earthRadius while preserving WGS84 aspect ratio
  const authalicScale = earthRadius / Math.sqrt(rM * rN);
  const toDeg = 180 / Math.PI;
  return { lat: toDeg / (rM * authalicScale), lon: toDeg / (rN * authalicScale * cosPhi) };
}

/**
 * Creates an axis-aligned rectangle polygon centred on `(centerLon, centerLat)`
 * with dimensions `widthM × heightM` meters (see `degreesPerMetre`).
 */
export function createMetricRectanglePolygon(
  centerLon: number,
  centerLat: number,
  widthM: number,
  heightM: number,
): GeoJSON.Feature<GeoJSON.Polygon> {
  const deg = degreesPerMetre(centerLat);
  const halfHeightDeg = (heightM / 2) * deg.lat;
  const halfWidthDeg = (widthM / 2) * deg.lon;

  const minLon = centerLon - halfWidthDeg;
  const maxLon = centerLon + halfWidthDeg;
  const minLat = centerLat - halfHeightDeg;
  const maxLat = centerLat + halfHeightDeg;

  return polygon([
    [
      [minLon, minLat],
      [maxLon, minLat],
      [maxLon, maxLat],
      [minLon, maxLat],
      [minLon, minLat],
    ],
  ]);
}

/**
 * Creates a circle (width = depth) or ellipse polygon centred on `(centerLon, centerLat)`,
 * `widthM` east–west by `depthM` north–south. The polygon's radii are enlarged slightly so its
 * area equals the true ellipse area, π/4 · width · depth.
 */
export function createMetricEllipsePolygon(
  centerLon: number,
  centerLat: number,
  widthM: number,
  depthM: number,
  segments = 64,
): GeoJSON.Feature<GeoJSON.Polygon> {
  const deg = degreesPerMetre(centerLat);
  const step = (2 * Math.PI) / segments;
  const areaFix = Math.sqrt(step / Math.sin(step));
  const rx = (widthM / 2) * areaFix * deg.lon;
  const ry = (depthM / 2) * areaFix * deg.lat;
  const ring: [number, number][] = [];
  for (let i = 0; i < segments; i++) {
    ring.push([centerLon + rx * Math.cos(i * step), centerLat + ry * Math.sin(i * step)]);
  }
  ring.push(ring[0] as [number, number]);
  return polygon([ring]);
}

export type ExactShape = 'rectangle' | 'circle';

/** Area in m² of an exact site shape: width × depth, or π/4 · width · depth for a circle. */
export function exactShapeAreaM2(shape: ExactShape, widthM: number, depthM: number): number {
  if (!(widthM > 0) || !(depthM > 0)) return 0;
  return shape === 'circle' ? (Math.PI / 4) * widthM * depthM : widthM * depthM;
}
