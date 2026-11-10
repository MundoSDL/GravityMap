// src/analysis/wind.ts
import { delMany, get, keys, set } from 'idb-keyval';
import type { WindRose, WindRoseSector } from '../model/types';

export type WindSeason = 'annual' | 'DJF' | 'MAM' | 'JJA' | 'SON';

export interface WindSpeedClass {
  index: number;
  label: string;
  min_ms: number;
  max_ms: number;
  color: string;
}

export const WIND_SPEED_CLASSES: readonly WindSpeedClass[] = [
  { index: 0, label: '0.5–2 m/s', min_ms: 0.5, max_ms: 2, color: '#bae6fd' },
  { index: 1, label: '2–4 m/s', min_ms: 2, max_ms: 4, color: '#38bdf8' },
  { index: 2, label: '4–6 m/s', min_ms: 4, max_ms: 6, color: '#0284c7' },
  { index: 3, label: '6–8 m/s', min_ms: 6, max_ms: 8, color: '#1d4ed8' },
  { index: 4, label: '8–10 m/s', min_ms: 8, max_ms: 10, color: '#4338ca' },
  { index: 5, label: '> 10 m/s', min_ms: 10, max_ms: Infinity, color: '#312e81' },
];

export const COMPASS_16_LABELS: readonly string[] = [
  'N', 'NNE', 'NE', 'ENE',
  'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW',
  'W', 'WNW', 'NW', 'NNW',
];

export interface RawArchiveWindData {
  lat: number;
  lon: number;
  year: number;
  fetchedAt: number;
  time: string[];
  wind_speed_10m: Array<number | null>;
  wind_direction_10m: Array<number | null>;
}

export const WIND_CACHE_PREFIX = 'gravitymap:wind-v1:';
export const WIND_CACHE_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 365 days

// In-memory cache fallback for Node environments and fast re-access
const memoryCache = new Map<string, RawArchiveWindData>();

function getCacheKey(lat: number, lon: number): string {
  // ERA5 spatial resolution is ~0.25° (~25 km); round to 0.05° (~5 km)
  const roundedLat = Math.round(lat * 20) / 20;
  const roundedLon = Math.round(lon * 20) / 20;
  return `${WIND_CACHE_PREFIX}${roundedLat.toFixed(2)}:${roundedLon.toFixed(2)}`;
}

function isCacheExpired(entry: RawArchiveWindData): boolean {
  return (
    typeof entry.fetchedAt !== 'number' ||
    Date.now() - entry.fetchedAt > WIND_CACHE_TTL_MS
  );
}

function extractMonth(timeStr: string): number {
  const m = Number(timeStr.slice(5, 7));
  if (m >= 1 && m <= 12) {
    return m;
  }
  const d = new Date(timeStr);
  const utcm = d.getUTCMonth() + 1;
  return Number.isNaN(utcm) ? 1 : utcm;
}

function matchesSeason(month: number, season: WindSeason): boolean {
  switch (season) {
    case 'annual':
      return true;
    case 'DJF':
      return month === 12 || month === 1 || month === 2;
    case 'MAM':
      return month === 3 || month === 4 || month === 5;
    case 'JJA':
      return month === 6 || month === 7 || month === 8;
    case 'SON':
      return month === 9 || month === 10 || month === 11;
  }
}

function getSpeedBinIndex(speed: number): number {
  if (speed < 2) return 0;
  if (speed < 4) return 1;
  if (speed < 6) return 2;
  if (speed < 8) return 3;
  if (speed < 10) return 4;
  return 5;
}

