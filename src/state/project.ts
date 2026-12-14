import { computed, effect, signal } from '@preact/signals';
import { calculateAreaM2, formatArea, type FormattedArea } from '../geo/area';
import { applyLayerList, layerNames, layerOrder, snapshotLayerList } from './layers';
import { normalizeSavedViews, savedViews, snapshotSavedViews } from './views';
import {
  applyBuildingEditsRecord,
  demolishedBuildings,
  newBuildings,
  snapshotBuildingEdits,
} from './building-edits';
import { applySectionLines, clearSections, sectionLines, snapshotSectionLines } from './sections';
import { applySketches, sketches, snapshotSketches } from './sketches';
import { resetHistory, withoutHistory } from './history';
import {
  loadActiveProject,
  saveActiveProject,
  type BasemapStyleId,
  type DrawModeId,
  type StoredProject,
} from '../storage/projects';

export type { BasemapStyleId, DrawModeId, StoredProject };

export interface FlyToTarget {
  lon: number;
  lat: number;
  zoom?: number;
  bbox?: [number, number, number, number];
  timestamp: number;
}

export interface ScaleBarInfo {
  meters: number;
  label: string;
  widthPx: number;
}

export const projectId = signal<string>('default-project');
export const projectName = signal<string>('Untitled Site');
export const siteBoundary = signal<GeoJSON.Feature<GeoJSON.Polygon> | null>(null);
export const drawMode = signal<DrawModeId>('static');
export const basemapStyle = signal<BasemapStyleId>('positron');
/** Where the map opens on a first visit: central Amman (Jabal Amman and Al-Balad). */
export const DEFAULT_VIEWPORT = { lon: 35.9225, lat: 31.9517, zoom: 15.4 } as const;
export const mapViewport = signal<{ lon: number; lat: number; zoom: number }>({
  ...DEFAULT_VIEWPORT,
});
export const cursorCoords = signal<{ lon: number; lat: number } | null>(null);
export const scaleBarInfo = signal<ScaleBarInfo>({
  meters: 100,
  label: '100 m',
  widthPx: 100,
});
export const flyToTarget = signal<FlyToTarget | null>(null);

export const siteAreaM2 = computed<number>(() => calculateAreaM2(siteBoundary.value));
export const siteAreaInfo = computed<FormattedArea>(() => formatArea(siteAreaM2.value));

// Save the layer list and the saved 3D views when they change, but not before the stored project has been read.
let layerListLoaded = false;
effect(() => {
  void layerOrder.value;
  void layerNames.value;
  void savedViews.value;
  void sectionLines.value;
  void demolishedBuildings.value;
  void newBuildings.value;
  void sketches.value;
  if (layerListLoaded) void persistProjectState();
});

let viewportPersistTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Immediately writes the current project state to IndexedDB (and fallback storage).
 */
export async function persistProjectState(): Promise<void> {
  if (viewportPersistTimer !== null) {
    clearTimeout(viewportPersistTimer);
    viewportPersistTimer = null;
  }

  const snapshot: StoredProject = {
    id: projectId.value,
    name: projectName.value,
    updatedAt: new Date().toISOString(),
    boundary: siteBoundary.value,
    basemapStyle: basemapStyle.value,
    viewport: { ...mapViewport.value },
    layers: snapshotLayerList(),
    views: snapshotSavedViews(),
    sections: snapshotSectionLines(),
    buildingEdits: snapshotBuildingEdits(),
    sketches: snapshotSketches(),
  };

  await saveActiveProject(snapshot);
}

/**
 * Updates the active site boundary polygon and persists immediately.
 */
export function setBoundary(boundary: GeoJSON.Feature<GeoJSON.Polygon> | null): void {
  siteBoundary.value = boundary;
  void persistProjectState();
}

/**
 * Clears the active site boundary polygon and persists immediately.
 */
export function clearBoundary(): void {
  siteBoundary.value = null;
  clearSections();
  void persistProjectState();
}

/**
 * Sets the active drawing tool mode.
 */
export function setDrawMode(mode: DrawModeId): void {
  drawMode.value = mode;
}

/**
 * Updates the active basemap style and persists immediately.
 */
export function setBasemapStyle(style: BasemapStyleId): void {
  basemapStyle.value = style;
  void persistProjectState();
}

/**
 * Updates the map viewport and schedules a debounced save (500 ms).
 */
export function setViewport(lon: number, lat: number, zoom: number): void {
  mapViewport.value = { lon, lat, zoom };

  if (viewportPersistTimer !== null) {
    clearTimeout(viewportPersistTimer);
  }
  viewportPersistTimer = setTimeout(() => {
    viewportPersistTimer = null;
    void persistProjectState();
  }, 500);
}

/**
 * Triggers a camera fly-to transition on the map and optionally updates the site name.
 */
export function flyToLocation(
  lon: number,
  lat: number,
  bbox?: [number, number, number, number],
  name?: string,
): void {
  if (name) {
    projectName.value = name;
  }
  flyToTarget.value = {
    lon,
    lat,
    zoom: 16,
    bbox,
    timestamp: Date.now(),
  };
  void persistProjectState();
}

/**
 * Hydrates the reactive signals from IndexedDB (or fallback storage).
 */
export async function hydrateProjectFromStorage(): Promise<StoredProject | null> {
  const stored = await loadActiveProject();
  if (!stored) {
    layerListLoaded = true;
    resetHistory();
    return null;
  }

  // Reading the saved project is not something to undo, and nothing comes before it.
  withoutHistory(() => {
    projectId.value = stored.id;
    projectName.value = stored.name;
    siteBoundary.value = stored.boundary;
    basemapStyle.value = stored.basemapStyle;
    mapViewport.value = { ...stored.viewport };
    applyLayerList(stored.layers);
    savedViews.value = normalizeSavedViews(stored.views);
    applySectionLines(stored.sections);
    applyBuildingEditsRecord(stored.buildingEdits);
    applySketches(stored.sketches);
  });
  resetHistory();
  layerListLoaded = true;

  return stored;
}
