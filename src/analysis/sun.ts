// src/analysis/sun.ts
import tzlookup from '@photostructure/tz-lookup';
import { contours } from 'd3-contour';
import * as polygonClippingNamespace from 'polygon-clipping';
import * as SunCalc from 'suncalc';
import {
  createBufferedBoundary,
  localMetersToWgs84,
  wgs84ToLocalMeters,
} from '../geo/projection';
import type { BuildingProps, SiteModel, SunAnalysis } from '../model/types';

type PolygonClippingModule = typeof polygonClippingNamespace & {
  default?: typeof polygonClippingNamespace;
};

const polygonClipping: typeof polygonClippingNamespace =
  (polygonClippingNamespace as PolygonClippingModule).default ?? polygonClippingNamespace;

export type SolarPresetId =
  | 'spring_equinox'
  | 'summer_solstice'
  | 'autumn_equinox'
  | 'winter_solstice';

export interface SolarPreset {
  id: SolarPresetId;
  label: string;
  shortLabel: string;
  month: number; // 1-12
  day: number; // 1-31
}

export const SOLAR_DATE_PRESETS: readonly SolarPreset[] = [
  {
    id: 'spring_equinox',
    label: 'Spring Equinox (Mar 20)',
    shortLabel: 'Mar 20',
    month: 3,
    day: 20,
  },
  {
    id: 'summer_solstice',
    label: 'Summer Solstice (Jun 21)',
    shortLabel: 'Jun 21',
    month: 6,
    day: 21,
  },
  {
    id: 'autumn_equinox',
    label: 'Autumn Equinox (Sep 22)',
    shortLabel: 'Sep 22',
    month: 9,
    day: 22,
  },
  {
    id: 'winter_solstice',
    label: 'Winter Solstice (Dec 21)',
    shortLabel: 'Dec 21',
    month: 12,
    day: 21,
  },
] as const;

export interface SolarPositionResult {
  utcDate: Date;
  ianaTimezone: string;
  altitude_rad: number;
  altitude_deg: number;
  azimuth_rad: number; // suncalc classic azimuth (from south, +west)
  bearing_rad: number; // north-based clockwise [0, 2π)
  bearing_deg: number; // north-based clockwise [0, 360)
  isDaylight: boolean; // altitude_deg > 0
  shadowLengthFor10m_m: number; // 0 if !isDaylight, else min(500, 10 / tan(altitude_rad))
}

export interface SunHoursBandProps {
  layer: 'sunhours';
  id: string;
  minHours: number;
  maxHours: number;
  label: string;
}

export interface SunPathPoint {
  minutesFromMidnight: number;
  altitude_deg: number;
  bearing_deg: number;
  /** Stereographic polar X in [-1, 1] where +X is East: r * sin(bearing_rad), r = cos(alt)/(1 + sin(alt)) */
  stereoX: number;
  /** Stereographic polar Y in [-1, 1] where +Y is North: r * cos(bearing_rad) */
  stereoY: number;
}

export interface SunPathTrack {
  id: string;
  label: string;
  dateIso: string;
  points: SunPathPoint[];
  hourlyPoints: Array<SunPathPoint & { hour: number }>;
}

export interface SunPathDiagramData {
  lat: number;
  lon: number;
  ianaTimezone: string;
  tracks: {
    summerSolstice: SunPathTrack;
    equinox: SunPathTrack;
    winterSolstice: SunPathTrack;
    activeDate: SunPathTrack;
  };
  activePosition: (SolarPositionResult & { stereoX: number; stereoY: number }) | null;
}

const DEG_TO_RAD = Math.PI / 180;
const TWO_PI = 2 * Math.PI;
const MAX_SHADOW_LENGTH_M = 500;
const MAX_SUN_GRID_DIMENSION = 360;

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(ianaTimezone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(ianaTimezone);
  if (cached) {
    return cached;
  }
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: ianaTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  formatterCache.set(ianaTimezone, formatter);
  return formatter;
}

function getLocalWallParts(
  utcInstant: Date,
  ianaTimezone: string,
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  try {
    const parts = getFormatter(ianaTimezone).formatToParts(utcInstant);
    let year = utcInstant.getUTCFullYear();
    let month = utcInstant.getUTCMonth() + 1;
    let day = utcInstant.getUTCDate();
    let hour = utcInstant.getUTCHours();
    let minute = utcInstant.getUTCMinutes();
    let second = utcInstant.getUTCSeconds();

    for (const part of parts) {
      const val = Number.parseInt(part.value, 10);
      if (Number.isNaN(val)) continue;
      switch (part.type) {
        case 'year':
          year = val;
          break;
        case 'month':
          month = val;
          break;
        case 'day':
          day = val;
          break;
        case 'hour':
          hour = val === 24 ? 0 : val;
          break;
        case 'minute':
          minute = val;
          break;
        case 'second':
          second = val;
          break;
      }
    }

    return { year, month, day, hour, minute, second };
  } catch {
    return {
      year: utcInstant.getUTCFullYear(),
      month: utcInstant.getUTCMonth() + 1,
      day: utcInstant.getUTCDate(),
      hour: utcInstant.getUTCHours(),
      minute: utcInstant.getUTCMinutes(),
      second: utcInstant.getUTCSeconds(),
    };
  }
}

/**
 * Returns the timezone offset in milliseconds (positive East of UTC, e.g. +7_200_000 for CEST)
 * at a given UTC instant.
 */
function getTimezoneOffsetMs(utcInstant: Date, ianaTimezone: string): number {
  const p = getLocalWallParts(utcInstant, ianaTimezone);
  const wallAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const instantSecMs = Math.floor(utcInstant.getTime() / 1000) * 1000;
  return wallAsUtcMs - instantSecMs;
}

/**
 * Resolves the IANA timezone identifier (e.g. `'Europe/Berlin'`) for `(lat, lon)`.
 */
