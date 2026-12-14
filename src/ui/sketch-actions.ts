// src/ui/sketch-actions.ts
// Glue for the sketch notes panel (v0.29.0): turns a drawing tool on without clashing with the
// other things the map clicks can mean (site outline tools, section lines, a new building).
import { buildingDraw } from '../state/building-edits';
import { setDrawMode } from '../state/project';
import { sectionDrawing } from '../state/sections';
import { setSketchTool, sketchTool } from '../state/sketches';
import type { SketchKind } from '../model/sketch';
import { inputsHidden, viewMode } from './workspace-state';

/** Turns a tool on (or off, when it is on already). Sketching happens on the 2D map. */
export function pickSketchTool(kind: SketchKind): void {
  if (sketchTool.peek() !== kind) {
    viewMode.value = '2d';
    setDrawMode('static');
    sectionDrawing.value = false;
    buildingDraw.value = null;
  }
  setSketchTool(kind);
}

/**
 * "Try it" on the welcome screen's What's new tab (`gm:welcome-closed` with `go: 'sketch'`):
 * opens the left panel if it was folded away and brings Sketch notes into view. Returns the cleanup.
 */
export function installWelcomeGoto(): () => void {
  const onClosed = (e: Event) => {
    if ((e as CustomEvent<{ go?: string | null }>).detail?.go !== 'sketch') return;
    inputsHidden.value = false;
    viewMode.value = '2d';
    // The panel needs a moment to appear when it was folded away.
    setTimeout(() => {
      const section = document.querySelector<HTMLElement>('[data-testid="sketch-section"]');
      section?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      section?.querySelector<HTMLButtonElement>('[data-testid="sketch-tool-access"]')?.focus({ preventScroll: true });
    }, 50);
  };
  window.addEventListener('gm:welcome-closed', onClosed);
  return () => window.removeEventListener('gm:welcome-closed', onClosed);
}
