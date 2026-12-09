// tests/unit/map-terrain.test.ts
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAP_TERRAIN_EXAGGERATION,
  normalizeMapTerrain,
  trueElevation,
} from '../../src/state/map-terrain';
import {
  resolveExport3DOptions,
  stepHeight,
  terrainShapeOf,
} from '../../src/export/export-3d-types';

describe('Liberty terrain settings', () => {
  it('falls back to relief on at the default exaggeration', () => {
    expect(normalizeMapTerrain(null)).toEqual({
      on: true,
      exaggeration: DEFAULT_MAP_TERRAIN_EXAGGERATION,
    });
    expect(normalizeMapTerrain({ on: false, exaggeration: 3 })).toEqual({
      on: false,
      exaggeration: 3,
    });
    expect(normalizeMapTerrain({ exaggeration: 7 }).exaggeration).toBe(
      DEFAULT_MAP_TERRAIN_EXAGGERATION,
    );
  });

  it('takes the exaggeration back out of the drawn height', () => {
    expect(trueElevation(1500, 1.5)).toBe(1000);
    expect(trueElevation(812, 1)).toBe(812);
    expect(trueElevation(null, 2)).toBeNull();
    expect(trueElevation(Number.NaN, 2)).toBeNull();
  });
});

describe('3D export terrain mode', () => {
  it('snaps heights to the nearest terrace', () => {
    expect(stepHeight(2.4, 1)).toBe(2);
    expect(stepHeight(2.6, 1)).toBe(3);
    expect(stepHeight(7.4, 5)).toBe(5);
    expect(stepHeight(0.74, 0.5)).toBe(0.5);
    expect(stepHeight(3.3, 0)).toBe(3.3);
  });

  it('resolves the mode from older and newer options', () => {
    expect(resolveExport3DOptions({}).terrainMode).toBe('smooth');
    expect(resolveExport3DOptions({ flattenTerrain: true }).terrainMode).toBe('flat');
    const stepped = resolveExport3DOptions({ terrainMode: 'stepped', terrainStep_m: 2 });
    expect(stepped.flattenTerrain).toBe(false);
    expect(terrainShapeOf(stepped)).toEqual({ step_m: 2 });
    expect(
      resolveExport3DOptions({ terrainMode: 'stepped', terrainStep_m: -1 }).terrainStep_m,
    ).toBe(1);
    expect(terrainShapeOf(resolveExport3DOptions({ terrainMode: 'flat' }))).toBe(true);
    expect(terrainShapeOf(resolveExport3DOptions({}))).toBe(false);
  });
});