export function resolveSiteTimezone(lat: number, lon: number): string {
  try {
    const zone = tzlookup(lat, lon);
    return typeof zone === 'string' && zone.length > 0 ? zone : 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Converts a local wall-clock date/time at `(lat, lon)` to a UTC `Date`
 * using the site's IANA timezone and `Intl.DateTimeFormat` (handling DST transitions).
 */
export function localTimeToUtcDate(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  lat: number,
  lon: number,
): { utcDate: Date; ianaTimezone: string } {
  const ianaTimezone = resolveSiteTimezone(lat, lon);
  const wholeMinutes = Math.floor(minutes);
  const seconds = Math.round((minutes - wholeMinutes) * 60);
  const targetWallMs = Date.UTC(year, month - 1, day, hours, wholeMinutes, seconds, 0);

  const firstGuess = new Date(targetWallMs);
  const offset1 = getTimezoneOffsetMs(firstGuess, ianaTimezone);
  const secondGuess = new Date(targetWallMs - offset1);
  const offset2 = getTimezoneOffsetMs(secondGuess, ianaTimezone);

  return {
    utcDate: new Date(targetWallMs - offset2),
    ianaTimezone,
  };
}

/**
 * Computes the local solar noon on `(year, month, day)` at `(lat, lon)`,
 * returning both the UTC `Date` of solar noon and the local minutes from midnight.
 */
export function getLocalSolarNoonMinutes(
  year: number,
  month: number,
  day: number,
  lat: number,
  lon: number,
): { minutesFromMidnight: number; utcDate: Date; ianaTimezone: string } {
  const { utcDate: approxLocalNoon, ianaTimezone } = localTimeToUtcDate(
    year,
    month,
    day,
    12,
    0,
    lat,
    lon,
  );
  const offsetMinutes = Math.round(
    getTimezoneOffsetMs(approxLocalNoon, ianaTimezone) / 60000,
  );
  const times = SunCalc.getTimes(approxLocalNoon, lat, lon, 0, offsetMinutes);
  const solarNoonUtc =
    times.solarNoon instanceof Date && !Number.isNaN(times.solarNoon.getTime())
      ? times.solarNoon
      : approxLocalNoon;

  const parts = getLocalWallParts(solarNoonUtc, ianaTimezone);
  const minutesFromMidnight = Math.round(
    parts.hour * 60 + parts.minute + parts.second / 60,
  );

  return {
    minutesFromMidnight,
    utcDate: solarNoonUtc,
    ianaTimezone,
  };
}

/**
 * Computes solar altitude and compass bearing at `utcDate` for `(lat, lon)`.
 * Note: `suncalc` v2 (`2.1.2`) returns `altitude` and north-based clockwise `azimuth` in degrees.
 * We also populate `azimuth_rad` (south-based clockwise radians `[-π, π)`) so the classic
 * conversion `((azimuth_rad + π) mod 2π)` matches `bearing_rad`.
 */
export function computeSolarPosition(
  utcDate: Date,
  lat: number,
  lon: number,
): SolarPositionResult {
  const ianaTimezone = resolveSiteTimezone(lat, lon);
  const rawPos = SunCalc.getPosition(utcDate, lat, lon);

  const altitude_deg = rawPos.altitude;
  const altitude_rad = altitude_deg * DEG_TO_RAD;

  // suncalc v2 returns azimuth in degrees clockwise from north [0, 360)
  const bearing_deg = ((rawPos.azimuth % 360) + 360) % 360;
  const bearing_rad = ((bearing_deg * DEG_TO_RAD) % TWO_PI + TWO_PI) % TWO_PI;

  // Classic south-based azimuth in radians [-π, π) where 0 = South, +π/2 = West:
  const azimuth_rad = bearing_rad - Math.PI;

  const isDaylight = altitude_deg > 0;
  const tanAlt = Math.tan(altitude_rad);
  const shadowLengthFor10m_m =
    isDaylight && tanAlt > 1e-6 ? Math.min(MAX_SHADOW_LENGTH_M, 10 / tanAlt) : 0;

  return {
    utcDate,
    ianaTimezone,
    altitude_rad,
    altitude_deg,
    azimuth_rad,
    bearing_rad,
    bearing_deg,
    isDaylight,
    shadowLengthFor10m_m,
  };
}

interface LocalShadowPiece {
  multiPoly: polygonClippingNamespace.MultiPolygon;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function updateBboxWithPt(
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  x: number,
  y: number,
): void {
  if (x < bbox.minX) bbox.minX = x;
  if (y < bbox.minY) bbox.minY = y;
  if (x > bbox.maxX) bbox.maxX = x;
  if (y > bbox.maxY) bbox.maxY = y;
}

function closeLocalRing(
  pts: Array<polygonClippingNamespace.Pair>,
): polygonClippingNamespace.Ring {
  if (pts.length === 0) {
    return [];
  }
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  if (Math.abs(first[0] - last[0]) > 1e-7 || Math.abs(first[1] - last[1]) > 1e-7) {
    return [...pts, [first[0], first[1]]];
  }
  return pts;
}

function buildFallbackBoxMultiPolygon(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): polygonClippingNamespace.MultiPolygon {
  return [
    [
      [
        [minX, minY],
        [maxX, minY],
        [maxX, maxY],
        [minX, maxY],
        [minX, minY],
      ],
    ],
  ];
}

function unionMultiPolygonsTree(
  items: polygonClippingNamespace.MultiPolygon[],
): polygonClippingNamespace.MultiPolygon {
  if (items.length === 0) {
    return [];
  }
  if (items.length === 1) {
    return items[0]!;
  }

  let currentLevel = items;
  const CHUNK_SIZE = 16;

  while (currentLevel.length > 1) {
    const nextLevel: polygonClippingNamespace.MultiPolygon[] = [];
    for (let i = 0; i < currentLevel.length; i += CHUNK_SIZE) {
      const slice = currentLevel.slice(i, i + CHUNK_SIZE);
      if (slice.length === 1) {
        nextLevel.push(slice[0]!);
        continue;
      }
      try {
        const merged = polygonClipping.union(slice[0]!, ...slice.slice(1));
        nextLevel.push(merged);
      } catch {
        // Fallback: pairwise union with fallback to concatenation if an item has self-intersection
        let acc = slice[0]!;
        for (let j = 1; j < slice.length; j += 1) {
          const item = slice[j]!;
          try {
            acc = polygonClipping.union(acc, item);
          } catch {
            acc = [...acc, ...item];
          }
        }
        nextLevel.push(acc);
      }
    }
    currentLevel = nextLevel;
  }

  return currentLevel[0] ?? [];
}

/**
 * Computes a building's extruded shadow in local UTM meters (`+X` East, `+Y` North)
 * along with its axis-aligned local bounding box.
 */
function computeBuildingShadowLocal(
  building: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>,
  origin: SiteModel['origin'],
  tanAlt: number,
  ux: number,
  uy: number,
): LocalShadowPiece | null {
  if (!building || !building.geometry) {
    return null;
  }

  const height_m = Number(building.properties?.height_m ?? 0);
  const min_height_m = Math.max(0, Number(building.properties?.min_height_m ?? 0));
  const effectiveHeight = height_m - min_height_m;

  if (!Number.isFinite(effectiveHeight) || effectiveHeight <= 0 || tanAlt <= 1e-6) {
    return null;
  }

  const shadowLen = Math.min(MAX_SHADOW_LENGTH_M, effectiveHeight / tanAlt);
  if (shadowLen <= 1e-3) {
    return null;
  }

  const baseShiftLen =
    min_height_m > 0 ? Math.min(MAX_SHADOW_LENGTH_M, min_height_m / tanAlt) : 0;
  const baseDx = baseShiftLen * ux;
  const baseDy = baseShiftLen * uy;

  const dx = shadowLen * ux;
  const dy = shadowLen * uy;

  const rawPolygons: GeoJSON.Position[][][] =
    building.geometry.type === 'Polygon'
      ? [building.geometry.coordinates]
      : building.geometry.coordinates;

  const piecesToUnion: polygonClippingNamespace.MultiPolygon[] = [];
  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };

  for (const poly of rawPolygons) {
    const localRings: polygonClippingNamespace.Polygon = [];

    for (const ring of poly) {
      if (!ring || ring.length < 3) continue;
      const shiftedPts: Array<polygonClippingNamespace.Pair> = [];

      for (const coord of ring) {
        const lon = coord[0];
        const lat = coord[1];
        if (typeof lon !== 'number' || typeof lat !== 'number') continue;
        const [lx, ly] = wgs84ToLocalMeters(lon, lat, origin);
        const sx = lx + baseDx;
        const sy = ly + baseDy;
        shiftedPts.push([sx, sy]);
        updateBboxWithPt(bounds, sx, sy);
        updateBboxWithPt(bounds, sx + dx, sy + dy);
      }

      const closedRing = closeLocalRing(shiftedPts);
      if (closedRing.length >= 4) {
        localRings.push(closedRing);

        // Build swept parallelogram quad for each edge of the ring
        for (let i = 0; i < closedRing.length - 1; i += 1) {
          const p1 = closedRing[i]!;
          const p2 = closedRing[i + 1]!;
          const ex = p2[0] - p1[0];
          const ey = p2[1] - p1[1];
          const edgeLen = Math.hypot(ex, ey);
          if (edgeLen < 1e-3) {
            continue;
          }
          const cross = ex * dy - ey * dx;
          const perpWidth = Math.abs(cross) / Math.max(edgeLen, shadowLen);

          // Skip degenerate/sliver quads thinner than 1 cm perpendicular to ray
          if (perpWidth < 1e-2) {
            continue;
          }

          const q1: polygonClippingNamespace.Pair = [p1[0] + dx, p1[1] + dy];
          const q2: polygonClippingNamespace.Pair = [p2[0] + dx, p2[1] + dy];

          const quadRing: polygonClippingNamespace.Ring =
            cross > 0 ? [p1, p2, q2, q1, p1] : [p1, q1, q2, p2, p1];

          piecesToUnion.push([[quadRing]]);
        }
      }
    }

    if (localRings.length > 0) {
      piecesToUnion.unshift([localRings]);
    }
  }

  if (piecesToUnion.length === 0 || !Number.isFinite(bounds.minX)) {
    return null;
  }

  const unioned = unionMultiPolygonsTree(piecesToUnion);
  if (unioned.length > 0) {
    return {
      multiPoly: unioned,
      ...bounds,
    };
  }

  return {
    multiPoly:
      piecesToUnion[0] ??
      buildFallbackBoxMultiPolygon(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY),
    ...bounds,
  };
}

function localMultiPolygonToWgs84(
  multiPoly: polygonClippingNamespace.MultiPolygon,
  origin: SiteModel['origin'],
): GeoJSON.Position[][][] {
  return multiPoly.map((poly) =>
    poly.map((ring) =>
      ring.map((pt) => localMetersToWgs84(pt[0], pt[1], origin)),
    ),
  );
}

/**
 * Computes the unioned ground shadow `MultiPolygon` for a single building in WGS84 coordinates.
 * Returns `null` when the sun is at or below the horizon (`altitude_rad <= 0`) or building height <= 0.
 */
export function computeBuildingShadowPolygon(
  building: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>,
  origin: SiteModel['origin'],
  altitude_rad: number,
  bearing_rad: number,
): GeoJSON.Feature<GeoJSON.MultiPolygon> | null {
  if (!Number.isFinite(altitude_rad) || altitude_rad <= 0) {
    return null;
  }

  const tanAlt = Math.tan(altitude_rad);
  const ux = -Math.sin(bearing_rad);
  const uy = -Math.cos(bearing_rad);

  const piece = computeBuildingShadowLocal(building, origin, tanAlt, ux, uy);
  if (!piece || piece.multiPoly.length === 0) {
    return null;
  }

  return {
    type: 'Feature',
    id: `shadow:${building.properties?.id ?? building.id ?? 'building'}`,
    properties: {
      layer: 'shadow',
      buildingId: building.properties?.id ?? building.id ?? '',
    },
    geometry: {
      type: 'MultiPolygon',
      coordinates: localMultiPolygonToWgs84(piece.multiPoly, origin),
    },
  };
}

function bboxesOverlap(a: LocalShadowPiece, b: LocalShadowPiece): boolean {
  return !(
    a.maxX < b.minX - 1e-3 ||
    a.minX > b.maxX + 1e-3 ||
    a.maxY < b.minY - 1e-3 ||
    a.minY > b.maxY + 1e-3
  );
}

/**
 * Partitions building shadow pieces into connected components of overlapping bounding boxes.
 * Shadows in distinct connected components are guaranteed to be spatially disjoint, so their
 * boolean union is simply the concatenation of each component's unioned MultiPolygon.
 */
function clusterShadowPiecesByBbox(
  pieces: LocalShadowPiece[],
): Array<polygonClippingNamespace.MultiPolygon[]> {
  const n = pieces.length;
  if (n === 0) return [];
  if (n === 1) return [[pieces[0]!.multiPoly]];

  // Sort by minX for sweep-line early exit
  const sorted = [...pieces].sort((a, b) => a.minX - b.minX);
  const visited = new Uint8Array(n);
  const clusters: Array<polygonClippingNamespace.MultiPolygon[]> = [];
  const queue: number[] = [];

  for (let i = 0; i < n; i += 1) {
    if (visited[i]) continue;
    visited[i] = 1;
    queue.length = 0;
    queue.push(i);

    const cluster: polygonClippingNamespace.MultiPolygon[] = [];

    while (queue.length > 0) {
      const currIdx = queue.pop()!;
      const curr = sorted[currIdx]!;
      cluster.push(curr.multiPoly);

      // Scan forward while b.minX <= curr.maxX
      for (let j = currIdx + 1; j < n; j += 1) {
        const candidate = sorted[j]!;
        if (candidate.minX > curr.maxX + 1e-3) {
          break;
        }
        if (!visited[j] && bboxesOverlap(curr, candidate)) {
          visited[j] = 1;
          queue.push(j);
        }
      }

      // Scan backward for any earlier piece whose maxX >= curr.minX
      for (let j = currIdx - 1; j >= 0; j -= 1) {
        if (visited[j]) continue;
        const candidate = sorted[j]!;
        if ( bboxesOverlap(curr, candidate)) {
          visited[j] = 1;
          queue.push(j);
        }
      }
    }

    clusters.push(cluster);
  }

  return clusters;
}

function geometryToLocalMultiPolygon(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  origin: SiteModel['origin'],
): {
  multiPoly: polygonClippingNamespace.MultiPolygon;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const rawPolys: GeoJSON.Position[][][] =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;

  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };

  const multiPoly: polygonClippingNamespace.MultiPolygon = [];

  for (const poly of rawPolys) {
    const localPoly: polygonClippingNamespace.Polygon = [];
    for (const ring of poly) {
      const pts: Array<polygonClippingNamespace.Pair> = [];
      for (const coord of ring) {
        const lon = coord[0];
        const lat = coord[1];
        if (typeof lon !== 'number' || typeof lat !== 'number') continue;
        const [lx, ly] = wgs84ToLocalMeters(lon, lat, origin);
        pts.push([lx, ly]);
        updateBboxWithPt(bounds, lx, ly);
      }
      const closed = closeLocalRing(pts);
      if (closed.length >= 4) {
        localPoly.push(closed);
      }
    }
    if (localPoly.length > 0) {
      multiPoly.push(localPoly);
    }
  }

  return { multiPoly, ...bounds };
}

/**
 * Computes the union of all building shadows across the site, clipped to the buffered site boundary.
 * Returns `[]` when `altitude_rad <= 0` or no shadows are cast.
 */
export function computeSiteShadows(
  buildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>>,
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
  origin: SiteModel['origin'],
  contextBuffer_m: number,
  altitude_rad: number,
  bearing_rad: number,
): Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>> {
  if (!Number.isFinite(altitude_rad) || altitude_rad <= 0 || buildings.length === 0) {
    return [];
  }

  const tanAlt = Math.tan(altitude_rad);
  if (tanAlt <= 1e-6) {
    return [];
  }

  const ux = -Math.sin(bearing_rad);
  const uy = -Math.cos(bearing_rad);

  const { bufferedPolygon } = createBufferedBoundary(boundary, contextBuffer_m);
  const clipEnv = geometryToLocalMultiPolygon(bufferedPolygon.geometry, origin);

  const pieces: LocalShadowPiece[] = [];
  for (const building of buildings) {
    const piece = computeBuildingShadowLocal(building, origin, tanAlt, ux, uy);
    if (!piece) continue;
    // Skip shadows completely outside the buffered boundary bbox
    if (
      piece.maxX < clipEnv.minX ||
      piece.minX > clipEnv.maxX ||
      piece.maxY < clipEnv.minY ||
      piece.minY > clipEnv.maxY
    ) {
      continue;
    }
    pieces.push(piece);
  }

  if (pieces.length === 0) {
    return [];
  }

  const clusters = clusterShadowPiecesByBbox(pieces);
  const allUnionedPolygons: polygonClippingNamespace.MultiPolygon = [];

  for (const cluster of clusters) {
    const mergedCluster = unionMultiPolygonsTree(cluster);
    for (const poly of mergedCluster) {
      allUnionedPolygons.push(poly);
    }
  }

  if (allUnionedPolygons.length === 0) {
    return [];
  }

  let clippedMultiPoly: polygonClippingNamespace.MultiPolygon = allUnionedPolygons;
  if (clipEnv.multiPoly.length > 0) {
    try {
      clippedMultiPoly = polygonClipping.intersection(
        allUnionedPolygons,
        clipEnv.multiPoly,
      );
    } catch {
      clippedMultiPoly = allUnionedPolygons;
    }
  }

  if (clippedMultiPoly.length === 0) {
    return [];
  }

  const wgsCoords = localMultiPolygonToWgs84(clippedMultiPoly, origin);

  if (wgsCoords.length === 1 && wgsCoords[0]) {
    return [
      {
        type: 'Feature',
        id: 'site-shadows',
        properties: { layer: 'shadows' },
        geometry: {
          type: 'Polygon',
          coordinates: wgsCoords[0],
        },
      },
    ];
  }

  return [
    {
      type: 'Feature',
      id: 'site-shadows',
      properties: { layer: 'shadows' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: wgsCoords,
      },
    },
  ];
}

interface PreparedBuildingLocal {
  height_m: number;
  min_height_m: number;
  effectiveHeight_m: number;
  rings: Array<Array<[number, number]>>;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function prepareBuildingsLocal(
  buildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>>,
  origin: SiteModel['origin'],
): PreparedBuildingLocal[] {
  const prepared: PreparedBuildingLocal[] = [];

  for (const b of buildings) {
    if (!b || !b.geometry) continue;
    const height_m = Number(b.properties?.height_m ?? 0);
    const min_height_m = Math.max(0, Number(b.properties?.min_height_m ?? 0));
    const effectiveHeight_m = height_m - min_height_m;
    if (!Number.isFinite(effectiveHeight_m) || effectiveHeight_m <= 0) continue;

    const rawPolys: GeoJSON.Position[][][] =
      b.geometry.type === 'Polygon' ? [b.geometry.coordinates] : b.geometry.coordinates;

    const rings: Array<Array<[number, number]>> = [];
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const poly of rawPolys) {
      for (const ring of poly) {
        if (!ring || ring.length < 3) continue;
        const localRing: Array<[number, number]> = [];
        for (const pt of ring) {
          const lon = pt[0];
          const lat = pt[1];
          if (typeof lon !== 'number' || typeof lat !== 'number') continue;
          const [lx, ly] = wgs84ToLocalMeters(lon, lat, origin);
          localRing.push([lx, ly]);
          if (lx < minX) minX = lx;
          if (ly < minY) minY = ly;
          if (lx > maxX) maxX = lx;
          if (ly > maxY) maxY = ly;
        }
        const closed = closeLocalRing(localRing);
        if (closed.length >= 4) {
          rings.push(closed);
        }
      }
    }

    if (rings.length > 0 && Number.isFinite(minX)) {
      prepared.push({
        height_m,
        min_height_m,
        effectiveHeight_m,
        rings,
        minX,
        minY,
        maxX,
        maxY,
      });
    }
  }

  return prepared;
}

/**
 * Rasterizes a convex 4-vertex parallelogram `[p1, p2, q2, q1]` onto `shadowMask` (`1` = shadowed).
 */
function rasterizeConvexQuadToMask(
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  q2x: number,
  q2y: number,
  q1x: number,
  q1y: number,
  minX: number,
  minY: number,
  invStepX: number,
  invStepY: number,
  stepY: number,
  width: number,
  height: number,
  shadowMask: Uint8Array,
): void {
  const quadMinY = Math.min(p1y, p2y, q2y, q1y);
  const quadMaxY = Math.max(p1y, p2y, q2y, q1y);

  const rStart = Math.max(0, Math.floor((quadMinY - minY) * invStepY));
  const rEnd = Math.min(height - 1, Math.floor((quadMaxY - minY) * invStepY));
  if (rStart > rEnd) {
    return;
  }

  const vx = [p1x, p2x, q2x, q1x];
  const vy = [p1y, p2y, q2y, q1y];

  for (let r = rStart; r <= rEnd; r += 1) {
    const y = minY + (r + 0.5) * stepY;
    let xMin = Number.POSITIVE_INFINITY;
    let xMax = Number.NEGATIVE_INFINITY;

    for (let e = 0; e < 4; e += 1) {
      const next = (e + 1) & 3;
      const yA = vy[e]!;
      const yB = vy[next]!;
      const xA = vx[e]!;
      const xB = vx[next]!;

      if ((yA <= y && yB >= y) || (yB <= y && yA >= y)) {
        const dy = yB - yA;
        if (Math.abs(dy) < 1e-9) {
          if (xA < xMin) xMin = xA;
          if (xA > xMax) xMax = xA;
          if (xB < xMin) xMin = xB;
          if (xB > xMax) xMax = xB;
        } else {
          const xHit = xA + ((y - yA) / dy) * (xB - xA);
          if (xHit < xMin) xMin = xHit;
          if (xHit > xMax) xMax = xHit;
        }
      }
    }

    if (xMin <= xMax) {
      const cStart = Math.max(0, Math.floor((xMin - minX) * invStepX - 0.5));
      const cEnd = Math.min(width - 1, Math.floor((xMax - minX) * invStepX - 0.5 + 1e-9));
      const rowOffset = r * width;
      for (let c = cStart; c <= cEnd; c += 1) {
        const cellX = minX + (c + 0.5) / invStepX;
        if (cellX >= xMin - 1e-6 && cellX <= xMax + 1e-6) {
          shadowMask[rowOffset + c] = 1;
        }
      }
    }
  }
}

/**
 * Rasterizes a shifted footprint polygon (outer ring + optional hole rings) onto `shadowMask`
 * using even-odd scanline intersections.
 */
function rasterizeFootprintRingsToMask(
  rings: Array<Array<[number, number]>>,
  baseDx: number,
  baseDy: number,
  ringMinY: number,
  ringMaxY: number,
  minX: number,
  minY: number,
  invStepX: number,
  invStepY: number,
  stepY: number,
  width: number,
  height: number,
  shadowMask: Uint8Array,
): void {
  const rStart = Math.max(0, Math.floor((ringMinY - minY) * invStepY));
  const rEnd = Math.min(height - 1, Math.floor((ringMaxY - minY) * invStepY));
  if (rStart > rEnd) {
    return;
  }

  const xHits: number[] = [];

  for (let r = rStart; r <= rEnd; r += 1) {
    const y = minY + (r + 0.5) * stepY;
    xHits.length = 0;

    for (const ring of rings) {
      for (let i = 0; i < ring.length - 1; i += 1) {
        const p1 = ring[i]!;
        const p2 = ring[i + 1]!;
        const y1 = p1[1] + baseDy;
        const y2 = p2[1] + baseDy;

        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          const x1 = p1[0] + baseDx;
          const x2 = p2[0] + baseDx;
          const xHit = x1 + ((y - y1) / (y2 - y1)) * (x2 - x1);
          xHits.push(xHit);
        }
      }
    }

    if (xHits.length >= 2) {
      xHits.sort((a, b) => a - b);
      const rowOffset = r * width;
      for (let k = 0; k + 1 < xHits.length; k += 2) {
        const xLeft = xHits[k]!;
        const xRight = xHits[k + 1]!;
        const cStart = Math.max(0, Math.ceil((xLeft - minX) * invStepX - 0.5));
        const cEnd = Math.min(width - 1, Math.floor((xRight - minX) * invStepX - 0.5));
        for (let c = cStart; c <= cEnd; c += 1) {
          shadowMask[rowOffset + c] = 1;
        }
      }
    }
  }
}

