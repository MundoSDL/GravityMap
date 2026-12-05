// src/analysis/walk-places.ts
// How many facilities and businesses lie within a 5, 10 and 15-minute walk of the site
// (v0.10.0). A place counts in the first band whose reached streets pass within a short distance
// of it, i.e. along the walk, not as the crow flies. Everything is in local metres.
import type { WalkshedSegment } from './walkshed';
import { WALK_MINUTES } from './walkshed';

/** A place further than this from every reached street is not counted (front gardens, yards). */
export const WALK_PLACE_OFFSET_M = 60;
const CELL = 60;

export interface WalkPlace {
  at: [number, number];
  cat: string;
}

function distToSegment(
  [px, py]: [number, number],
  [[ax, ay], [bx, by]]: [[number, number], [number, number]],
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Places reachable within each band, per category: `counts[cat][i]` is how many lie within
 * WALK_MINUTES[i] minutes (so each count includes the shorter walks).
 */
export function countPlacesByWalk(
  segments: readonly WalkshedSegment[],
  places: readonly WalkPlace[],
  maxOffset = WALK_PLACE_OFFSET_M,
): Record<string, number[]> {
  // Grid of segments, by every cell their bounding box touches.
  const grid = new Map<string, number[]>();
  const cellKey = (cx: number, cy: number) => `${cx},${cy}`;
  segments.forEach((s, i) => {
    const [[ax, ay], [bx, by]] = s.line;
    const x0 = Math.floor(Math.min(ax, bx) / CELL);
    const x1 = Math.floor(Math.max(ax, bx) / CELL);
    const y0 = Math.floor(Math.min(ay, by) / CELL);
    const y1 = Math.floor(Math.max(ay, by) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const k = cellKey(cx, cy);
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
    }
  });
  const reach = Math.ceil(maxOffset / CELL);
  const counts: Record<string, number[]> = {};
  for (const p of places) {
    const cx = Math.floor(p.at[0] / CELL);
    const cy = Math.floor(p.at[1] / CELL);
    let band = Infinity;
    for (let dx = -reach; dx <= reach && band > 0; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        for (const i of grid.get(cellKey(cx + dx, cy + dy)) ?? []) {
          const s = segments[i]!;
          if (s.band >= band) continue;
          if (distToSegment(p.at, s.line) <= maxOffset) band = s.band;
        }
      }
    }
    if (band === Infinity) continue;
    const row = (counts[p.cat] ??= WALK_MINUTES.map(() => 0));
    for (let k = band; k < row.length; k++) row[k]! += 1;
  }
  return counts;
}
