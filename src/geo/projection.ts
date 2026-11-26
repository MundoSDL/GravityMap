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
