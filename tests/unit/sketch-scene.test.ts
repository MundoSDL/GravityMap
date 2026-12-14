import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildSketchesGroup,
  dashPieces,
  densify,
  ribbonGeometry,
  sketchLineWidthM,
  zoneGeometry,
} from '../../src/three/sketch-scene';
import { computeUtmOrigin } from '../../src/geo/projection';
import type { SketchItem } from '../../src/model/sketch';
import type { SiteModel } from '../../src/model/types';

const flat = () => 2;

describe('sketch scene helpers', () => {
  it('cuts long segments and keeps both ends', () => {
    const out = densify(
      [
        [0, 0],
        [10, 0],
      ],
      4,
    );
    expect(out[0]).toEqual([0, 0]);
    expect(out[out.length - 1]).toEqual([10, 0]);
    expect(out.length).toBe(4);
  });

  it('makes dashes with the same rhythm around a corner', () => {
    const pieces = dashPieces(
      [
        [0, 0],
        [12, 0],
        [12, 12],
      ],
      5,
      4,
    );
    // 24 m at a 9 m cycle: dashes at 0-5, 9-14 (across the corner), 18-23.
    expect(pieces).toHaveLength(3);
    expect(pieces[1]!.length).toBe(3);
    const len = (p: [number, number][]) =>
      p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i]![0], q[1] - p[i]![1]), 0);
    expect(len(pieces[0]!)).toBeCloseTo(5);
    expect(len(pieces[1]!)).toBeCloseTo(5);
  });

  it('builds a ribbon of the given width at the ground height', () => {
    const g = ribbonGeometry(
      [
        [0, 0],
        [10, 0],
      ],
      2,
      flat,
    )!;
    const pos = g.getAttribute('position');
    expect(pos.count).toBe(4);
    expect(pos.getZ(0)).toBe(2);
    expect(Math.abs(pos.getY(0) - pos.getY(1))).toBeCloseTo(2);
    expect(ribbonGeometry([[0, 0]], 2, flat)).toBeNull();
  });

  it('cuts a zone into triangles that follow the ground, within a cap', () => {
    const ring: [number, number][] = [
      [0, 0],
      [200, 0],
      [200, 200],
      [0, 200],
      [0, 0],
    ];
    const g = zoneGeometry(ring, (x, y) => x + y)!;
    const n = g.getAttribute('position').count / 3;
    expect(n).toBeGreaterThan(2);
    expect(n).toBeLessThanOrEqual(1200);
    expect(g.getAttribute('position').getZ(0)).toBeCloseTo(
      g.getAttribute('position').getX(0) + g.getAttribute('position').getY(0),
    );
    expect(zoneGeometry([[0, 0], [1, 1]], flat)).toBeNull();
  });

  it('keeps the line width between 0.8 and 3 metres', () => {
    expect(sketchLineWidthM(10)).toBe(0.8);
    expect(sketchLineWidthM(100000)).toBe(3);
  });
});

describe('buildSketchesGroup', () => {
  const model = {
    origin: computeUtmOrigin({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [[[6.64, 49.75], [6.641, 49.75], [6.641, 49.751], [6.64, 49.751], [6.64, 49.75]]],
      },
    }),
    terrain: undefined,
  } as unknown as SiteModel;
  const at = (dx: number, dy: number): [number, number] => [6.64 + dx / 73000, 49.75 + dy / 111320];
  const item = (kind: SketchItem['kind'], points: [number, number][]): SketchItem => ({
    id: kind,
    kind,
    color: '#2f6fb3',
    points,
    label: '',
  });

  it('is null with nothing to draw', () => {
    expect(buildSketchesGroup(model, [], { baseReferenceZ: 0 })).toBeNull();
  });

  it('draws every kind as meshes in one named group', () => {
    const group = buildSketchesGroup(
      model,
      [
        item('access', [at(0, 0), at(60, 10)]),
        item('sightline', [at(0, 20), at(80, 40)]),
        item('freehand', [at(0, 50), at(20, 60), at(40, 50)]),
        item('zone', [at(0, 100), at(50, 100), at(50, 150), at(0, 150)]),
      ],
      { baseReferenceZ: 0 },
    )!;
    expect(group.name).toBe('sketches');
    expect(group.children.length).toBeGreaterThan(6);
    for (const c of group.children) expect(c).toBeInstanceOf(THREE.Mesh);
  });
});
