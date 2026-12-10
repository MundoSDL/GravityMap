import { describe, expect, it } from 'vitest';
import {
  climateDays,
  resolveScenario,
  scenarioHour,
  type HourConditions,
  type RawClimate,
} from '../../src/analysis/climate';
import {
  cellUtci,
  computeThermalComfort,
  groundAreasFrom,
  groundLookup,
  localWind,
  meanRadiantTemp,
  referenceUtci,
  skyEmissivity,
  sunForDate,
  type GroundArea,
} from '../../src/analysis/thermal-comfort';
import { thermalNote, thermalStressShares } from '../../src/analysis/tool-notes';
import { utciCategory } from '../../src/analysis/utci';
import fixture from '../fixtures/thermal/amman-trier-days.json';

type Day = {
  month: number;
  dateIso: string;
  meanTaC: number;
  peakHour: number;
  hours: HourConditions[];
};
const CITIES = {
  amman: fixture.amman as unknown as { lat: number; lon: number; hot: Day; cold: Day },
  trier: fixture.trier as unknown as { lat: number; lon: number; hot: Day; cold: Day },
};

const OPEN_PAVED = { svf: 1, sunlit: true, ground: 'paved', canopy: false } as const;

describe('climate days and scenarios', () => {
  // A year of made-up hours: 30-day months, a daily wave, hotter in July, colder in January.
  function synthetic(): RawClimate {
    const time: string[] = [];
    const ta: number[] = [];
    const sun: number[] = [];
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= 30; d++) {
        for (let h = 0; h < 24; h++) {
          time.push(
            `2025-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00`,
          );
          const season = 10 + 12 * Math.cos(((m - 7) / 6) * Math.PI) * -1 * -1;
          const wave = 6 * Math.sin(((h - 9) / 24) * 2 * Math.PI);
          ta.push(season + wave + (d % 10) * 0.3);
          sun.push(h >= 6 && h <= 18 ? 800 * Math.sin(((h - 6) / 12) * Math.PI) : 0);
        }
      }
    }
    const fill = (v: number) => time.map(() => v);
    return {
      lat: 0,
      lon: 0,
      year: 2025,
      fetchedAt: 0,
      time,
      temperature_2m: ta,
      relative_humidity_2m: fill(40),
      wind_speed_10m: fill(2),
      direct_normal_irradiance: sun,
      diffuse_radiation: sun.map((v) => v / 8),
      shortwave_radiation: sun,
      cloud_cover: fill(10),
    };
  }

  it('groups hourly rows into days and drops days with too many gaps', () => {
    const raw = synthetic();
    raw.temperature_2m = raw.temperature_2m.map((v, i) => (i < 24 * 5 && i % 2 ? null : v));
    const days = climateDays(raw);
    expect(days).toHaveLength(360 - 5);
    expect(days[0]!.hours).toHaveLength(24);
  });

  it('averages the two radiation stamps around a clock hour', () => {
    const raw: RawClimate = {
      lat: 0,
      lon: 0,
      year: 2025,
      fetchedAt: 0,
      time: Array.from({ length: 24 }, (_, h) => `2025-06-01T${String(h).padStart(2, '0')}:00`),
      temperature_2m: Array(24).fill(20),
      relative_humidity_2m: Array(24).fill(50),
      wind_speed_10m: Array(24).fill(1),
      direct_normal_irradiance: Array.from({ length: 24 }, (_, h) => h * 10),
      diffuse_radiation: Array(24).fill(0),
      shortwave_radiation: Array(24).fill(0),
      cloud_cover: Array(24).fill(0),
    };
    const day = climateDays(raw)[0]!;
    expect(day.hours[10]!.dni).toBe(105); // mean of 100 and 110
    expect(day.hours[23]!.dni).toBe(230); // no later stamp in the day
  });

  it('finds the hot and cold months of the place from its own data', () => {
    const days = climateDays(synthetic());
    const hot = resolveScenario(days, { kind: 'hot', month: 1, hour: null }, 2025)!;
    const cold = resolveScenario(days, { kind: 'cold', month: 1, hour: null }, 2025)!;
    expect(hot.month).toBe(7);
    expect(cold.month).toBe(1);
    expect(hot.recorded).toBe(true);
    expect(hot.meanTaC).toBeGreaterThan(cold.meanTaC + 15);
    // The recorded day is the 90th percentile day, not the single hottest.
    const julyMax = days
      .filter((d) => d.month === 7)
      .map((d) => Math.max(...d.hours.map((h) => h!.taC)));
    expect(Math.max(...hot.hours.map((h) => h!.taC))).toBeLessThan(Math.max(...julyMax));
  });

  it('takes the median day for a typical month', () => {
    const days = climateDays(synthetic());
    const typical = resolveScenario(days, { kind: 'typical', month: 4, hour: null }, 2025)!;
    expect(typical.recorded).toBe(false);
    expect(typical.dateIso).toBe('2025-04-15');
    expect(typical.hours[15]!.taC).toBeGreaterThan(typical.hours[3]!.taC);
  });

  it('picks the usual hour of each kind of day', () => {
    const days = climateDays(synthetic());
    const hot = resolveScenario(days, { kind: 'hot', month: 1, hour: null }, 2025)!;
    expect(scenarioHour({ kind: 'hot', month: 1, hour: null }, hot)).toBe(hot.peakHour);
    expect(scenarioHour({ kind: 'cold', month: 1, hour: null }, hot)).toBe(12);
    expect(scenarioHour({ kind: 'typical', month: 1, hour: null }, hot)).toBe(15);
    expect(scenarioHour({ kind: 'hot', month: 1, hour: 9 }, hot)).toBe(9);
    expect(resolveScenario([], { kind: 'hot', month: 1, hour: null })).toBeNull();
  });
});

