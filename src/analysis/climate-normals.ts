// src/analysis/climate-normals.ts
// Rain, rainy days, humidity and temperature by month at any place on Earth: the average of the
// last ten full years of Open-Meteo's ERA5 daily record, so one wet or dry year does not set
// the picture. Nothing here names a city or a country; the seasons come from the place's own
// data (and `timezone=auto` makes the days local days).
import { get, set } from 'idb-keyval';
import type { DesignNote } from './design-notes';

/** A day with at least this much precipitation counts as a rainy day (the WMO convention). */
export const WET_DAY_MM = 1;
/** Years of record averaged. */
export const NORMALS_YEARS = 10;

/** Daily weather as Open-Meteo returns it; dates are local calendar days. */
export interface RawDailyClimate {
  lat: number;
  lon: number;
  fromYear: number;
  toYear: number;
  fetchedAt: number;
  time: string[];
  precipitation_sum: Array<number | null>;
  temperature_2m_mean: Array<number | null>;
  temperature_2m_max: Array<number | null>;
  temperature_2m_min: Array<number | null>;
  relative_humidity_2m_mean: Array<number | null>;
}

export const NORMALS_CACHE_PREFIX = 'gravitymap:climate-normals-v1:';
export const NORMALS_CACHE_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const memoryCache = new Map<string, RawDailyClimate>();
/** Requests on their way, so two callers asking for the same place share one. */
const pending = new Map<string, Promise<RawDailyClimate>>();

function cacheKey(lat: number, lon: number): string {
  // ERA5 cells are about 25 km wide; 0.05° (about 5 km) is plenty fine.
  return `${NORMALS_CACHE_PREFIX}${(Math.round(lat * 20) / 20).toFixed(2)}:${(Math.round(lon * 20) / 20).toFixed(2)}`;
}

const DAILY = [
  'precipitation_sum',
  'temperature_2m_mean',
  'temperature_2m_max',
  'temperature_2m_min',
  'relative_humidity_2m_mean',
] as const;

function isRawDaily(data: unknown): data is { daily: Record<string, unknown[]> } {
  const d = (data as { daily?: Record<string, unknown> } | null)?.daily;
  return !!d && Array.isArray(d.time) && DAILY.every((k) => Array.isArray(d[k]));
}

/**
 * The last ten full years of daily weather at a place (cached for a year). Callers asking for the
 * same place at the same time share one request, and a caller that gives up (its `signal`) does not
 * cancel it for the others: the answer still lands in the cache.
 */
