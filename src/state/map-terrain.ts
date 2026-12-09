// src/state/map-terrain.ts
// Terrain relief in the Liberty 3D map view (v0.16.0): whether the ground is raised to its real
// height, and how much the relief is exaggerated. Remembered in this browser.
import { effect, signal } from '@preact/signals';

export const MAP_TERRAIN_EXAGGERATIONS: readonly number[] = [1, 1.5, 2, 3];
export const DEFAULT_MAP_TERRAIN_EXAGGERATION = 1.5;

const STORAGE_KEY = 'gm.mapTerrain';

interface StoredMapTerrain {
  on: boolean;
  exaggeration: number;
}

export function normalizeMapTerrain(raw: unknown): StoredMapTerrain {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const ex = Number(r.exaggeration);
  return {
    on: r.on !== false,
    exaggeration: MAP_TERRAIN_EXAGGERATIONS.includes(ex) ? ex : DEFAULT_MAP_TERRAIN_EXAGGERATION,
  };
}

function load(): StoredMapTerrain {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    return normalizeMapTerrain(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeMapTerrain(null);
  }
}

const initial = load();

/** Raise the ground to its height in the Liberty 3D view. On by default. */
export const mapTerrainOn = signal(initial.on);
/** Vertical exaggeration of that relief. */
export const mapTerrainExaggeration = signal(initial.exaggeration);

effect(() => {
  const value: StoredMapTerrain = {
    on: mapTerrainOn.value,
    exaggeration: mapTerrainExaggeration.value,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Private windows may refuse storage; the setting then lasts for this visit.
  }
});

/** Ground height (m above sea level) under the cursor while relief is shown, else null. */
export const cursorElevation = signal<number | null>(null);

/** Height in metres above sea level from the map's terrain, which carries the exaggeration. */
export function trueElevation(
  drawn: number | null | undefined,
  exaggeration: number,
): number | null {
  if (drawn === null || drawn === undefined || !Number.isFinite(drawn)) return null;
  return drawn / (exaggeration > 0 ? exaggeration : 1);
}