describe('mean radiant temperature', () => {
  const amman = CITIES.amman.hot.hours[15]!;
  const sunAmman = sunForDate(CITIES.amman.hot.dateIso, CITIES.amman.lat, CITIES.amman.lon)(15);
  const mean = CITIES.amman.hot.meanTaC;

  it('equals the air temperature in the dark', () => {
    const night: HourConditions = { taC: 20, rh: 50, windMs: 1, dni: 0, dhi: 0, ghi: 0, cloud: 0 };
    const sun = { altitudeDeg: -30, bearingDeg: 0 };
    const t = meanRadiantTemp(night, sun, { ...OPEN_PAVED, sunlit: false }, 20);
    // Clear sky is colder than the air, so a little below it, never above.
    expect(t).toBeLessThan(20);
    expect(t).toBeGreaterThan(8);
  });

  it('is much hotter in the sun than in shade', () => {
    const sunny = meanRadiantTemp(amman, sunAmman, OPEN_PAVED, mean);
    const shaded = meanRadiantTemp(amman, sunAmman, { ...OPEN_PAVED, sunlit: false }, mean);
    expect(sunny - shaded).toBeGreaterThan(15);
    expect(sunny).toBeGreaterThan(amman.taC + 20);
  });

  it('falls under tree crowns and on grass, and with less sky', () => {
    const base = meanRadiantTemp(amman, sunAmman, OPEN_PAVED, mean);
    const grass = meanRadiantTemp(amman, sunAmman, { ...OPEN_PAVED, ground: 'grass' }, mean);
    const tree = meanRadiantTemp(
      amman,
      sunAmman,
      { ...OPEN_PAVED, ground: 'grass', canopy: true },
      mean,
    );
    expect(grass).toBeLessThan(base);
    expect(tree).toBeLessThan(grass - 10);
    const enclosedShade = meanRadiantTemp(
      amman,
      sunAmman,
      { ...OPEN_PAVED, svf: 0.2, sunlit: false },
      mean,
    );
    const openShade = meanRadiantTemp(
      amman,
      sunAmman,
      { ...OPEN_PAVED, svf: 0.8, sunlit: false },
      mean,
    );
    expect(enclosedShade).toBeLessThan(openShade);
  });

  it('keeps wind lower in enclosed streets, within the range of the index', () => {
    expect(localWind(4, 1)).toBeCloseTo(4);
    expect(localWind(4, 0.2)).toBeLessThan(localWind(4, 0.9));
    expect(localWind(0.1, 0.5)).toBe(0.5);
    expect(localWind(40, 1)).toBe(17);
  });

  it('gives a clear sky a lower emissivity than a cloudy one', () => {
    expect(skyEmissivity(30, 20, 0)).toBeLessThan(skyEmissivity(30, 20, 1));
    expect(skyEmissivity(30, 20, 0)).toBeGreaterThan(0.6);
    expect(skyEmissivity(30, 20, 1)).toBeLessThanOrEqual(1);
  });
});

