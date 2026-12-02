// src/style/state.ts
import { signal } from '@preact/signals';
import { get, set } from 'idb-keyval';
import { applyPaletteToPreset, getPaletteById } from './palettes';
import { cloneStylePreset, DEFAULT_STYLE_PRESET, getBuiltInPresetById } from './presets';
import {
  ALL_STYLED_LAYER_IDS,
  type ColorPalette5,
  type HatchPatternId,
  type LayerStyle,
  type PrintScaleRatio,
  type StylePreset,
} from './types';

export const CUSTOM_PRESETS_STORAGE_KEY = 'gravitymap:custom-style-presets';

const memoryCustomPresets: StylePreset[] = [];

export const activeStylePreset = signal<StylePreset>(cloneStylePreset(DEFAULT_STYLE_PRESET));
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
  const safeRatio = Number.isFinite(scaleRatio) && scaleRatio > 0 ? scaleRatio : 1000;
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
  const palette = typeof paletteOrId === 'string' ? getPaletteById(paletteOrId) : paletteOrId;
  if (!palette) {
    return;
  }
  activePaletteId.value = palette.id;
  activeStylePreset.value = applyPaletteToPreset(activeStylePreset.value, palette);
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
  diagramMode.value = typeof force === 'boolean' ? force : !diagramMode.value;
}

/**
 * Toggles dynamic time-of-day solar color temperature (Kelvin white balance & 3D sun light).
 */
export function toggleSolarAtmosphere(force?: boolean): void {
  solarAtmosphereEnabled.value = typeof force === 'boolean' ? force : !solarAtmosphereEnabled.value;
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
  layerList?: StylePreset['layerList'],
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
    ...(layerList ? { layerList } : {}),
  };

  const nextList = [...customPresets.value.filter((p) => p.id !== id), saved];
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
export function exportStylePresetJson(preset: StylePreset = activeStylePreset.value): string {
  return JSON.stringify(preset, null, 2);
}

const MAX_PRESET_JSON_CHARS = 1_000_000;
const MAX_TEXT_CHARS = 200;
const MAX_DASH_ENTRIES = 8;
const MAX_ATTRIBUTE_STOPS = 64;
const HATCH_IDS: readonly HatchPatternId[] = ['none', 'diagonal', 'cross', 'dots'];
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([0-9\s.,%+-]{1,60}\)|[a-z]{3,24})$/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function safeColor(v: unknown): string | undefined {
  return typeof v === 'string' && SAFE_COLOR.test(v.trim()) ? v.trim() : undefined;
}

function safeNumber(v: unknown, min: number, max: number): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;
}

function safeText(v: unknown): string | undefined {
  return typeof v === 'string' ? v.slice(0, MAX_TEXT_CHARS) : undefined;
}

/**
 * Copies only known `LayerStyle` fields with the right types (clamped to sane ranges)
 * from an untrusted object onto `base`. Unknown or malformed fields keep the base value.
 */
function sanitizeLayerStyle(base: LayerStyle, incoming: Record<string, unknown>): LayerStyle {
  const out: LayerStyle = { ...base };
  if (typeof incoming.visible === 'boolean') out.visible = incoming.visible;

  const fill = safeColor(incoming.fill);
  if (fill) out.fill = fill;
  const stroke = safeColor(incoming.stroke);
  if (stroke) out.stroke = stroke;
  const casing = safeColor(incoming.casingColor);
  if (casing) out.casingColor = casing;

  const fillOpacity = safeNumber(incoming.fillOpacity, 0, 1);
  if (fillOpacity !== undefined) out.fillOpacity = fillOpacity;
  const strokeOpacity = safeNumber(incoming.strokeOpacity, 0, 1);
  if (strokeOpacity !== undefined) out.strokeOpacity = strokeOpacity;
  const strokeWidth = safeNumber(incoming.strokeWidth_mm, 0, 20);
  if (strokeWidth !== undefined) out.strokeWidth_mm = strokeWidth;
  const casingWidth = safeNumber(incoming.casingWidth_mm, 0, 20);
  if (casingWidth !== undefined) out.casingWidth_mm = casingWidth;

  if (Array.isArray(incoming.dash)) {
    const dash = incoming.dash
      .slice(0, MAX_DASH_ENTRIES)
      .map((d) => safeNumber(d, 0, 50))
      .filter((d): d is number => d !== undefined);
    out.dash = dash.length > 0 ? dash : undefined;
  }

  if (
    typeof incoming.hatch === 'string' &&
    (HATCH_IDS as readonly string[]).includes(incoming.hatch)
  ) {
    out.hatch = incoming.hatch as HatchPatternId;
  }

  if (incoming.label === null) {
    out.label = null;
  } else if (isRecord(incoming.label)) {
    const field = safeText(incoming.label.field);
    const size = safeNumber(incoming.label.size_pt, 2, 72);
    const color = safeColor(incoming.label.color);
    if (field !== undefined && size !== undefined && color) {
      out.label = { field, size_pt: size, color };
    }
  }

  if (isRecord(incoming.byAttribute) && Array.isArray(incoming.byAttribute.stops)) {
    const field = safeText(incoming.byAttribute.field);
    const stops: Array<[string | number, string]> = [];
    for (const stop of incoming.byAttribute.stops.slice(0, MAX_ATTRIBUTE_STOPS)) {
      if (!Array.isArray(stop) || stop.length < 2) continue;
      const [value, color] = stop as unknown[];
      const safeValue =
        typeof value === 'number' && Number.isFinite(value) ? value : safeText(value);
      const safeStopColor = safeColor(color);
      if (safeValue !== undefined && safeStopColor) stops.push([safeValue, safeStopColor]);
    }
    if (field !== undefined && stops.length > 0) {
      const fallback = safeColor(incoming.byAttribute.fallback);
      out.byAttribute = fallback ? { field, stops, fallback } : { field, stops };
    }
  }
  return out;
}

/**
 * Parses, validates, and activates a `StylePreset` from a JSON string.
 * Untrusted input: only known fields with correct types are kept (see `sanitizeLayerStyle`).
 */
export function importStylePresetJson(jsonText: string): StylePreset {
  if (jsonText.length > MAX_PRESET_JSON_CHARS) {
    throw new Error('Invalid StylePreset JSON: file is too large');
  }
  const parsed: unknown = JSON.parse(jsonText);
  const background = isRecord(parsed) ? safeColor(parsed.background) : undefined;
  if (
    !isRecord(parsed) ||
    typeof parsed.name !== 'string' ||
    !background ||
    !isRecord(parsed.layers)
  ) {
    throw new Error('Invalid StylePreset JSON: missing required fields (name, background, layers)');
  }

  const base = cloneStylePreset(DEFAULT_STYLE_PRESET);
  const mergedLayers = { ...base.layers };
  const incomingLayers = parsed.layers;

  for (const key of ALL_STYLED_LAYER_IDS) {
    const incoming = incomingLayers[key];
    if (isRecord(incoming)) {
      mergedLayers[key] = sanitizeLayerStyle(base.layers[key], incoming);
    }
  }

  const id = safeText(parsed.id)?.trim();
  const validated: StylePreset = {
    id: id && id.length > 0 ? id : `imported-${Date.now().toString(36)}`,
    name: parsed.name.slice(0, MAX_TEXT_CHARS).trim() || 'Imported Preset',
    description: safeText(parsed.description),
    isDark: parsed.isDark === true,
    background,
    layers: mergedLayers,
  };

  activeStylePreset.value = cloneStylePreset(validated);
  return validated;
}
