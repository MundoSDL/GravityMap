// src/state/explode.ts
// The Explode tab (Phase 11). Two modes:
// - "Explode layers" lifts the layers of one map apart into floating plates (terrain at the
//   bottom, analysis on top).
// - "Stack diagrams" puts several diagrams (heights, shadows, sunlight hours, wind) above each
//   other as plates.
// Pure state and maths; ThreeView builds the plates.
import { signal } from '@preact/signals';

export type ExplodeMode = 'layers' | 'stack';
export type PlateId = 'sun' | 'buildings' | 'ground' | 'terrain';
export type StackDiagramId = 'heights' | 'shadows' | 'sunhours' | 'wind';

/** Plates top first, as the panel lists them. */
export const DEFAULT_PLATE_ORDER: readonly PlateId[] = ['sun', 'buildings', 'ground', 'terrain'];

/** Diagrams that can be stacked, in the order the panel offers them. */
export const STACK_DIAGRAMS: readonly StackDiagramId[] = ['heights', 'shadows', 'sunhours', 'wind'];

export const RELIEF_OPTIONS: readonly number[] = [1.5, 1, 2, 3];
export const DEFAULT_RELIEF = 1.5;

export const GAP_MIN_M = 0;
export const GAP_MAX_M = 200;
export const GAP_STEP_M = 10;

/** True while the Explode tab is open in the 3D view: the plates replace the model. */
export const explodeActive = signal(false);
export const explodeMode = signal<ExplodeMode>('layers');
/** Height between two plates, metres. */
export const explodeGap = signal(80);
/** Top first. */
export const plateOrder = signal<PlateId[]>([...DEFAULT_PLATE_ORDER]);
/** Plates left out of the stack. */
export const hiddenPlates = signal<ReadonlySet<PlateId>>(new Set());
/** Vertical exaggeration of the terrain plate. */
export const reliefFactor = signal(DEFAULT_RELIEF);
/** Number and name each plate beside the stack. */
export const plateLabels = signal(true);
/** Diagrams in the stack, top first. */
export const stackDiagrams = signal<StackDiagramId[]>([]);

/** Whether the gap has been set for the loaded site yet (the first one suits its size). */
export const gapSetForSite = signal<string | null>(null);

/** The largest gap the slider offers for a site this wide. */
export function gapMax(spanM: number): number {
  return Math.max(GAP_MAX_M, Math.ceil((Math.max(0, spanM) * 0.6) / 50) * 50);
}

/** A gap that keeps a four-plate stack a little over half as tall as the plates are wide. */
export function suggestedGap(spanM: number): number {
  const raw = (Math.max(0, spanM) * 0.6) / (DEFAULT_PLATE_ORDER.length - 1);
  const stepped = Math.round(raw / GAP_STEP_M) * GAP_STEP_M;
  return Math.min(gapMax(spanM), Math.max(GAP_STEP_M, stepped));
}

export interface PlatePlacement {
  /** 1 for the bottom plate shown. */
  number: number;
  /** Lift above the ground, metres. */
  lift: number;
}

/**
 * Where each shown plate sits: the bottom shown plate stays on the ground, each one above it
 * is `gap` higher. Hidden plates get no placement.
 */
export function placePlates<T extends string>(
  orderTopFirst: readonly T[],
  hidden: ReadonlySet<T>,
  gap: number,
): Map<T, PlatePlacement> {
  const shown = orderTopFirst.filter((id) => !hidden.has(id)).reverse();
  const out = new Map<T, PlatePlacement>();
  shown.forEach((id, i) => out.set(id, { number: i + 1, lift: i * Math.max(0, gap) }));
  return out;
}