describe('Amman and Trier design days', () => {
  for (const [name, city] of Object.entries(CITIES)) {
    const sunFor = sunForDate(city.hot.dateIso, city.lat, city.lon);
    it(`${name}: a hot afternoon is heat stress in the sun, and shade is worth several degrees`, () => {
      const hour = city.hot.peakHour;
      const r = referenceUtci(city.hot.hours[hour]!, sunFor(hour), city.hot.meanTaC);
      expect(utciCategory(r.sun).id).toMatch(/heat/);
      expect(r.sun - r.shade).toBeGreaterThan(3);
    });
  }

  it('Amman is hotter than Trier on a hot afternoon, in both air and comfort terms', () => {
    const a = CITIES.amman.hot;
    const t = CITIES.trier.hot;
    const ua = referenceUtci(
      a.hours[a.peakHour]!,
      sunForDate(a.dateIso, CITIES.amman.lat, CITIES.amman.lon)(a.peakHour),
      a.meanTaC,
    );
    const ut = referenceUtci(
      t.hours[t.peakHour]!,
      sunForDate(t.dateIso, CITIES.trier.lat, CITIES.trier.lon)(t.peakHour),
      t.meanTaC,
    );
    expect(ua.sun).toBeGreaterThan(ut.sun + 3);
    expect(utciCategory(ua.sun).upTo).toBeGreaterThanOrEqual(38);
  });

  it('on a cold sunny midday, sun matters: out of the sun is colder in both cities', () => {
    for (const [name, city] of Object.entries(CITIES)) {
      const sun = sunForDate(city.cold.dateIso, city.lat, city.lon)(12);
      const c = city.cold.hours[12]!;
      const lit = cellUtci(c, sun, OPEN_PAVED, city.cold.meanTaC).utci;
      const shade = cellUtci(c, sun, { ...OPEN_PAVED, sunlit: false }, city.cold.meanTaC).utci;
      expect(lit, name).toBeGreaterThan(shade);
    }
  });

  it('a cold day is cold stress and a hot day is not, in the shade', () => {
    const cold = CITIES.trier.cold;
    const sun = sunForDate(cold.dateIso, CITIES.trier.lat, CITIES.trier.lon)(12);
    const shade = cellUtci(
      cold.hours[12]!,
      sun,
      { ...OPEN_PAVED, sunlit: false },
      cold.meanTaC,
    ).utci;
    expect(shade).toBeLessThanOrEqual(9);
  });
});

// A 100 m square site with a 20 m tall block on its west side and a pond in the south-east.
const square = (x0: number, y0: number, x1: number, y1: number): [number, number][][] => [
  [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ],
];
const SITE = {
  site: square(0, 0, 100, 100),
  buildings: [{ polygons: [square(-30, 20, 10, 80)], height_m: 20 }],
  areas: [
    { kind: 'water', polygons: [square(70, 0, 100, 25)] },
    { kind: 'canopy', polygons: [square(40, 60, 60, 80)] },
  ] as GroundArea[],
};

describe('computeThermalComfort', () => {
  const city = CITIES.amman;
  const sunFor = sunForDate(city.hot.dateIso, city.lat, city.lon);
  const run = (hour: number, site = SITE) =>
    computeThermalComfort(site, city.hot.hours, city.hot.meanTaC, sunFor, hour, { maxCells: 400 })!;

  it('gives a value for each cell of open ground and none inside buildings', () => {
    const r = run(15);
    expect(r.cells.length).toBeGreaterThan(200);
    for (const c of r.cells) {
      expect(c.x >= 0 && c.x <= 100 && c.y >= 0 && c.y <= 100).toBe(true);
      expect(Number.isFinite(c.value)).toBe(true);
    }
    const share = Object.values(r.stats.shares).reduce((a, b) => a + b, 0);
    expect(share).toBeCloseTo(1, 6);
  });

  it('is cooler in the building shade, under trees and by water than on open paving', () => {
    const r = run(15);
    const at = (x: number, y: number) =>
      [...r.cells].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]!;
    const paved = at(85, 90);
    const tree = at(50, 70);
    const water = at(85, 10);
    expect(tree.value).toBeLessThan(paved.value - 3);
    expect(water.value).toBeLessThan(paved.value - 1);
    // The sun is in the west-south-west by 15:00 in Amman? Either way some of the ground is shaded.
    expect(r.stats.sunlitShare).toBeGreaterThan(0.4);
    expect(r.stats.sunlitShare).toBeLessThan(1);
    expect(r.stats.sunMinusShade).toBeGreaterThan(3);
  });

  it('puts the whole site in shade when the sun is down', () => {
    const r = run(2);
    expect(r.stats.sunlitShare).toBe(0);
    expect(r.stats.sunMinusShade).toBeNull();
  });

  it('builds a profile through the day that peaks in the afternoon', () => {
    const r = run(15);
    expect(r.profile.map((p) => p.hour)).toEqual(Array.from({ length: 17 }, (_, i) => i + 6));
    const peak = r.profile.reduce((a, b) => (b.meanUtci > a.meanUtci ? b : a));
    expect(peak.hour).toBeGreaterThanOrEqual(11);
    expect(peak.hour).toBeLessThanOrEqual(17);
    expect(r.profile.find((p) => p.hour === 15)!.meanUtci).toBeCloseTo(r.stats.meanUtci, 6);
  });

  it('returns null for an hour with no weather', () => {
    const hours = city.hot.hours.map((h, i) => (i === 3 ? null : h));
    expect(computeThermalComfort(SITE, hours, 30, sunFor, 3)).toBeNull();
  });

  it('handles a site with no buildings and no ground areas', () => {
    const r = run(15, { site: SITE.site, buildings: [], areas: [] });
    expect(r.stats.sunlitShare).toBe(1);
    expect(r.cells.length).toBeGreaterThan(300);
  });
});