const SUN_HOURS_BAND_DEFS: ReadonlyArray<{
  threshold: number;
  id: string;
  minHours: number;
  maxHours: number;
  label: string;
}> = [
  { threshold: 0.5, id: 'sunhours:0-2', minHours: 0, maxHours: 2, label: '0–2 h' },
  { threshold: 2, id: 'sunhours:2-4', minHours: 2, maxHours: 4, label: '2–4 h' },
  { threshold: 4, id: 'sunhours:4-6', minHours: 4, maxHours: 6, label: '4–6 h' },
  { threshold: 6, id: 'sunhours:6-8', minHours: 6, maxHours: 8, label: '6–8 h' },
  { threshold: 8, id: 'sunhours:8-10', minHours: 8, maxHours: 10, label: '8–10 h' },
  { threshold: 10, id: 'sunhours:10+', minHours: 10, maxHours: 24, label: '10+ h' },
];

/**
 * Computes a 2 m (default) daily direct sun-hours grid from sunrise to sunset (30-min steps)
 * and extracts WGS84 `d3-contour` vector band polygons.
 */
export function computeSunHoursGrid(
  buildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>>,
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
  origin: SiteModel['origin'],
  contextBuffer_m: number,
  year: number,
  month: number,
  day: number,
  cellSize_m?: number,
): {
  width: number;
  height: number;
  bbox: GeoJSON.BBox;
  cellSize_m: number;
  maxPossibleHours: number;
  values: Float32Array;
  bandPolygons: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>;
} {
  const { bbox } = createBufferedBoundary(boundary, contextBuffer_m);
  const [minLon, minLat, maxLon, maxLat] = bbox;

  const corners: Array<[number, number]> = [
    wgs84ToLocalMeters(minLon, minLat, origin),
    wgs84ToLocalMeters(maxLon, minLat, origin),
    wgs84ToLocalMeters(maxLon, maxLat, origin),
    wgs84ToLocalMeters(minLon, maxLat, origin),
  ];

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const [cx, cy] of corners) {
    if (cx < minX) minX = cx;
    if (cy < minY) minY = cy;
    if (cx > maxX) maxX = cx;
    if (cy > maxY) maxY = cy;
  }

  const spanX = Math.max(8, maxX - minX);
  const spanY = Math.max(8, maxY - minY);
  const defaultCellSize = spanX * spanY > 1_500_000 ? 4 : 2;
  const targetCellSize = cellSize_m && cellSize_m > 0 ? cellSize_m : defaultCellSize;

  const width = Math.min(
    MAX_SUN_GRID_DIMENSION,
    Math.max(4, Math.ceil(spanX / targetCellSize)),
  );
  const height = Math.min(
    MAX_SUN_GRID_DIMENSION,
    Math.max(4, Math.ceil(spanY / targetCellSize)),
  );

  const stepX = spanX / width;
  const stepY = spanY / height;
  const invStepX = 1 / stepX;
  const invStepY = 1 / stepY;
  const effectiveCellSize_m = Math.round((stepX + stepY) * 0.5 * 1000) / 1000;

  // Build 30-minute daylight samples between sunrise and sunset
  const { utcDate: approxNoon, ianaTimezone } = localTimeToUtcDate(
    year,
    month,
    day,
    12,
    0,
    origin.lat,
    origin.lon,
  );
  const offsetMinutes = Math.round(
    getTimezoneOffsetMs(approxNoon, ianaTimezone) / 60000,
  );
  const sunTimes = SunCalc.getTimes(approxNoon, origin.lat, origin.lon, 0, offsetMinutes);

  const sampleVectors: Array<{ ux: number; uy: number; invTanAlt: number }> = [];
  const stepMs = 30 * 60 * 1000;

  if (
    sunTimes.sunrise instanceof Date &&
    sunTimes.sunset instanceof Date &&
    !Number.isNaN(sunTimes.sunrise.getTime()) &&
    !Number.isNaN(sunTimes.sunset.getTime()) &&
    sunTimes.sunset.getTime() > sunTimes.sunrise.getTime()
  ) {
    const startMs = sunTimes.sunrise.getTime() + 15 * 60 * 1000;
    const endMs = sunTimes.sunset.getTime();
    for (let tMs = startMs; tMs <= endMs; tMs += stepMs) {
      const pos = computeSolarPosition(new Date(tMs), origin.lat, origin.lon);
      if (pos.altitude_deg > 1) {
        sampleVectors.push({
          ux: -Math.sin(pos.bearing_rad),
          uy: -Math.cos(pos.bearing_rad),
          invTanAlt: 1 / Math.tan(pos.altitude_rad),
        });
      }
    }
  } else {
    // Polar day/night fallback: sample all 48 half-hour slots across the local civil day
    for (let mins = 15; mins < 24 * 60; mins += 30) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      const { utcDate } = localTimeToUtcDate(
        year,
        month,
        day,
        h,
        m,
        origin.lat,
        origin.lon,
      );
      const pos = computeSolarPosition(utcDate, origin.lat, origin.lon);
      if (pos.altitude_deg > 1) {
        sampleVectors.push({
          ux: -Math.sin(pos.bearing_rad),
          uy: -Math.cos(pos.bearing_rad),
          invTanAlt: 1 / Math.tan(pos.altitude_rad),
        });
      }
    }
  }

  const maxPossibleHours = sampleVectors.length * 0.5;
  const totalCells = width * height;
  const values = new Float32Array(totalCells);

  if (sampleVectors.length === 0) {
    return {
      width,
      height,
      bbox,
      cellSize_m: effectiveCellSize_m,
      maxPossibleHours: 0,
      values,
      bandPolygons: [],
    };
  }

  const preparedBuildings = prepareBuildingsLocal(buildings, origin);

  if (preparedBuildings.length === 0) {
    values.fill(maxPossibleHours);
  } else {
    const shadowMask = new Uint8Array(totalCells);

    for (const sample of sampleVectors) {
      shadowMask.fill(0);
      const { ux, uy, invTanAlt } = sample;

      for (const b of preparedBuildings) {
        const shadowLen = Math.min(
          MAX_SHADOW_LENGTH_M,
          b.effectiveHeight_m * invTanAlt,
        );
        if (shadowLen <= 1e-3) continue;

        const baseShift =
          b.min_height_m > 0
            ? Math.min(MAX_SHADOW_LENGTH_M, b.min_height_m * invTanAlt)
            : 0;
        const baseDx = baseShift * ux;
        const baseDy = baseShift * uy;
        const dx = shadowLen * ux;
        const dy = shadowLen * uy;

        const sweptMinX = Math.min(b.minX + baseDx, b.minX + baseDx + dx);
        const sweptMaxX = Math.max(b.maxX + baseDx, b.maxX + baseDx + dx);
        const sweptMinY = Math.min(b.minY + baseDy, b.minY + baseDy + dy);
        const sweptMaxY = Math.max(b.maxY + baseDy, b.maxY + baseDy + dy);

        if (
          sweptMaxX < minX ||
          sweptMinX > maxX ||
          sweptMaxY < minY ||
          sweptMinY > maxY
        ) {
          continue;
        }

        rasterizeFootprintRingsToMask(
          b.rings,
          baseDx,
          baseDy,
          b.minY + baseDy,
          b.maxY + baseDy,
          minX,
          minY,
          invStepX,
          invStepY,
          stepY,
          width,
          height,
          shadowMask,
        );

        for (const ring of b.rings) {
          for (let i = 0; i < ring.length - 1; i += 1) {
            const p1 = ring[i]!;
            const p2 = ring[i + 1]!;
            const p1x = p1[0] + baseDx;
            const p1y = p1[1] + baseDy;
            const p2x = p2[0] + baseDx;
            const p2y = p2[1] + baseDy;

            const cross = (p2x - p1x) * dy - (p2y - p1y) * dx;
            if (Math.abs(cross) < 1e-4) continue;

            rasterizeConvexQuadToMask(
              p1x,
              p1y,
              p2x,
              p2y,
              p2x + dx,
              p2y + dy,
              p1x + dx,
              p1y + dy,
              minX,
              minY,
              invStepX,
              invStepY,
              stepY,
              width,
              height,
              shadowMask,
            );
          }
        }
      }

      for (let idx = 0; idx < totalCells; idx += 1) {
        if (shadowMask[idx] === 0) {
          values[idx] = (values[idx] ?? 0) + 0.5;
        }
      }
    }
  }

  // Generate d3-contour MultiPolygon bands in WGS84
  const thresholds = SUN_HOURS_BAND_DEFS.map((d) => d.threshold);
  const contourGen = contours().size([width, height]).thresholds(thresholds);
  const rawContours = contourGen(Array.from(values));

  const bandPolygons: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>> =
    [];

  for (let i = 0; i < rawContours.length; i += 1) {
    const mp = rawContours[i];
    const def = SUN_HOURS_BAND_DEFS[i];
    if (!mp || !def || mp.coordinates.length === 0) {
      continue;
    }

    const wgsCoordinates = mp.coordinates.map((polygon) =>
      polygon.map((ring) =>
        ring.map((pt) => {
          const gx = pt[0] ?? 0;
          const gy = pt[1] ?? 0;
          const lx = minX + (gx / width) * spanX;
          const ly = minY + (gy / height) * spanY;
          return localMetersToWgs84(lx, ly, origin);
        }),
      ),
    );

    bandPolygons.push({
      type: 'Feature',
      id: def.id,
      properties: {
        layer: 'sunhours',
        id: def.id,
        minHours: def.minHours,
        maxHours: def.maxHours,
        label: def.label,
      },
      geometry: {
        type: 'MultiPolygon',
        coordinates: wgsCoordinates,
      },
    });
  }

  return {
    width,
    height,
    bbox,
    cellSize_m: effectiveCellSize_m,
    maxPossibleHours,
    values,
    bandPolygons,
  };
}

