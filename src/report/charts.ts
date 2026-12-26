// src/report/charts.ts
// Vector charts for the report: wind rose, sun path, facade radiation rose and a line chart,
// drawn in the app's colours.
import type { SunPathDiagramData, SunPathTrack } from '../analysis/sun';
import { axisTicks, niceAxis, temperatureRange } from '../analysis/climate-normals';
import { COMPASS_16_LABELS, WIND_SPEED_CLASSES } from '../analysis/wind';
import { drawRing, fillColor, strokeColor } from './geom';
import { txt } from './font';
import { C, FACADE_STOPS, ramp } from './style';
import type { PdfDoc, WindRoseData } from './types';

const RAD = Math.PI / 180;

/** Page point at a compass bearing (0 = north, clockwise) and radius from a centre. */
function polar(cx: number, cy: number, r: number, bearingDeg: number): [number, number] {
  return [cx + r * Math.sin(bearingDeg * RAD), cy - r * Math.cos(bearingDeg * RAD)];
}

function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number, steps = 6): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) out.push(polar(cx, cy, r, a0 + ((a1 - a0) * i) / steps));
  return out;
}

function circleStroke(doc: PdfDoc, cx: number, cy: number, r: number, color: string, lw = 0.12): void {
  strokeColor(doc, color);
  doc.setLineWidth(lw);
  doc.circle(cx, cy, r, 'S');
}

function compassLetters(doc: PdfDoc, cx: number, cy: number, r: number, size = 5.4): void {
  for (const [label, deg] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]] as const) {
    const [x, y] = polar(cx, cy, r + 2.6, deg);
    txt(doc, label, x, y + 0.9, { size, weight: 'medium', align: 'center', color: C.muted });
  }
}

/** The rounded-up step for rings of a rose whose longest petal is `max` per cent. */
function niceStep(max: number): number {
  for (const s of [0.5, 1, 2, 2.5, 5, 10, 20]) if (max / s <= 4) return s;
  return 25;
}

/** Wind rose: 16 petals stacked by speed class, with rings in per cent of hours. */
export function windRose(doc: PdfDoc, cx: number, cy: number, r: number, rose: WindRoseData, o: { labels?: boolean; rings?: boolean } = {}): void {
  const totals = rose.sectors.map((s) => s.bins.reduce((a, b) => a + b, 0));
  const max = Math.max(1, ...totals);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const scale = r / top;
  for (let v = step; v <= top + 1e-9; v += step) {
    circleStroke(doc, cx, cy, v * scale, C.linePanel);
    if (o.rings !== false && r > 14) {
      const [lx, ly] = polar(cx, cy, v * scale, 56);
      txt(doc, `${v} %`, lx + 0.5, ly - 0.4, { size: 4.2, color: C.muted });
    }
  }
  strokeColor(doc, C.linePanel);
  doc.setLineWidth(0.1);
  for (let i = 0; i < 16; i++) {
    const [x, y] = polar(cx, cy, r, i * 22.5);
    doc.line(cx, cy, x, y);
  }
  const half = 22.5 * 0.4;
  rose.sectors.forEach((sec, i) => {
    const mid = (sec.direction_deg ?? i * 22.5) % 360;
    let inner = 0;
    sec.bins.forEach((pct, k) => {
      if (pct <= 0) return;
      const outer = inner + pct * scale;
      const cls = WIND_SPEED_CLASSES[Math.min(k, WIND_SPEED_CLASSES.length - 1)]!;
      fillColor(doc, cls.color);
      strokeColor(doc, '#ffffff');
      doc.setLineWidth(0.08);
      const outerArc = arcPoints(cx, cy, outer, mid - half, mid + half, 5);
      const innerArc = inner > 0 ? arcPoints(cx, cy, inner, mid + half, mid - half, 5) : [[cx, cy] as [number, number]];
      drawRing(doc, [...outerArc, ...innerArc], 'FD');
      inner = outer;
    });
  });
  if (o.labels !== false) compassLetters(doc, cx, cy, r);
}

function trackPath(cx: number, cy: number, r: number, t: SunPathTrack): Array<[number, number]> {
  return t.points
    .filter((p) => p.altitude_deg >= -0.5)
    .map((p) => [cx + p.stereoX * r, cy - p.stereoY * r] as [number, number]);
}

function polyline(doc: PdfDoc, pts: Array<[number, number]>): void {
  for (let i = 1; i < pts.length; i++) doc.line(pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1]);
}

