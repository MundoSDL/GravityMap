// Daily weather records shaped like Open-Meteo's, made from a monthly profile (shapes only, not
// measured values), for the climate tests.
import type { RawDailyClimate } from '../../../src/analysis/climate-normals';

/** Monthly rain (mm), rainy days, humidity (%), mean temperature (°C) for a place. */
export interface Profile {
  rain: number[];
  wet: number[];
  rh: number[];
  ta: number[];
}

// Shapes only (a dry-summer hill city and a mild damp one), not measured values.
export const DRY_SUMMER: Profile = {
  rain: [60, 55, 35, 12, 4, 0, 0, 0, 1, 8, 28, 50],
  wet: [9, 8, 6, 3, 1, 0, 0, 0, 1, 2, 5, 8],
  rh: [72, 68, 58, 45, 38, 38, 42, 45, 42, 46, 58, 70],
  ta: [8, 9, 12, 17, 21, 24, 26, 26, 24, 20, 14, 10],
};
export const EVEN: Profile = {
  rain: [65, 55, 55, 45, 60, 65, 70, 65, 50, 60, 65, 75],
  wet: [14, 12, 12, 10, 11, 11, 11, 10, 9, 12, 13, 15],
  rh: [88, 84, 78, 72, 72, 72, 72, 74, 80, 86, 89, 90],
  ta: [1, 2, 6, 10, 14, 17, 19, 19, 15, 10, 5, 2],
};

/** Daily records for whole years, shaped by a profile; `yearScale` makes some years wetter. */
export function build(p: Profile, fromYear: number, toYear: number, yearScale: (y: number) => number = () => 1): RawDailyClimate {
  const time: string[] = [];
  const rain: number[] = [];
  const tm: number[] = [];
  const tx: number[] = [];
  const tn: number[] = [];
  const rh: number[] = [];
  for (let y = fromYear; y <= toYear; y++) {
    for (let m = 0; m < 12; m++) {
      const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const wetDays = Math.round(p.wet[m]!);
      for (let d = 1; d <= days; d++) {
        time.push(`${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
        // Rain falls on the first `wetDays` days of the month, split evenly.
        rain.push(d <= wetDays ? (p.rain[m]! * yearScale(y)) / wetDays : 0);
        tm.push(p.ta[m]!);
        tx.push(p.ta[m]! + 5);
        tn.push(p.ta[m]! - 5);
        rh.push(p.rh[m]!);
      }
    }
  }
  return {
    lat: 31.95,
    lon: 35.93,
    fromYear,
    toYear,
    fetchedAt: Date.now(),
    time,
    precipitation_sum: rain,
    temperature_2m_mean: tm,
    temperature_2m_max: tx,
    temperature_2m_min: tn,
    relative_humidity_2m_mean: rh,
  };
}