function toStereographicXY(
  altitude_rad: number,
  bearing_rad: number,
): { stereoX: number; stereoY: number } {
  const clampedAlt = Math.max(0, altitude_rad);
  const r = Math.cos(clampedAlt) / (1 + Math.sin(clampedAlt));
  return {
    stereoX: r * Math.sin(bearing_rad),
    stereoY: r * Math.cos(bearing_rad),
  };
}

function buildSunPathTrack(
  id: string,
  label: string,
  year: number,
  month: number,
  day: number,
  lat: number,
  lon: number,
): SunPathTrack {
  const dateIso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const points: SunPathPoint[] = [];
  const hourlyPoints: Array<SunPathPoint & { hour: number }> = [];

  for (let mins = 0; mins <= 24 * 60; mins += 10) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const { utcDate } = localTimeToUtcDate(year, month, day, h, m, lat, lon);
    const pos = computeSolarPosition(utcDate, lat, lon);

    if (pos.altitude_deg >= 0) {
      const { stereoX, stereoY } = toStereographicXY(pos.altitude_rad, pos.bearing_rad);
      const pt: SunPathPoint = {
        minutesFromMidnight: mins,
        altitude_deg: pos.altitude_deg,
        bearing_deg: pos.bearing_deg,
        stereoX,
        stereoY,
      };
      points.push(pt);

      if (m === 0 && h >= 4 && h <= 21) {
        hourlyPoints.push({ ...pt, hour: h });
      }
    }
  }

  return {
    id,
    label,
    dateIso,
    points,
    hourlyPoints,
  };
}

