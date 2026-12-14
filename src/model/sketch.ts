// src/model/sketch.ts
// Sketch notes (v0.29.0): what a sketch is, and the geometry the map, the exports and the report
// share. Points are WGS84 [lon, lat], so a sketch stays where it was drawn in any city. Pure
// functions only: no map, no signals.

export type LonLat = [number, number];

/**
 * access: a solid arrow (how people, cars or deliveries reach the site);
 * sightline: a dashed arrow (a view to keep or to open up);
 * freehand: a loose pen line;
 * zone: a filled outline (zoning boundary, setback, area of interest).
 */
export type SketchKind = 'access' | 'sightline' | 'freehand' | 'zone';

export const SKETCH_KINDS: readonly SketchKind[] = ['access', 'sightline', 'freehand', 'zone'];

export interface SketchItem {
  id: string;
  kind: SketchKind;
  /** #rrggbb */
  color: string;
  /** Arrow, sightline and freehand: the path. Zone: the corners (the ring closes by itself). */
  points: LonLat[];
  /** Text shown beside the sketch; may be empty. */
  label: string;
}

export const MAX_SKETCHES = 150;
export const MAX_SKETCH_POINTS = 400;
export const MAX_SKETCH_LABEL = 80;
/** Shortest path and smallest zone worth keeping. */
export const MIN_SKETCH_LENGTH_M = 3;
export const MIN_ZONE_AREA_M2 = 4;

/** Colours offered in the panel: clay and ink from the app, then a few that read on any basemap. */
export const SKETCH_COLORS: readonly string[] = [
  '#c9572e',
  '#2f6fb3',
  '#3f8f5b',
  '#d9a21b',
  '#7a4fb0',
  '#c8323c',
  '#222222',
];

export const DEFAULT_SKETCH_COLOR: Record<SketchKind, string> = {
  access: '#2f6fb3',
  sightline: '#c9572e',
  freehand: '#222222',
  zone: '#3f8f5b',
};

export function isSketchColor(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
}

export function hasArrowHead(kind: SketchKind): boolean {
  return kind === 'access' || kind === 'sightline';
}

// ---------------------------------------------------------------------------------------------
// Distances. Sketches are small next to the globe, so a flat frame around the path is enough.
// ---------------------------------------------------------------------------------------------

const M_PER_DEG = 111_320;

function frame(points: readonly LonLat[]): (p: LonLat) => [number, number] {
  const first = points[0] ?? [0, 0];
  const k = Math.cos((first[1] * Math.PI) / 180);
  return (p) => [(p[0] - first[0]) * k * M_PER_DEG, (p[1] - first[1]) * M_PER_DEG];
}

/** Length of a path in metres. */
export function pathLengthM(points: readonly LonLat[]): number {
  if (points.length < 2) return 0;
  const f = frame(points);
  let sum = 0;
  let prev = f(points[0]!);
  for (let i = 1; i < points.length; i += 1) {
    const cur = f(points[i]!);
    sum += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    prev = cur;
  }
  return sum;
}

