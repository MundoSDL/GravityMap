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
 * Creates a metric WGS84 rectangle Polygon feature centered at `(centerLon, centerLat)`
 * with dimensions `widthM × heightM` meters using WGS84 ellipsoidal radii of curvature
 * ($R_M$ and $R_N$) normalized to Turf's authalic spherical radius so geodesic area
 * calculations match exact metric dimensions within ±0.1%.
 */
export function createMetricRectanglePolygon(
  centerLon: number,
  centerLat: number,
  widthM: number,
  heightM: number,
): GeoJSON.Feature<GeoJSON.Polygon> {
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
  const effectiveRM = rM * authalicScale;
  const effectiveRN = rN * authalicScale;

  const halfHeightDeg = ((heightM / 2) / effectiveRM) * (180 / Math.PI);
  const halfWidthDeg = ((widthM / 2) / (effectiveRN * cosPhi)) * (180 / Math.PI);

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
