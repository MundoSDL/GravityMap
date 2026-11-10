// src/geo/jordan.ts
import proj4 from 'proj4';
import type { BuildingProps, BuildingUse, HeightSource } from '../model/types';

/**
 * Official EPSG code and Proj4 definition for Jordan Transverse Mercator (JTM — EPSG:28193).
 * Central Meridian 37° E, Latitude of Origin 32.5° N, Scale Factor 0.9998,
 * False Easting 500,000 m, False Northing -3,000,000 m, International 1924 Ellipsoid.
 */
export const JTM_EPSG = 'EPSG:28193' as const;

export const JTM_PROJ4_DEF =
  '+proj=tmerc +lat_0=32.5 +lon_0=37 +k=0.9998 +x_0=500000 +y_0=-3000000 +ellps=intl +towgs84=-86,-98,-119,0,0,0,0 +units=m +no_defs';

if (!proj4.defs(JTM_EPSG)) {
  proj4.defs(JTM_EPSG, JTM_PROJ4_DEF);
}

export interface JtmCoordinates {
  easting: number;
  northing: number;
  epsg: 'EPSG:28193';
}

export interface JordanBuildingHeightDefault {
  height_m: number;
  floors: number;
  typologyLabel: string;
}

/**
 * Checks whether a `[lat, lon]` coordinate lies within the geographic bounding box of the
 * Hashemite Kingdom of Jordan (`lat: 29.1° N .. 33.4° N`, `lon: 34.8° E .. 39.35° E`),
 * covering Amman, Irbid, Zarqa, Madaba, Salt, Jerash, Petra, and Aqaba.
 */
export function isLocationInJordan(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= 29.1 &&
    lat <= 33.4 &&
    lon >= 34.8 &&
    lon <= 39.35
  );
}

/**
 * Projects WGS84 `(lon, lat)` coordinates into Jordan Transverse Mercator (`EPSG:28193`)
 * in meters (`easting`, `northing`).
 * Note: In `proj4`, when `+lat_0` is non-zero (`32.5° N`), `y_0` is applied relative to `lat_0`.
 * Standard Jordanian cadastral JTM northing adds the meridional arc from the equator to `32.5° N`
 * (`3,596,269.66 m`) so Amman reads `~397,700 E, ~535,600 N` (`1,135,600 N` in Palestine Belt).
 */
export function wgs84ToJtm(lon: number, lat: number): JtmCoordinates {
  if (!proj4.defs(JTM_EPSG)) {
    proj4.defs(JTM_EPSG, JTM_PROJ4_DEF);
  }
  const projected = proj4('WGS84', JTM_EPSG, [lon, lat]);
  const rawEasting = projected[0] ?? 0;
  const rawNorthing = (projected[1] ?? 0) + 3_596_269.66;
  const easting = Math.round(rawEasting * 100) / 100;
  const northing = Math.round(rawNorthing * 100) / 100;

  return {
    easting,
    northing,
    epsg: JTM_EPSG,
  };
}

/**
 * Formats WGS84 `(lon, lat)` as a human-readable Jordan Transverse Mercator string
 * (e.g., `"JTM 397420E, 939510N"`).
 */
export function formatJtmCoords(lon: number, lat: number): string {
  const { easting, northing } = wgs84ToJtm(lon, lat);
  return `JTM ${Math.round(easting)}E, ${Math.round(northing)}N`;
}

/**
 * Resolves realistic Jordanian / Greater Amman Municipality (GAM) building height defaults
 * when a building in Jordan lacks measured lidar/OSM height or floor count
 * (`height_source === 'class_default' | 'global_default'`).
 *
 * Typologies follow Greater Amman Municipality (GAM) zoning regulations:
 * - Residential (`Sakani A / B / C / D` apartment blocks): 4 floors + stair/roof parapet = `14.5 m`
 * - Commercial / Mixed-Use (`Tijari` corridors & boulevards): 5–6 floors = `19.5 m`
 * - Public / Education / Religious (ministries, schools, mosques): `13.0 m`
 * - Industrial / Warehouses (`Sina'i`): `9.0 m`
 */
export function resolveJordanBuildingHeightDefault(
  use: BuildingUse | undefined,
  heightSource?: HeightSource,
  currentHeightM?: number,
): JordanBuildingHeightDefault {
  if (
    (heightSource === 'measured' || heightSource === 'floors') &&
    typeof currentHeightM === 'number' &&
    currentHeightM > 0
  ) {
    return {
      height_m: currentHeightM,
      floors: Math.max(1, Math.round(currentHeightM / 3.2)),
      typologyLabel: 'Measured / Floors',
    };
  }

  switch (use) {
    case 'commercial':
      return {
        height_m: 19.5,
        floors: 6,
        typologyLabel: 'Amman Tijari Commercial / Mixed-Use (6F)',
      };
    case 'public':
    case 'education':
    case 'religious':
      return {
        height_m: 13.0,
        floors: 4,
        typologyLabel: 'Jordanian Civic / Institutional (4F)',
      };
    case 'industrial':
    case 'transport':
    case 'agricultural':
      return {
        height_m: 9.0,
        floors: 2,
        typologyLabel: 'Jordanian Industrial / Warehouse',
      };
    case 'other':
      return {
        height_m: 4.5,
        floors: 1,
        typologyLabel: 'Service / Auxiliary Structure',
      };
    case 'residential':
    case 'unknown':
    default:
      return {
        height_m: 14.5,
        floors: 4,
        typologyLabel: 'Amman Sakani A–D Limestone Apartment Block (4F + Roof)',
      };
  }
}

/**
 * Returns the effective building height in meters, applying Jordanian GAM zoning typology
 * defaults when the site is in Jordan and the building only has a generic class or global default.
 */
export function getEffectiveBuildingHeightForSite(
  props: BuildingProps,
  originLat: number,
  originLon: number,
): number {
  if (
    isLocationInJordan(originLat, originLon) &&
    (props.height_source === 'class_default' || props.height_source === 'global_default')
  ) {
    // Keep small sheds/garages (<= 3.5 m) at their low utility height
    if (props.height_m <= 3.5) {
      return props.height_m;
    }
    return resolveJordanBuildingHeightDefault(
      props.use,
      props.height_source,
      props.height_m,
    ).height_m;
  }
  return props.height_m;
}
