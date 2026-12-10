// src/state/layers.ts
// The layer list in the left panel (Phase 9, v0.8.0): every layer the map can draw, context and
// analysis alike. The list order is the draw order on the map (top of the list = drawn on top),
// and each layer can be renamed. Names follow the site-analysis diagrams architects draw.
import { signal } from '@preact/signals';
import { buildingDiagramLayerIds, type BuildingDiagramLayerId } from './building-diagram';
import type { LayerId } from '../model/types';
import { activeStylePreset } from '../style/state';
import type { LayerStyle, StylePreset } from '../style/types';
import {
  applyTileLayers,
  resetTileLayers,
  snapshotTileLayers,
  tileOrder,
  tileZOrderAbove,
  tileZOrderBelow,
  type SavedTileLayers,
} from './tile-layers';

/** The context layers from the loaded site. Water also covers waterways. */
export type ContextLayerId = Extract<
  LayerId,
  'building' | 'road' | 'rail' | 'parcel' | 'water' | 'green' | 'landuse'
>;

/** Analysis overlays drawn on the map (terrain, climate, noise, access). */
export type OverlayLayerId =
  | 'sun-path'
  | 'wind'
  | 'walkshed'
  | 'noise'
  | 'sky-view'
  | 'thermal-comfort'
  | 'facade-sun'
  | 'shadow-compare'
  | 'shadow'
  | 'contours'
  | 'sun-hours'
  | 'slope'
  | 'relief'
  | 'land-cover'
  | 'ndvi'
  | 'surface-temp'
  | 'traffic'
  | 'zoning'
  | BuildingDiagramLayerId;

export type ListLayerId = ContextLayerId | OverlayLayerId;

export const CONTEXT_LAYERS: readonly ContextLayerId[] = [
  'building',
  'road',
  'rail',
  'parcel',
  'water',
  'green',
  'landuse',
];

export function isContextLayer(id: ListLayerId): id is ContextLayerId {
  return (CONTEXT_LAYERS as readonly string[]).includes(id);
}

/**
 * The list, top first. For the layers that existed before v0.8.0 this is the draw order they
 * always had; the analysis overlays sit where they read best: points and lines above the
 * buildings, shadows just under them, sunlight hours and contours over the ground.
 */
export const DEFAULT_LAYER_ORDER: readonly ListLayerId[] = [
  'sun-path',
  'wind',
  'walkshed',
  'noise',
  'thermal-comfort',
  'sky-view',
  'facade-sun',
  'building-height',
  'building-floors',
  'building-use',
  'building-age',
  'building',
  'shadow-compare',
  'shadow',
  'traffic',
  'road',
  'rail',
  'parcel',
  'contours',
  'sun-hours',
  'water',
  'green',
  'slope',
  'surface-temp',
  'ndvi',
  'land-cover',
  'zoning',
  'landuse',
  'relief',
];

/**
 * The groups the list shows these layers in (v0.9.0). The list keeps one draw order across all
 * of them, so a group's rows can sit between another group's on the map (shadows fall between
 * the streets and the buildings); a group only orders its own rows among themselves.
 */
export type LayerSectionId = 'sun' | 'wind' | 'buildings' | 'site' | 'satellite' | 'other';

/**
 * Groups, top of the list first. Buildings and their diagrams have their own (v0.11.0), and so
 * do the satellite layers (v0.13.0).
 */
export const LAYER_SECTIONS: readonly LayerSectionId[] = [
  'sun',
  'wind',
  'buildings',
  'site',
  'satellite',
  'other',
];

export const LAYER_SECTION: Record<ListLayerId, LayerSectionId> = {
  'sun-path': 'sun',
  shadow: 'sun',
  'shadow-compare': 'sun',
  'sun-hours': 'sun',
  'facade-sun': 'sun',
  wind: 'wind',
  building: 'buildings',
  'building-height': 'buildings',
  'building-floors': 'buildings',
  'building-use': 'buildings',
  'building-age': 'buildings',
  road: 'site',
  rail: 'site',
  parcel: 'site',
  water: 'site',
  green: 'site',
  landuse: 'site',
  zoning: 'site',
  traffic: 'other',
  'land-cover': 'satellite',
  ndvi: 'satellite',
  'surface-temp': 'satellite',
  walkshed: 'other',
  noise: 'other',
  'sky-view': 'other',
  'thermal-comfort': 'other',
  contours: 'other',
  slope: 'other',
  relief: 'other',
};

