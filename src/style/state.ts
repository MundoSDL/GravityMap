// src/style/state.ts
import { signal } from '@preact/signals';
import { get, set } from 'idb-keyval';
import { applyPaletteToPreset, getPaletteById } from './palettes';
import {
  cloneStylePreset,
  DEFAULT_STYLE_PRESET,
  getBuiltInPresetById,
} from './presets';
import {
  ALL_STYLED_LAYER_IDS,
  type ColorPalette5,
  type HatchPatternId,
  type PrintScaleRatio,
  type StyledLayerId,
  type StylePreset,
} from './types';

export const CUSTOM_PRESETS_STORAGE_KEY = 'gravitymap:custom-style-presets';

const memoryCustomPresets: StylePreset[] = [];

export const activeStylePreset = signal<StylePreset>(
  cloneStylePreset(DEFAULT_STYLE_PRESET),
);
export const activePaletteId = signal<string | null>('limestone-sage');
export const diagramMode = signal<boolean>(false);
export const solarAtmosphereEnabled = signal<boolean>(true);
export const previewScaleRatio = signal<PrintScaleRatio>(1000);
export const customPresets = signal<StylePreset[]>([]);

/**
 * Converts a paper line weight in millimeters (`mm`) to on-screen CSS pixels
 * at the given print scale ratio (reference 96 DPI @ 1:1000 scale).
 */
export function mmToScreenPx(
  mm: number,
  scaleRatio: PrintScaleRatio | number = previewScaleRatio.value,
): number {
  if (!Number.isFinite(mm) || mm <= 0) {
    return 0;
  }
  const safeRatio =
    Number.isFinite(scaleRatio) && scaleRatio > 0 ? scaleRatio : 1000;
  const pxAt1000 = mm * (96 / 25.4);
  const scaleFactor = 1000 / safeRatio;
  return Number((pxAt1000 * scaleFactor).toFixed(3));
}

/**
 * Resets the active style preset, color palette, hatch pattern, Diagram Mode,
 * and Solar Atmosphere settings back to the clean "Soft Context" baseline.
 */
export function resetStyleToDefault(): void {
  activeStylePreset.value = cloneStylePreset(DEFAULT_STYLE_PRESET);
  activePaletteId.value = 'limestone-sage';
  diagramMode.value = false;
  solarAtmosphereEnabled.value = true;
  previewScaleRatio.value = 1000;
}

/**
 * Switches the active style preset to one of the 6 built-in presets (or a custom preset by id).
 */
export function selectBuiltInPreset(presetId: string): void {
  const builtIn = getBuiltInPresetById(presetId);
  if (builtIn) {
    activeStylePreset.value = builtIn;
    return;
  }
  const custom = customPresets.value.find((p) => p.id === presetId);
  if (custom) {
    activeStylePreset.value = cloneStylePreset(custom);
  }
}

/**
 * Applies a 5-color palette (by ID or `ColorPalette5` object) onto the currently active style preset.
 */
export function applyColorPalette(paletteOrId: string | ColorPalette5): void {
  const palette =
    typeof paletteOrId === 'string'
      ? getPaletteById(paletteOrId)
      : paletteOrId;
  if (!palette) {
    return;
  }
  activePaletteId.value = palette.id;
  activeStylePreset.value = applyPaletteToPreset(
    activeStylePreset.value,
    palette,
  );
}

/**
 * Sets the hatch pattern on buildings and building parts in the active preset.
 */
export function setBuildingHatchPattern(hatch: HatchPatternId): void {
  const current = cloneStylePreset(activeStylePreset.value);
  current.layers.building = {
    ...current.layers.building,
    hatch,
  };
  current.layers.building_part = {
    ...current.layers.building_part,
    hatch,
  };
  activeStylePreset.value = current;
}

/**
 * Updates the print scale ratio used for on-screen line-weight preview.
 */
export function setPreviewScaleRatio(scaleRatio: PrintScaleRatio): void {
  previewScaleRatio.value = scaleRatio;
}

/**
 * Toggles pure architectural Diagram Mode (hiding basemap tiles/labels and showing the preset background).
 */
export function toggleDiagramMode(force?: boolean): void {
  diagramMode.value =
    typeof force === 'boolean' ? force : !diagramMode.value;
}