/** The order with `id` moved one place up (-1) or down (+1); unchanged at either end. */
export function movePlate<T>(order: readonly T[], id: T, step: -1 | 1): T[] {
  const next = [...order];
  const i = next.indexOf(id);
  const j = i + step;
  if (i < 0 || j < 0 || j >= next.length) return next;
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

/** The order with `id` moved to `toIndex` (as in a drag and drop). */
export function moveTo<T>(order: readonly T[], id: T, toIndex: number): T[] {
  const from = order.indexOf(id);
  if (from < 0) return [...order];
  const next = order.filter((x) => x !== id);
  const at = Math.max(0, Math.min(next.length, toIndex > from ? toIndex - 1 : toIndex));
  next.splice(at, 0, id);
  return next;
}

/** Keeps known plates once each and adds any missing ones in their default place. */
export function normalizePlateOrder(raw: unknown): PlateId[] {
  const known = new Set<string>(DEFAULT_PLATE_ORDER);
  const seen = new Set<PlateId>();
  const out: PlateId[] = [];
  if (Array.isArray(raw)) {
    for (const v of raw) {
      if (typeof v === 'string' && known.has(v) && !seen.has(v as PlateId)) {
        seen.add(v as PlateId);
        out.push(v as PlateId);
      }
    }
  }
  DEFAULT_PLATE_ORDER.forEach((id, i) => {
    if (seen.has(id)) return;
    // Insert just above the nearest default neighbour below it that is already placed.
    const below = DEFAULT_PLATE_ORDER.slice(i + 1).find((p) => seen.has(p));
    out.splice(below ? out.indexOf(below) : out.length, 0, id);
    seen.add(id);
  });
  return out;
}

export function togglePlate(id: PlateId): void {
  const next = new Set(hiddenPlates.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  hiddenPlates.value = next;
}

/** Adds a diagram to the stack (at `index`, top first; at the bottom by default). */
export function addStackDiagram(id: StackDiagramId, index?: number): void {
  const cur = stackDiagrams.value;
  if (cur.includes(id)) {
    if (index !== undefined) stackDiagrams.value = moveTo(cur, id, index);
    return;
  }
  const next = [...cur];
  next.splice(index === undefined ? next.length : Math.max(0, Math.min(index, next.length)), 0, id);
  stackDiagrams.value = next;
}

export function removeStackDiagram(id: StackDiagramId): void {
  stackDiagrams.value = stackDiagrams.value.filter((d) => d !== id);
}

/** Everything that shapes the stack, saved with a view taken while it was open. */
export interface ExplodeSnapshot {
  mode: ExplodeMode;
  gap: number;
  order: PlateId[];
  hidden: PlateId[];
  relief: number;
  labels: boolean;
  stack: StackDiagramId[];
}

export function snapshotExplode(): ExplodeSnapshot {
  return {
    mode: explodeMode.value,
    gap: explodeGap.value,
    order: [...plateOrder.value],
    hidden: [...hiddenPlates.value],
    relief: reliefFactor.value,
    labels: plateLabels.value,
    stack: [...stackDiagrams.value],
  };
}

/** Reads a snapshot from storage or a project file; null if it is not one. */
export function normalizeExplodeSnapshot(raw: unknown): ExplodeSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const gap = Number(r.gap);
  const relief = Number(r.relief);
  const known = new Set<string>(DEFAULT_PLATE_ORDER);
  const knownDiagrams = new Set<string>(STACK_DIAGRAMS);
  const stack: StackDiagramId[] = [];
  if (Array.isArray(r.stack)) {
    for (const v of r.stack) {
      if (typeof v === 'string' && knownDiagrams.has(v) && !stack.includes(v as StackDiagramId)) {
        stack.push(v as StackDiagramId);
      }
    }
  }
  return {
    mode: r.mode === 'stack' ? 'stack' : 'layers',
    gap: Number.isFinite(gap) ? Math.max(0, Math.min(5000, gap)) : 80,
    order: normalizePlateOrder(r.order),
    hidden: Array.isArray(r.hidden)
      ? (r.hidden.filter((v) => typeof v === 'string' && known.has(v)) as PlateId[])
      : [],
    relief: RELIEF_OPTIONS.includes(relief) ? relief : DEFAULT_RELIEF,
    labels: r.labels !== false,
    stack,
  };
}

export function applyExplodeSnapshot(s: ExplodeSnapshot): void {
  explodeMode.value = s.mode;
  explodeGap.value = s.gap;
  plateOrder.value = [...s.order];
  hiddenPlates.value = new Set(s.hidden);
  reliefFactor.value = s.relief;
  plateLabels.value = s.labels;
  stackDiagrams.value = [...s.stack];
}
