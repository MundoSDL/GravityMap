import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  climateNote,
  fetchDailyClimate,
  loadClimateNormals,
  monthlyNormals,
  niceAxis,
  NORMALS_YEARS,
  WET_DAY_MM,
  type RawDailyClimate,
} from '../../src/analysis/climate-normals';
import { build, DRY_SUMMER, EVEN } from './fixtures/climate-daily';
import { noteText } from '../../src/report/pages/shared';

const monthName = (m: number) => ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m]!;

describe('monthlyNormals', () => {
  it('averages ten years into twelve months', () => {
    const n = monthlyNormals(build(DRY_SUMMER, 2015, 2024))!;
    expect(n.months).toHaveLength(12);
    expect(n.fromYear).toBe(2015);
    expect(n.months[0]!.rainMm).toBeCloseTo(60, 5);
    expect(n.months[0]!.wetDays).toBe(9);
    expect(n.months[0]!.humidity).toBe(72);
    expect(n.months[0]!.tempMeanC).toBe(8);
    expect(n.months[0]!.tempMaxC).toBe(13);
    expect(n.months[0]!.tempMinC).toBe(3);
    expect(n.months[0]!.years).toBe(10);
    // Dry months have no rainy days.
    expect(n.months[6]!.wetDays).toBe(0);
    expect(n.annual.rainMm).toBeCloseTo(DRY_SUMMER.rain.reduce((a, b) => a + b, 0), 5);
    expect(n.annual.wetDays).toBe(DRY_SUMMER.wet.reduce((a, b) => a + b, 0));
  });

  it('finds the wettest and driest month and the wettest three months, wrapping the year end', () => {
    const n = monthlyNormals(build(DRY_SUMMER, 2015, 2024))!;
    expect(n.wettestMonth).toBe(1);
    expect(n.driestMonth).toBe(6);
    // December + January + February = 50 + 60 + 55 of 253 mm.
    expect(n.wetSeason.startMonth).toBe(12);
    expect(n.wetSeason.share).toBeCloseTo(165 / 253, 3);
  });

  it('keeps the driest and wettest year of a month', () => {
    const n = monthlyNormals(build(DRY_SUMMER, 2015, 2024, (y) => (y === 2020 ? 2 : y === 2016 ? 0.5 : 1)))!;
    expect(n.months[0]!.rainMinMm).toBeCloseTo(30, 5);
    expect(n.months[0]!.rainMaxMm).toBeCloseTo(120, 5);
    expect(n.months[0]!.rainMm).toBeCloseTo(60 * (8 + 2 + 0.5) / 10, 5);
  });

  it('skips a month of a year that has too few days, and scales a gappy one up', () => {
    const raw = build(EVEN, 2023, 2024);
    // January 2023: lose all rain records for 20 days -> that year does not count.
    for (let i = 0; i < 20; i++) raw.precipitation_sum[i] = null;
    // January 2024: lose 3 days of rain records (still over 80 %).
    const j24 = raw.time.indexOf('2024-01-01');
    for (let i = 0; i < 3; i++) raw.precipitation_sum[j24 + 20 + i] = null; // dry days, no effect on the total
    const n = monthlyNormals(raw)!;
    expect(n.months[0]!.years).toBe(1);
    // 28 of 31 days have a record: the month's 65 mm is scaled up to a full 31 days.
    expect(n.months[0]!.rainMm).toBeCloseTo(65 * (31 / 28), 5);
  });

  it('returns null for an empty record or one that misses months', () => {
    expect(monthlyNormals({ ...build(EVEN, 2024, 2024), time: [], precipitation_sum: [], temperature_2m_mean: [], temperature_2m_max: [], temperature_2m_min: [], relative_humidity_2m_mean: [] })).toBeNull();
    const half = build(EVEN, 2024, 2024);
    const cut = half.time.findIndex((t) => t.startsWith('2024-07'));
    for (const k of ['time', 'precipitation_sum', 'temperature_2m_mean', 'temperature_2m_max', 'temperature_2m_min', 'relative_humidity_2m_mean'] as const) {
      (half[k] as unknown[]).length = cut;
    }
    expect(monthlyNormals(half)).toBeNull();
  });

  it('counts a day as rainy from one millimetre, and drizzle only adds to the total', () => {
    expect(WET_DAY_MM).toBe(1);
    const raw = build(EVEN, 2024, 2024);
    const i = raw.time.indexOf('2024-08-31'); // a dry day in a month with 10 rainy days
    raw.precipitation_sum[i] = 0.9;
    raw.precipitation_sum[i - 1] = 1;
    const n = monthlyNormals(raw)!;
    expect(n.months[7]!.wetDays).toBe(11);
    expect(n.months[7]!.rainMm).toBeCloseTo(65 + 1.9, 5);
  });
});

describe('climateNote', () => {
  it('says dry, seasonal, humid or even from the place\'s own numbers', () => {
    const dry = monthlyNormals(build({ ...DRY_SUMMER, rain: DRY_SUMMER.rain.map((r) => r / 3), wet: DRY_SUMMER.wet.map((w) => Math.max(1, w)) }, 2015, 2024))!;
    expect(dry.annual.rainMm).toBeLessThan(250);
    expect(climateNote(dry, monthName).key).toBe('noteClimateDry');

    const seasonal = monthlyNormals(build(DRY_SUMMER, 2015, 2024))!;
    const s = climateNote(seasonal, monthName);
    expect(s.key).toBe('noteClimateSeasonal');
    expect(s.params).toMatchObject({ share: 65, from: 'Dec', to: 'Feb' });
    expect(noteText(s)).toContain('65 %');

    const humid = monthlyNormals(build({ ...EVEN, rh: EVEN.rh.map((v) => Math.max(v, 80)) }, 2015, 2024))!;
    expect(climateNote(humid, monthName).key).toBe('noteClimateHumid');

    const even = monthlyNormals(build({ ...EVEN, rh: EVEN.rh.map(() => 60) }, 2015, 2024))!;
    expect(climateNote(even, monthName).key).toBe('noteClimateEven');
  });
});