/** A group's layers in list order (top first). */
export function sectionLayers(
  section: LayerSectionId,
  order: readonly ListLayerId[] = layerOrder.value,
): ListLayerId[] {
  return order.filter((id) => LAYER_SECTION[id] === section);
}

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

/**
 * Moves a layer inside its group (0 = top of the group). The group's layers swap places among
 * the list positions they already hold, so every other layer keeps its place in the draw order.
 */
export function moveLayerInSection(id: ListLayerId, toIndex: number): void {
  const order = [...layerOrder.value];
  const section = LAYER_SECTION[id];
  const slots: number[] = [];
  order.forEach((l, i) => {
    if (LAYER_SECTION[l] === section) slots.push(i);
  });
  const members = slots.map((i) => order[i]!).filter((l) => l !== id);
  members.splice(Math.max(0, Math.min(members.length, toIndex)), 0, id);
  slots.forEach((slot, k) => {
    order[slot] = members[k]!;
  });
  layerOrder.value = order;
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
  resetTileLayers();
}

/**
 * Keeps only known layers, once each. A layer missing from the saved order (for example an
 * analysis overlay in a project saved before v0.8.0) goes back next to the layer it follows in
 * the default order, so older projects keep their order and gain the overlays where they read.
 */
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
  DEFAULT_LAYER_ORDER.forEach((id, i) => {
    if (seen.has(id)) return;
    // Place it just below the nearest layer above it in the default order, else at the top.
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(DEFAULT_LAYER_ORDER[j]!);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, id);
    seen.add(id);
  });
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
const COLOR_PROP: Record<ContextLayerId, 'fill' | 'stroke'> = {
  building: 'fill',
  road: 'fill',
  rail: 'stroke',
  parcel: 'stroke',
  water: 'fill',
  green: 'fill',
  landuse: 'fill',
};

/** Same fallbacks as the map renderer (`src/map/site-layers.ts`). */
const COLOR_FALLBACK: Record<ContextLayerId, string> = {
  building: '#d6d1c7',
  road: '#ffffff',
  rail: '#71717a',
  parcel: '#9a3412',
  water: '#b8d8eb',
  green: '#cde0c9',
  landuse: '#ebe7df',
};

export function layerColor(preset: StylePreset, id: ContextLayerId): string {
  const style: LayerStyle | undefined = preset.layers[id];
  const value = style?.[COLOR_PROP[id]] ?? (id === 'road' ? style?.stroke : undefined);
  return value ?? COLOR_FALLBACK[id];
}

/** Returns a copy of the preset with the layer's main colour changed. */
export function withLayerColor(
  preset: StylePreset,
  id: ContextLayerId,
  color: string,
): StylePreset {
  const layers = { ...preset.layers };
  layers[id] = { ...layers[id], [COLOR_PROP[id]]: color };
  if (id === 'building' && layers.building_part) {
    layers.building_part = { ...layers.building_part, fill: color };
  }
  return { ...preset, layers };
}

// --- Draw order on the map -----------------------------------------------------------------

