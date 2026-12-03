import { describe, expect, it } from 'vitest';
import {
  airMass,
  buildingFacades,
  clearSkyDni,
  computeFacadeRose,
  dailyWallRadiation,
  sectorOf,
  sunSamplesForDay,
  wallIrradiance,
} from '../../src/analysis/facade-radiation';
import { computeSiteSkyView, obstaclesFrom, skyViewAt } from '../../src/analysis/sky-view';
import type { LocalBuilding } from '../../src/analysis/metrics';

type Ring = Array<[number, number]>;
const rect = (x0: number, y0: number, x1: number, y1: number): Ring => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

describe('facade radiation (known values)', () => {
  it('clear-sky beam: air mass 1 overhead gives 1353 × 0.7 W/m²', () => {
    expect(airMass(90)).toBeCloseTo(1, 3);
    expect(clearSkyDni(90)).toBeCloseTo(947.1, 0);
    expect(clearSkyDni(0)).toBe(0);
  });

  it('a wall facing the sun gets DNI × cos(altitude); a wall facing away gets nothing', () => {
    expect(wallIrradiance(180, 30, 180)).toBeCloseTo(clearSkyDni(30) * Math.cos(Math.PI / 6), 6);
    expect(wallIrradiance(0, 30, 180)).toBe(0);
    expect(wallIrradiance(90, 90, 180)).toBeCloseTo(0, 6); // sun overhead misses vertical walls
    expect(wallIrradiance(120, 40, 180)).toBeCloseTo(
      clearSkyDni(40) * Math.cos((40 * Math.PI) / 180) * 0.5,
      6,
    );
  });

  it('at 50° N on 21 December a north wall gets no direct sun and the south wall the most', () => {
    const s = sunSamplesForDay('2026-12-21', 50, 7);
    expect(dailyWallRadiation(0, s)).toBe(0);
    const south = dailyWallRadiation(180, s);
    for (const deg of [90, 135, 225, 270]) expect(dailyWallRadiation(deg, s)).toBeLessThan(south);
  });

  it('on the equator at the equinox east and west walls get the same sun', () => {
    const s = sunSamplesForDay('2026-03-20', 0, 0);
    const east = dailyWallRadiation(90, s);
    const west = dailyWallRadiation(270, s);
    expect(east).toBeGreaterThan(1);
    expect(Math.abs(east - west) / east).toBeLessThan(0.02);
  });

  it('finds the four walls of a 20 × 10 m box facing N, E, S, W with their areas', () => {
    const walls = buildingFacades([[rect(0, 0, 20, 10)]], 6);
    const bySector = new Map(walls.map((w) => [sectorOf(w.normalDeg), w.areaM2]));
    expect(bySector.get(0)).toBeCloseTo(120); // north wall 20 m × 6 m
    expect(bySector.get(4)).toBeCloseTo(60); // east wall 10 m × 6 m
    expect(bySector.get(8)).toBeCloseTo(120);
    expect(bySector.get(12)).toBeCloseTo(60);
    // The bottom edge (y = 0, from x 0 to 20) faces south, the right edge (x = 20) east.
    const bottom = walls.find((w) => Math.abs(w.mid[1] - -0.5) < 1e-9);
    expect(bottom && sectorOf(bottom.normalDeg)).toBe(8);
    const right = walls.find((w) => Math.abs(w.mid[0] - 20.5) < 1e-9);
    expect(right && sectorOf(right.normalDeg)).toBe(4);
    // A clockwise outline gives the same outward directions.
    const cw = buildingFacades([[rect(0, 0, 20, 10).reverse() as Ring]], 6);
    expect(cw.map((w) => sectorOf(w.normalDeg)).sort()).toEqual([0, 12, 4, 8].sort());
  });

  it('the rose totals wall area × daily radiation', () => {
    const s = sunSamplesForDay('2026-06-21', 50, 7);
    const b: LocalBuilding = { polygons: [[rect(0, 0, 10, 10)]], height_m: 3 };
    const rose = computeFacadeRose([b], s);
    const expected = [0, 90, 180, 270].reduce((acc, d) => acc + 30 * dailyWallRadiation(d, s), 0);
    expect(rose.totalKwh).toBeCloseTo(expected, 6);
    expect(rose.meanKwhPerM2).toBeCloseTo(expected / 120, 6);
  });
});

