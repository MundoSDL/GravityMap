// src/report/geom.ts
// Plan geometry for the report: a viewport that maps local metres to page millimetres at a
// round scale, and polygon and line drawing clipped to it.
import { wgs84ToLocalMeters } from '../geo/projection';
import type { SiteModel } from '../model/types';
import { rgb } from './style';
import type { PdfDoc } from './types';

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Scales a drawing is rounded up to, so plans on different pages share a few common scales. */
export const NICE_SCALES = [
  250, 500, 750, 1000, 1250, 1500, 1900, 2000, 2500, 3000, 3750, 5000, 7500, 10000, 15000, 20000,
  30000, 50000,
] as const;

export interface Viewport {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Local metres at the centre of the box. */
  cx: number;
  cy: number;
  mmPerM: number;
  scale: number;
  scaleLabel: string;
  /** Local metres to page millimetres. */
  pt(x: number, y: number): [number, number];
  /** Box inset by `m` millimetres, as [minX, minY, maxX, maxY] in millimetres. */
  inner(m?: number): [number, number, number, number];
}

export function formatScale(scale: number): string {
  return `1:${new Intl.NumberFormat('en-US').format(scale)}`;
}

/**
 * A viewport that fits `bounds` into the box at the first scale in NICE_SCALES (or the given
 * fixed one) at which it all fits, centred in the box.
 */
export function makeViewport(
  box: { x: number; y: number; w: number; h: number },
  bounds: Bounds,
  opts: { pad?: number; scale?: number } = {},
): Viewport {
  const pad = opts.pad ?? 2;
  const spanX = Math.max(10, bounds.maxX - bounds.minX);
  const spanY = Math.max(10, bounds.maxY - bounds.minY);
  const fitMmPerM = Math.min((box.w - 2 * pad) / spanX, (box.h - 2 * pad) / spanY);
  const needed = 1000 / fitMmPerM;
  const scale = opts.scale ?? NICE_SCALES.find((s) => s >= needed) ?? Math.ceil(needed / 1000) * 1000;
  const mmPerM = 1000 / scale;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const mx = box.x + box.w / 2;
  const my = box.y + box.h / 2;
  return {
    ...box,
    cx,
    cy,
    mmPerM,
    scale,
    scaleLabel: formatScale(scale),
    pt: (x, y) => [mx + (x - cx) * mmPerM, my - (y - cy) * mmPerM],
    inner: (m = 0) => [box.x + m, box.y + m, box.x + box.w - m, box.y + box.h - m],
  };
}

/** The extent of the site boundary in local metres, padded by `pad` metres on every side. */
export function siteBounds(model: SiteModel, pad: number): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of model.boundary.geometry?.coordinates ?? []) {
    for (const p of ring) {
      const [x, y] = wgs84ToLocalMeters(p[0] ?? 0, p[1] ?? 0, model.origin);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minX)) return { minX: -100, minY: -100, maxX: 100, maxY: 100 };
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** The site plus the context buffer: what the plans on most pages show. */
export function contextBounds(model: SiteModel): Bounds {
  return siteBounds(model, Math.max(25, model.contextBuffer_m));
}

export function boundsAround(points: ReadonlyArray<[number, number]>, pad = 0): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** Liang–Barsky: a segment cut to a rectangle, or null when it lies outside. */
export function clipSegment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  [minX, minY, maxX, maxY]: [number, number, number, number],
): [number, number, number, number] | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const checks: ReadonlyArray<[number, number]> = [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
}

/** Sutherland–Hodgman: a polygon ring cut to a rectangle. */
export function clipRing(
  ring: ReadonlyArray<[number, number]>,
  [minX, minY, maxX, maxY]: [number, number, number, number],
): Array<[number, number]> {
  if (ring.length < 3) return [];
  type Edge = {
    inside: (p: [number, number]) => boolean;
    cut: (a: [number, number], b: [number, number]) => [number, number];
  };
  const along = (a: number, b: number, at: number) => (Math.abs(b - a) > 1e-9 ? (at - a) / (b - a) : 0);
  const edges: Edge[] = [
    {
      inside: (p) => p[0] >= minX,
      cut: (a, b) => [minX, a[1] + along(a[0], b[0], minX) * (b[1] - a[1])],
    },
    {
      inside: (p) => p[0] <= maxX,
      cut: (a, b) => [maxX, a[1] + along(a[0], b[0], maxX) * (b[1] - a[1])],
    },
    {
      inside: (p) => p[1] >= minY,
      cut: (a, b) => [a[0] + along(a[1], b[1], minY) * (b[0] - a[0]), minY],
    },
    {
      inside: (p) => p[1] <= maxY,
      cut: (a, b) => [a[0] + along(a[1], b[1], maxY) * (b[0] - a[0]), maxY],
    },
  ];
  let out: Array<[number, number]> = [...ring];
  if (out.length > 2) {
    const f = out[0]!;
    const l = out[out.length - 1]!;
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-5) out.pop();
  }
  for (const e of edges) {
    const inp = out;
    out = [];
    if (inp.length === 0) break;
    let s = inp[inp.length - 1]!;
    for (const p of inp) {
      if (e.inside(p)) {
        if (!e.inside(s)) out.push(e.cut(s, p));
        out.push(p);
      } else if (e.inside(s)) {
        out.push(e.cut(s, p));
      }
      s = p;
    }
  }
  return out;
}

