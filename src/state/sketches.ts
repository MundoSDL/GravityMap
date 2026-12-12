// src/state/sketches.ts
// Sketch notes (v0.29.0): access arrows, sightlines, freehand lines and zones drawn on the 2D
// map, with a colour and a label each. They save with the project (browser store and project
// file) and go into the 2D exports and the site report.
import { signal } from '@preact/signals';
import {
  capPoints,
  DEFAULT_SKETCH_COLOR,
  isSketchColor,
  isWorthKeeping,
  MAX_SKETCH_LABEL,
  MAX_SKETCHES,
  normalizeSketches,
  simplifyPath,
  SKETCH_COLORS,
  type LonLat,
  type SketchItem,
  type SketchKind,
} from '../model/sketch';

export type SketchTool = 'none' | SketchKind;

export const sketches = signal<SketchItem[]>([]);
/** The sketch open in the panel, with handles on its corners. */
export const selectedSketchId = signal<string | null>(null);
/** The drawing tool that is on; 'none' lets a click pick a sketch instead. */
export const sketchTool = signal<SketchTool>('none');
/** Colour for the next sketch; picking a colour with a sketch selected also recolours it. */
export const sketchColor = signal<string>(SKETCH_COLORS[0]!);
/** Whether sketches show on the map. Not saved; they always come back visible. */
export const sketchesVisible = signal(true);
/** Corners placed so far for a sketch that is not finished yet. */
export const sketchDraft = signal<LonLat[]>([]);
/** True once the user picked a colour; until then each tool draws in its own colour. */
export const sketchColorChosen = signal(false);

let idCounter = 0;

export function newSketchId(): string {
  idCounter += 1;
  return `k${Date.now().toString(36)}${idCounter}`;
}

/** The colour a new sketch of this kind gets. */
export function colorForNew(kind: SketchKind): string {
  return sketchColorChosen.value ? sketchColor.value : DEFAULT_SKETCH_COLOR[kind];
}

/** Turns a drawing tool on (or off when it is on already) and drops any unfinished sketch. */
export function setSketchTool(tool: SketchTool): void {
  sketchTool.value = sketchTool.peek() === tool ? 'none' : tool;
  sketchDraft.value = [];
  if (sketchTool.peek() !== 'none') selectedSketchId.value = null;
}

/** Adds a finished sketch and selects it. Returns null when it is too small or the list is full. */
export function addSketch(kind: SketchKind, points: readonly LonLat[]): SketchItem | null {
  if (sketches.peek().length >= MAX_SKETCHES) return null;
  const path = capPoints(points);
  if (!isWorthKeeping(kind, path)) return null;
  const item: SketchItem = {
    id: newSketchId(),
    kind,
    color: colorForNew(kind),
    points: path,
    label: '',
  };
  sketches.value = [...sketches.peek(), item];
  selectedSketchId.value = item.id;
  return item;
}

/** A freehand stroke, thinned to a few points (about 1.5 m tolerance) before it is stored. */
export function addFreehandSketch(raw: readonly LonLat[]): SketchItem | null {
  return addSketch('freehand', simplifyPath(raw, 1.5));
}

/** Finishes the sketch being drawn with the corners placed so far. */
export function finishSketchDraft(): SketchItem | null {
  const kind = sketchTool.peek();
  if (kind === 'none') return null;
  // A double click places the last corner twice.
  const draft = sketchDraft.peek().filter((p, i, all) => {
    const prev = all[i - 1];
    return !prev || prev[0] !== p[0] || prev[1] !== p[1];
  });
  sketchDraft.value = [];
  const added = addSketch(kind, draft);
  return added;
}

export function cancelSketchDraft(): void {
  sketchDraft.value = [];
}

export function updateSketch(id: string, patch: Partial<Pick<SketchItem, 'label' | 'color' | 'points'>>): void {
  sketches.value = sketches.peek().map((s) => {
    if (s.id !== id) return s;
    const next: SketchItem = { ...s };
    if (patch.label !== undefined) next.label = patch.label.slice(0, MAX_SKETCH_LABEL);
    if (patch.color !== undefined && isSketchColor(patch.color)) next.color = patch.color.toLowerCase();
    if (patch.points !== undefined && isWorthKeeping(s.kind, patch.points)) {
      next.points = patch.points.map((p): LonLat => [p[0], p[1]]);
    }
    return next;
  });
}

/** Sets the draw colour and recolours the selected sketch, if any. */
export function chooseSketchColor(color: string): void {
  if (!isSketchColor(color)) return;
  sketchColor.value = color;
  sketchColorChosen.value = true;
  const id = selectedSketchId.peek();
  if (id) updateSketch(id, { color });
}

export function moveSketchPoint(id: string, index: number, to: LonLat): void {
  const s = sketches.peek().find((x) => x.id === id);
  if (!s || index < 0 || index >= s.points.length) return;
  const points = s.points.map((p, i): LonLat => (i === index ? [to[0], to[1]] : [p[0], p[1]]));
  updateSketch(id, { points });
}

/** Turns an arrow round, so it points the other way. */
export function reverseSketch(id: string): void {
  const s = sketches.peek().find((x) => x.id === id);
  if (!s || s.kind === 'zone') return;
  updateSketch(id, { points: [...s.points].reverse() });
}

export function removeSketch(id: string): void {
  sketches.value = sketches.peek().filter((s) => s.id !== id);
  if (selectedSketchId.peek() === id) selectedSketchId.value = null;
}

export function clearSketches(): void {
  sketches.value = [];
  selectedSketchId.value = null;
  sketchDraft.value = [];
  sketchTool.value = 'none';
}

export function snapshotSketches(): SketchItem[] {
  return sketches.peek().map((s) => ({ ...s, points: s.points.map((p): LonLat => [p[0], p[1]]) }));
}

/** Puts stored sketches back (from the browser store or a project file). */
export function applySketches(raw: unknown): void {
  sketches.value = normalizeSketches(raw);
  selectedSketchId.value = null;
  sketchDraft.value = [];
  sketchTool.value = 'none';
}