/** The MapLibre layers of each list layer, bottom to top. */
const MAP_LAYERS: Record<ListLayerId, readonly string[]> = {
  relief: ['gravitymap-layer-hillshade'],
  landuse: ['gravitymap-layer-landuse-fill'],
  slope: ['gravitymap-layer-slope-fill'],
  'land-cover': ['gravitymap-layer-land-cover'],
  ndvi: ['gravitymap-layer-ndvi'],
  'surface-temp': ['gravitymap-layer-surface-temp'],
  green: ['gravitymap-layer-green-fill', 'gravitymap-layer-green-line'],
  water: [
    'gravitymap-layer-water-fill',
    'gravitymap-layer-water-line',
    'gravitymap-layer-waterway-line',
  ],
  'sun-hours': ['gravitymap-layer-sunhours-fill'],
  contours: ['gravitymap-layer-contours-line', 'gravitymap-layer-contours-label'],
  parcel: ['gravitymap-layer-parcel-line', 'gravitymap-layer-parcel-label'],
  rail: ['gravitymap-layer-rail-line'],
  road: ['gravitymap-layer-road-casing', 'gravitymap-layer-road-fill'],
  shadow: ['gravitymap-layer-shadows-fill', 'gravitymap-layer-shadows-line'],
  'shadow-compare': [
    'gravitymap-layer-shadows-compare-fill',
    'gravitymap-layer-shadows-compare',
  ],
  building: [
    'gravitymap-layer-building-part-fill',
    'gravitymap-layer-building-part-line',
    'gravitymap-layer-building-fill',
    'gravitymap-layer-building-hatch',
    'gravitymap-layer-building-line',
    'gravitymap-layer-building-label',
    'gravitymap-layer-building-part-3d',
    'gravitymap-layer-building-3d',
  ],
  'building-height': buildingDiagramLayerIds('height'),
  'building-floors': buildingDiagramLayerIds('floors'),
  'building-use': buildingDiagramLayerIds('use'),
  'building-age': buildingDiagramLayerIds('age'),
  'facade-sun': ['gravitymap-layer-facade-sun'],
  'sky-view': ['gravitymap-layer-sky-view'],
  'thermal-comfort': ['gravitymap-layer-thermal-comfort'],
  noise: ['gravitymap-layer-noise'],
  traffic: ['gravitymap-layer-traffic-line', 'gravitymap-layer-traffic-count'],
  zoning: ['gravitymap-layer-zoning-fill', 'gravitymap-layer-zoning-line'],
  walkshed: ['gravitymap-layer-walkshed'],
  wind: ['gravitymap-layer-wind-fill', 'gravitymap-layer-wind-line', 'gravitymap-layer-wind-label'],
  'sun-path': ['gravitymap-layer-sunpath-lines', 'gravitymap-layer-sunpath-markers'],
};

/** Map layers a list layer draws, bottom to top. */
export function mapLayersOf(id: ListLayerId): readonly string[] {
  return MAP_LAYERS[id];
}

const BELOW_LIST = ['gravitymap-layer-diagram-bg'];
// The site outline always stays on top, so it reads over every diagram.
const ABOVE_LIST = [
  'gravitymap-site-boundary-fill',
  'gravitymap-site-boundary-line',
  'gravitymap-layer-solar-atmosphere',
];

/**
 * Bottom-to-top MapLibre layer ids for a list order (top first). The map-tile sub-layers
 * (v0.9.0) sit under the site layers, as context, except the labels, which read over them.
 */
export function mapZOrder(
  order: readonly ListLayerId[],
  tiles = tileOrder.value,
): string[] {
  const bottomUp = [...normalizeLayerOrder(order)].reverse();
  return [
    ...BELOW_LIST,
    ...tileZOrderBelow(tiles),
    ...bottomUp.flatMap((id) => MAP_LAYERS[id]),
    ...tileZOrderAbove(tiles),
    ...ABOVE_LIST,
  ];
}

// --- Saving and loading --------------------------------------------------------------------

/** The layer list as saved in the browser project and in `.opensite.json` files. */
export interface SavedLayerList {
  order: ListLayerId[];
  names: Partial<Record<ListLayerId, string>>;
  /** Main colour per layer (project files only; in the browser the style keeps it). */
  colors?: Partial<Record<ContextLayerId, string>>;
  /** Map-tile sub-layers (v0.9.0): which are on, their order, names and colours. */
  tiles?: SavedTileLayers;
}

export function snapshotLayerList(withColors = false): SavedLayerList {
  const saved: SavedLayerList = {
    order: [...layerOrder.value],
    names: { ...layerNames.value },
    tiles: snapshotTileLayers(),
  };
  if (withColors) {
    const preset = activeStylePreset.value;
    saved.colors = Object.fromEntries(
      CONTEXT_LAYERS.map((id) => [id, layerColor(preset, id)]),
    ) as Partial<Record<ContextLayerId, string>>;
  }
  return saved;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Applies a saved layer list; anything missing or invalid falls back to the defaults. */
export function applyLayerList(raw: unknown): void {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  layerOrder.value = normalizeLayerOrder(r.order);
  layerNames.value = normalizeLayerNames(r.names);
  // Diagram presets save only the order and names; they leave the tile sub-layers as they are.
  if ('tiles' in r) applyTileLayers(r.tiles);
  if (r.colors && typeof r.colors === 'object') {
    let preset = activeStylePreset.value;
    for (const id of CONTEXT_LAYERS) {
      const c = (r.colors as Record<string, unknown>)[id];
      if (typeof c === 'string' && HEX_COLOR.test(c)) preset = withLayerColor(preset, id, c);
    }
    activeStylePreset.value = preset;
  }
}