export type PaintStyle = 'F' | 'S' | 'FD';

export function fillColor(doc: PdfDoc, hex: string): void {
  const c = rgb(hex);
  doc.setFillColor(c[0], c[1], c[2]);
}

export function strokeColor(doc: PdfDoc, hex: string): void {
  const c = rgb(hex);
  doc.setDrawColor(c[0], c[1], c[2]);
}

/** A closed ring of page points (millimetres), filled and/or outlined. */
export function drawRing(doc: PdfDoc, pts: Array<[number, number]>, style: PaintStyle = 'FD'): void {
  if (pts.length < 3) return;
  const start = pts[0]!;
  const deltas: Array<[number, number]> = [];
  for (let i = 1; i < pts.length; i++) {
    deltas.push([pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]]);
  }
  doc.lines(deltas, start[0], start[1], [1, 1], style, true);
}

/** Polygon rings of a feature: every ring of a Polygon or MultiPolygon, outer rings and holes. */
export function featureRings(g: GeoJSON.Geometry | null | undefined): GeoJSON.Position[][] {
  if (!g) return [];
  if (g.type === 'Polygon') return g.coordinates;
  if (g.type === 'MultiPolygon') return g.coordinates.flat();
  return [];
}

/** Lines of a feature: a LineString or every line of a MultiLineString. */
export function featureLines(g: GeoJSON.Geometry | null | undefined): GeoJSON.Position[][] {
  if (!g) return [];
  if (g.type === 'LineString') return [g.coordinates];
  if (g.type === 'MultiLineString') return g.coordinates;
  return [];
}

/**
 * Draws a feature's polygons in the viewport, clipped to it. Each Polygon is one path (outer
 * ring plus holes) filled even-odd would need a fill rule jsPDF lacks, so holes are drawn
 * afterwards in the box colour when `holeColor` is given.
 */
export function drawFeature(
  doc: PdfDoc,
  g: GeoJSON.Geometry | null | undefined,
  origin: SiteModel['origin'],
  vp: Viewport,
  style: PaintStyle = 'FD',
  holeColor?: string,
): void {
  const box = vp.inner(0.3);
  const polys: GeoJSON.Position[][][] =
    g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
  for (const poly of polys) {
    poly.forEach((ring, i) => {
      if (ring.length < 3) return;
      const pts = ring.map((p) => {
        const [x, y] = wgs84ToLocalMeters(p[0] ?? 0, p[1] ?? 0, origin);
        return vp.pt(x, y);
      });
      const clipped = clipRing(pts, box);
      if (clipped.length < 3) return;
      if (i === 0) {
        drawRing(doc, clipped, style);
      } else if (holeColor) {
        fillColor(doc, holeColor);
        drawRing(doc, clipped, 'F');
      }
    });
  }
}

/** Draws a local-metre polygon (outer ring first) in the viewport, clipped to it. */
export function drawLocalPolygon(
  doc: PdfDoc,
  poly: ReadonlyArray<ReadonlyArray<[number, number]>>,
  vp: Viewport,
  style: PaintStyle = 'FD',
): void {
  const box = vp.inner(0.3);
  const ring = poly[0];
  if (!ring || ring.length < 3) return;
  const clipped = clipRing(
    ring.map(([x, y]) => vp.pt(x, y)),
    box,
  );
  if (clipped.length >= 3) drawRing(doc, clipped, style);
}

/** Draws a polyline of local metres in the viewport, clipped to it. */
export function drawLocalLine(
  doc: PdfDoc,
  line: ReadonlyArray<[number, number]>,
  vp: Viewport,
): void {
  const box = vp.inner(0.3);
  for (let i = 1; i < line.length; i++) {
    const [x1, y1] = vp.pt(line[i - 1]![0], line[i - 1]![1]);
    const [x2, y2] = vp.pt(line[i]![0], line[i]![1]);
    const c = clipSegment(x1, y1, x2, y2, box);
    if (c) doc.line(c[0], c[1], c[2], c[3]);
  }
}

/** Draws a feature's lines in the viewport, clipped to it. */
export function drawFeatureLines(
  doc: PdfDoc,
  g: GeoJSON.Geometry | null | undefined,
  origin: SiteModel['origin'],
  vp: Viewport,
): void {
  for (const line of featureLines(g)) {
    drawLocalLine(
      doc,
      line.map((p) => wgs84ToLocalMeters(p[0] ?? 0, p[1] ?? 0, origin)),
      vp,
    );
  }
}
