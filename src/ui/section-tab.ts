// src/ui/section-tab.ts
// Glue for the Section tab (v0.14.0): turns two clicks into a section line inside the loaded
// area, and works out each line's profile from the loaded site.
import { computed } from '@preact/signals';
import {
  buildSectionScene,
  clipSegmentToBounds,
  computeSectionProfile,
  type SectionProfile,
  type SectionScene,
  type XY,
} from '../analysis/section-profile';
import { buildingHeightOverrides, siteModel } from '../data/site-loader';
import { localMetersToWgs84, wgs84ToLocalMeters } from '../geo/projection';
import {
  addSectionLine,
  SECTION_DEPTH_M,
  sectionDrawing,
  sectionLines,
  type LonLat,
  type SectionLine,
} from '../state/sections';
import { setDrawMode } from '../state/project';
import { viewMode } from './workspace-state';

/** The loaded site as the sections read it; rebuilt when the site or a height changes. */
export const sectionScene = computed<SectionScene | null>(() => {
  const model = siteModel.value;
  void buildingHeightOverrides.value;
  return model ? buildSectionScene(model) : null;
});

export function lineToLocal(line: Pick<SectionLine, 'a' | 'b'>): [XY, XY] | null {
  const model = siteModel.value;
  if (!model) return null;
  return [
    wgs84ToLocalMeters(line.a[0], line.a[1], model.origin),
    wgs84ToLocalMeters(line.b[0], line.b[1], model.origin),
  ];
}

/** Each line's profile, by line id. */
export const sectionProfiles = computed<Map<string, SectionProfile>>(() => {
  const scene = sectionScene.value;
  const out = new Map<string, SectionProfile>();
  if (!scene) return out;
  for (const line of sectionLines.value) {
    const local = lineToLocal(line);
    if (!local) continue;
    out.set(line.id, computeSectionProfile(scene, local[0], local[1], line.look, SECTION_DEPTH_M));
  }
  return out;
});

/** Shortest line worth keeping, metres. */
export const MIN_SECTION_LENGTH_M = 10;

/**
 * Adds the line between two clicked points, cut to the loaded area. Returns false (and adds
 * nothing) when it is too short or misses the area.
 */
export function finishSectionLine(a: LonLat, b: LonLat): boolean {
  const model = siteModel.peek();
  const scene = sectionScene.peek();
  if (!model || !scene) return false;
  const la = wgs84ToLocalMeters(a[0], a[1], model.origin);
  const lb = wgs84ToLocalMeters(b[0], b[1], model.origin);
  const clipped = clipSegmentToBounds(la, lb, scene.bounds);
  if (!clipped) return false;
  const [ca, cb] = clipped;
  if (Math.hypot(cb[0] - ca[0], cb[1] - ca[1]) < MIN_SECTION_LENGTH_M) return false;
  const added = addSectionLine(
    localMetersToWgs84(ca[0], ca[1], model.origin),
    localMetersToWgs84(cb[0], cb[1], model.origin),
  );
  sectionDrawing.value = false;
  return added !== null;
}

/** Starts drawing a line on the 2D map (or stops, if already drawing). */
export function toggleSectionDrawing(): void {
  if (sectionDrawing.peek()) {
    sectionDrawing.value = false;
    return;
  }
  viewMode.value = '2d';
  setDrawMode('static');
  sectionDrawing.value = true;
}