/** Stereographic sun path: three day tracks, hour marks and altitude rings. */
export function sunPathDiagram(doc: PdfDoc, cx: number, cy: number, r: number, d: SunPathDiagramData): void {
  fillColor(doc, C.paper);
  strokeColor(doc, C.muted);
  doc.setLineWidth(0.25);
  doc.circle(cx, cy, r, 'FD');
  for (const alt of [30, 60]) {
    const rr = (Math.cos(alt * RAD) / (1 + Math.sin(alt * RAD))) * r;
    circleStroke(doc, cx, cy, rr, C.linePanel);
    txt(doc, `${alt}°`, cx + 0.8, cy - rr - 0.5, { size: 4.2, color: C.muted });
  }
  strokeColor(doc, C.linePanel);
  doc.setLineWidth(0.1);
  for (let b = 0; b < 360; b += 30) {
    const [x, y] = polar(cx, cy, r, b);
    doc.line(cx, cy, x, y);
  }
  compassLetters(doc, cx, cy, r);
  const tracks: Array<[SunPathTrack, string, number]> = [
    [d.tracks.winterSolstice, C.umber, 0.5],
    [d.tracks.equinox, C.apricot, 0.5],
    [d.tracks.summerSolstice, C.clay, 0.5],
  ];
  for (const [t, color, lw] of tracks) {
    strokeColor(doc, color);
    doc.setLineWidth(lw);
    polyline(doc, trackPath(cx, cy, r, t));
    fillColor(doc, color);
    for (const h of t.hourlyPoints) {
      if (h.altitude_deg <= 0) continue;
      doc.circle(cx + h.stereoX * r, cy - h.stereoY * r, 0.5, 'F');
    }
  }
  // Hour numbers along the summer track.
  for (const h of d.tracks.summerSolstice.hourlyPoints) {
    if (h.altitude_deg <= 2 || h.hour % 2 !== 0) continue;
    const x = cx + h.stereoX * r;
    const y = cy - h.stereoY * r;
    txt(doc, String(h.hour), x + (h.stereoX >= 0 ? 1.2 : -1.2), y - 1, {
      size: 4.2,
      color: C.muted,
      align: h.stereoX >= 0 ? 'left' : 'right',
    });
  }
}

/** Facade rose: 16 petals, length and colour by direct sun on a wall facing that way. */
export function facadeRose(doc: PdfDoc, cx: number, cy: number, r: number, kwh: readonly number[], maxKwh?: number): void {
  const max = Math.max(0.5, maxKwh ?? Math.max(...kwh));
  for (const f of [0.5, 1]) circleStroke(doc, cx, cy, r * f, C.linePanel);
  strokeColor(doc, C.linePanel);
  doc.setLineWidth(0.1);
  for (let i = 0; i < 16; i++) {
    const [x, y] = polar(cx, cy, r, i * 22.5);
    doc.line(cx, cy, x, y);
  }
  const half = 22.5 * 0.44;
  kwh.forEach((v, i) => {
    const len = (Math.max(0, v) / max) * r;
    if (len < 0.3) return;
    const c = ramp(FACADE_STOPS, v);
    doc.setFillColor(c[0], c[1], c[2]);
    strokeColor(doc, '#ffffff');
    doc.setLineWidth(0.1);
    drawRing(doc, [[cx, cy], ...arcPoints(cx, cy, len, i * 22.5 - half, i * 22.5 + half, 4)], 'FD');
  });
  compassLetters(doc, cx, cy, r);
}

export interface ChartSeries {
  points: Array<[number, number]>;
  color: string;
  fill?: boolean;
}

/** A line chart on a plain grid: x in [x0, x1], y in [y0, y1]. */
export function lineChart(
  doc: PdfDoc,
  b: { x: number; y: number; w: number; h: number },
  series: ChartSeries[],
  ax: { x0: number; x1: number; y0: number; y1: number; xTicks: number[]; yTicks: number[]; xLabel?: (v: number) => string; yLabel?: (v: number) => string },
): void {
  const px = (v: number) => b.x + ((v - ax.x0) / (ax.x1 - ax.x0)) * b.w;
  const py = (v: number) => b.y + b.h - ((v - ax.y0) / (ax.y1 - ax.y0)) * b.h;
  strokeColor(doc, C.linePanel);
  doc.setLineWidth(0.1);
  for (const v of ax.yTicks) {
    doc.line(b.x, py(v), b.x + b.w, py(v));
    txt(doc, ax.yLabel ? ax.yLabel(v) : String(v), b.x - 1.2, py(v) + 0.8, { size: 4.6, color: C.muted, align: 'right' });
  }
  for (const v of ax.xTicks) {
    doc.line(px(v), b.y + b.h, px(v), b.y + b.h + 0.9);
    txt(doc, ax.xLabel ? ax.xLabel(v) : String(v), px(v), b.y + b.h + 3.4, { size: 4.6, color: C.muted, align: 'center' });
  }
  strokeColor(doc, C.muted);
  doc.setLineWidth(0.15);
  doc.line(b.x, b.y + b.h, b.x + b.w, b.y + b.h);
  for (const s of series) {
    if (s.points.length < 2) continue;
    if (s.fill) {
      fillColor(doc, '#f0d6c8');
      const pts: Array<[number, number]> = [[px(s.points[0]![0]), py(ax.y0)]];
      for (const [x, y] of s.points) pts.push([px(x), py(y)]);
      pts.push([px(s.points[s.points.length - 1]![0]), py(ax.y0)]);
      drawRing(doc, pts, 'F');
    }
    strokeColor(doc, s.color);
    doc.setLineWidth(0.5);
    for (let i = 1; i < s.points.length; i++) {
      doc.line(px(s.points[i - 1]![0]), py(s.points[i - 1]![1]), px(s.points[i]![0]), py(s.points[i]![1]));
    }
    fillColor(doc, s.color);
    for (const [x, y] of s.points) doc.circle(px(x), py(y), 0.55, 'F');
  }
}