/**
 * Computes stereographic sun-path tracks for the Summer Solstice (Jun 21), Equinox (Mar 20),
 * Winter Solstice (Dec 21), and the active date/time.
 */
export function computeSunPathDiagramData(
  lat: number,
  lon: number,
  year: number,
  month: number,
  day: number,
  minutesFromMidnight: number,
): SunPathDiagramData {
  const ianaTimezone = resolveSiteTimezone(lat, lon);

  const summerSolstice = buildSunPathTrack(
    'summer_solstice',
    'Summer Solstice (Jun 21)',
    year,
    6,
    21,
    lat,
    lon,
  );
  const equinox = buildSunPathTrack(
    'equinox',
    'Equinox (Mar 20 / Sep 22)',
    year,
    3,
    20,
    lat,
    lon,
  );
  const winterSolstice = buildSunPathTrack(
    'winter_solstice',
    'Winter Solstice (Dec 21)',
    year,
    12,
    21,
    lat,
    lon,
  );
  const activeDate = buildSunPathTrack(
    'active_date',
    'Selected Date',
    year,
    month,
    day,
    lat,
    lon,
  );

  const activeHours = Math.floor(minutesFromMidnight / 60);
  const activeMins = minutesFromMidnight % 60;
  const { utcDate } = localTimeToUtcDate(
    year,
    month,
    day,
    activeHours,
    activeMins,
    lat,
    lon,
  );
  const pos = computeSolarPosition(utcDate, lat, lon);
  const { stereoX, stereoY } = toStereographicXY(pos.altitude_rad, pos.bearing_rad);

  return {
    lat,
    lon,
    ianaTimezone,
    tracks: {
      summerSolstice,
      equinox,
      winterSolstice,
      activeDate,
    },
    activePosition: {
      ...pos,
      stereoX,
      stereoY,
    },
  };
}

