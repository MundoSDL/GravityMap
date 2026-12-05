// src/state/explode.ts
// The Explode tab (Phase 11): the 3D model's layers lifted apart into floating plates, so the
// site reads as a layered diagram (terrain at the bottom, analysis on top). Pure state and maths;
// ThreeView moves the scene's groups.
import { signal } from '@preact/signals';

export type PlateId = 'sun' | 'buildings' | 'streets' | 'ground' | 'terrain';

/** Plates top first, as the panel lists them. */
export const DEFAULT_PLATE_ORDER: readonly PlateId[] = [
  'sun',
  'buildings',
  'streets',
  'ground',
  'terrain',
];

export const GAP_MIN_M = 10;
export const GAP_MAX_M = 300;

/** True while the layers are lifted apart. */
export const explodeActive = signal(false);
/** Height between two plates, metres. */
export const explodeGap = signal(60);
/** Top first. */
export const plateOrder = signal<PlateId[]>([...DEFAULT_PLATE_ORDER]);
/** Plates left out of the stack. */
export const hiddenPlates = signal<ReadonlySet<PlateId>>(new Set());
/** Number and name each plate beside the stack. */
export const plateLabels = signal(true);

/** A gap that keeps the stack about half as tall as the loaded area is wide. */
export function suggestedGap(spanM: number): number {
  const raw = (Math.max(0, spanM) * 0.5) / (DEFAULT_PLATE_ORDER.length - 1);
  return Math.min(GAP_MAX_M, Math.max(GAP_MIN_M, Math.round(raw / 10) * 10));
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
export function placePlates(
  orderTopFirst: readonly PlateId[],
  hidden: ReadonlySet<PlateId>,
  gap: number,
): Map<PlateId, PlatePlacement> {
  const shown = orderTopFirst.filter((id) => !hidden.has(id)).reverse();
  const out = new Map<PlateId, PlatePlacement>();
  shown.forEach((id, i) => out.set(id, { number: i + 1, lift: i * Math.max(0, gap) }));
  return out;
}

/** The order with `id` moved one place up (-1) or down (+1); unchanged at either end. */
export function movePlate(order: readonly PlateId[], id: PlateId, step: -1 | 1): PlateId[] {
  const next = [...order];
  const i = next.indexOf(id);
  const j = i + step;
  if (i < 0 || j < 0 || j >= next.length) return next;
  [next[i], next[j]] = [next[j]!, next[i]!];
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
    // Insert below the nearest default neighbour above it that is already placed.
    const above = DEFAULT_PLATE_ORDER.slice(0, i)
      .reverse()
      .find((p) => seen.has(p));
    out.splice(above ? out.indexOf(above) + 1 : 0, 0, id);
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

export function resetExplode(): void {
  plateOrder.value = [...DEFAULT_PLATE_ORDER];
  hiddenPlates.value = new Set();
  plateLabels.value = true;
}
