import { describe, expect, it } from 'vitest';
import {
  addLevels,
  computeSiteNoise,
  lineSourceLevel,
  noiseAt,
  ROAD_LEVEL_AT_10M,
} from '../../src/analysis/noise';
import {
  buildWalkGraph,
  centroid,
  computeWalkshed,
  shortestDistances,
  WALK_SPEED_MS,
} from '../../src/analysis/walkshed';

type Ring = Array<[number, number]>;
const rect = (x0: number, y0: number, x1: number, y1: number): Ring => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

describe('traffic noise (known values)', () => {
  it('a line source falls 3 dB per doubling of distance', () => {
    expect(lineSourceLevel(70, 10)).toBe(70);
    expect(lineSourceLevel(70, 20)).toBeCloseTo(70 - 3.0103, 4);
    expect(lineSourceLevel(70, 40)).toBeCloseTo(70 - 6.0206, 4);
    expect(lineSourceLevel(70, 0.5)).toBe(lineSourceLevel(70, 3)); // kerb
  });

  it('a short piece of road counts for the angle it fills', async () => {
    const { segmentLevel } = await import('../../src/analysis/noise');
    // 20 m of road seen broadside from 20 m: θ = 2·atan(10 / 20) = 0.9273 rad.
    const expected = 70 - 3.0103 + 10 * Math.log10(0.9273 / Math.PI);
    expect(segmentLevel(70, 0, 20, [-10, 0], [10, 0])).toBeCloseTo(expected, 3);
    // An endless road split into pieces gives the same as one piece.
    expect(segmentLevel(70, 0, 20, [-1e6, 0], [1e6, 0])).toBeCloseTo(70 - 3.0103, 3);
  });

  it('two equal sources add 3 dB', () => {
    expect(addLevels([60, 60])).toBeCloseTo(63.0103, 4);
    expect(addLevels([70, 50])).toBeCloseTo(70.0432, 3);
  });

  it('a point 20 m from a long primary road gets L10 − 3 dB (plus a negligible background)', () => {
    const road = {
      line: [
        [-2000, 0],
        [2000, 0],
      ] as Ring,
      class: 'primary' as const,
    };
    const l = noiseAt(0, 20, [road]);
    expect(l).toBeCloseTo((ROAD_LEVEL_AT_10M.primary ?? 0) - 3.0103, 1);
    // footways make no traffic noise: background only
    expect(noiseAt(0, 20, [{ line: road.line, class: 'footway' }])).toBeCloseTo(40, 6);
  });

  it('site bands: a site beside a primary road is loud near it and quieter away', () => {
    const road = {
      line: [
        [-500, 0],
        [500, 0],
      ] as Ring,
      class: 'primary' as const,
    };
    const r = computeSiteNoise([rect(-50, 5, 50, 205)], [], [road], 400);
    expect(r.max).toBeGreaterThan(70);
    expect(r.min).toBeLessThan(60);
    expect(r.bands.loud).toBeGreaterThan(0);
    expect(r.bands.quiet + r.bands.moderate + r.bands.loud).toBeCloseTo(1, 9);
    expect(r.loudestClass).toBe('primary');
  });
});

describe('walkshed graph (known distances)', () => {
  // A 3 × 3 street grid with 100 m blocks; lines share vertices at junctions.
  const roads = [0, 100, 200].flatMap((v) => [
    {
      line: [
        [0, v],
        [100, v],
        [200, v],
      ] as Ring,
      class: 'residential' as const,
    },
    {
      line: [
        [v, 0],
        [v, 100],
        [v, 200],
      ] as Ring,
      class: 'residential' as const,
    },
  ]);

  it('joins lines at shared vertices and finds grid distances', () => {
    const g = buildWalkGraph(roads);
    expect(g.nodes.length).toBe(9);
    const origin = g.nodes.findIndex(([x, y]) => x === 0 && y === 0);
    const far = g.nodes.findIndex(([x, y]) => x === 200 && y === 200);
    const d = shortestDistances(g, origin);
    expect(d[far]).toBeCloseTo(400, 9); // Manhattan distance on a grid
  });

  it('motorways are not walkable', () => {
    const g = buildWalkGraph([
      {
        line: [
          [0, 0],
          [100, 0],
        ],
        class: 'motorway',
      },
    ]);
    expect(g.nodes.length).toBe(0);
  });

  it('bands follow walking time at 1.4 m/s from the site centre', () => {
    expect(centroid([rect(90, 90, 110, 110)])).toEqual([100, 100]);
    const r = computeWalkshed([rect(90, 90, 110, 110)], roads)!;
    expect(r.accessM).toBeCloseTo(0, 9); // the centre is the middle junction
    // every street on the grid is within 200 m: inside 5 minutes (420 m)
    expect(5 * 60 * WALK_SPEED_MS).toBeCloseTo(420, 9);
    expect(r.segments.every((s) => s.band === 0)).toBe(true);
    expect(r.lengthM[0]).toBeCloseTo(1200, 6);
    expect(r.cutBand).toBe(0); // the grid edge is 100 m away: even 5 minutes runs off it
  });
});

describe('noise and walkshed notes', () => {
  it('pick the band and the numbers', async () => {
    const { noiseNote, walkNote, roadClassKey } = await import('../../src/analysis/tool-notes');
    const base = { points: 10, mean: 0, max: 0, min: 0, loudestClass: null };
    expect(noiseNote({ ...base, points: 0, bands: { quiet: 0, moderate: 0, loud: 0 } })).toBeNull();
    expect(noiseNote({ ...base, bands: { quiet: 0.5, moderate: 0.2, loud: 0.3 } })).toEqual({
      key: 'noteNoiseLoud',
      params: { loud: 30 },
    });
    expect(noiseNote({ ...base, bands: { quiet: 0.6, moderate: 0.3, loud: 0.1 } })?.key).toBe(
      'noteNoiseModerate',
    );
    expect(noiseNote({ ...base, bands: { quiet: 0.9, moderate: 0.1, loud: 0 } })?.key).toBe(
      'noteNoiseQuiet',
    );
    const walk = { start: [0, 0] as [number, number], segments: [], cutBand: null };
    expect(walkNote({ ...walk, accessM: 80, lengthM: [0, 0, 0] })).toEqual({
      key: 'noteWalkAccess',
      params: { m: 80 },
    });
    expect(walkNote({ ...walk, accessM: 5, lengthM: [2400, 8100, 9000] })).toEqual({
      key: 'noteWalk',
      params: { km5: '2.4', km10: '8.1' },
    });
    expect(roadClassKey('primary')).toBe('roadClass_primary');
    expect(roadClassKey('footway')).toBe('roadClass_other');
  });
});