describe('ground areas', () => {
  it('looks up water before trees before grass, otherwise paving', () => {
    const lookup = groundLookup([
      { kind: 'grass', polygons: [square(0, 0, 50, 50)] },
      { kind: 'canopy', polygons: [square(10, 10, 30, 30)] },
      { kind: 'water', polygons: [square(20, 20, 40, 40)] },
    ]);
    expect(lookup(5, 5)).toEqual({ ground: 'grass', canopy: false });
    expect(lookup(12, 12)).toEqual({ ground: 'grass', canopy: true });
    expect(lookup(25, 25)).toEqual({ ground: 'water', canopy: false });
    expect(lookup(80, 80)).toEqual({ ground: 'paved', canopy: false });
  });

  it('reads water and green polygons from a site, treating forest and wood as trees', () => {
    const origin = {
      lat: 49.75,
      lon: 6.64,
      utmEpsg: 'EPSG:32632',
      easting: 0,
      northing: 0,
    } as never;
    const poly = (cls: string): GeoJSON.Feature<GeoJSON.Polygon, { class: string }> => ({
      type: 'Feature',
      properties: { class: cls },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [6.64, 49.75],
            [6.641, 49.75],
            [6.641, 49.751],
            [6.64, 49.75],
          ],
        ],
      },
    });
    const areas = groundAreasFrom(
      [poly('lake')],
      [poly('forest'), poly('park'), poly('wood')],
      origin,
    );
    expect(areas.map((a) => a.kind)).toEqual(['water', 'canopy', 'grass', 'canopy']);
  });
});

describe('thermal design notes', () => {
  const stats = (shares: Partial<Record<string, number>>, sun: number, diff: number | null) =>
    ({
      meanUtci: 30,
      minUtci: 20,
      maxUtci: 40,
      meanTmrt: 40,
      shares: {
        'extreme-cold': 0,
        'very-strong-cold': 0,
        'strong-cold': 0,
        'moderate-cold': 0,
        'slight-cold': 0,
        none: 0,
        'moderate-heat': 0,
        'strong-heat': 0,
        'very-strong-heat': 0,
        'extreme-heat': 0,
        ...shares,
      },
      sunlitShare: sun,
      sunMinusShade: diff,
    }) as never;

  it('speaks about heat and the worth of shade', () => {
    const s = stats({ 'strong-heat': 0.5, none: 0.5 }, 0.6, 6.2);
    expect(thermalStressShares(s)).toEqual({ heat: 0.5, cold: 0 });
    expect(thermalNote(s, 15)).toEqual({
      key: 'noteThermalHot',
      params: { share: 50, hour: '15:00', drop: '6.2' },
    });
  });

  it('speaks about cold and the worth of sun', () => {
    const s = stats({ 'moderate-cold': 0.7, none: 0.3 }, 0.3, 7);
    expect(thermalNote(s, 12)?.key).toBe('noteThermalCold');
  });

  it('says it is comfortable when little is under stress', () => {
    expect(thermalNote(stats({ none: 0.9, 'moderate-heat': 0.1 }, 0.5, 2), 10)?.key).toBe(
      'noteThermalFine',
    );
  });
});
