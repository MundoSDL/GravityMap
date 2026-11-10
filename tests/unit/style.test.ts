// tests/unit/style.test.ts
import { describe, expect, it } from 'vitest';
import {
  BUILDING_3D_LAYER_ID,
  BUILDING_FILL_LAYER_ID,
  GRAVITYMAP_LAYER_Z_ORDER,
} from '../../src/map/site-layers';
import {
  buildSvgHatchPatternDefs,
  createHatchPatternBuffer,
  getMapHatchPatternId,
} from '../../src/style/hatches';
import {
  applyPaletteToPreset,
  BUILT_IN_PALETTES,
  getPaletteById,
} from '../../src/style/palettes';
import {
  BUILT_IN_PRESETS,
  DEFAULT_STYLE_PRESET,
  getBuiltInPresetById,
} from '../../src/style/presets';
import {
  blendColorWithSolarTint,
  computeSolarAtmosphere,
} from '../../src/style/solar-lighting';
import {
  activeStylePreset,
  applyColorPalette,
  customPresets,
  deleteCustomPreset,
  diagramMode,
  exportStylePresetJson,
  importStylePresetJson,
  mmToScreenPx,
  saveCurrentAsCustomPreset,
  selectBuiltInPreset,
  setBuildingHatchPattern,
  solarAtmosphereEnabled,
  toggleDiagramMode,
  toggleSolarAtmosphere,
} from '../../src/style/state';
import { ALL_STYLED_LAYER_IDS } from '../../src/style/types';

const HEX_COLOR_REGEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