export function fetchDailyClimate(lat: number, lon: number, signal?: AbortSignal): Promise<RawDailyClimate> {
  const key = cacheKey(lat, lon);
  let load = pending.get(key);
  if (!load) {
    load = loadDailyClimate(key, lat, lon).finally(() => pending.delete(key));
    pending.set(key, load);
  }
  if (!signal) return load;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<RawDailyClimate>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    load!.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

async function loadDailyClimate(key: string, lat: number, lon: number): Promise<RawDailyClimate> {
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.fetchedAt < NORMALS_CACHE_TTL_MS) return mem;
  try {
    const stored = await get<RawDailyClimate>(key);
    if (stored && Date.now() - stored.fetchedAt < NORMALS_CACHE_TTL_MS) {
      memoryCache.set(key, stored);
      return stored;
    }
  } catch {
    // No IndexedDB (tests, private mode): fetch instead.
  }

  const toYear = new Date().getUTCFullYear() - 1;
  const fromYear = toYear - NORMALS_YEARS + 1;
  const url =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}` +
    `&longitude=${lon.toFixed(4)}&start_date=${fromYear}-01-01&end_date=${toYear}-12-31` +
    `&daily=${DAILY.join(',')}&timezone=auto`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const data: unknown = await res.json();
  if (!isRawDaily(data)) throw new Error('Open-Meteo response is missing daily weather');
  const d = data.daily as unknown as Omit<
    RawDailyClimate,
    'lat' | 'lon' | 'fromYear' | 'toYear' | 'fetchedAt'
  >;
  const raw: RawDailyClimate = {
    lat,
    lon,
    fromYear,
    toYear,
    fetchedAt: Date.now(),
    time: d.time,
    precipitation_sum: d.precipitation_sum,
    temperature_2m_mean: d.temperature_2m_mean,
    temperature_2m_max: d.temperature_2m_max,
    temperature_2m_min: d.temperature_2m_min,
    relative_humidity_2m_mean: d.relative_humidity_2m_mean,
  };
  memoryCache.set(key, raw);
  try {
    await set(key, raw);
  } catch {
    // Not stored; it is fetched again next time.
  }
  return raw;
}

// --- Monthly normals ------------------------------------------------------------------------

/** One calendar month, averaged over the years of record. */
export interface MonthNormals {
  /** 1–12. */
  month: number;
  /** Mean total precipitation, mm. */
  rainMm: number;
  /** Least and most rain this month had in any one year, mm. */
  rainMinMm: number;
  rainMaxMm: number;
  /** Mean number of days with at least {@link WET_DAY_MM} of rain. */
  wetDays: number;
  /** Mean of the daily mean relative humidity, %. Null when the record has too little of it. */
  humidity: number | null;
  /** Mean air temperature, mean daily maximum and mean daily minimum, °C. Null when missing. */
  tempMeanC: number | null;
  tempMaxC: number | null;
  tempMinC: number | null;
  /** Years that had enough days to count. */
  years: number;
}

export interface ClimateNormals {
  lat: number;
  lon: number;
  fromYear: number;
  toYear: number;
  /** Twelve entries, January to December. */
  months: MonthNormals[];
  annual: {
    rainMm: number;
    wetDays: number;
    /** Mean over the months that have the figure; null when no month has it. */
    humidity: number | null;
    tempMeanC: number | null;
  };
  /** The months (1–12) with the most and the least rain. */
  wettestMonth: number;
  driestMonth: number;
  /** The wettest run of three months in a row (wrapping over the year's end): start and share. */
  wetSeason: { startMonth: number; share: number };
}

const DAY_SHARE_NEEDED = 0.8;

function num(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function mean(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}

/**
 * Averages daily records into twelve months. A month of one year counts only when at least
 * 80 % of its days have a record, so a gap does not pull the rain down. Returns null when no
 * month has usable data.
 */
export function monthlyNormals(raw: RawDailyClimate): ClimateNormals | null {
  interface Acc {
    days: number;
    rain: number;
    rainDays: number;
    wet: number;
    rh: number[];
    tm: number[];
    tx: number[];
    tn: number[];
  }
  const perYearMonth = new Map<string, Acc>();
  for (let i = 0; i < raw.time.length; i++) {
    const stamp = raw.time[i];
    if (!stamp) continue;
    const key = stamp.slice(0, 7);
    let acc = perYearMonth.get(key);
    if (!acc) {
      acc = { days: 0, rain: 0, rainDays: 0, wet: 0, rh: [], tm: [], tx: [], tn: [] };
      perYearMonth.set(key, acc);
    }
    acc.days++;
    const p = num(raw.precipitation_sum[i]);
    if (p !== null) {
      acc.rainDays++;
      acc.rain += Math.max(0, p);
      if (p >= WET_DAY_MM) acc.wet++;
    }
    const rh = num(raw.relative_humidity_2m_mean[i]);
    if (rh !== null) acc.rh.push(Math.min(100, Math.max(0, rh)));
    const tm = num(raw.temperature_2m_mean[i]);
    if (tm !== null) acc.tm.push(tm);
    const tx = num(raw.temperature_2m_max[i]);
    if (tx !== null) acc.tx.push(tx);
    const tn = num(raw.temperature_2m_min[i]);
    if (tn !== null) acc.tn.push(tn);
  }

  const months: MonthNormals[] = [];
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    const rows = [...perYearMonth.entries()].filter(([k]) => k.slice(5, 7) === mm).map(([, a]) => a);
    const rainRows = rows.filter((a) => a.days > 0 && a.rainDays / a.days >= DAY_SHARE_NEEDED);
    if (rainRows.length === 0) continue;
    // A month with a few days missing is scaled up to a full month so totals stay comparable.
    const total = (a: Acc) => (a.rain / a.rainDays) * a.days;
    const wet = (a: Acc) => (a.wet / a.rainDays) * a.days;
    const totals = rainRows.map(total);
    // Humidity and temperature follow the same 80 % rule as rain, each on its own: a year whose
    // series is mostly empty is left out, and a month with nothing left stays empty (null).
    const covered = (pick: (a: Acc) => number[]) =>
      mean(rows.filter((a) => a.days > 0 && pick(a).length / a.days >= DAY_SHARE_NEEDED).flatMap(pick));
    const rh = covered((a) => a.rh);
    const tm = covered((a) => a.tm);
    const tx = covered((a) => a.tx);
    const tn = covered((a) => a.tn);
    months.push({
      month: m,
      rainMm: mean(totals) ?? 0,
      rainMinMm: Math.min(...totals),
      rainMaxMm: Math.max(...totals),
      wetDays: mean(rainRows.map(wet)) ?? 0,
      humidity: rh,
      tempMeanC: tm,
      tempMaxC: tx,
      tempMinC: tn,
      years: rainRows.length,
    });
  }
  if (months.length < 12) return null;

  const annualRain = months.reduce((a, m) => a + m.rainMm, 0);
  let wettest = months[0]!;
  let driest = months[0]!;
  for (const m of months) {
    if (m.rainMm > wettest.rainMm) wettest = m;
    if (m.rainMm < driest.rainMm) driest = m;
  }
  let seasonStart = 1;
  let seasonRain = -1;
  for (let i = 0; i < 12; i++) {
    const r = months[i]!.rainMm + months[(i + 1) % 12]!.rainMm + months[(i + 2) % 12]!.rainMm;
    if (r > seasonRain) {
      seasonRain = r;
      seasonStart = i + 1;
    }
  }
  return {
    lat: raw.lat,
    lon: raw.lon,
    fromYear: raw.fromYear,
    toYear: raw.toYear,
    months,
    annual: {
      rainMm: annualRain,
      wetDays: months.reduce((a, m) => a + m.wetDays, 0),
      humidity: mean(months.flatMap((m) => (m.humidity === null ? [] : [m.humidity]))),
      tempMeanC: mean(months.flatMap((m) => (m.tempMeanC === null ? [] : [m.tempMeanC]))),
    },
    wettestMonth: wettest.month,
    driestMonth: driest.month,
    wetSeason: {
      startMonth: seasonStart,
      share: annualRain > 0 ? seasonRain / annualRain : 0,
    },
  };
}

/** Normals for a place: loads (or reads from the cache) and averages. */
export async function loadClimateNormals(
  lat: number,
  lon: number,
  signal?: AbortSignal,
): Promise<ClimateNormals> {
  const normals = monthlyNormals(await fetchDailyClimate(lat, lon, signal));
  if (!normals) throw new Error('No usable climate record for this place');
  return normals;
}

// --- Design note ----------------------------------------------------------------------------

/** Under this much rain a year a place is dry: water is scarce and worth keeping. */
export const DRY_CLIMATE_MM = 250;
/** When this share of the year's rain falls in three months, the rain is seasonal. */
export const SEASONAL_SHARE = 0.6;
/** A year-round mean humidity above this is a humid climate. */
export const HUMID_PCT = 75;

/** The month names a note uses are filled by the caller (they depend on the language). */
export function climateNote(
  n: ClimateNormals,
  monthName: (month: number) => string,
): DesignNote {
  const rain = Math.round(n.annual.rainMm);
  const first = n.wetSeason.startMonth;
  const last = ((first + 1) % 12) + 1;
  const season = { from: monthName(first), to: monthName(last) };
  if (n.annual.rainMm < DRY_CLIMATE_MM) {
    return { key: 'noteClimateDry', params: { rain } };
  }
  if (n.wetSeason.share >= SEASONAL_SHARE) {
    return {
      key: 'noteClimateSeasonal',
      params: { share: Math.round(n.wetSeason.share * 100), ...season },
    };
  }
  if (n.annual.humidity !== null && n.annual.humidity >= HUMID_PCT) {
    return { key: 'noteClimateHumid', params: { rain, rh: Math.round(n.annual.humidity) } };
  }
  return { key: 'noteClimateEven', params: { rain } };
}

/** A rounded-up axis maximum with a tick step: 1, 2, 5 times a power of ten. */
export function niceAxis(max: number, ticks = 4): { top: number; step: number } {
  if (!(max > 0)) return { top: 1, step: 1 };
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
  return { top: Math.ceil(max / step) * step, step };
}

/**
 * The tick values of an axis from `lo` to `hi`, one every `step`. Each is worked out from its index
 * and rounded to the step's decimals, so 0.1 steps give 0.3 and not 0.30000000000000004.
 */
export function axisTicks(lo: number, hi: number, step: number): number[] {
  if (!(step > 0) || !(hi >= lo)) return [lo];
  const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(step) - 1e-9)));
  const out: number[] = [];
  for (let i = 0; lo + i * step <= hi + step * 1e-6; i++) out.push(Number((lo + i * step).toFixed(decimals)));
  return out;
}

/** The temperature axis range: whole tens, always at least ten degrees tall. Null without data. */
export function temperatureRange(
  months: ReadonlyArray<{ tempMinC: number | null; tempMaxC: number | null }>,
): { lo: number; hi: number } | null {
  const mins = months.flatMap((m) => (m.tempMinC === null ? [] : [m.tempMinC]));
  const maxs = months.flatMap((m) => (m.tempMaxC === null ? [] : [m.tempMaxC]));
  if (mins.length === 0 || maxs.length === 0) return null;
  const lo = Math.min(0, Math.floor(Math.min(...mins) / 10) * 10);
  const hi = Math.max(Math.ceil(Math.max(...maxs) / 10) * 10, lo + 10);
  return { lo, hi };
}
