// src/geo/site-buffer.ts
// Site context-buffer helpers. Kept apart from projection.ts because
// @turf/buffer pulls in jsts (~55 KB gzipped); only workers, exporters and
// async main-thread paths import this module, so it stays out of the initial bundle.
import { bbox } from '@turf/bbox';
import { booleanIntersects } from '@turf/boolean-intersects';
import { buffer } from '@turf/buffer';

/**
 * Creates a buffered boundary polygon (default 100 m context buffer) and returns
 * both the buffered polygon and its `[minLon, minLat, maxLon, maxLat]` bounding box.
 */
export function createBufferedBoundary(
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
  bufferMeters: number = 100,
): {
  bufferedPolygon: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
  bbox: [number, number, number, number];
} {
  let bufferedPolygon: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> = boundary;

  if (bufferMeters > 0) {
    const bufferedResult = buffer(boundary, bufferMeters, { units: 'meters' });
    if (bufferedResult && bufferedResult.geometry) {
      bufferedPolygon = bufferedResult;
    }
  }

  const rawBbox = bbox(bufferedPolygon);
  return {
    bufferedPolygon,
    bbox: [rawBbox[0], rawBbox[1], rawBbox[2], rawBbox[3]],
  };
}

/**
 * Checks whether a GeoJSON feature intersects the site + context buffer envelope.
 * Falls back to bounding-box overlap if `@turf/boolean-intersects` throws on degenerate rings.
 */
export function featureIntersectsSite(
  feature: GeoJSON.Feature,
  siteEnvelope: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>,
): boolean {
  if (!feature || !feature.geometry) {
    return false;
  }

  try {
    return booleanIntersects(feature, siteEnvelope);
  } catch {
    try {
      const fBox = bbox(feature);
      const sBox = bbox(siteEnvelope);
      const disjoint =
        fBox[2] < sBox[0] || fBox[0] > sBox[2] || fBox[3] < sBox[1] || fBox[1] > sBox[3];
      return !disjoint;
    } catch {
      return false;
    }
  }
}
