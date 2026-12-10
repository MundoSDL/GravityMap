// src/analysis/climate.ts
// Hourly weather for any place on Earth (Open-Meteo, ERA5 reanalysis) and the "scenarios" that
// the thermal comfort tool is run for: a hot day, a cold day, or a typical day of a month.
// Nothing here names a city or a country: the hot month of a place is the month that is hot
// there, found from its own data.
import { get, set } from 'idb-keyval';

/** One hour of weather at a place. */
export interface HourConditions {
  /** Air temperature at 2 m, °C. */
  taC: number;
  /** Relative humidity, %. */
  rh: number;
  /** Wind speed at 10 m, m/s. */
  windMs: number;
  /** Direct sun on a surface facing it, W/m². */
  dni: number;
  /** Sky light on a flat surface, W/m². */
  dhi: number;
  /** Sun and sky on a flat surface, W/m². */
  ghi: number;
  /** Share of the sky covered by cloud, 0–1. */
  cloud: number;
}

/** A year of hourly weather as Open-Meteo returns it; times are local clock times. */
export interface RawClimate {
  lat: number;
  lon: number;
  year: number;
  fetchedAt: number;
  time: string[];
  temperature_2m: Array<number | null>;
  relative_humidity_2m: Array<number | null>;
  wind_speed_10m: Array<number | null>;
  direct_normal_irradiance: Array<number | null>;
  diffuse_radiation: Array<number | null>;
  shortwave_radiation: Array<number | null>;
  cloud_cover: Array<number | null>;
}

export const CLIMATE_CACHE_PREFIX = 'gravitymap:climate-v1:';
export const CLIMATE_CACHE_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const memoryCache = new Map<string, RawClimate>();

function cacheKey(lat: number, lon: number): string {
  // ERA5 cells are about 25 km wide; 0.05° (about 5 km) is plenty fine.
  return `${CLIMATE_CACHE_PREFIX}${(Math.round(lat * 20) / 20).toFixed(2)}:${(Math.round(lon * 20) / 20).toFixed(2)}`;
}

const HOURLY = [
  'temperature_2m',
  'relative_humidity_2m',
  'wind_speed_10m',
  'direct_normal_irradiance',
  'diffuse_radiation',
  'shortwave_radiation',
  'cloud_cover',
] as const;

function isRaw(data: unknown): data is { hourly: Record<string, unknown[]> } {
  const h = (data as { hourly?: Record<string, unknown> } | null)?.hourly;
  return !!h && Array.isArray(h.time) && HOURLY.every((k) => Array.isArray(h[k]));
}