/**
 * Projects the stereographic sun-path diagram (horizon/altitude circles, cardinal axes,
 * seasonal solar tracks, hourly ticks, and active sun marker) onto WGS84 map coordinates
 * centered on `origin` with outer horizon radius `radius_m`.
 */
export function generateSunPathMapFeatures(
  diagram: SunPathDiagramData,
  origin: SiteModel['origin'],
  radius_m: number,
): {
  lines: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  markers: GeoJSON.FeatureCollection<GeoJSON.Point>;
} {
  const safeRadius = Math.max(25, radius_m);
  const lineFeatures: Array<GeoJSON.Feature<GeoJSON.LineString>> = [];
  const markerFeatures: Array<GeoJSON.Feature<GeoJSON.Point>> = [];

  // Altitude circles (0° horizon, 15°, 30°, 45°, 60°, 75°)
  const altitudeRingsDeg = [0, 15, 30, 45, 60, 75];
  for (const altDeg of altitudeRingsDeg) {
    const altRad = altDeg * DEG_TO_RAD;
    const rNorm = Math.cos(altRad) / (1 + Math.sin(altRad));
    const ringRadius_m = rNorm * safeRadius;
    const ringCoords: GeoJSON.Position[] = [];

    for (let deg = 0; deg <= 360; deg += 5) {
      const rad = deg * DEG_TO_RAD;
      const lx = ringRadius_m * Math.sin(rad);
      const ly = ringRadius_m * Math.cos(rad);
      ringCoords.push(localMetersToWgs84(lx, ly, origin));
    }

    lineFeatures.push({
      type: 'Feature',
      id: `sunpath-ring-${altDeg}`,
      properties: {
        kind: altDeg === 0 ? 'horizon' : 'altitude-ring',
        altitude_deg: altDeg,
        label: `${altDeg}°`,
      },
      geometry: {
        type: 'LineString',
        coordinates: ringCoords,
      },
    });
  }

  // Cardinal N-S and E-W axes
  lineFeatures.push({
    type: 'Feature',
    id: 'sunpath-axis-ns',
    properties: { kind: 'axis', label: 'N-S' },
    geometry: {
      type: 'LineString',
      coordinates: [
        localMetersToWgs84(0, -safeRadius, origin),
        localMetersToWgs84(0, safeRadius, origin),
      ],
    },
  });
  lineFeatures.push({
    type: 'Feature',
    id: 'sunpath-axis-ew',
    properties: { kind: 'axis', label: 'E-W' },
    geometry: {
      type: 'LineString',
      coordinates: [
        localMetersToWgs84(-safeRadius, 0, origin),
        localMetersToWgs84(safeRadius, 0, origin),
      ],
    },
  });

  // Solar path tracks
  const trackEntries: Array<[string, SunPathTrack]> = [
    ['summerSolstice', diagram.tracks.summerSolstice],
    ['equinox', diagram.tracks.equinox],
    ['winterSolstice', diagram.tracks.winterSolstice],
    ['activeDate', diagram.tracks.activeDate],
  ];

  for (const [trackKey, track] of trackEntries) {
    if (track.points.length < 2) continue;
    const coords = track.points.map((pt) =>
      localMetersToWgs84(pt.stereoX * safeRadius, pt.stereoY * safeRadius, origin),
    );
    lineFeatures.push({
      type: 'Feature',
      id: `sunpath-track-${trackKey}`,
      properties: {
        kind: 'sun-track',
        trackId: track.id,
        trackKey,
        label: track.label,
      },
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
    });
  }

  // Hourly markers along the active track
  for (const hp of diagram.tracks.activeDate.hourlyPoints) {
    const [lon, lat] = localMetersToWgs84(
      hp.stereoX * safeRadius,
      hp.stereoY * safeRadius,
      origin,
    );
    markerFeatures.push({
      type: 'Feature',
      id: `sunpath-hour-${hp.hour}`,
      properties: {
        kind: 'hour-marker',
        hour: hp.hour,
        label: `${String(hp.hour).padStart(2, '0')}:00`,
      },
      geometry: {
        type: 'Point',
        coordinates: [lon, lat],
      },
    });
  }

  // Active sun position marker
  if (diagram.activePosition && diagram.activePosition.isDaylight) {
    const [lon, lat] = localMetersToWgs84(
      diagram.activePosition.stereoX * safeRadius,
      diagram.activePosition.stereoY * safeRadius,
      origin,
    );
    markerFeatures.push({
      type: 'Feature',
      id: 'sunpath-active-sun',
      properties: {
        kind: 'active-sun',
        altitude_deg: Math.round(diagram.activePosition.altitude_deg * 10) / 10,
        bearing_deg: Math.round(diagram.activePosition.bearing_deg * 10) / 10,
      },
      geometry: {
        type: 'Point',
        coordinates: [lon, lat],
      },
    });
  }

  return {
    lines: {
      type: 'FeatureCollection',
      features: lineFeatures,
    },
    markers: {
      type: 'FeatureCollection',
      features: markerFeatures,
    },
  };
}

export type { SunAnalysis };