export function binWindRoseData(
  raw: RawArchiveWindData,
  season: WindSeason,
): WindRose {
  const times = raw.time;
  const speeds = raw.wind_speed_10m;
  const dirs = raw.wind_direction_10m;
  const count = times.length;

  // 16 sectors x 6 speed classes
  const sectorCounts: number[][] = Array.from({ length: 16 }, () => [0, 0, 0, 0, 0, 0]);
  let calmCount = 0;
  let totalValidHours = 0;

  for (let i = 0; i < count; i++) {
    const timeStr = times[i];
    if (!timeStr) continue;

    const month = extractMonth(timeStr);
    if (!matchesSeason(month, season)) {
      continue;
    }

    const speed = speeds[i];
    if (speed == null || Number.isNaN(speed)) {
      continue;
    }

    totalValidHours++;

    if (speed < 0.5) {
      calmCount++;
    } else {
      const dir = dirs[i];
      const normDir = (((dir ?? 0) % 360) + 360) % 360;
      const sectorIdx = Math.floor(((normDir + 11.25) % 360) / 22.5);
      const speedBinIdx = getSpeedBinIndex(speed);
      const sectorArr = sectorCounts[sectorIdx];
      if (sectorArr) {
        sectorArr[speedBinIdx] = (sectorArr[speedBinIdx] ?? 0) + 1;
      }
    }
  }

  if (totalValidHours === 0) {
    return {
      year: raw.year,
      season,
      calmPercent: 0,
      sectors: COMPASS_16_LABELS.map((label, i) => ({
        direction_deg: i * 22.5,
        label,
        bins: [0, 0, 0, 0, 0, 0],
      })),
      prevailingDirection: 'N',
    };
  }

  const calmPercent = (calmCount / totalValidHours) * 100;

  let maxSectorFreq = 0;
  let prevailingDirection = 'N';

  const sectors: WindRoseSector[] = COMPASS_16_LABELS.map((label, s) => {
    const counts = sectorCounts[s] ?? [0, 0, 0, 0, 0, 0];
    const bins = counts.map((c) => (c / totalValidHours) * 100);
    const sectorTotal = bins.reduce((acc, v) => acc + v, 0);

    if (sectorTotal > maxSectorFreq) {
      maxSectorFreq = sectorTotal;
      prevailingDirection = label;
    }

    return {
      direction_deg: s * 22.5,
      label,
      bins,
    };
  });

  return {
    year: raw.year,
    season,
    calmPercent,
    sectors,
    prevailingDirection,
  };
}

export async function fetchArchiveWindData(
  lat: number,
  lon: number,
  signal?: AbortSignal,
): Promise<RawArchiveWindData> {
  const cacheKey = getCacheKey(lat, lon);

  // 1. Check in-memory cache
  const mem = memoryCache.get(cacheKey);
  if (mem && !isCacheExpired(mem)) {
    return mem;
  }

  // 2. Check IndexedDB cache
  try {
    const idbData = await get<RawArchiveWindData>(cacheKey);
    if (idbData && !isCacheExpired(idbData)) {
      memoryCache.set(cacheKey, idbData);
      return idbData;
    }
  } catch {
    // Non-browser / IndexedDB unavailable, ignore
  }

  // 3. Year selection: prefer 2025 (or current year - 1), fall back to 2024
  const currentYear = new Date().getUTCFullYear();
  const primaryYear = Math.min(2025, currentYear - 1);
  const fallbackYear = primaryYear > 2024 ? 2024 : primaryYear - 1;
  const candidateYears = [primaryYear];
  if (!candidateYears.includes(fallbackYear)) {
    candidateYears.push(fallbackYear);
  }

  let lastError: Error | null = null;

  for (const year of candidateYears) {
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
    }

    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&start_date=${year}-01-01&end_date=${year}-12-31&hourly=wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&timezone=UTC`;

    try {
      const res = await fetch(url, { signal });
      if (!res.ok) {
        throw new Error(`Open-Meteo HTTP ${res.status}: ${res.statusText}`);
      }

      const data = (await res.json()) as {
        hourly?: {
          time?: string[];
          wind_speed_10m?: Array<number | null>;
          wind_direction_10m?: Array<number | null>;
        };
      };

      if (
        !data ||
        !data.hourly ||
        !Array.isArray(data.hourly.time) ||
        !Array.isArray(data.hourly.wind_speed_10m) ||
        !Array.isArray(data.hourly.wind_direction_10m)
      ) {
        throw new Error('Open-Meteo response missing hourly wind data');
      }

      const raw: RawArchiveWindData = {
        lat,
        lon,
        year,
        fetchedAt: Date.now(),
        time: data.hourly.time,
        wind_speed_10m: data.hourly.wind_speed_10m,
        wind_direction_10m: data.hourly.wind_direction_10m,
      };

      memoryCache.set(cacheKey, raw);
      try {
        await set(cacheKey, raw);
      } catch {
        // Non-browser / IndexedDB write error, ignore
      }

      return raw;
    } catch (err: unknown) {
      if (signal?.aborted) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError ?? new Error(`Failed to fetch ERA5 archive wind data for lat=${lat}, lon=${lon}`);
}

export async function loadWindRoseForLocation(
  lat: number,
  lon: number,
  season: WindSeason,
  signal?: AbortSignal,
): Promise<{ windRose: WindRose; raw: RawArchiveWindData }> {
  const raw = await fetchArchiveWindData(lat, lon, signal);
  const windRose = binWindRoseData(raw, season);
  return { windRose, raw };
}

export async function clearWindCache(): Promise<void> {
  memoryCache.clear();
  try {
    const allKeys = await keys();
    const windKeys = allKeys.filter(
      (k): k is string => typeof k === 'string' && k.startsWith(WIND_CACHE_PREFIX),
    );
    if (windKeys.length > 0) {
      await delMany(windKeys);
    }
  } catch {
    // Non-browser / IndexedDB error, ignore
  }
}
