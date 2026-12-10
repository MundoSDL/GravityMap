import { describe, expect, it } from 'vitest';
import {
  UTCI_CATEGORIES,
  saturationVapourPressureHpa,
  utci,
  utciCategory,
  utciInRange,
  vapourPressureKpa,
} from '../../src/analysis/utci';

// Reference values from pythermalcomfort 4.8.1 (the open UTCI polynomial), unrounded.
const REFERENCE = [
  { ta: 25, tmrt: 25, v: 1.0, rh: 50, utci: 24.612 },
  { ta: 40, tmrt: 25, v: 1.0, rh: 50, utci: 40.439 },
  { ta: 34, tmrt: 60, v: 2.0, rh: 25, utci: 39.175 },
  { ta: 34, tmrt: 34, v: 1.5, rh: 25, utci: 33.028 },
  { ta: 38, tmrt: 64, v: 1.0, rh: 20, utci: 43.764 },
  { ta: 30, tmrt: 50, v: 0.5, rh: 60, utci: 36.412 },
  { ta: 10, tmrt: 10, v: 3, rh: 70, utci: 5.012 },
  { ta: 0, tmrt: 5, v: 2, rh: 80, utci: -1.83 },
  { ta: -10, tmrt: -10, v: 5, rh: 70, utci: -27.539 },
  { ta: 5, tmrt: 25, v: 1, rh: 50, utci: 12.101 },
  { ta: 33, tmrt: 33, v: 3, rh: 35, utci: 31.519 },
  { ta: 35, tmrt: 52, v: 2.5, rh: 30, utci: 38.098 },
];

describe('utci', () => {
  it('matches the reference implementation', () => {
    for (const c of REFERENCE) expect(utci(c.ta, c.tmrt, c.v, c.rh)).toBeCloseTo(c.utci, 2);
  });

  it('is the air temperature in calm, shaded, mild conditions', () => {
    expect(Math.abs(utci(20, 20, 1, 50) - 20)).toBeLessThan(1);
  });

  it('rises with radiant heat and falls with wind in the cold', () => {
    expect(utci(30, 55, 1, 40)).toBeGreaterThan(utci(30, 30, 1, 40) + 5);
    expect(utci(-5, -5, 6, 70)).toBeLessThan(utci(-5, -5, 1, 70));
  });

  it('keeps wind inside the range of the fit', () => {
    expect(utci(25, 25, 0, 50)).toBe(utci(25, 25, 0.5, 50));
    expect(utci(25, 25, 40, 50)).toBe(utci(25, 25, 17, 50));
  });

  it('reports the vapour pressure the reference code uses', () => {
    expect(saturationVapourPressureHpa(20)).toBeCloseTo(23.39, 1);
    expect(vapourPressureKpa(20, 50)).toBeCloseTo(1.17, 2);
  });

  it('knows when inputs are outside the fit', () => {
    expect(utciInRange(30, 60, 2)).toBe(true);
    expect(utciInRange(30, 110, 2)).toBe(false);
    expect(utciInRange(55, 55, 2)).toBe(false);
    expect(utciInRange(30, 30, 20)).toBe(false);
  });
});

describe('utciCategory', () => {
  it('uses the official ten bands, edges included in the lower band', () => {
    expect(UTCI_CATEGORIES).toHaveLength(10);
    expect(utciCategory(26).id).toBe('none');
    expect(utciCategory(26.1).id).toBe('moderate-heat');
    expect(utciCategory(32).id).toBe('moderate-heat');
    expect(utciCategory(38).id).toBe('strong-heat');
    expect(utciCategory(38.5).id).toBe('very-strong-heat');
    expect(utciCategory(46.1).id).toBe('extreme-heat');
    expect(utciCategory(9).id).toBe('slight-cold');
    expect(utciCategory(-50).id).toBe('extreme-cold');
  });
});
