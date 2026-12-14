import { del, get, set } from 'idb-keyval';

export type BasemapStyleId = 'positron' | 'bright' | 'dark' | 'liberty' | 'none';
export type DrawModeId = 'static' | 'select' | 'polygon' | 'rectangle' | 'circle';

export interface StoredProject {
  id: string;
  name: string;
  updatedAt: string;
  boundary: GeoJSON.Feature<GeoJSON.Polygon> | null;
  basemapStyle: BasemapStyleId;
  viewport: {
    lon: number;
    lat: number;
    zoom: number;
  };
  /** Layer list order and names (Phase 9); missing in projects saved before v0.2.13. */
  layers?: { order: string[]; names: Record<string, string> };
  /** Saved 3D views (Phase 11); checked with normalizeSavedViews when read. */
  views?: unknown[];
  /** Section lines (v0.14.0); checked with normalizeSectionLines when read. */
  sections?: unknown[];
  /** Demolished and drawn buildings (v0.21.0); checked with normalizeBuildingEdits when read. */
  buildingEdits?: unknown;
  /** Sketch notes (v0.29.0); checked with normalizeSketches when read. */
  sketches?: unknown[];
}

export const ACTIVE_PROJECT_KEY = 'gravitymap:active-project';

// In-memory fallback store for test/headless environments without IndexedDB
const memoryFallbackStore = new Map<string, StoredProject>();

function cloneProject(project: StoredProject): StoredProject {
  return JSON.parse(JSON.stringify(project)) as StoredProject;
}

/**
 * Safely persists the active project to IndexedDB (with an in-memory fallback
 * for headless/unit-test environments where IndexedDB is unavailable).
 */
export async function saveActiveProject(project: StoredProject): Promise<void> {
  const snapshot = cloneProject(project);
  memoryFallbackStore.set(ACTIVE_PROJECT_KEY, snapshot);

  if (typeof indexedDB !== 'undefined') {
    try {
      await set(ACTIVE_PROJECT_KEY, snapshot);
    } catch {
      // Fallback to memoryFallbackStore when IndexedDB is unavailable or blocked
    }
  }
}

/**
 * Loads the active project from IndexedDB, falling back to the in-memory store
 * if IndexedDB is unavailable.
 */
export async function loadActiveProject(): Promise<StoredProject | null> {
  if (typeof indexedDB !== 'undefined') {
    try {
      const fromIdb = await get<StoredProject>(ACTIVE_PROJECT_KEY);
      if (fromIdb) {
        const snapshot = cloneProject(fromIdb);
        memoryFallbackStore.set(ACTIVE_PROJECT_KEY, snapshot);
        return snapshot;
      }
    } catch {
      // Fall back to in-memory store
    }
  }

  const fromMemory = memoryFallbackStore.get(ACTIVE_PROJECT_KEY);
  return fromMemory ? cloneProject(fromMemory) : null;
}

/**
 * Clears the active project from both IndexedDB and the in-memory fallback store.
 */
export async function clearActiveProject(): Promise<void> {
  memoryFallbackStore.delete(ACTIVE_PROJECT_KEY);

  if (typeof indexedDB !== 'undefined') {
    try {
      await del(ACTIVE_PROJECT_KEY);
    } catch {
      // Ignore errors in headless/test environments
    }
  }
}
