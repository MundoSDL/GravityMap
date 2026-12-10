import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchClimate } from '../../src/analysis/climate';
import {
  computeThermalData,
  scenarioKey,
  setThermalScenario,
  thermalScenario,
} from '../../src/data/thermal-loader';
import fixture from '../fixtures/thermal/amman-trier-days.json';

function openMeteoBody(days = 40) {
  const time: string[] = [];
  const temp: number[] = [];
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < 24; h++) {
      const date = new Date(Date.UTC(2025, 6, 1 + d));
      time.push(`${date.toISOString().slice(0, 10)}T${String(h).padStart(2, '0')}:00`);
      temp.push(20 + 8 * Math.sin(((h - 9) / 24) * 2 * Math.PI) + d * 0.1);
    }
  }
  const fill = (v: number) => time.map(() => v);
  return {
    hourly: {
      time,
      temperature_2m: temp,
      relative_humidity_2m: fill(40),
      wind_speed_10m: fill(2),
      direct_normal_irradiance: time.map((_, i) => (i % 24 >= 6 && i % 24 <= 18 ? 700 : 0)),
      diffuse_radiation: fill(80),
      shortwave_radiation: fill(300),
      cloud_cover: fill(10),
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('fetchClimate', () => {
  it('asks Open-Meteo for local-time hourly weather at the place, for the last full year', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return { ok: true, json: async () => openMeteoBody() };
      }),
    );
    const raw = await fetchClimate(-33.8688, 151.2093); // Sydney: nothing here is Jordan or Germany
    const year = new Date().getUTCFullYear() - 1;
    expect(raw.year).toBe(year);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('archive-api.open-meteo.com');
    expect(urls[0]).toContain('latitude=-33.8688');
    expect(urls[0]).toContain('timezone=auto');
    expect(urls[0]).toContain('direct_normal_irradiance');
    expect(raw.time).toHaveLength(40 * 24);
  });

  it('falls back to the year before when the last one is not available', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        return calls === 1
          ? { ok: false, status: 400, json: async () => ({}) }
          : { ok: true, json: async () => openMeteoBody() };
      }),
    );
    const raw = await fetchClimate(1.2, 103.8);
    expect(calls).toBe(2);
    expect(raw.year).toBe(new Date().getUTCFullYear() - 2);
  });

  it('rejects a response without the hourly weather', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ hourly: { time: [] } }) })),
    );
    await expect(fetchClimate(10.5, 20.5)).rejects.toThrow();
  });
});

describe('scenario state', () => {
  it('resets the hour when the kind of day changes, and keys the overlay on the scenario', () => {
    setThermalScenario({ kind: 'hot', hour: 9 });
    expect(thermalScenario.value.hour).toBe(9);
    const hot9 = scenarioKey(thermalScenario.value);
    setThermalScenario({ kind: 'cold' });
    expect(thermalScenario.value.hour).toBeNull();
    expect(scenarioKey(thermalScenario.value)).not.toBe(hot9);
    setThermalScenario({ kind: 'typical', month: 4 });
    expect(scenarioKey(thermalScenario.value)).toContain(':4:');
    setThermalScenario({ kind: 'hot', month: 7, hour: null });
  });
});

describe('computeThermalData', () => {
  it('loads the weather for the site origin and hands the day to the worker', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => openMeteoBody(31) })),
    );
    const calls: unknown[][] = [];
    const worker = {
      thermalComfortMap: async (...args: unknown[]) => {
        calls.push(args);
        return {
          cells: { type: 'FeatureCollection', features: [] },
          hour: (args[1] as { hour: number }).hour,
          stats: {},
          profile: [],
          count: 0,
        };
      },
    };
    const model = {
      origin: { lat: fixture.trier.lat, lon: fixture.trier.lon },
      boundary: {},
      layers: { building: [], water: [], green: [] },
    };
    const data = await computeThermalData(
      model as never,
      { kind: 'hot', month: 7, hour: null },
      worker as never,
    );
    expect(calls).toHaveLength(1);
    const run = calls[0]![1] as { dateIso: string; hours: unknown[]; hour: number };
    expect(run.hours).toHaveLength(24);
    expect(run.dateIso.startsWith(`${data.year}-07`)).toBe(true);
    expect(data.hour).toBe(data.scenario.peakHour);
    expect(data.conditions.taC).toBeGreaterThan(20);
  });
});
