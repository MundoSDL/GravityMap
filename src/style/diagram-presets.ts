// src/style/diagram-presets.ts
// Diagram presets (Phase 9, "style tiles"): a saved set of layers plus their style. Saving one
// keeps the active style and the layer list (order, names, which layers show); applying it
// brings both back. Built-in presets carry no layer list and leave it as it is.
import { layerVisibility } from '../data/site-loader';
import type { LayerId } from '../model/types';
import {
  applyLayerList,
  CONTEXT_LAYERS,
  snapshotLayerList,
  type ContextLayerId,
} from '../state/layers';
import { customPresets, saveCurrentAsCustomPreset, selectBuiltInPreset } from './state';
import type { PresetLayerList, StylePreset } from './types';

/** Layers shown and hidden together with a list layer. */
const LINKED: Partial<Record<ContextLayerId, LayerId>> = {
  building: 'building_part',
  water: 'waterway',
};

export function captureLayerList(): PresetLayerList {
  const { order, names } = snapshotLayerList();
  const vis = layerVisibility.value;
  const visible: Record<string, boolean> = {};
  for (const id of CONTEXT_LAYERS) visible[id] = vis[id];
  return { order, names: { ...names }, visible };
}

export function applyPresetLayerList(list: PresetLayerList): void {
  applyLayerList({ order: list.order, names: list.names });
  const next = { ...layerVisibility.value };
  for (const id of CONTEXT_LAYERS) {
    const v = list.visible?.[id];
    if (typeof v !== 'boolean') continue;
    next[id] = v;
    const linked = LINKED[id];
    if (linked) next[linked] = v;
  }
  layerVisibility.value = next;
}

/** Saves the current map (style and layer list) as a new diagram preset. */
export function saveDiagramPreset(name: string): Promise<StylePreset> {
  return saveCurrentAsCustomPreset(name, captureLayerList());
}

/** Applies a preset: its style, and for saved diagram presets also its layer list. */
export function applyDiagramPreset(id: string): void {
  selectBuiltInPreset(id);
  const saved = customPresets.value.find((p) => p.id === id);
  if (saved?.layerList) applyPresetLayerList(saved.layerList);
}
