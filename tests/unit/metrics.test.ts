import { describe, expect, it } from 'vitest';
import {
  buildingFloors,
  computeMetricsLocal,
  type LocalBuilding,
} from '../../src/analysis/metrics';
import { metricsNote, windNote } from '../../src/analysis/design-notes';
import type { WindRose } from '../../src/model/types';

type Ring = Array<[number, number]>;
const rect = (x0: number, y0: number, x1: number, y1: number): Ring => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];
const SITE = [rect(0, 0, 100, 100)]; // 1 ha

describe('site metrics (known values)', () => {
  it('one 50 × 20 m building, 9 m high, fully inside a 100 × 100 m site', () => {
    const b: LocalBuilding = { polygons: [[rect(10, 10, 60, 30)]], height_m: 9 };
    const m = computeMetricsLocal(SITE, [b], []);
    expect(m.siteAreaM2).toBeCloseTo(10_000, 6);
    expect(m.buildingCount).toBe(1);
    expect(m.footprintM2).toBeCloseTo(1_000, 6);
    expect(m.coverage).toBeCloseTo(0.1, 9);
    expect(m.gfaM2).toBeCloseTo(3_000, 6); // 9 m / 3 m = 3 floors
    expect(m.far).toBeCloseTo(0.3, 9);
    expect(m.meanHeightM).toBeCloseTo(9, 9);
    expect(m.openShare).toBeCloseTo(0.9, 9);
  });

  it('clips buildings to the site and weights height by footprint inside', () => {
    const half: LocalBuilding = { polygons: [[rect(80, 0, 120, 50)]], height_m: 30, floors: 10 };
    const low: LocalBuilding = { polygons: [[rect(0, 0, 20, 20)]], height_m: 6 };
    const outside: LocalBuilding = { polygons: [[rect(200, 200, 220, 220)]], height_m: 50 };
    const m = computeMetricsLocal(SITE, [half, low, outside], []);
    expect(m.buildingCount).toBe(2);
    expect(m.footprintM2).toBeCloseTo(1_000 + 400, 6); // 20 × 50 inside + 20 × 20
    expect(m.gfaM2).toBeCloseTo(1_000 * 10 + 400 * 2, 6);
    expect(m.meanHeightM).toBeCloseTo((1_000 * 30 + 400 * 6) / 1_400, 9);
    expect(m.maxHeightM).toBe(30);
  });

  it('subtracts courtyards and counts only road length inside the site', () => {
    const ring: LocalBuilding = {
      polygons: [[rect(20, 20, 80, 80), rect(40, 40, 60, 60)]],
      height_m: 3,
    };
    const road = {
      line: [
        [-50, 50],
        [150, 50],
      ] as Ring,
    };
    const m = computeMetricsLocal(SITE, [ring], [road]);
    expect(m.footprintM2).toBeCloseTo(3_600 - 400, 6);
    expect(m.roadLengthM).toBeCloseTo(100, 6);
  });

  it('uses the stated floor count, else height / 3 m, at least one floor', () => {
    expect(buildingFloors({ height_m: 12, floors: 5 })).toBe(5);
    expect(buildingFloors({ height_m: 12 })).toBe(4);
    expect(buildingFloors({ height_m: 1 })).toBe(1);
  });
});

describe('design notes', () => {
  const base = computeMetricsLocal(SITE, [], []);
  it('picks the note by coverage band', () => {
    expect(metricsNote(base).key).toBe('noteMetricsEmpty');
    expect(metricsNote({ ...base, buildingCount: 1, coverage: 0.1, openShare: 0.9 })).toEqual({
      key: 'noteMetricsOpen',
      params: { open: 90 },
    });
    expect(metricsNote({ ...base, buildingCount: 3, coverage: 0.4, openShare: 0.6 }).key).toBe(
      'noteMetricsBalanced',
    );
    expect(metricsNote({ ...base, buildingCount: 9, coverage: 0.7, openShare: 0.3 }).key).toBe(
      'noteMetricsDense',
    );
  });

  it('names the prevailing wind and its lee side, or still air when calm', () => {
    const rose = {
      year: 2025,
      season: 'annual',
      calmPercent: 5,
      sectors: [],
      prevailingDirection: 'SW',
    } as WindRose;
    expect(windNote(rose)).toEqual({
      key: 'noteWindPrevailing',
      params: { from: 'SW', lee: 'NE' },
    });
    expect(windNote({ ...rose, calmPercent: 31.6 })).toEqual({
      key: 'noteWindCalm',
      params: { calm: 32 },
    });
  });
});