/**
 * Toggles dynamic time-of-day solar color temperature (Kelvin white balance & 3D sun light).
 */
export function toggleSolarAtmosphere(force?: boolean): void {
  solarAtmosphereEnabled.value =
    typeof force === 'boolean'
      ? force
      : !solarAtmosphereEnabled.value;
}

async function persistCustomPresetsList(list: StylePreset[]): Promise<void> {
  const cloned = list.map(cloneStylePreset);
  memoryCustomPresets.length = 0;
  memoryCustomPresets.push(...cloned);

  if (typeof indexedDB !== 'undefined') {
    try {
      await set(CUSTOM_PRESETS_STORAGE_KEY, cloned);
    } catch {
      // Fallback to in-memory list in headless/test environments
    }
  }
}

/**
 * Loads saved custom style presets from IndexedDB into `customPresets`.
 */
export async function hydrateCustomPresets(): Promise<StylePreset[]> {
  if (typeof indexedDB !== 'undefined') {
    try {
      const stored = await get<StylePreset[]>(CUSTOM_PRESETS_STORAGE_KEY);
      if (Array.isArray(stored)) {
        const cloned = stored.map(cloneStylePreset);
        customPresets.value = cloned;
        return cloned;
      }
    } catch {
      // Fall back to memory
    }
  }
  const fallback = memoryCustomPresets.map(cloneStylePreset);
  customPresets.value = fallback;
  return fallback;
}

/**
 * Saves the current `activeStylePreset` as a named custom preset in IndexedDB.
 */
export async function saveCurrentAsCustomPreset(
  name: string,
): Promise<StylePreset> {
  const cleanName = name.trim() || 'Custom Style';
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const id = `custom-${slug || 'preset'}-${Date.now().toString(36)}`;

  const saved: StylePreset = {
    ...cloneStylePreset(activeStylePreset.value),
    id,
    name: cleanName,
  };

  const nextList = [
    ...customPresets.value.filter((p) => p.id !== id),
    saved,
  ];
  customPresets.value = nextList;
  activeStylePreset.value = cloneStylePreset(saved);
  await persistCustomPresetsList(nextList);
  return saved;
}

/**
 * Deletes a custom style preset by ID from state and IndexedDB.
 */
export async function deleteCustomPreset(presetId: string): Promise<void> {
  const nextList = customPresets.value.filter((p) => p.id !== presetId);
  customPresets.value = nextList;
  await persistCustomPresetsList(nextList);
}

/**
 * Serializes a `StylePreset` (defaults to `activeStylePreset.value`) as formatted JSON.
 */
export function exportStylePresetJson(
  preset: StylePreset = activeStylePreset.value,
): string {
  return JSON.stringify(preset, null, 2);
}

/**
 * Parses, validates, and activates a `StylePreset` from a JSON string.
 */
export function importStylePresetJson(jsonText: string): StylePreset {
  const parsed = JSON.parse(jsonText) as Partial<StylePreset>;
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof parsed.name !== 'string' ||
    typeof parsed.background !== 'string' ||
    !parsed.layers ||
    typeof parsed.layers !== 'object'
  ) {
    throw new Error('Invalid StylePreset JSON: missing required fields (name, background, layers)');
  }

  const base = cloneStylePreset(DEFAULT_STYLE_PRESET);
  const mergedLayers = { ...base.layers };

  for (const key of ALL_STYLED_LAYER_IDS) {
    const incoming = (parsed.layers as Partial<Record<StyledLayerId, unknown>>)[key];
    if (incoming && typeof incoming === 'object') {
      mergedLayers[key] = {
        ...base.layers[key],
        ...(incoming as StylePreset['layers'][StyledLayerId]),
      };
    }
  }

  const validated: StylePreset = {
    id:
      typeof parsed.id === 'string' && parsed.id.trim().length > 0
        ? parsed.id.trim()
        : `imported-${Date.now().toString(36)}`,
    name: parsed.name.trim() || 'Imported Preset',
    description:
      typeof parsed.description === 'string' ? parsed.description : undefined,
    isDark: Boolean(parsed.isDark),
    background: parsed.background,
    layers: mergedLayers,
  };

  activeStylePreset.value = cloneStylePreset(validated);
  return validated;
}
