import { describe, expect, it } from 'vitest';
import { compareShade, computeShadeProfile, shadedAt } from '../../src/analysis/shade-profile';
import { obstaclesFrom } from '../../src/analysis/sky-view';
import type { LocalBuilding } from '../../src/analysis/metrics';

type Ring = Array<[number, number]>;
const rect = (x0: number, y0: number, x1: number, y1: number): Ring => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

// A 10 m high block 10 m south of the origin, 200 m long east–west.
const block: LocalBuilding = { polygons: [[rect(-100, -20, 100, -10)]], height_m: 10 };
const obstacles = obstaclesFrom([block]);

describe('shade at a point (known values)', () => {
  it('a 10 m wall 10 m away shades the point when the sun behind it is below 45°', () => {
    expect(shadedAt(0, 0, obstacles, 40, 180)).toBe(true); // tan 40° = 0.84 < 10 / 10
    expect(shadedAt(0, 0, obstacles, 50, 180)).toBe(false); // tan 50° = 1.19 > 1
    expect(shadedAt(0, -5 + 20, obstacles, 30, 180)).toBe(false); // 25 m away: needs below 21.8°
    expect(shadedAt(0, 15, obstacles, 20, 180)).toBe(true);
  });

  it('a sun on the other side, or a sun that misses the block, leaves the point in light', () => {
    expect(shadedAt(0, 0, obstacles, 10, 0)).toBe(false); // sun in the north
    expect(shadedAt(0, 0, obstacles, 10, 270)).toBe(false); // sun due west, block is south
    expect(shadedAt(0, 0, obstacles, -1, 0)).toBe(true); // night
  });
});

describe('hour-by-hour and comparison', () => {
  const site = [rect(-50, 0, 50, 40)]; // open ground north of the block
  it('profile: share of open ground in shade for each sun position', () => {
    const p = computeShadeProfile(
      site,
      [block],
      [
        { minutes: 720, altitudeDeg: 60, bearingDeg: 180 },
        { minutes: 600, altitudeDeg: 26.565, bearingDeg: 180 }, // tan = 0.5: shadow reaches 10 m past the wall... 20 m from it
      ],
      400,
    );
    expect(p.points).toBeGreaterThan(300);
    expect(p.hours[0]?.shaded).toBe(0);
    // shadow ends 20 m from the wall edge at y = -10, so open ground y < 10 is in shade: 10 / 40
    expect(p.hours[1]?.shaded).toBeCloseTo(0.25, 1);
  });

  it('comparison splits open ground into shade at A only, B only, both and neither', () => {
    const lowSun = { minutes: 540, altitudeDeg: 26.565, bearingDeg: 180 };
    const highSun = { minutes: 720, altitudeDeg: 60, bearingDeg: 180 };
    const c = compareShade(site, [block], lowSun, highSun, 400);
    expect(c.onlyA).toBeCloseTo(0.25, 1);
    expect(c.onlyB).toBe(0);
    expect(c.both).toBe(0);
    expect(c.onlyA + c.onlyB + c.both + c.neither).toBeCloseTo(1, 9);
  });
});

describe('shade note', () => {
  it('names the sunniest and shadiest hours', async () => {
    const { shadeNote, clock } = await import('../../src/analysis/tool-notes');
    expect(clock(545)).toBe('09:05');
    expect(shadeNote({ points: 0, hours: [] })).toBeNull();
    const n = shadeNote({
      points: 10,
      hours: [
        { minutes: 480, shaded: 0.6 },
        { minutes: 720, shaded: 0.1 },
        { minutes: 1020, shaded: 0.8 },
      ],
    });
    expect(n).toEqual({
      key: 'noteShade',
      params: { sunny: '12:00', sunnyShare: 90, shady: '17:00', shadyShare: 80 },
    });
  });
});
