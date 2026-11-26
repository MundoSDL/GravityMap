// src/analysis/sun.ts
import tzlookup from '@photostructure/tz-lookup';
import * as SunCalc from 'suncalc';
import { localMetersToWgs84 } from '../geo/projection';
import type { SiteModel, SunAnalysis } from '../model/types';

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
export const MAX_SHADOW_LENGTH_M = 500;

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
export function getTimezoneOffsetMs(utcInstant: Date, ianaTimezone: string): number {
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
