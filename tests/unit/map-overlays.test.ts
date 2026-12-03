import { describe, expect, it } from 'vitest';
import {
  buildingsInside,
  facadeWalls,
  gridCentres,
  gridStep,
  noiseGrid,
  skyViewGrid,
  windPetals,
} from '../../src/analysis/map-overlays';
import { obstaclesFrom } from '../../src/analysis/sky-view';
import type { LocalBuilding, LocalPolygon } from '../../src/analysis/metrics';

const square = (x0: number, y0: number, s: number): LocalPolygon => [
  [
    [x0, y0],
    [x0 + s, y0],
    [x0 + s, y0 + s],
    [x0, y0 + s],
    [x0, y0],
  ],
];

const site = square(0, 0, 100);
const block = (x: number, y: number, s: number, h: number): LocalBuilding =>
  ({ polygons: [square(x, y, s)], height_m: h }) as LocalBuilding;

describe('map overlay grids', () => {
  it('sizes cells for about the asked number', () => {
    expect(gridStep(site, 100)).toBeCloseTo(10, 6);
    expect(gridStep(site, 1e9)).toBe(2);
  });

  it('leaves out cells inside buildings', () => {
    const all = gridCentres(site, obstaclesFrom([]), 10);
    expect(all).toHaveLength(100);
    const some = gridCentres(site, obstaclesFrom([block(0, 0, 50, 10)]), 10);
    expect(some).toHaveLength(75);
  });

  it('noise falls with distance from the road', () => {
    const road = {
      line: [
        [-10, -20],
        [110, -20],
      ] as Array<[number, number]>,
      class: 'primary',
    };
    const grid = noiseGrid(site, [], [road as never], 100);
    const near = grid.cells.find((c) => c.y < 10)!;
    const far = grid.cells.find((c) => c.y > 90)!;
    expect(near.value).toBeGreaterThan(far.value);
  });

  it('sky view is 1 in the open and lower beside a tall block', () => {
    const open = skyViewGrid(site, [], 100);
    expect(open.cells.every((c) => c.value > 0.99)).toBe(true);
    const walled = skyViewGrid(site, [block(45, 45, 10, 60)], 100);
    expect(Math.min(...walled.cells.map((c) => c.value))).toBeLessThan(0.9);
  });
});

describe('facade walls', () => {
  // Noon sun due south, 45° up, for six hours.
  const samples = Array.from({ length: 36 }, () => ({ bearingDeg: 180, altitudeDeg: 45 }));

  it('south walls get sun, north walls none, shared walls are dropped', () => {
    const a = block(0, 0, 10, 10);
    const walls = facadeWalls([a], samples as never);
    expect(walls).toHaveLength(4);
    const south = walls.find((w) => Math.round(w.normalDeg) === 180)!;
    const north = walls.find((w) => Math.round(w.normalDeg) % 360 === 0)!;
    expect(south.kwhPerM2).toBeGreaterThan(0);
    expect(north.kwhPerM2).toBe(0);

    // A taller neighbour built against the east wall hides it completely.
    const b = block(10, 0, 10, 20);
    const shared = facadeWalls([a], samples as never, 10, [a, b]);
    expect(shared).toHaveLength(3);
  });
});

describe('site helpers', () => {
  it('keeps buildings whose centre is inside the site', () => {
    const inside = block(10, 10, 5, 5);
    const outside = block(200, 200, 5, 5);
    expect(buildingsInside(site, [inside, outside])).toEqual([inside]);
  });

  it('wind petals: the longest reaches the radius and is the prevailing one', () => {
    const rose = {
      sectors: [
        { label: 'N', direction_deg: 0, bins: [1, 1] },
        { label: 'E', direction_deg: 90, bins: [4, 4] },
        { label: 'S', direction_deg: 180, bins: [2, 0] },
        { label: 'W', direction_deg: 270, bins: [0, 0] },
      ],
    };
    const petals = windPetals(rose as never, [0, 0], 100);
    expect(petals).toHaveLength(4);
    const east = petals[1]!;
    expect(east.prevailing).toBe(true);
    const reach = Math.max(...east.ring.map(([x, y]) => Math.hypot(x, y)));
    expect(reach).toBeCloseTo(100, 6);
    // East petal points east.
    expect(Math.max(...east.ring.map(([x]) => x))).toBeGreaterThan(90);
    expect(windPetals({ sectors: [] }, [0, 0], 100)).toEqual([]);
  });
});