describe('fetchDailyClimate', () => {
  afterEach(() => vi.restoreAllMocks());

  function body(raw: RawDailyClimate) {
    return {
      daily: {
        time: raw.time,
        precipitation_sum: raw.precipitation_sum,
        temperature_2m_mean: raw.temperature_2m_mean,
        temperature_2m_max: raw.temperature_2m_max,
        temperature_2m_min: raw.temperature_2m_min,
        relative_humidity_2m_mean: raw.relative_humidity_2m_mean,
      },
    };
  }

  it('asks Open-Meteo for ten full years of daily values in the local time zone, once per place', async () => {
    const year = new Date().getUTCFullYear() - 1;
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body(build(DRY_SUMMER, year - 9, year))), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const n = await loadClimateNormals(40.1, 20.2);
    expect(n.toYear).toBe(year);
    expect(n.toYear - n.fromYear + 1).toBe(NORMALS_YEARS);
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('https://archive-api.open-meteo.com/v1/archive?');
    expect(url).toContain(`start_date=${year - 9}-01-01&end_date=${year}-12-31`);
    expect(url).toContain('daily=precipitation_sum,temperature_2m_mean,temperature_2m_max,temperature_2m_min,relative_humidity_2m_mean');
    expect(url).toContain('timezone=auto');
    await loadClimateNormals(40.1, 20.2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('rejects when the service fails or answers without daily values', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })));
    await expect(fetchDailyClimate(1.1, 2.2)).rejects.toThrow(/HTTP 429/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: true }), { status: 200 })));
    await expect(fetchDailyClimate(3.3, 4.4)).rejects.toThrow(/missing daily/);
    vi.unstubAllGlobals();
  });
});

describe('niceAxis', () => {
  it('rounds the top up to a tidy step', () => {
    expect(niceAxis(123)).toEqual({ top: 150, step: 50 });
    expect(niceAxis(9)).toEqual({ top: 10, step: 5 });
    expect(niceAxis(0)).toEqual({ top: 1, step: 1 });
  });
});

describe('ClimatePanel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('asks for the site\'s place, then shows the figures, the three charts and a note', async () => {
    const { render, h } = await import('preact');
    const { ClimatePanel } = await import('../../src/ui/analysis/ClimatePanel');
    const { siteModel } = await import('../../src/data/site-loader');
    const { buildSampleSite } = await import('./fixtures/report-site');
    const year = new Date().getUTCFullYear() - 1;
    const raw = build(DRY_SUMMER, year - 9, year);
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          daily: {
            time: raw.time,
            precipitation_sum: raw.precipitation_sum,
            temperature_2m_mean: raw.temperature_2m_mean,
            temperature_2m_max: raw.temperature_2m_max,
            temperature_2m_min: raw.temperature_2m_min,
            relative_humidity_2m_mean: raw.relative_humidity_2m_mean,
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    siteModel.value = buildSampleSite();
    const root = document.createElement('div');
    document.body.appendChild(root);
    render(h(ClimatePanel, {}), root);
    expect(root.querySelector('[data-testid="climate-loading"]')).not.toBeNull();
    await vi.waitFor(() => expect(root.querySelector('[data-testid="climate-panel"]')).not.toBeNull());
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]));
    const origin = siteModel.value.origin;
    expect(Number(url.searchParams.get('latitude'))).toBeCloseTo(origin.lat, 3);
    expect(Number(url.searchParams.get('longitude'))).toBeCloseTo(origin.lon, 3);
    expect(root.querySelector('[data-testid="climate-annual-rain"]')?.textContent).toContain('253');
    for (const chart of ['rain', 'humidity', 'temp']) {
      expect(root.querySelector(`[data-testid="climate-chart-${chart}"]`)).not.toBeNull();
    }
    expect(root.querySelectorAll('[data-testid^="climate-rain-"]')).toHaveLength(12);
    expect(root.querySelector('[data-testid="climate-design-note"]')?.textContent).toMatch(/65 %/);
    render(null, root);
    siteModel.value = null;
  });

  it('says so and offers a retry when the weather cannot be loaded', async () => {
    const { render, h } = await import('preact');
    const { ClimatePanel } = await import('../../src/ui/analysis/ClimatePanel');
    const { siteModel } = await import('../../src/data/site-loader');
    const { buildSampleSite } = await import('./fixtures/report-site');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const site = buildSampleSite();
    // A place no other test used, so nothing is cached for it.
    siteModel.value = { ...site, origin: { ...site.origin, lat: -33.9, lon: 18.4 } };
    const root = document.createElement('div');
    document.body.appendChild(root);
    render(h(ClimatePanel, {}), root);
    await vi.waitFor(() => expect(root.querySelector('[data-testid="climate-failed"]')).not.toBeNull());
    expect(root.querySelector('button')).not.toBeNull();
    render(null, root);
    siteModel.value = null;
  });
});