/** The last full year of hourly weather at a place (cached for a year). */
export async function fetchClimate(
  lat: number,
  lon: number,
  signal?: AbortSignal,
): Promise<RawClimate> {
  const key = cacheKey(lat, lon);
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.fetchedAt < CLIMATE_CACHE_TTL_MS) return mem;
  try {
    const stored = await get<RawClimate>(key);
    if (stored && Date.now() - stored.fetchedAt < CLIMATE_CACHE_TTL_MS) {
      memoryCache.set(key, stored);
      return stored;
    }
  } catch {
    // No IndexedDB (tests, private mode): fetch instead.
  }

  const thisYear = new Date().getUTCFullYear();
  let lastError: Error | null = null;
  for (const year of [thisYear - 1, thisYear - 2]) {
    if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
    const url =
      `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}` +
      `&longitude=${lon.toFixed(4)}&start_date=${year}-01-01&end_date=${year}-12-31` +
      `&hourly=${HOURLY.join(',')}&wind_speed_unit=ms&timezone=auto`;
    try {
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
      const data: unknown = await res.json();
      if (!isRaw(data)) throw new Error('Open-Meteo response is missing hourly weather');
      const h = data.hourly as unknown as Omit<RawClimate, 'lat' | 'lon' | 'year' | 'fetchedAt'>;
      const raw: RawClimate = {
        lat,
        lon,
        year,
        fetchedAt: Date.now(),
        time: h.time,
        temperature_2m: h.temperature_2m,
        relative_humidity_2m: h.relative_humidity_2m,
        wind_speed_10m: h.wind_speed_10m,
        direct_normal_irradiance: h.direct_normal_irradiance,
        diffuse_radiation: h.diffuse_radiation,
        shortwave_radiation: h.shortwave_radiation,
        cloud_cover: h.cloud_cover,
      };
      memoryCache.set(key, raw);
      try {
        await set(key, raw);
      } catch {
        // Not stored; it is fetched again next time.
      }
      return raw;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError ?? new Error('Could not load weather data');
}

// --- Days and scenarios ---------------------------------------------------------------------

/** One local calendar day: the weather at each clock hour 0–23, null where data is missing. */
export interface ClimateDay {
  dateIso: string;
  month: number;
  hours: Array<HourConditions | null>;
}

/**
 * Splits a year of hourly data into days. Radiation in the archive is the mean of the hour
 * before the time stamp, so the value for clock hour h (centred on h:00) is the mean of stamps
 * h and h+1; air temperature, humidity, wind and cloud are values at the stamp.
 */
export function climateDays(raw: RawClimate): ClimateDay[] {
  const n = raw.time.length;
  const at = (arr: Array<number | null>, i: number): number | null => {
    const v = arr[i];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const rad = (arr: Array<number | null>, i: number): number | null => {
    const a = at(arr, i);
    const b =
      i + 1 < n && raw.time[i + 1]?.slice(0, 10) === raw.time[i]?.slice(0, 10)
        ? at(arr, i + 1)
        : null;
    if (a === null) return b;
    return b === null ? a : (a + b) / 2;
  };
  const days = new Map<string, ClimateDay>();
  for (let i = 0; i < n; i++) {
    const stamp = raw.time[i];
    if (!stamp) continue;
    const dateIso = stamp.slice(0, 10);
    const hour = Number(stamp.slice(11, 13));
    if (!(hour >= 0 && hour <= 23)) continue;
    let day = days.get(dateIso);
    if (!day) {
      day = { dateIso, month: Number(dateIso.slice(5, 7)), hours: Array(24).fill(null) };
      days.set(dateIso, day);
    }
    const ta = at(raw.temperature_2m, i);
    const rh = at(raw.relative_humidity_2m, i);
    const wind = at(raw.wind_speed_10m, i);
    if (ta === null || rh === null || wind === null) continue;
    const dni = rad(raw.direct_normal_irradiance, i);
    const dhi = rad(raw.diffuse_radiation, i);
    const ghi = rad(raw.shortwave_radiation, i);
    day.hours[hour] = {
      taC: ta,
      rh,
      windMs: wind,
      dni: Math.max(0, dni ?? 0),
      dhi: Math.max(0, dhi ?? 0),
      ghi: Math.max(0, ghi ?? 0),
      cloud: Math.min(1, Math.max(0, (at(raw.cloud_cover, i) ?? 0) / 100)),
    };
  }
  return [...days.values()].filter((d) => d.hours.filter(Boolean).length >= 20);
}

export type ScenarioKind = 'hot' | 'cold' | 'typical';

export interface Scenario {
  kind: ScenarioKind;
  /** 1–12; only used when `kind` is `typical`. */
  month: number;
  /** Local clock hour the map shows, 0–23; null picks the scenario's usual hour. */
  hour: number | null;
}

export const DEFAULT_SCENARIO: Scenario = { kind: 'hot', month: 7, hour: null };

/** What a scenario resolves to for one place. */
export interface ResolvedScenario {
  kind: ScenarioKind;
  month: number;
  /** The recorded day used (hot, cold), or the 15th of the month for a typical day. */
  dateIso: string;
  /** True when `dateIso` is a real recorded day rather than a median of the month. */
  recorded: boolean;
  /** Weather at each clock hour of the day; null for hours with no data. */
  hours: Array<HourConditions | null>;
  /** Mean air temperature over the day, °C (water and ground are near it). */
  meanTaC: number;
  /** The warmest hour of the day, local clock. */
  peakHour: number;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function dayMax(d: ClimateDay): number {
  return Math.max(...d.hours.map((h) => h?.taC ?? -Infinity));
}

function dayMean(d: ClimateDay): number {
  const t = d.hours.filter((h): h is HourConditions => !!h).map((h) => h.taC);
  return t.reduce((a, b) => a + b, 0) / t.length;
}

function byMonth(days: ClimateDay[]): Map<number, ClimateDay[]> {
  const m = new Map<number, ClimateDay[]>();
  for (const d of days) {
    const list = m.get(d.month) ?? [];
    list.push(d);
    m.set(d.month, list);
  }
  return m;
}

/** Fills the gaps of a day by the nearest hour that has data. */
function fillHours(hours: Array<HourConditions | null>): Array<HourConditions | null> {
  const out = [...hours];
  for (let h = 0; h < 24; h++) {
    if (out[h]) continue;
    for (let k = 1; k < 24 && !out[h]; k++) out[h] = hours[h - k] ?? hours[h + k] ?? null;
  }
  return out;
}

function finish(
  kind: ScenarioKind,
  month: number,
  dateIso: string,
  recorded: boolean,
  hours: Array<HourConditions | null>,
): ResolvedScenario {
  const filled = fillHours(hours);
  const temps = filled.map((h) => h?.taC ?? NaN);
  const valid = temps.filter((t) => Number.isFinite(t));
  let peakHour = 0;
  temps.forEach((t, h) => {
    if (Number.isFinite(t) && t > (temps[peakHour] ?? -Infinity)) peakHour = h;
  });
  return {
    kind,
    month,
    dateIso,
    recorded,
    hours: filled,
    meanTaC: valid.reduce((a, b) => a + b, 0) / Math.max(1, valid.length),
    peakHour,
  };
}

/** The typical (median) day of a month: each hour is the median of that hour over the month. */
function typicalDay(days: ClimateDay[], month: number, year: number): ResolvedScenario | null {
  const inMonth = days.filter((d) => d.month === month);
  if (inMonth.length === 0) return null;
  const hours: Array<HourConditions | null> = [];
  for (let h = 0; h < 24; h++) {
    const list = inMonth.map((d) => d.hours[h]).filter((x): x is HourConditions => !!x);
    if (list.length === 0) {
      hours.push(null);
      continue;
    }
    const med = (pick: (c: HourConditions) => number) => median(list.map(pick));
    hours.push({
      taC: med((c) => c.taC),
      rh: med((c) => c.rh),
      windMs: med((c) => c.windMs),
      dni: med((c) => c.dni),
      dhi: med((c) => c.dhi),
      ghi: med((c) => c.ghi),
      cloud: med((c) => c.cloud),
    });
  }
  const dateIso = `${year}-${String(month).padStart(2, '0')}-15`;
  return finish('typical', month, dateIso, false, hours);
}

/**
 * Picks the weather for a scenario from a year of days:
 * - hot: in the place's hottest month (highest mean daily maximum), the recorded day whose
 *   maximum is at the 90th percentile of that month, so a hot day that is not a freak one;
 * - cold: in its coldest month (lowest mean temperature), the recorded day at the 10th
 *   percentile of mean temperature;
 * - typical: the median day of the chosen month.
 * Returns null when the data holds nothing usable.
 */
export function resolveScenario(
  days: ClimateDay[],
  scenario: Scenario,
  year = new Date().getUTCFullYear() - 1,
): ResolvedScenario | null {
  if (days.length === 0) return null;
  if (scenario.kind === 'typical') return typicalDay(days, scenario.month, year);
  const months = byMonth(days);
  let bestMonth = -1;
  let bestScore = scenario.kind === 'hot' ? -Infinity : Infinity;
  for (const [m, list] of months) {
    if (list.length < 10) continue;
    const score =
      list.reduce((a, d) => a + (scenario.kind === 'hot' ? dayMax(d) : dayMean(d)), 0) /
      list.length;
    if (scenario.kind === 'hot' ? score > bestScore : score < bestScore) {
      bestScore = score;
      bestMonth = m;
    }
  }
  const list = months.get(bestMonth);
  if (!list) return null;
  const sorted = [...list].sort((a, b) =>
    scenario.kind === 'hot' ? dayMax(a) - dayMax(b) : dayMean(a) - dayMean(b),
  );
  const rank = scenario.kind === 'hot' ? 0.9 : 0.1;
  const day =
    sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(rank * (sorted.length - 1))))]!;
  return finish(scenario.kind, bestMonth, day.dateIso, true, day.hours);
}

/** The hour a scenario shows: the one chosen, else the warmest hour (hot), midday (cold) or 15:00. */
export function scenarioHour(scenario: Scenario, resolved: ResolvedScenario | null): number {
  if (scenario.hour !== null) return Math.min(23, Math.max(0, Math.round(scenario.hour)));
  if (scenario.kind === 'hot') return resolved?.peakHour ?? 15;
  return scenario.kind === 'cold' ? 12 : 15;
}
