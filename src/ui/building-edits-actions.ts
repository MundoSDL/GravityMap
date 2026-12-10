// src/ui/building-edits-actions.ts
// Starting to draw the footprint of a new building. The footprint is drawn on the 2D map, so this
// also switches there and puts the other map tools away.
import { buildingDraw, buildingDrawError, type BuildingDrawRequest } from '../state/building-edits';
import { setDrawMode } from '../state/project';
import { sectionDrawing } from '../state/sections';
import { viewMode } from './workspace-state';

export function startBuildingDraw(request: BuildingDrawRequest): void {
  viewMode.value = '2d';
  setDrawMode('static');
  sectionDrawing.value = false;
  buildingDrawError.value = null;
  buildingDraw.value = request;
}

export function cancelBuildingDraw(): void {
  buildingDraw.value = null;
  buildingDrawError.value = null;
}
