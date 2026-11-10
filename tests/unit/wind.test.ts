// tests/unit/wind.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  binWindRoseData,
  clearWindCache,
  COMPASS_16_LABELS,
  fetchArchiveWindData,
  loadWindRoseForLocation,
  WIND_SPEED_CLASSES,
  type RawArchiveWindData,
  type WindSeason,
} from '../../src/analysis/wind';
import type { WindRoseSector } from '../../src/model/types';

function sumSectorBins(sectors: WindRoseSector[]): number {
  return sectors.reduce(
    (acc, s) => acc + s.bins.reduce((bAcc, b) => bAcc + b, 0),
    0,
  );
}

function generateSyntheticYearData(year = 2025): RawArchiveWindData {
  const time: string[] = [];
  const wind_speed_10m: Array<number | null> = [];
  const wind_direction_10m: Array<number | null> = [];

  const start = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
  const totalHours = 8760; // 365 days

  for (let h = 0; h < totalHours; h++) {
    const d = new Date(start.getTime() + h * 3600 * 1000);
    const iso = d.toISOString().slice(0, 16); // "YYYY-MM-DDTHH:mm"
    time.push(iso);

    // Realistic distribution including calms, gentle breezes, gales, and varied directions
    if (h % 15 === 0) {
      // Calm hour (< 0.5 m/s)
      wind_speed_10m.push(0.2);
      wind_direction_10m.push((h * 37) % 360);
    } else if (h % 50 === 0) {
      // Strong gale (> 10 m/s)
      wind_speed_10m.push(12.5);
      wind_direction_10m.push(225); // SW gale
    } else {
      // Varied speeds between 0.6 m/s and 9.5 m/s
      const speed = 0.6 + ((h * 13) % 90) / 10;
      const dir = (h * 41 + 17) % 360;
      wind_speed_10m.push(speed);
      wind_direction_10m.push(dir);
    }
  }

  return {
    lat: 49.7567,
    lon: 6.6414,
    year,
    fetchedAt: Date.now(),
    time,
    wind_speed_10m,
    wind_direction_10m,
  };
}