describe('sky view factor (known values)', () => {
  it('open ground sees the whole sky', () => {
    expect(skyViewAt(0, 0, obstaclesFrom([]))).toBe(1);
  });

  it('inside a ring wall of height H at radius R it is cos²(atan(H/R)): 0.5 when H = R', () => {
    const n = 180;
    const outer: Ring = [];
    const inner: Ring = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 2 * Math.PI;
      outer.push([41 * Math.cos(a), 41 * Math.sin(a)]);
      inner.push([40 * Math.cos(a), 40 * Math.sin(a)]);
    }
    const ring: LocalBuilding = { polygons: [[outer, inner]], height_m: 40 };
    expect(skyViewAt(0, 0, obstaclesFrom([ring]), { rays: 360 })).toBeCloseTo(0.5, 2);
  });

  it('in the middle of a long street canyon it is cos(atan(2H/W)): 0.707 when H = W/2', () => {
    const walls: LocalBuilding[] = [
      { polygons: [[rect(-2000, 10, 2000, 30)]], height_m: 10 },
      { polygons: [[rect(-2000, -30, 2000, -10)]], height_m: 10 },
    ];
    const svf = skyViewAt(0, 0, obstaclesFrom(walls), { rays: 720, maxDistanceM: 5000 });
    expect(svf).toBeCloseTo(Math.SQRT1_2, 2);
  });

  it('samples only open ground inside the site', () => {
    const site = [rect(0, 0, 100, 100)];
    const block: LocalBuilding = { polygons: [[rect(0, 0, 100, 50)]], height_m: 10 };
    const r = computeSiteSkyView(site, [block], { maxPoints: 100, rays: 36 });
    expect(r.points.length).toBeGreaterThan(30);
    expect(r.points.every((p) => p.y > 50)).toBe(true);
    expect(r.min).toBeLessThan(r.max);
  });
});

describe('facade and sky view design notes', () => {
  it('names the sunniest and dimmest wall directions', async () => {
    const { facadeNote } = await import('../../src/analysis/tool-notes');
    const kwh = new Array<number>(16).fill(1);
    kwh[8] = 3.25;
    kwh[0] = 0;
    const note = facadeNote({ kwhPerM2: kwh, wallAreaM2: [], meanKwhPerM2: 1, totalKwh: 1 });
    expect(note).toEqual({ key: 'noteFacade', params: { best: 'S', kwh: '3.3', worst: 'N' } });
  });

  it('picks the sky view note by the mean', async () => {
    const { skyViewNote } = await import('../../src/analysis/tool-notes');
    const r = {
      mean: 0.3,
      min: 0,
      max: 1,
      bands: { enclosed: 1, partly: 0, open: 0 },
      points: [{ x: 0, y: 0, svf: 0.3 }],
    };
    expect(skyViewNote(r)?.key).toBe('noteSkyEnclosed');
    expect(skyViewNote({ ...r, mean: 0.55 })?.key).toBe('noteSkyPartly');
    expect(skyViewNote({ ...r, mean: 0.8 })?.key).toBe('noteSkyOpen');
    expect(skyViewNote({ ...r, points: [] })).toBeNull();
  });
});

describe('shared walls', () => {
  it('a wall against a taller neighbour is not a facade; against a lower one only the part above counts', () => {
    const s = sunSamplesForDay('2026-06-21', 50, 7);
    const left: LocalBuilding = { polygons: [[rect(0, 0, 10, 10)]], height_m: 9 };
    const tall: LocalBuilding = { polygons: [[rect(10, 0, 20, 10)]], height_m: 12 };
    const low: LocalBuilding = { polygons: [[rect(10, 0, 20, 10)]], height_m: 3 };
    const alone = computeFacadeRose([left], s);
    const nextToTall = computeFacadeRose([left], s, 10, [left, tall]);
    const nextToLow = computeFacadeRose([left], s, 10, [left, low]);
    const sum = (r: { wallAreaM2: number[] }) => r.wallAreaM2.reduce((a, b) => a + b, 0);
    expect(sum(alone)).toBeCloseTo(4 * 90, 6);
    expect(sum(nextToTall)).toBeCloseTo(3 * 90, 6); // east wall hidden
    expect(sum(nextToLow)).toBeCloseTo(3 * 90 + 10 * 6, 6); // 6 m of the east wall shows
    expect(nextToLow.wallAreaM2[4]).toBeCloseTo(60, 6);
  });
});
