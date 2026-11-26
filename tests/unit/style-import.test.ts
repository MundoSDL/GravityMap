import { describe, expect, it } from 'vitest';
import { BUILT_IN_PRESETS, DEFAULT_STYLE_PRESET } from '../../src/style/presets';
import { exportStylePresetJson, importStylePresetJson } from '../../src/style/state';
import { ALL_STYLED_LAYER_IDS } from '../../src/style/types';

function presetJson(overrides: Record<string, unknown>): string {
  return JSON.stringify({ name: 'Test', background: '#ffffff', layers: {}, ...overrides });
}

describe('importStylePresetJson (untrusted input)', () => {
  it('round-trips every built-in preset without losing valid fields', () => {
    for (const preset of BUILT_IN_PRESETS) {
      const imported = importStylePresetJson(exportStylePresetJson(preset));
      expect(imported.background).toBe(preset.background);
      for (const key of ALL_STYLED_LAYER_IDS) {
        const src = preset.layers[key] as unknown as Record<string, unknown>;
        const got = imported.layers[key] as unknown as Record<string, unknown>;
        for (const [field, value] of Object.entries(src)) {
          if (value === undefined) continue;
          expect(got[field], `${preset.id}.${key}.${field}`).toEqual(value);
        }
      }
    }
  });

  it('rejects missing fields, bad background colours and oversized files', () => {
    expect(() => importStylePresetJson('[]')).toThrow();
    expect(() => importStylePresetJson(presetJson({ background: 42 }))).toThrow();
    expect(() =>
      importStylePresetJson(presetJson({ background: 'url(javascript:alert(1))' })),
    ).toThrow();
    expect(() => importStylePresetJson(presetJson({ layers: [] }))).toThrow();
    expect(() => importStylePresetJson(' '.repeat(1_000_001))).toThrow(/too large/);
  });

  it('ignores wrong types and unknown fields, keeping defaults', () => {
    const base = DEFAULT_STYLE_PRESET.layers.building;
    const imported = importStylePresetJson(
      presetJson({
        layers: {
          building: {
            visible: 'yes',
            fill: '"><script>alert(1)</script>',
            fillOpacity: '0.5',
            strokeWidth_mm: { evil: true },
            hatch: 'zigzag',
            onload: 'alert(1)',
          },
        },
      }),
    );
    const b = imported.layers.building as unknown as Record<string, unknown>;
    expect(b.visible).toBe(base.visible);
    expect(b.fill).toBe(base.fill);
    expect(b.fillOpacity).toBe(base.fillOpacity);
    expect(b.strokeWidth_mm).toBe(base.strokeWidth_mm);
    expect(b.hatch).toBe(base.hatch);
    expect(b.onload).toBeUndefined();
  });

  it('clamps numbers and caps array sizes', () => {
    const imported = importStylePresetJson(
      presetJson({
        layers: {
          road: {
            fillOpacity: 7,
            strokeWidth_mm: -3,
            dash: Array.from({ length: 1000 }, () => 1e9),
            byAttribute: {
              field: 'class',
              stops: Array.from({ length: 1000 }, (_, i) => [i, '#000000']),
            },
            label: { field: 'name', size_pt: 10_000, color: '#123456' },
          },
        },
      }),
    );
    const road = imported.layers.road;
    expect(road.fillOpacity).toBe(1);
    expect(road.strokeWidth_mm).toBe(0);
    expect(road.dash).toHaveLength(8);
    expect(Math.max(...(road.dash ?? []))).toBe(50);
    expect(road.byAttribute?.stops).toHaveLength(64);
    expect(road.label?.size_pt).toBe(72);
  });
});