describe('Open-Meteo ERA5 Wind Rose Engine (Phase 4)', () => {
  beforeEach(async () => {
    await clearWindCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. Speed Classes & Compass Labels Metadata', () => {
    it('defines 6 non-calm speed classes spanning 0.5 to Infinity', () => {
      expect(WIND_SPEED_CLASSES).toHaveLength(6);
      expect(WIND_SPEED_CLASSES[0]?.min_ms).toBe(0.5);
      expect(WIND_SPEED_CLASSES[0]?.max_ms).toBe(2);
      expect(WIND_SPEED_CLASSES[5]?.min_ms).toBe(10);
      expect(WIND_SPEED_CLASSES[5]?.max_ms).toBe(Infinity);
    });

    it('defines 16 compass directions starting at North', () => {
      expect(COMPASS_16_LABELS).toHaveLength(16);
      expect(COMPASS_16_LABELS[0]).toBe('N');
      expect(COMPASS_16_LABELS[4]).toBe('E');
      expect(COMPASS_16_LABELS[8]).toBe('S');
      expect(COMPASS_16_LABELS[12]).toBe('W');
    });
  });

  describe('2. Conservation Invariant (Phase 4 Acceptance Criterion 4)', () => {
    it('guarantees calmPercent + sum(all 16 sectors 6 bins) === 100.0% (±0.01%) for annual and all 4 seasons', () => {
      const raw = generateSyntheticYearData(2025);
      const seasons: WindSeason[] = ['annual', 'DJF', 'MAM', 'JJA', 'SON'];

      for (const season of seasons) {
        const rose = binWindRoseData(raw, season);

        expect(rose.sectors).toHaveLength(16);
        for (const sector of rose.sectors) {
          expect(sector.bins).toHaveLength(6);
        }

        const totalPercent = rose.calmPercent + sumSectorBins(rose.sectors);
        expect(totalPercent).toBeCloseTo(100.0, 2);
        expect(Math.abs(totalPercent - 100.0)).toBeLessThan(0.01);
      }
    });

    it('maintains conservation even with scattered null and NaN entries', () => {
      const raw = generateSyntheticYearData(2025);
      // Inject null and NaN values
      for (let i = 0; i < 500; i += 7) {
        raw.wind_speed_10m[i] = null;
        raw.wind_direction_10m[i] = null;
      }
      for (let i = 1; i < 500; i += 11) {
        raw.wind_speed_10m[i] = Number.NaN;
      }

      const rose = binWindRoseData(raw, 'annual');
      const totalPercent = rose.calmPercent + sumSectorBins(rose.sectors);
      expect(totalPercent).toBeCloseTo(100.0, 2);
      expect(Math.abs(totalPercent - 100.0)).toBeLessThan(0.01);
    });
  });

  describe('3. 16-Sector Boundary Accuracy', () => {
    it('bins 355° and 5° into North (0°)', () => {
      const raw: RawArchiveWindData = {
        lat: 49.75,
        lon: 6.65,
        year: 2025,
        fetchedAt: Date.now(),
        time: ['2025-01-01T00:00', '2025-01-01T01:00'],
        wind_speed_10m: [3.0, 3.0],
        wind_direction_10m: [355, 5],
      };

      const rose = binWindRoseData(raw, 'annual');
      const north = rose.sectors.find((s) => s.label === 'N');
      expect(north).toBeDefined();
      // Both entries should be in North sector, speed class 1 (2-4 m/s)
      expect(north?.bins[1]).toBeCloseTo(100.0, 2);
      expect(rose.prevailingDirection).toBe('N');
    });

    it('bins 11.26° into NNE (22.5°)', () => {
      const raw: RawArchiveWindData = {
        lat: 49.75,
        lon: 6.65,
        year: 2025,
        fetchedAt: Date.now(),
        time: ['2025-01-01T00:00'],
        wind_speed_10m: [3.0],
        wind_direction_10m: [11.26],
      };

      const rose = binWindRoseData(raw, 'annual');
      const nne = rose.sectors.find((s) => s.label === 'NNE');
      expect(nne?.bins[1]).toBeCloseTo(100.0, 2);
      expect(rose.prevailingDirection).toBe('NNE');
    });

    it('bins 180° into S, 225° into SW, and 270° into W', () => {
      const raw: RawArchiveWindData = {
        lat: 49.75,
        lon: 6.65,
        year: 2025,
        fetchedAt: Date.now(),
        time: ['2025-01-01T00:00', '2025-01-01T01:00', '2025-01-01T02:00'],
        wind_speed_10m: [4.5, 4.5, 4.5],
        wind_direction_10m: [180, 225, 270],
      };

      const rose = binWindRoseData(raw, 'annual');
      const s = rose.sectors.find((sec) => sec.label === 'S');
      const sw = rose.sectors.find((sec) => sec.label === 'SW');
      const w = rose.sectors.find((sec) => sec.label === 'W');

      expect(s?.bins[2]).toBeCloseTo(100 / 3, 2);
      expect(sw?.bins[2]).toBeCloseTo(100 / 3, 2);
      expect(w?.bins[2]).toBeCloseTo(100 / 3, 2);
    });
  });

  describe('4. Speed Class Binning & Prevailing Direction', () => {
    it('correctly categorizes wind speed into 6 bins and detects SW as prevailing', () => {
      const times: string[] = [];
      const speeds: number[] = [];
      const dirs: number[] = [];

      // 80 hours of SW (225°) wind at 5.2 m/s -> Bin 2 (4-6 m/s)
      for (let i = 0; i < 80; i++) {
        times.push(`2025-05-01T${String(i % 24).padStart(2, '0')}:00`);
        speeds.push(5.2);
        dirs.push(225);
      }

      // 20 hours of N (0°) wind at 1.5 m/s -> Bin 0 (0.5-2 m/s)
      for (let i = 0; i < 20; i++) {
        times.push(`2025-05-02T${String(i % 24).padStart(2, '0')}:00`);
        speeds.push(1.5);
        dirs.push(0);
      }

      const raw: RawArchiveWindData = {
        lat: 49.75,
        lon: 6.65,
        year: 2025,
        fetchedAt: Date.now(),
        time: times,
        wind_speed_10m: speeds,
        wind_direction_10m: dirs,
      };

      const rose = binWindRoseData(raw, 'annual');
      expect(rose.prevailingDirection).toBe('SW');

      const sw = rose.sectors.find((s) => s.label === 'SW');
      expect(sw?.bins[2]).toBeCloseTo(80.0, 2);
      expect(sw?.bins[0]).toBe(0);

      const n = rose.sectors.find((s) => s.label === 'N');
      expect(n?.bins[0]).toBeCloseTo(20.0, 2);
      expect(rose.calmPercent).toBe(0);
    });

    it('defaults prevailing direction to N when all hours are calm (< 0.5 m/s)', () => {
      const raw: RawArchiveWindData = {
        lat: 49.75,
        lon: 6.65,
        year: 2025,
        fetchedAt: Date.now(),
        time: ['2025-01-01T00:00', '2025-01-01T01:00'],
        wind_speed_10m: [0.1, 0.3],
        wind_direction_10m: [180, 270],
      };

      const rose = binWindRoseData(raw, 'annual');
      expect(rose.calmPercent).toBe(100.0);
      expect(rose.prevailingDirection).toBe('N');
      expect(sumSectorBins(rose.sectors)).toBe(0);
    });
  });

  describe('5. Season Filtering', () => {
    it('correctly filters DJF to Dec, Jan, Feb only', () => {
      const raw: RawArchiveWindData = {
        lat: 49.75,
        lon: 6.65,
        year: 2025,
        fetchedAt: Date.now(),
        time: [
          '2025-01-15T12:00', // Jan -> DJF
          '2025-02-15T12:00', // Feb -> DJF
          '2025-06-15T12:00', // Jun -> JJA
          '2025-07-15T12:00', // Jul -> JJA
          '2025-10-15T12:00', // Oct -> SON
          '2025-12-15T12:00', // Dec -> DJF
        ],
        wind_speed_10m: [2.5, 2.5, 2.5, 2.5, 2.5, 2.5],
        wind_direction_10m: [0, 0, 90, 90, 180, 0],
      };

      // DJF should only count the 3 hours in Jan, Feb, Dec (all North 0°)
      const djf = binWindRoseData(raw, 'DJF');
      const northDJF = djf.sectors.find((s) => s.label === 'N');
      expect(northDJF?.bins[1]).toBeCloseTo(100.0, 2);
      expect(djf.sectors.find((s) => s.label === 'E')?.bins[1]).toBe(0);

      // JJA should only count the 2 hours in Jun, Jul (both East 90°)
      const jja = binWindRoseData(raw, 'JJA');
      const eastJJA = jja.sectors.find((s) => s.label === 'E');
      expect(eastJJA?.bins[1]).toBeCloseTo(100.0, 2);
      expect(jja.sectors.find((s) => s.label === 'N')?.bins[1]).toBe(0);
    });
  });

  describe('6. 365-Day Cache & Open-Meteo Fetching', () => {
    it('caches archive wind data so switching seasons requires zero additional network fetches', async () => {
      const synthetic = generateSyntheticYearData(2025);
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          latitude: 49.75,
          longitude: 6.65,
          hourly: {
            time: synthetic.time,
            wind_speed_10m: synthetic.wind_speed_10m,
            wind_direction_10m: synthetic.wind_direction_10m,
          },
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      // 1. Initial load for annual
      const res1 = await loadWindRoseForLocation(49.7567, 6.6414, 'annual');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(res1.windRose.season).toBe('annual');

      // 2. Switch season to JJA: must use cache and NOT call fetch again!
      const res2 = await loadWindRoseForLocation(49.7567, 6.6414, 'JJA');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(res2.windRose.season).toBe('JJA');

      // 3. Switch season to DJF
      const res3 = await loadWindRoseForLocation(49.7567, 6.6414, 'DJF');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(res3.windRose.season).toBe('DJF');
    });

    it('reuses cached data for nearby coordinates within 0.05° (~5 km)', async () => {
      const synthetic = generateSyntheticYearData(2025);
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          hourly: {
            time: synthetic.time,
            wind_speed_10m: synthetic.wind_speed_10m,
            wind_direction_10m: synthetic.wind_direction_10m,
          },
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      // Coordinate A: 49.7567, 6.6414 -> rounded is 49.75, 6.65
      await fetchArchiveWindData(49.7567, 6.6414);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Coordinate B: 49.7540, 6.6440 -> rounded is 49.75, 6.65
      await fetchArchiveWindData(49.754, 6.644);
      expect(fetchMock).toHaveBeenCalledTimes(1); // No new fetch
    });

    it('falls back to 2024 if 2025 archive request fails', async () => {
      const synthetic = generateSyntheticYearData(2024);
      const fetchMock = vi
        .fn()
        // First call (2025) fails
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          statusText: 'Bad Request: start date out of archive range',
        })
        // Second call (2024 fallback) succeeds
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            hourly: {
              time: synthetic.time,
              wind_speed_10m: synthetic.wind_speed_10m,
              wind_direction_10m: synthetic.wind_direction_10m,
            },
          }),
        });
      vi.stubGlobal('fetch', fetchMock);

      const raw = await fetchArchiveWindData(49.7567, 6.6414);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(raw.year).toBe(2024);
    });

    it('clearWindCache removes cached entries so fetch is triggered again', async () => {
      const synthetic = generateSyntheticYearData(2025);
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          hourly: {
            time: synthetic.time,
            wind_speed_10m: synthetic.wind_speed_10m,
            wind_direction_10m: synthetic.wind_direction_10m,
          },
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      await fetchArchiveWindData(49.7567, 6.6414);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await clearWindCache();

      await fetchArchiveWindData(49.7567, 6.6414);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('honors AbortSignal when cancelled', async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(
        fetchArchiveWindData(49.7567, 6.6414, controller.signal),
      ).rejects.toThrow();
    });
  });
});
