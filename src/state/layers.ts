// src/state/layers.ts
// The layer list in the left panel (Phase 9): the order of the context layers is their draw
// order on the map (top of the list = drawn on top), and each layer can be renamed.
import { signal } from '@preact/signals';
import type { LayerId } from '../model/types';
import { activeStylePreset } from '../style/state';
import type { LayerStyle, StylePreset } from '../style/types';

/** The context layers in the list, top first. Water also covers waterways. */
export type ListLayerId = Extract<
  LayerId,
  'building' | 'road' | 'rail' | 'parcel' | 'water' | 'green' | 'landuse'
>;

export const DEFAULT_LAYER_ORDER: readonly ListLayerId[] = [
  'building',
  'road',
  'rail',
  'parcel',
  'water',
  'green',
  'landuse',
];

export const layerOrder = signal<ListLayerId[]>([...DEFAULT_LAYER_ORDER]);
export const layerNames = signal<Partial<Record<ListLayerId, string>>>({});

/** Longest name a layer can be given. */
export const LAYER_NAME_MAX = 40;

/** Moves a layer to a new place in the list (0 = top). */
export function moveLayerTo(id: ListLayerId, toIndex: number): void {
  const rest = layerOrder.value.filter((l) => l !== id);
  const at = Math.max(0, Math.min(rest.length, toIndex));
  rest.splice(at, 0, id);
  layerOrder.value = rest;
}

/** Renames a layer; an empty name goes back to the default. */
export function renameLayer(id: ListLayerId, name: string): void {
  const trimmed = name.trim().slice(0, LAYER_NAME_MAX);
  const next = { ...layerNames.value };
  if (trimmed) next[id] = trimmed;
  else delete next[id];
  layerNames.value = next;
}

export function resetLayerList(): void {
  layerOrder.value = [...DEFAULT_LAYER_ORDER];
  layerNames.value = {};
}

/** Keeps only known layers, once each, and adds any missing ones at the bottom. */
export function normalizeLayerOrder(value: unknown): ListLayerId[] {
  const known = new Set<string>(DEFAULT_LAYER_ORDER);
  const seen = new Set<string>();
  const out: ListLayerId[] = [];
  if (Array.isArray(value)) {
    for (const v of value) {
      if (typeof v === 'string' && known.has(v) && !seen.has(v)) {
        seen.add(v);
        out.push(v as ListLayerId);
      }
    }
  }
  for (const id of DEFAULT_LAYER_ORDER) if (!seen.has(id)) out.push(id);
  return out;
}

export function normalizeLayerNames(value: unknown): Partial<Record<ListLayerId, string>> {
  const out: Partial<Record<ListLayerId, string>> = {};
  if (value && typeof value === 'object') {
    for (const id of DEFAULT_LAYER_ORDER) {
      const v = (value as Record<string, unknown>)[id];
      if (typeof v === 'string' && v.trim()) out[id] = v.trim().slice(0, LAYER_NAME_MAX);
    }
  }
  return out;
}

// --- Colour chip: the layer's main colour in the active style ------------------------------

/** Which style property is a layer's main colour: fill for areas, stroke for lines. */
const COLOR_PROP: Record<ListLayerId, 'fill' | 'stroke'> = {
  building: 'fill',
  road: 'fill',
  rail: 'stroke',
  parcel: 'stroke',
  water: 'fill',
  green: 'fill',
  landuse: 'fill',
};

/** Same fallbacks as the map renderer (`src/map/site-layers.ts`). */
const COLOR_FALLBACK: Record<ListLayerId, string> = {
  building: '#d6d1c7',
  road: '#ffffff',
  rail: '#71717a',
  parcel: '#9a3412',
  water: '#b8d8eb',
  green: '#cde0c9',
  landuse: '#ebe7df',
};

export function layerColor(preset: StylePreset, id: ListLayerId): string {
  const style: LayerStyle | undefined = preset.layers[id];
  const value = style?.[COLOR_PROP[id]] ?? (id === 'road' ? style?.stroke : undefined);
  return value ?? COLOR_FALLBACK[id];
}