describe('Phase 5 — Style Presets, Palettes, Hatches & Solar Color Temperature', () => {
  it('1. defines all 6 built-in presets with complete styles for every StyledLayerId key', () => {
    expect(BUILT_IN_PRESETS).toHaveLength(6);
    const ids = BUILT_IN_PRESETS.map((p) => p.id);
    expect(ids).toEqual([
      'mono-line',
      'figure-ground',
      'soft-context',
      'night',
      'heights',
      'use',
    ]);

    for (const preset of BUILT_IN_PRESETS) {
      expect(preset.name.length).toBeGreaterThan(0);
      expect(preset.background).toMatch(HEX_COLOR_REGEX);
      for (const layerKey of ALL_STYLED_LAYER_IDS) {
        const layerStyle = preset.layers[layerKey];
        expect(layerStyle).toBeDefined();
        expect(typeof layerStyle.visible).toBe('boolean');
      }
    }

    // Heights and Use presets include data-driven byAttribute rules
    const heightsPreset = getBuiltInPresetById('heights');
    expect(heightsPreset?.layers.building.byAttribute?.field).toBe('height_m');
    expect(
      heightsPreset?.layers.building.byAttribute?.stops.length,
    ).toBeGreaterThanOrEqual(5);

    const usePreset = getBuiltInPresetById('use');
    expect(usePreset?.layers.building.byAttribute?.field).toBe('use');
    expect(
      usePreset?.layers.building.byAttribute?.stops.length,
    ).toBeGreaterThanOrEqual(6);
  });

  it('2. provides at least 22 built-in 5-color palettes with valid hex colors and maps roles in applyPaletteToPreset', () => {
    expect(BUILT_IN_PALETTES.length).toBeGreaterThanOrEqual(22);

    for (const palette of BUILT_IN_PALETTES) {
      expect(palette.id.length).toBeGreaterThan(0);
      expect(palette.name.length).toBeGreaterThan(0);
      expect(palette.colors).toHaveLength(5);
      for (const color of palette.colors) {
        expect(color).toMatch(HEX_COLOR_REGEX);
      }
    }

    const samplePalette =
      getPaletteById('brick-terracotta') ?? BUILT_IN_PALETTES[2]!;
    const rethemed = applyPaletteToPreset(DEFAULT_STYLE_PRESET, samplePalette);

    expect(rethemed.background).toBe(samplePalette.colors[0]);
    expect(rethemed.layers.building.fill).toBe(samplePalette.colors[1]);
    expect(rethemed.layers.building_part.fill).toBe(samplePalette.colors[1]);
    expect(rethemed.layers.road.fill).toBe(samplePalette.colors[2]);
    expect(rethemed.layers.green.fill).toBe(samplePalette.colors[3]);
    expect(rethemed.layers.water.fill).toBe(samplePalette.colors[4]);
  });

  it('3. generates valid <pattern> SVG definitions and RGBA buffers for diagonal, cross, and dots hatches', () => {
    const allDefs = buildSvgHatchPatternDefs();
    expect(allDefs).toContain('<pattern id="hatch-diagonal"');
    expect(allDefs).toContain('<pattern id="hatch-cross"');
    expect(allDefs).toContain('<pattern id="hatch-dots"');
    expect(allDefs).toContain('<line ');
    expect(allDefs).toContain('<path ');
    expect(allDefs).toContain('<circle ');

    const customDefs = buildSvgHatchPatternDefs([
      {
        id: 'bldg-diag',
        pattern: 'diagonal',
        strokeColor: '#111827',
        fillColor: '#f8fafc',
      },
      {
        id: 'bldg-cross',
        pattern: 'cross',
        strokeColor: '#1e293b',
      },
      {
        id: 'bldg-dots',
        pattern: 'dots',
        strokeColor: '#334155',
      },
    ]);
    expect(customDefs).toContain('id="bldg-diag"');
    expect(customDefs).toContain('id="bldg-cross"');
    expect(customDefs).toContain('id="bldg-dots"');

    const mapId = getMapHatchPatternId('diagonal', '#d6d1c7', '#44403c');
    expect(mapId).toBe('gravitymap-hatch-diagonal-d6d1c7-44403c');

    const buf = createHatchPatternBuffer('cross', '#ffffff', '#000000', 16);
    expect(buf.width).toBe(16);
    expect(buf.height).toBe(16);
    expect(buf.data.byteLength).toBe(16 * 16 * 4);
  });

  it('4. shifts Kelvin color temperature accurately across Night, Twilight, Golden Hour, and Midday', () => {
    const night = computeSolarAtmosphere(-12, 0);
    expect(night.phaseLabel).toBe('Night');
    expect(night.kelvin).toBe(9500);
    expect(night.ambientTintOpacity).toBeCloseTo(0.32, 2);

    const twilight = computeSolarAtmosphere(-3, 75);
    expect(twilight.phaseLabel).toBe('Twilight / Dawn');
    expect(twilight.kelvin).toBe(7800);
    expect(twilight.ambientTintOpacity).toBeCloseTo(0.2, 2);

    const goldenHour = computeSolarAtmosphere(8, 250);
    expect(goldenHour.phaseLabel).toBe('Golden Hour');
    expect(goldenHour.kelvin).toBeGreaterThanOrEqual(2800);
    expect(goldenHour.kelvin).toBeLessThanOrEqual(3800);
    expect(goldenHour.lightColorHex).toBe('#ffb454');
    expect(goldenHour.shadowColorHex).toBe('#1e1b4b');
    expect(goldenHour.shadowOpacity3D).toBeGreaterThan(
      goldenHour.shadowOpacity2D,
    );

    const morning = computeSolarAtmosphere(25, 120);
    expect(morning.phaseLabel).toBe('Morning / Afternoon');
    expect(morning.kelvin).toBeGreaterThanOrEqual(3800);
    expect(morning.kelvin).toBeLessThanOrEqual(5400);

    const midday = computeSolarAtmosphere(60, 180);
    expect(midday.phaseLabel).toBe('Midday Daylight');
    expect(midday.kelvin).toBeGreaterThan(5800);
    expect(midday.ambientTintOpacity).toBe(0);
    expect(midday.lightColorHex).toBe('#ffffff');

    const warmBuilding = blendColorWithSolarTint('#d6d1c7', goldenHour, true);
    expect(warmBuilding).not.toBe('#d6d1c7');
    expect(warmBuilding).toMatch(HEX_COLOR_REGEX);
  });

  it('5. scales millimeter line weights proportionally with print scale in mmToScreenPx', () => {
    const w05At1000 = mmToScreenPx(0.5, 1000);
    const w10At1000 = mmToScreenPx(1.0, 1000);
    expect(w10At1000).toBeCloseTo(w05At1000 * 2, 2);

    const w05At500 = mmToScreenPx(0.5, 500);
    const w05At2000 = mmToScreenPx(0.5, 2000);
    const w05At5000 = mmToScreenPx(0.5, 5000);

    expect(w05At500).toBeCloseTo(w05At1000 * 2, 2);
    expect(w05At2000).toBeCloseTo(w05At1000 * 0.5, 2);
    expect(w05At5000).toBeCloseTo(w05At1000 * 0.2, 2);
    expect(mmToScreenPx(0, 1000)).toBe(0);
  });

  it('6. manages style state, custom presets, JSON export/import, and enforces shadow/building Z-order', async () => {
    selectBuiltInPreset('figure-ground');
    expect(activeStylePreset.value.id).toBe('figure-ground');

    applyColorPalette('delft-ceramic');
    expect(activeStylePreset.value.layers.building.fill).toBe('#1d4ed8');

    setBuildingHatchPattern('diagonal');
    expect(activeStylePreset.value.layers.building.hatch).toBe('diagonal');

    toggleDiagramMode(true);
    expect(diagramMode.value).toBe(true);
    toggleDiagramMode(false);
    expect(diagramMode.value).toBe(false);

    toggleSolarAtmosphere(false);
    expect(solarAtmosphereEnabled.value).toBe(false);
    toggleSolarAtmosphere(true);
    expect(solarAtmosphereEnabled.value).toBe(true);

    const saved = await saveCurrentAsCustomPreset('Competition Board A');
    expect(customPresets.value.some((p) => p.id === saved.id)).toBe(true);

    const json = exportStylePresetJson(saved);
    selectBuiltInPreset('mono-line');
    const imported = importStylePresetJson(json);
    expect(imported.name).toBe('Competition Board A');
    expect(activeStylePreset.value.layers.building.hatch).toBe('diagonal');

    await deleteCustomPreset(saved.id);
    expect(customPresets.value.some((p) => p.id === saved.id)).toBe(false);

    // Verify canonical Z-order: shadows sit strictly above roads/green/water and below 2D/3D buildings
    const roadIdx = GRAVITYMAP_LAYER_Z_ORDER.indexOf(
      'gravitymap-layer-road-fill',
    );
    const shadowIdx = GRAVITYMAP_LAYER_Z_ORDER.indexOf(
      'gravitymap-layer-shadows-fill',
    );
    const bldg2dIdx = GRAVITYMAP_LAYER_Z_ORDER.indexOf(BUILDING_FILL_LAYER_ID);
    const bldg3dIdx = GRAVITYMAP_LAYER_Z_ORDER.indexOf(BUILDING_3D_LAYER_ID);

    expect(shadowIdx).toBeGreaterThan(roadIdx);
    expect(bldg2dIdx).toBeGreaterThan(shadowIdx);
    expect(bldg3dIdx).toBeGreaterThan(bldg2dIdx);

    // Restore default preset
    selectBuiltInPreset('soft-context');
  });
});
