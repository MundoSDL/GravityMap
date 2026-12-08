import { describe, expect, it } from 'vitest';
import {
  clipSegmentToBounds,
  computeSectionProfile,
  insideIntervals,
  isoCutFrame,
  type SectionBuilding,
  type SectionScene,
  type XY,
} from '../../src/analysis/section-profile';
import { renderSectionSvg, scaleBarLength } from '../../src/analysis/section-svg';
import {
  crossingPair,
  nextSectionTag,
  normalizeSectionLines,
  sectionKindFor,
  type SectionLine,
} from '../../src/state/sections';

const square = (x0: number, y0: number, x1: number, y1: number): XY[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

function building(id: string, ring: XY[], topH: number, groundZ = 100): SectionBuilding {
  return { id, rings: [ring], outline: ring, groundZ, minH: 0, topH, isSite: false };
}

function scene(buildings: SectionBuilding[], ground = (x: number) => 100 + x / 10): SectionScene {
  return {
    buildings,
    siteRings: [square(20, -50, 60, 50)],
    bounds: { minX: -100, minY: -100, maxX: 200, maxY: 100 },
    groundAt: (x) => ground(x),
    hasTerrain: true,
    cellSize: 5,
  };
}

describe('section line geometry', () => {
  it('finds where a line is inside a ring, holes left out', () => {
    const outer = square(10, -10, 50, 10);
    const hole = square(20, -5, 30, 5);
    expect(insideIntervals([0, 0], [1, 0], 100, [outer, hole])).toEqual([
      [10, 20],
      [30, 50],
    ]);
    // Starting inside, the stretch begins at 0.
    expect(insideIntervals([15, 0], [1, 0], 100, [outer])).toEqual([[0, 35]]);
    expect(insideIntervals([0, 50], [1, 0], 100, [outer])).toEqual([]);
  });

  it('clips a line to the loaded area', () => {
    const r = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    expect(clipSegmentToBounds([-50, 50], [150, 50], r)).toEqual([
      [0, 50],
      [100, 50],
    ]);
    expect(clipSegmentToBounds([-50, -50], [-10, -10], r)).toBeNull();
  });
});

describe('section profile', () => {
  it('samples the ground and cuts the buildings on the line', () => {
    const p = computeSectionProfile(
      scene([building('cut', square(30, -5, 40, 5), 12)]),
      [0, 0],
      [100, 0],
      1,
      60,
    );
    expect(p.length).toBe(100);
    expect(p.ground[0]).toEqual([0, 100]);
    expect(p.ground[p.ground.length - 1]![1]).toBeCloseTo(110);
    expect(p.cuts).toHaveLength(1);
    expect(p.cuts[0]).toMatchObject({ id: 'cut', s0: 30, s1: 40, topH: 12 });
    expect(p.site).toEqual([[20, 60]]);
    expect(p.minZ).toBe(100);
    expect(p.topRel).toBeCloseTo(12);
  });

  it('draws buildings behind the cut on the side it looks to, farthest first', () => {
    const near = building('near', square(10, 5, 20, 15), 9);
    const far = building('far', square(50, 40, 70, 50), 20);
    const front = building('front', square(10, -20, 20, -10), 30);
    const tooFar = building('tooFar', square(10, 80, 20, 90), 30);
    const left = computeSectionProfile(scene([near, far, front, tooFar]), [0, 0], [100, 0], 1, 60);
    expect(left.beyond.map((b) => b.id)).toEqual(['far', 'near']);
    expect(left.beyond[1]).toMatchObject({ s0: 10, s1: 20, d: 5 });
    const right = computeSectionProfile(scene([near, far, front, tooFar]), [0, 0], [100, 0], -1, 60);
    expect(right.beyond.map((b) => b.id)).toEqual(['front']);
  });
});

describe('isometric cut', () => {
  const bounds = { minX: -100, minY: -100, maxX: 100, maxY: 100 };

  it('takes away the quarter on the chosen sides of both lines', () => {
    // Line 1 west→east, line 2 south→north, crossing at the origin.
    const f = isoCutFrame([-80, 0], [80, 0], [0, -80], [0, 80], [-1, -1], bounds)!;
    expect(f.p[0]).toBeCloseTo(0);
    expect(f.p[1]).toBeCloseTo(0);
    // Side -1 of line 1 is south, side -1 of line 2 (normal points west) is east:
    // the removed quarter is the south-east one, so the faces run east and south.
    expect(f.face1[1][0]).toBeCloseTo(100);
    expect(f.face1[1][1]).toBeCloseTo(0);
    expect(f.face2[1][0]).toBeCloseTo(0);
    expect(f.face2[1][1]).toBeCloseTo(-100);
  });

  it('needs two lines that cross inside the loaded area', () => {
    expect(isoCutFrame([-80, 0], [80, 0], [-80, 5], [80, 6], [1, 1], bounds)).toBeNull();
    expect(isoCutFrame([150, 0], [180, 0], [160, -10], [160, 10], [1, 1], bounds)).toBeNull();
  });
});

describe('section lines state', () => {
  const line = (tag: string, a: [number, number], b: [number, number]): SectionLine => ({
    id: tag,
    tag,
    kind: 'long',
    a,
    b,
    look: 1,
  });

  it('names lines A to D and calls lines across the first one cross sections', () => {
    const a = line('A', [6.64, 49.75], [6.65, 49.75]);
    expect(nextSectionTag([a])).toBe('B');
    expect(sectionKindFor([], [0, 0], [1, 0])).toBe('long');
    expect(sectionKindFor([a], [6.645, 49.745], [6.645, 49.755])).toBe('cross');
    expect(sectionKindFor([a], [6.64, 49.751], [6.65, 49.7512])).toBe('long');
  });

  it('finds the first pair of crossing lines', () => {
    const a = line('A', [6.64, 49.75], [6.65, 49.75]);
    const b = line('B', [6.64, 49.751], [6.65, 49.751]);
    const c = line('C', [6.645, 49.745], [6.645, 49.755]);
    expect(crossingPair([a, b])).toBeNull();
    expect(crossingPair([a, b, c])?.map((l) => l.tag)).toEqual(['A', 'C']);
  });

  it('reads stored lines back and drops bad ones', () => {
    const lines = normalizeSectionLines([
      { id: 'x', tag: 'B', kind: 'cross', a: [6.6, 49.7], b: [6.7, 49.7], look: -1 },
      { id: 'y', tag: 'B', a: [6.6, 49.7], b: [6.6, 49.8] },
      { id: 'z', a: [1, 1], b: [1, 1] },
      { a: [500, 1], b: [1, 1] },
      'nope',
    ]);
    expect(lines.map((l) => [l.tag, l.kind, l.look])).toEqual([
      ['B', 'cross', -1],
      ['A', 'long', 1],
    ]);
    expect(normalizeSectionLines(null)).toEqual([]);
  });
});

describe('section drawing', () => {
  it('picks a round scale bar', () => {
    expect(scaleBarLength(420)).toBe(50);
    expect(scaleBarLength(80)).toBe(10);
    expect(scaleBarLength(3)).toBe(1);
  });

  it('draws the letters, the cut and escapes text', () => {
    const p = computeSectionProfile(scene([building('cut', square(30, -5, 40, 5), 12)]), [0, 0], [100, 0], 1, 60);
    const { svg, height } = renderSectionSvg(p, {
      relief: 2,
      dark: false,
      depth: 60,
      text: { title: 'Long <A>', startTag: 'A', endTag: 'A′', site: 'Site', relief: 'Relief × 2', metres: 'm' },
    });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('>A′<');
    expect(svg).toContain('Long &#60;A&#62;');
    expect(svg).toContain('100 m');
    expect(svg).not.toContain('<A>');
    expect(height).toBeGreaterThan(100);
  });
});
