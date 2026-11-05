import { bbox } from '@turf/bbox';
import { booleanIntersects } from '@turf/boolean-intersects';
import { buffer } from '@turf/buffer';
import { centroid } from '@turf/centroid';
import proj4 from 'proj4';

export interface UtmOrigin {
  lon: number;
  lat: number;
  utmEpsg: string;
  easting: number;
  northing: number;
}

/**
 * Resolves and registers the Proj4 definition string for a UTM EPSG code
 * (`EPSG:32601`..`EPSG:32660` for northern hemisphere, `EPSG:32701`..`EPSG:32760` for southern).
 */
export function getUtmProjDef(utmEpsg: string): string {
  const match = /^EPSG:32([67])(\d{2})$/.exec(utmEpsg.trim());
  if (!match) {
    throw new Error(`Unsupported UTM EPSG code: ${utmEpsg}`);
  }
  const hemisphereDigit = match[1];
  const zoneStr = match[2];
  const zone = Number.parseInt(zoneStr ?? '32', 10);
  const isNorth = hemisphereDigit === '6';
  const projDef = `+proj=utm +zone=${zone} ${isNorth ? '' : '+south '}+datum=WGS84 +units=m +no_defs`;

  if (!proj4.defs(utmEpsg)) {
    proj4.defs(utmEpsg, projDef);
  }
  return projDef;
}

/**
 * Computes the local metric UTM origin for a given site boundary polygon.
 * Origin easting and northing are rounded to the nearest integer meter per Section 6.5.
 */
export function computeUtmOrigin(boundary: GeoJSON.Feature<GeoJSON.Polygon>): UtmOrigin {
  const center = centroid(boundary);
  const coords = center.geometry.coordinates;
  const lon = coords[0] ?? 0;
  const lat = coords[1] ?? 0;

  const rawZone = Math.floor((lon + 180) / 6) + 1;
  const zone = Math.max(1, Math.min(60, rawZone));
  const isNorth = lat >= 0;
  const zonePadded = String(zone).padStart(2, '0');
  const utmEpsg = isNorth ? `EPSG:326${zonePadded}` : `EPSG:327${zonePadded}`;

  const projDef = getUtmProjDef(utmEpsg);
  const projected = proj4('WGS84', projDef, [lon, lat]);
  const easting = Math.round(projected[0] ?? 0);
  const northing = Math.round(projected[1] ?? 0);

  return {
    lon,
    lat,
    utmEpsg,
    easting,
    northing,
  };
}

/**
 * Converts WGS84 `[lon, lat]` coordinates to local metric `[x, y]` in meters
 * relative to the site's UTM origin.
 */
export function wgs84ToLocalMeters(
  lon: number,
  lat: number,
  origin: { utmEpsg: string; easting: number; northing: number },
): [number, number] {
  const projDef = getUtmProjDef(origin.utmEpsg);
  const projected = proj4('WGS84', projDef, [lon, lat]);
  const utmEasting = projected[0] ?? 0;
  const utmNorthing = projected[1] ?? 0;
  return [utmEasting - origin.easting, utmNorthing - origin.northing];
}

/**
 * Converts local metric `[x, y]` coordinates (in meters relative to the site's UTM origin)
 * back to WGS84 `[lon, lat]`.
 */
export function localMetersToWgs84(
  x: number,
  y: number,
  origin: { utmEpsg: string; easting: number; northing: number },
): [number, number] {
  const projDef = getUtmProjDef(origin.utmEpsg);
  const utmEasting = x + origin.easting;
  const utmNorthing = y + origin.northing;
  const wgs84 = proj4(projDef, 'WGS84', [utmEasting, utmNorthing]);
  return [wgs84[0] ?? 0, wgs84[1] ?? 0];
}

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