export { COMPASS_16_LABELS };

// --- Monthly climate charts (one bar or point for each month) -------------------------------

const MONTH_LETTERS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export interface MonthChartBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Grid, value labels on the left and the twelve month letters under a chart. */
function monthAxes(
  doc: PdfDoc,
  b: MonthChartBox,
  lo: number,
  hi: number,
  step: number,
  unit: string,
): { px: (monthIndex: number) => number; py: (v: number) => number; col: number } {
  const col = b.w / 12;
  const py = (v: number) => b.y + b.h - ((v - lo) / (hi - lo)) * b.h;
  strokeColor(doc, C.linePanel);
  doc.setLineWidth(0.1);
  for (const v of axisTicks(lo, hi, step)) {
    doc.line(b.x, py(v), b.x + b.w, py(v));
    txt(doc, String(v), b.x - 1.2, py(v) + 0.8, { size: 4.6, color: C.muted, align: 'right' });
  }
  txt(doc, unit, b.x - 1.2, b.y - 2.2, { size: 4.6, color: C.muted, align: 'right' });
  MONTH_LETTERS.forEach((l, i) =>
    txt(doc, l, b.x + col * i + col / 2, b.y + b.h + 3.4, { size: 4.8, color: C.muted, align: 'center' }),
  );
  return { px: (i) => b.x + col * i + col / 2, py, col };
}

/** Rain bars with the driest-to-wettest year as a thin line, and rainy days over each bar. */
export function rainBars(
  doc: PdfDoc,
  b: MonthChartBox,
  months: ReadonlyArray<{ rainMm: number; rainMinMm: number; rainMaxMm: number; wetDays: number }>,
  color: string,
): void {
  const { top, step } = niceAxis(Math.max(...months.map((m) => m.rainMaxMm)));
  const { px, py, col } = monthAxes(doc, b, 0, top, step, 'mm');
  months.forEach((m, i) => {
    const w = col * 0.62;
    const x = px(i) - w / 2;
    fillColor(doc, color);
    doc.rect(x, py(m.rainMm), w, Math.max(0, py(0) - py(m.rainMm)), 'F');
    strokeColor(doc, C.fg);
    doc.setLineWidth(0.18);
    doc.line(px(i), py(m.rainMinMm), px(i), py(m.rainMaxMm));
    doc.line(px(i) - 0.8, py(m.rainMaxMm), px(i) + 0.8, py(m.rainMaxMm));
    doc.line(px(i) - 0.8, py(m.rainMinMm), px(i) + 0.8, py(m.rainMinMm));
    txt(doc, String(Math.round(m.wetDays)), px(i), b.y - 1.2, { size: 4.8, color: C.muted, align: 'center' });
  });
}

/** A line with a dot for each month, on a fixed 0–100 scale. */
export function monthLine(doc: PdfDoc, b: MonthChartBox, values: ReadonlyArray<number | null>, color: string): void {
  const { px, py } = monthAxes(doc, b, 0, 100, 25, '%');
  strokeColor(doc, color);
  doc.setLineWidth(0.5);
  // A month without a figure leaves a gap: no line to it and no dot, and never a false zero.
  for (let i = 1; i < values.length; i++) {
    const a = values[i - 1];
    const c = values[i];
    if (a != null && c != null) doc.line(px(i - 1), py(a), px(i), py(c));
  }
  fillColor(doc, color);
  values.forEach((v, i) => {
    if (v != null) doc.circle(px(i), py(v), 0.6, 'F');
  });
}

/** Floating bars from the mean daily minimum to the mean daily maximum, with the mean marked. */
export function rangeBars(
  doc: PdfDoc,
  b: MonthChartBox,
  months: ReadonlyArray<{ tempMinC: number | null; tempMaxC: number | null; tempMeanC: number | null }>,
  color: string,
): void {
  const range = temperatureRange(months) ?? { lo: 0, hi: 10 };
  const { px, py, col } = monthAxes(doc, b, range.lo, range.hi, 10, '°C');
  months.forEach((m, i) => {
    if (m.tempMinC === null || m.tempMaxC === null || m.tempMeanC === null) return;
    const w = col * 0.62;
    fillColor(doc, color);
    doc.rect(px(i) - w / 2, py(m.tempMaxC), w, Math.max(0.4, py(m.tempMinC) - py(m.tempMaxC)), 'F');
    strokeColor(doc, C.fg);
    doc.setLineWidth(0.4);
    doc.line(px(i) - w / 2 - 0.4, py(m.tempMeanC), px(i) + w / 2 + 0.4, py(m.tempMeanC));
  });
}