/** Area of a ring in square metres (the ring need not repeat its first point). */
export function ringAreaM2(points: readonly LonLat[]): number {
  if (points.length < 3) return 0;
  const f = frame(points);
  const xy = points.map(f);
  let a = 0;
  for (let i = 0; i < xy.length; i += 1) {
    const p = xy[i]!;
    const q = xy[(i + 1) % xy.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

/** Whether a sketch is big enough to keep. */
export function isWorthKeeping(kind: SketchKind, points: readonly LonLat[]): boolean {
  if (kind === 'zone') return points.length >= 3 && ringAreaM2(points) >= MIN_ZONE_AREA_M2;
  return points.length >= 2 && pathLengthM(points) >= MIN_SKETCH_LENGTH_M;
}

/** Douglas–Peucker: drops points closer than `tolM` metres to the line between their neighbours. */
export function simplifyPath(points: readonly LonLat[], tolM: number): LonLat[] {
  if (points.length <= 2) return points.map((p) => [p[0], p[1]]);
  const f = frame(points);
  const xy = points.map(f);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [lo, hi] = stack.pop()!;
    const a = xy[lo]!;
    const b = xy[hi]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let far = -1;
    let farD = tolM;
    for (let i = lo + 1; i < hi; i += 1) {
      const p = xy[i]!;
      let d: number;
      if (len2 === 0) d = Math.hypot(p[0] - a[0], p[1] - a[1]);
      else {
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
        d = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
      }
      if (d > farD) {
        farD = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([lo, far], [far, hi]);
    }
  }
  const out: LonLat[] = [];
  points.forEach((p, i) => {
    if (keep[i]) out.push([p[0], p[1]]);
  });
  return out;
}

/** Thins a path to at most `max` points by dropping evenly spread ones (ends are kept). */
export function capPoints(points: readonly LonLat[], max: number = MAX_SKETCH_POINTS): LonLat[] {
  if (points.length <= max) return points.map((p) => [p[0], p[1]]);
  const out: LonLat[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let i = 0; i < max; i += 1) {
    const p = points[Math.round(i * step)]!;
    out.push([p[0], p[1]]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------------------------

/**
 * The two barbs and the tip of an arrow head at the end of a path, as [barb, tip, barb]; null
 * for a path with no length. The head grows with the path (12–15 % of its length, 5–60 m) so
 * it looks the same at every zoom and in every export.
 */
export function arrowHead(points: readonly LonLat[]): [LonLat, LonLat, LonLat] | null {
  if (points.length < 2) return null;
  const total = pathLengthM(points);
  if (total <= 0) return null;
  const f = frame(points);
  const xy = points.map(f);
  const tip = xy[xy.length - 1]!;
  const headLen = Math.min(60, Math.max(5, total * 0.15));
  // Look back along the path far enough to get a steady direction, but not past the start.
  const lookBack = Math.min(headLen, total);
  let walked = 0;
  let from = xy[xy.length - 2]!;
  for (let i = xy.length - 2; i >= 0; i -= 1) {
    from = xy[i]!;
    walked += Math.hypot(xy[i + 1]![0] - from[0], xy[i + 1]![1] - from[1]);
    if (walked >= lookBack * 0.6) break;
  }
  const dx = tip[0] - from[0];
  const dy = tip[1] - from[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;
  const ux = dx / len;
  const uy = dy / len;
  const size = Math.min(headLen, total * 0.5);
  const angle = (28 * Math.PI) / 180;
  const barb = (sign: 1 | -1): [number, number] => {
    const c = Math.cos(angle * sign);
    const s = Math.sin(angle * sign);
    // Turn the backwards direction (-u) by ±angle.
    const bx = -ux * c + uy * s;
    const by = -ux * s - uy * c;
    return [tip[0] + bx * size, tip[1] + by * size];
  };
  const first = points[0]!;
  const k = Math.cos((first[1] * Math.PI) / 180);
  const back = (p: [number, number]): LonLat => [first[0] + p[0] / (k * M_PER_DEG), first[1] + p[1] / M_PER_DEG];
  return [back(barb(1)), back(tip), back(barb(-1))];
}

/** Where the label sits: the middle of a path, the centre of a zone. */
export function labelAnchor(item: Pick<SketchItem, 'kind' | 'points'>): LonLat {
  const pts = item.points;
  if (pts.length === 0) return [0, 0];
  if (item.kind === 'zone' && pts.length >= 3) {
    const f = frame(pts);
    const xy = pts.map(f);
    let a = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < xy.length; i += 1) {
      const p = xy[i]!;
      const q = xy[(i + 1) % xy.length]!;
      const cross = p[0] * q[1] - q[0] * p[1];
      a += cross;
      cx += (p[0] + q[0]) * cross;
      cy += (p[1] + q[1]) * cross;
    }
    if (Math.abs(a) > 1e-6) {
      const first = pts[0]!;
      const k = Math.cos((first[1] * Math.PI) / 180);
      return [first[0] + cx / (3 * a) / (k * M_PER_DEG), first[1] + cy / (3 * a) / M_PER_DEG];
    }
    return [
      pts.reduce((s, p) => s + p[0], 0) / pts.length,
      pts.reduce((s, p) => s + p[1], 0) / pts.length,
    ];
  }
  const total = pathLengthM(pts);
  if (total === 0) return [pts[0]![0], pts[0]![1]];
  const f = frame(pts);
  const xy = pts.map(f);
  let target = total / 2;
  for (let i = 1; i < xy.length; i += 1) {
    const seg = Math.hypot(xy[i]![0] - xy[i - 1]![0], xy[i]![1] - xy[i - 1]![1]);
    if (target <= seg && seg > 0) {
      const t = target / seg;
      const a = pts[i - 1]!;
      const b = pts[i]!;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    target -= seg;
  }
  return [pts[pts.length - 1]![0], pts[pts.length - 1]![1]];
}

/** A zone's ring, closed (first point repeated at the end). */
export function closedRing(points: readonly LonLat[]): LonLat[] {
  const ring = points.map((p): LonLat => [p[0], p[1]]);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
  return ring;
}

/** The lines a sketch is drawn with: its path (or ring) and, for arrows, the head. */
export function sketchLines(item: SketchItem): { main: LonLat[]; head: LonLat[] | null } {
  if (item.kind === 'zone') return { main: closedRing(item.points), head: null };
  return {
    main: item.points.map((p): LonLat => [p[0], p[1]]),
    head: hasArrowHead(item.kind) ? arrowHead(item.points) : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Reading stored sketches
// ---------------------------------------------------------------------------------------------

function isLonLat(v: unknown): v is LonLat {
  return (
    Array.isArray(v) &&
    v.length >= 2 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    Math.abs(v[0]) <= 180 &&
    Math.abs(v[1]) <= 90
  );
}

/** Reads stored sketches back, dropping anything that is not one, and capping sizes. */
export function normalizeSketches(raw: unknown): SketchItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SketchItem[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (out.length >= MAX_SKETCHES) break;
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    const kind = SKETCH_KINDS.find((k) => k === r.kind);
    if (!kind || !Array.isArray(r.points)) continue;
    const points = capPoints(r.points.filter(isLonLat).map((p): LonLat => [p[0], p[1]]));
    if (!isWorthKeeping(kind, points)) continue;
    let id = typeof r.id === 'string' && r.id && r.id.length <= 40 ? r.id : `k${out.length}`;
    while (seen.has(id)) id = `${id}-`;
    seen.add(id);
    out.push({
      id,
      kind,
      color: isSketchColor(r.color) ? r.color.toLowerCase() : DEFAULT_SKETCH_COLOR[kind],
      points,
      label: typeof r.label === 'string' ? r.label.slice(0, MAX_SKETCH_LABEL) : '',
    });
  }
  return out;
}