/** Returns a copy of the preset with the layer's main colour changed. */
export function withLayerColor(preset: StylePreset, id: ListLayerId, color: string): StylePreset {
  const layers = { ...preset.layers };
  layers[id] = { ...layers[id], [COLOR_PROP[id]]: color };
  if (id === 'building' && layers.building_part) {
    layers.building_part = { ...layers.building_part, fill: color };
  }
  return { ...preset, layers };
}

// --- Draw order on the map -----------------------------------------------------------------

/**
 * The map layers of each list layer, bottom to top. Analysis overlays travel with the layer
 * they belong to: slope classes with land use, sun hours and contours with water, cast shadows
 * just under the buildings.
 */
const MAP_LAYERS: Record<ListLayerId, readonly string[]> = {
  landuse: ['gravitymap-layer-landuse-fill', 'gravitymap-layer-slope-fill'],
  green: ['gravitymap-layer-green-fill', 'gravitymap-layer-green-line'],
  water: [
    'gravitymap-layer-water-fill',
    'gravitymap-layer-water-line',
    'gravitymap-layer-waterway-line',
    'gravitymap-layer-sunhours-fill',
    'gravitymap-layer-contours-line',
    'gravitymap-layer-contours-label',
  ],
  parcel: ['gravitymap-layer-parcel-line', 'gravitymap-layer-parcel-label'],
  rail: ['gravitymap-layer-rail-line'],
  road: ['gravitymap-layer-road-casing', 'gravitymap-layer-road-fill'],
  building: [
    'gravitymap-layer-shadows-fill',
    'gravitymap-layer-shadows-line',
    'gravitymap-layer-building-part-fill',
    'gravitymap-layer-building-part-line',
    'gravitymap-layer-building-fill',
    'gravitymap-layer-building-hatch',
    'gravitymap-layer-building-line',
    'gravitymap-layer-building-label',
    'gravitymap-layer-building-part-3d',
    'gravitymap-layer-building-3d',
  ],
};

const BELOW_LIST = ['gravitymap-layer-diagram-bg', 'gravitymap-layer-hillshade'];
const ABOVE_LIST = [
  'gravitymap-site-boundary-fill',
  'gravitymap-site-boundary-line',
  'gravitymap-layer-sunpath-lines',
  'gravitymap-layer-sunpath-markers',
  'gravitymap-layer-solar-atmosphere',
];

/** Bottom-to-top MapLibre layer ids for a list order (top first). */
export function mapZOrder(order: readonly ListLayerId[]): string[] {
  const bottomUp = [...normalizeLayerOrder(order)].reverse();
  return [...BELOW_LIST, ...bottomUp.flatMap((id) => MAP_LAYERS[id]), ...ABOVE_LIST];
}

// --- Saving and loading --------------------------------------------------------------------

/** The layer list as saved in the browser project and in `.opensite.json` files. */
export interface SavedLayerList {
  order: ListLayerId[];
  names: Partial<Record<ListLayerId, string>>;
  /** Main colour per layer (project files only; in the browser the style keeps it). */
  colors?: Partial<Record<ListLayerId, string>>;
}

export function snapshotLayerList(withColors = false): SavedLayerList {
  const saved: SavedLayerList = { order: [...layerOrder.value], names: { ...layerNames.value } };
  if (withColors) {
    const preset = activeStylePreset.value;
    saved.colors = Object.fromEntries(
      DEFAULT_LAYER_ORDER.map((id) => [id, layerColor(preset, id)]),
    ) as Partial<Record<ListLayerId, string>>;
  }
  return saved;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Applies a saved layer list; anything missing or invalid falls back to the defaults. */
export function applyLayerList(raw: unknown): void {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  layerOrder.value = normalizeLayerOrder(r.order);
  layerNames.value = normalizeLayerNames(r.names);
  if (r.colors && typeof r.colors === 'object') {
    let preset = activeStylePreset.value;
    for (const id of DEFAULT_LAYER_ORDER) {
      const c = (r.colors as Record<string, unknown>)[id];
      if (typeof c === 'string' && HEX_COLOR.test(c)) preset = withLayerColor(preset, id, c);
    }
    activeStylePreset.value = preset;
  }
}
