// src/state/history-domains.ts
// What the shared undo/redo history covers (v1.1.0), and how each kind of work is put back.
//
// Covered: the site outline, sketch notes, section lines, building edits (demolish, replace, new
// buildings, height overrides), saved 3D views and placed 3D models.
// Not covered, because they are views or settings and not work: the camera, layer visibility,
// basemap, style, date and time, analysis choices, and what is selected.
import { registerHistoryDomain, sameFields, sameItems } from './history';
import { drawMode, setBoundary, siteBoundary } from './project';
import { sketches, selectedSketchId } from './sketches';
import { crossingPair, isoCutOn, sectionLines, selectedSectionId } from './sections';
import { savedViews } from './views';
import { setPlacedModelsFromHistory, placedModels } from './placed-models';
import { BUILDINGS_HISTORY_ID, demolishedBuildings, newBuildings } from './building-edits';
import {
  buildingHeightOverrides,
  reapplyBuildingEdits,
  selectedBuildingId,
  setBuildingHeightOverride,
  siteModel,
} from '../data/site-loader';

/** Modes in which a new outline is being drawn. */
const HOLD_MODES: ReadonlySet<string> = new Set(['rectangle', 'circle', 'polygon']);

/** The same outline, even if the drawing tools handed over a new object for it. */
function sameBoundary(
  a: GeoJSON.Feature<GeoJSON.Polygon> | null,
  b: GeoJSON.Feature<GeoJSON.Polygon> | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return JSON.stringify(a.geometry.coordinates) === JSON.stringify(b.geometry.coordinates);
}

let started = false;

/** Starts recording. Called once when the app starts; later calls do nothing. */
export function startHistory(): void {
  if (started) return;
  started = true;
  registerHistoryDomains();
}

export function registerHistoryDomains(): void {
  registerHistoryDomain({
    id: 'boundary',
    label: 'historyBoundary',
    // The drawing tools update the boundary on every mouse move; the shape counts once it is done.
    read: () => {
      void drawMode.value;
      return siteBoundary.value;
    },
    hold: () => HOLD_MODES.has(drawMode.value),
    equals: sameBoundary,
    write: (v) => setBoundary(v),
  });

  registerHistoryDomain({
    id: 'sketches',
    label: 'historySketches',
    read: () => sketches.value,
    equals: sameItems,
    write: (v) => {
      sketches.value = v;
      const sel = selectedSketchId.peek();
      if (sel && !v.some((s) => s.id === sel)) selectedSketchId.value = null;
    },
  });

  registerHistoryDomain({
    id: 'sections',
    label: 'historySections',
    read: () => sectionLines.value,
    equals: sameItems,
    write: (v) => {
      sectionLines.value = v;
      const sel = selectedSectionId.peek();
      if (sel && !v.some((l) => l.id === sel)) selectedSectionId.value = v[0]?.id ?? null;
      if (crossingPair(v) === null) isoCutOn.value = false;
    },
  });

  registerHistoryDomain({
    id: BUILDINGS_HISTORY_ID,
    label: 'historyBuildings',
    read: () => ({
      demolished: demolishedBuildings.value,
      added: newBuildings.value,
      heights: buildingHeightOverrides.value,
    }),
    equals: sameFields,
    write: (v) => {
      const gone = Object.keys(buildingHeightOverrides.peek()).filter((id) => !(id in v.heights));
      demolishedBuildings.value = v.demolished;
      newBuildings.value = v.added;
      // A height that was set and is now unset goes back to the building's own height.
      if (siteModel.peek()) for (const id of gone) setBuildingHeightOverride(id, null);
      buildingHeightOverrides.value = v.heights;
      reapplyBuildingEdits();
      const sel = selectedBuildingId.peek();
      const model = siteModel.peek();
      if (sel && model) {
        const there = (list: readonly GeoJSON.Feature[]): boolean =>
          list.some((f) => f.properties?.id === sel);
        if (!there(model.layers.building) && !there(model.layers.building_part)) {
          selectedBuildingId.value = null;
        }
      }
    },
  });

  registerHistoryDomain({
    id: 'views',
    label: 'historyViews',
    read: () => savedViews.value,
    equals: sameItems,
    write: (v) => {
      savedViews.value = v;
    },
  });

  registerHistoryDomain({
    id: 'models',
    label: 'historyModels',
    read: () => placedModels.value,
    equals: sameItems,
    write: (v) => setPlacedModelsFromHistory(v),
  });
}
