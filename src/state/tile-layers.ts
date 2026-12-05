// src/state/tile-layers.ts
// What the user chose for the map-tile sub-layers (v0.9.0): which are on, their order inside
// each group (top first = drawn on top), their names and colours, and which groups are folded.
// Everything starts off: a sub-layer is drawn only once its eye is switched on.
import { computed, signal } from '@preact/signals';
import {
  TILE_GROUPS,
  TILE_GROUPS_ABOVE,
  TILE_LAYERS,
  isTileLayerId,
  tileLayerDef,
  tileLayersOf,
  tileMapLayerIds,
  type TileGroupId,
  type TileLayerId,
  type TileLayerLook,
} from '../map/tile-layers';

import type { LayerSectionId } from './layers';

/** Groups of the layer list: sun, wind, site context and the rest, then the map-tile groups. */
export type ListGroupId = LayerSectionId | TileGroupId;

export const tileVisible = signal<ReadonlySet<TileLayerId>>(new Set());
export const tileOrder = signal<Record<TileGroupId, TileLayerId[]>>(defaultTileOrder());
export const tileNames = signal<Partial<Record<TileLayerId, string>>>({});
export const tileColors = signal<Partial<Record<TileLayerId, string>>>({});
/** Folded groups. The tile groups start folded, so the list opens on the site layers. */
export const collapsedGroups = signal<ReadonlySet<ListGroupId>>(new Set(TILE_GROUPS));

const NAME_MAX = 40;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function defaultTileOrder(): Record<TileGroupId, TileLayerId[]> {
  return Object.fromEntries(TILE_GROUPS.map((g) => [g, tileLayersOf(g)])) as Record<
    TileGroupId,
    TileLayerId[]
  >;
}

export function tileColor(id: TileLayerId): string {
  return tileColors.value[id] ?? tileLayerDef(id).color;
}

/** What the map sync needs for every sub-layer. */
export const tileLooks = computed<Record<TileLayerId, TileLayerLook>>(() => {
  const visible = tileVisible.value;
  const colors = tileColors.value;
  return Object.fromEntries(
    TILE_LAYERS.map((d) => [d.id, { visible: visible.has(d.id), color: colors[d.id] ?? d.color }]),
  ) as Record<TileLayerId, TileLayerLook>;
});

export function toggleTileLayer(id: TileLayerId): void {
  const next = new Set(tileVisible.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  tileVisible.value = next;
}

/** Shows every sub-layer of a group, or hides them all when they are all on already. */
export function toggleTileGroup(group: TileGroupId): void {
  const ids = tileLayersOf(group);
  const next = new Set(tileVisible.value);
  const allOn = ids.every((id) => next.has(id));
  for (const id of ids) {
    if (allOn) next.delete(id);
    else next.add(id);
  }
  tileVisible.value = next;
}

export function toggleGroupCollapsed(group: ListGroupId): void {
  const next = new Set(collapsedGroups.value);
  if (next.has(group)) next.delete(group);
  else next.add(group);
  collapsedGroups.value = next;
}

/** Moves a sub-layer inside its group (0 = top). */
export function moveTileLayerTo(id: TileLayerId, toIndex: number): void {
  const group = tileLayerDef(id).group;
  const rest = tileOrder.value[group].filter((l) => l !== id);
  rest.splice(Math.max(0, Math.min(rest.length, toIndex)), 0, id);
  tileOrder.value = { ...tileOrder.value, [group]: rest };
}

export function renameTileLayer(id: TileLayerId, name: string): void {
  const trimmed = name.trim().slice(0, NAME_MAX);
  const next = { ...tileNames.value };
  if (trimmed) next[id] = trimmed;
  else delete next[id];
  tileNames.value = next;
}

export function setTileColor(id: TileLayerId, color: string): void {
  if (!HEX_COLOR.test(color)) return;
  tileColors.value = { ...tileColors.value, [id]: color.toLowerCase() };
}

/** MapLibre layer ids of the groups drawn under the site layers, bottom to top. */
export function tileZOrderBelow(order: Record<TileGroupId, TileLayerId[]>): string[] {
  return [...TILE_GROUPS]
    .filter((g) => !TILE_GROUPS_ABOVE.includes(g))
    .reverse()
    .flatMap((g) => [...order[g]].reverse().flatMap(tileMapLayerIds));
}

/**
 * MapLibre layer ids drawn over the site layers, bottom to top: utilities, businesses,
 * facilities, then the names on top.
 */
export function tileZOrderAbove(order: Record<TileGroupId, TileLayerId[]>): string[] {
  return [...TILE_GROUPS_ABOVE]
    .reverse()
    .flatMap((g) => [...order[g]].reverse().flatMap(tileMapLayerIds));
}

// --- Saving and loading --------------------------------------------------------------------

export interface SavedTileLayers {
  visible: TileLayerId[];
  order: Record<TileGroupId, TileLayerId[]>;
  names: Partial<Record<TileLayerId, string>>;
  colors: Partial<Record<TileLayerId, string>>;
}

export function snapshotTileLayers(): SavedTileLayers {
  return {
    visible: TILE_LAYERS.map((d) => d.id).filter((id) => tileVisible.value.has(id)),
    order: Object.fromEntries(TILE_GROUPS.map((g) => [g, [...tileOrder.value[g]]])) as Record<
      TileGroupId,
      TileLayerId[]
    >,
    names: { ...tileNames.value },
    colors: { ...tileColors.value },
  };
}

/** Keeps each group's known sub-layers once each; missing ones go back to their default place. */
export function normalizeTileOrder(value: unknown): Record<TileGroupId, TileLayerId[]> {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const out = defaultTileOrder();
  for (const g of TILE_GROUPS) {
    const saved = raw[g];
    if (!Array.isArray(saved)) continue;
    const defaults = out[g];
    const kept = saved.filter(
      (v, i): v is TileLayerId =>
        isTileLayerId(v) && tileLayerDef(v).group === g && saved.indexOf(v) === i,
    );
    for (const id of defaults) {
      if (kept.includes(id)) continue;
      // Place it below the nearest sub-layer above it in the default order, else at the top.
      const above = defaults
        .slice(0, defaults.indexOf(id))
        .reverse()
        .find((a) => kept.includes(a));
      kept.splice(above ? kept.indexOf(above) + 1 : 0, 0, id);
    }
    out[g] = kept;
  }
  return out;
}

/** Applies saved tile sub-layers; a project from before v0.9.0 (none saved) resets them. */
export function applyTileLayers(raw: unknown): void {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  tileVisible.value = new Set(Array.isArray(r.visible) ? r.visible.filter(isTileLayerId) : []);
  tileOrder.value = normalizeTileOrder(r.order);
  const names: Partial<Record<TileLayerId, string>> = {};
  const colors: Partial<Record<TileLayerId, string>> = {};
  const rawNames =
    r.names && typeof r.names === 'object' ? (r.names as Record<string, unknown>) : {};
  const rawColors =
    r.colors && typeof r.colors === 'object' ? (r.colors as Record<string, unknown>) : {};
  for (const { id } of TILE_LAYERS) {
    const n = rawNames[id];
    if (typeof n === 'string' && n.trim()) names[id] = n.trim().slice(0, NAME_MAX);
    const c = rawColors[id];
    if (typeof c === 'string' && HEX_COLOR.test(c)) colors[id] = c.toLowerCase();
  }
  tileNames.value = names;
  tileColors.value = colors;
}

export function resetTileLayers(): void {
  applyTileLayers(null);
}
