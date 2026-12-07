// src/ui/explode-tab.ts
// Opening the Explode tab (Phase 11) shows the plates in the 3D view: it switches to 3D, turns
// the camera to the axonometric, folds the inputs panel away for room and picks a first gap that
// suits the site. Leaving the tab puts the model back and the inputs panel too.
import { effect } from '@preact/signals';
import { siteModel } from '../data/site-loader';
import { wgs84ToLocalMeters } from '../geo/projection';
import { explodeActive, explodeGap, gapSetForSite, suggestedGap } from '../state/explode';
import { explodeOpener, requestPreset } from '../state/views';
import { inputsHidden, studyTab, viewMode } from './workspace-state';

/** Width of the plates for the loaded site: the site plus its context ring, metres. */
export function siteSideM(): number {
  const model = siteModel.value;
  const ring = model?.boundary.geometry.coordinates[0] ?? [];
  if (!model || ring.length === 0) return 0;
  const pts = ring.map((c) => wgs84ToLocalMeters(c[0] ?? 0, c[1] ?? 0, model.origin));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  return Math.max(w, h) + 2 * (model.contextBuffer_m || 0);
}

/** Starts following the Explode tab; returns a function that stops. */
export function followExplodeTab(): () => void {
  let wasOpen = false;
  let hidInputs = false;
  /** Set while a saved view opens the tab, so its own camera wins over the axonometric. */
  let openingForView = false;

  explodeOpener.current = (open) => {
    if (!open || studyTab.peek() === 'explode') return;
    openingForView = true;
    studyTab.value = 'explode';
    openingForView = false;
  };

  const stop = effect(() => {
    const open = studyTab.value === 'explode';
    const model = siteModel.value;
    if (open && !wasOpen) {
      viewMode.value = '3d';
      if (!inputsHidden.peek()) {
        inputsHidden.value = true;
        hidInputs = true;
      }
      if (model && gapSetForSite.peek() !== model.id) {
        gapSetForSite.value = model.id;
        explodeGap.value = suggestedGap(siteSideM());
      }
      if (!openingForView) requestPreset('axonometric');
    } else if (!open && wasOpen && hidInputs) {
      inputsHidden.value = false;
      hidInputs = false;
    }
    wasOpen = open;
    explodeActive.value = open && viewMode.value === '3d';
  });

  return () => {
    stop();
    explodeOpener.current = null;
  };
}
