// src/report/draw.ts
// The report's building blocks in the app's panel style (Gamut): panels with an uppercase muted
// title, key/value rows, ratio bars, legends, tables, tiles and notes. All sizes are millimetres.
import { paragraph, textWidth, txt, wrap } from './font';
import { fillColor, strokeColor } from './geom';
import { C, ramp } from './style';
import type { PdfDoc } from './types';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rect(doc: PdfDoc, b: Box, fill: string | null, stroke: string | null, lw = 0.2, r = 0): void {
  if (fill) fillColor(doc, fill);
  if (stroke) {
    strokeColor(doc, stroke);
    doc.setLineWidth(lw);
  }
  const style = fill && stroke ? 'FD' : fill ? 'F' : 'S';
  if (r > 0) doc.roundedRect(b.x, b.y, b.w, b.h, r, r, style);
  else doc.rect(b.x, b.y, b.w, b.h, style);
}

/** A panel: the app's #f0f0f0 surface with a hairline and an uppercase muted title. */
export function panel(doc: PdfDoc, b: Box, title?: string, o: { fill?: string } = {}): Box {
  rect(doc, b, o.fill ?? C.bg, C.linePanel, 0.2, 1.2);
  if (title) sectionTitle(doc, title, b.x + 3.2, b.y + 4.6, { maxWidth: b.w - 6.4 });
  const top = title ? 8 : 3.2;
  return { x: b.x + 3.2, y: b.y + top, w: b.w - 6.4, h: b.h - top - 3 };
}

/** A section title: 11px uppercase muted, tracked, as in the app. */
export function sectionTitle(doc: PdfDoc, text: string, x: number, y: number, o: { maxWidth?: number } = {}): void {
  txt(doc, text.toUpperCase(), x, y, { size: 5.4, color: C.muted, charSpace: 0.18, maxWidth: o.maxWidth });
}

/**
 * The brand mark: three concentric rings and a dot, as in the brand kit (ring 1.9, gap 1.5, dot
 * radius 2.1 on a grid where the whole mark is 18.5 wide). `scale` 1 draws it 6.2 mm across.
 */
export function brandMark(doc: PdfDoc, cx: number, cy: number, scale = 1): void {
  const k = 0.3351 * scale; // mm per grid unit
  const lw = 1.9 * k;
  strokeColor(doc, C.clay);
  doc.setLineWidth(lw);
  doc.circle(cx, cy, 8.3 * k, 'S');
  strokeColor(doc, C.apricot);
  doc.setLineWidth(lw);
  doc.circle(cx, cy, 4.9 * k, 'S');
  fillColor(doc, C.fg);
  doc.circle(cx, cy, 2.1 * k, 'F');
}

/** A small outlined chip (sheet code, tags). Returns its width. */
export function chip(
  doc: PdfDoc,
  text: string,
  x: number,
  y: number,
  o: { size?: number; fill?: string; color?: string; stroke?: string } = {},
): number {
  const size = o.size ?? 5.6;
  const w = textWidth(doc, text, { size, weight: 'medium' }) + 3.4;
  const h = size * 0.5 + 2.2;
  rect(doc, { x, y: y - h + 1.2, w, h }, o.fill ?? C.paper, o.stroke ?? C.linePanel, 0.2, 1);
  txt(doc, text, x + w / 2, y, { size, weight: 'medium', color: o.color ?? C.fg, align: 'center' });
  return w;
}

export interface KvOptions {
  rowH?: number;
  size?: number;
}

/** Label / value rows with hairlines between. Returns the y below the last row. */
export function kvRows(
  doc: PdfDoc,
  x: number,
  y: number,
  w: number,
  rows: ReadonlyArray<readonly [string, string]>,
  o: KvOptions = {},
): number {
  const rowH = o.rowH ?? 5.4;
  const size = o.size ?? 6.4;
  let yy = y;
  rows.forEach(([label, value], i) => {
    if (i > 0) {
      strokeColor(doc, C.linePanel);
      doc.setLineWidth(0.12);
      doc.line(x, yy - rowH + 1.4, x + w, yy - rowH + 1.4);
    }
    const vw = Math.min(w * 0.62, textWidth(doc, value, { size, weight: 'medium' }));
    txt(doc, label, x, yy, { size, color: C.muted, maxWidth: w - vw - 2 });
    txt(doc, value, x + w, yy, { size, weight: 'medium', align: 'right', maxWidth: w * 0.62 });
    yy += rowH;
  });
  return yy;
}

/** A ratio bar: track and fill. */
export function bar(doc: PdfDoc, x: number, y: number, w: number, share: number, color: string, h = 1.5): void {
  rect(doc, { x, y, w, h }, '#dcdcdc', null, 0, h / 2);
  const fw = Math.max(0, Math.min(1, share)) * w;
  if (fw > 0.3) rect(doc, { x, y, w: Math.max(fw, h), h }, color, null, 0, h / 2);
}

/** Label and value on one line with a bar below. Returns the y for the next row. */
export function barRow(
  doc: PdfDoc,
  x: number,
  y: number,
  w: number,
  label: string,
  value: string,
  share: number,
  color: string = C.clay,
  o: { size?: number; gap?: number } = {},
): number {
  const size = o.size ?? 6.3;
  txt(doc, label, x, y, { size, maxWidth: w - 16 });
  txt(doc, value, x + w, y, { size, weight: 'medium', align: 'right' });
  bar(doc, x, y + 1.4, w, share, color);
  return y + (o.gap ?? 6.8);
}

export interface LegendItem {
  label: string;
  color: string;
  shape?: 'square' | 'dot' | 'line' | 'outline';
}

/** One legend entry; returns its width. */
export function legendItem(doc: PdfDoc, item: LegendItem, x: number, y: number, o: { size?: number } = {}): number {
  const size = o.size ?? 5.8;
  const shape = item.shape ?? 'square';
  if (shape === 'dot') {
    fillColor(doc, item.color);
    doc.circle(x + 1.3, y - 0.9, 1.1, 'F');
  } else if (shape === 'line') {
    strokeColor(doc, item.color);
    doc.setLineWidth(0.6);
    doc.line(x, y - 0.9, x + 3.4, y - 0.9);
  } else if (shape === 'outline') {
    strokeColor(doc, item.color);
    doc.setLineWidth(0.4);
    doc.rect(x, y - 2.2, 2.8, 2.8, 'S');
  } else {
    rect(doc, { x, y: y - 2.2, w: 2.8, h: 2.8 }, item.color, '#c8c8c8', 0.1, 0.4);
  }
  const dx = shape === 'line' ? 4.6 : 4.2;
  txt(doc, item.label, x + dx, y, { size, color: C.fg });
  return dx + textWidth(doc, item.label, { size }) + 3;
}

/** A row of legend entries, wrapping at maxX. Returns the y below. */
export function legendRow(doc: PdfDoc, items: LegendItem[], x: number, y: number, maxX: number, lineH = 4): number {
  let xx = x;
  let yy = y;
  for (const it of items) {
    const w = 4.4 + textWidth(doc, it.label, { size: 5.8 }) + 3;
    if (xx + w > maxX && xx > x) {
      xx = x;
      yy += lineH;
    }
    xx += legendItem(doc, it, xx, yy);
  }
  return yy + lineH;
}

/** A colour ramp bar with labels under it. */
export function rampBar(
  doc: PdfDoc,
  x: number,
  y: number,
  w: number,
  stops: ReadonlyArray<[number, string]>,
  labels: ReadonlyArray<string>,
  o: { h?: number } = {},
): void {
  const h = o.h ?? 2.4;
  const first = stops[0]![0];
  const last = stops[stops.length - 1]![0];
  const n = Math.max(12, Math.round(w * 3));
  for (let i = 0; i < n; i++) {
    const v = first + ((last - first) * (i + 0.5)) / n;
    const c = ramp(stops, v);
    doc.setFillColor(c[0], c[1], c[2]);
    doc.rect(x + (w * i) / n, y, w / n + 0.05, h, 'F');
  }
  strokeColor(doc, '#c8c8c8');
  doc.setLineWidth(0.1);
  doc.rect(x, y, w, h, 'S');
  labels.forEach((l, i) => {
    const lx = labels.length === 1 ? x : x + (w * i) / (labels.length - 1);
    txt(doc, l, lx, y + h + 2.6, {
      size: 5.2,
      color: C.muted,
      align: i === 0 ? 'left' : i === labels.length - 1 ? 'right' : 'center',
    });
  });
}

export interface Column {
  label: string;
  w: number;
  align?: 'left' | 'right' | 'center';
}

/** A table with a muted header row and hairline rows. Returns the y below. */
export function table(
  doc: PdfDoc,
  x: number,
  y: number,
  cols: readonly Column[],
  rows: ReadonlyArray<ReadonlyArray<string>>,
  o: { rowH?: number; size?: number; boldFirst?: boolean; ruleAt?: number } = {},
): number {
  const rowH = o.rowH ?? 5;
  const ruleAt = o.ruleAt ?? 1.5;
  const size = o.size ?? 6;
  const total = cols.reduce((s, c) => s + c.w, 0);
  const anchor = (c: Column, xx: number) =>
    c.align === 'right' ? xx + c.w - 0.5 : c.align === 'center' ? xx + c.w / 2 : xx;
  let xx = x;
  for (const c of cols) {
    txt(doc, c.label.toUpperCase(), anchor(c, xx), y, {
      size: 4.8,
      color: C.muted,
      charSpace: c.align === 'right' ? 0 : 0.12,
      align: c.align ?? 'left',
      maxWidth: c.w - 1,
    });
    xx += c.w;
  }
  strokeColor(doc, C.muted);
  doc.setLineWidth(0.15);
  doc.line(x, y + 1.4, x + total, y + 1.4);
  let yy = y + rowH + 0.4;
  for (const row of rows) {
    xx = x;
    row.forEach((cell, i) => {
      const c = cols[i]!;
      txt(doc, cell, anchor(c, xx), yy, {
        size,
        weight: i === 0 && o.boldFirst ? 'medium' : 'normal',
        align: c.align ?? 'left',
        maxWidth: c.w - 1,
      });
      xx += c.w;
    });
    strokeColor(doc, C.linePanel);
    doc.setLineWidth(0.1);
    doc.line(x, yy + ruleAt, x + total, yy + ruleAt);
    yy += rowH;
  }
  return yy;
}

/** A key figure: label above, large value, optional line below. */
export function tile(
  doc: PdfDoc,
  b: Box,
  label: string,
  value: string,
  sub?: string,
  o: { valueSize?: number } = {},
): void {
  rect(doc, b, C.paper, C.linePanel, 0.2, 1.2);
  txt(doc, label.toUpperCase(), b.x + 2.6, b.y + 4.2, { size: 4.8, color: C.muted, charSpace: 0.14, maxWidth: b.w - 5 });
  txt(doc, value, b.x + 2.6, b.y + b.h - (sub ? 6.2 : 3.6), {
    size: o.valueSize ?? 11,
    weight: 'medium',
    maxWidth: b.w - 5,
  });
  if (sub) txt(doc, sub, b.x + 2.6, b.y + b.h - 2.4, { size: 5.2, color: C.muted, maxWidth: b.w - 5 });
}

/** A short note under a result, with a clay rule on the left. Returns the y below. */
export function noteBlock(
  doc: PdfDoc,
  x: number,
  y: number,
  w: number,
  label: string,
  text: string,
  o: { maxLines?: number } = {},
): number {
  const size = 6;
  const lines = wrap(doc, text, w - 4, { size });
  const shown = o.maxLines !== undefined ? lines.slice(0, o.maxLines) : lines;
  const h = 4.2 + shown.length * 2.7 + 0.8;
  rect(doc, { x, y, w: 0.7, h }, C.clay, null, 0, 0.3);
  txt(doc, label.toUpperCase(), x + 2.6, y + 3, { size: 4.8, color: C.clay, charSpace: 0.14 });
  let yy = y + 6.4;
  for (const line of shown) {
    txt(doc, line, x + 2.6, yy, { size, color: C.fg });
    yy += 2.7;
  }
  return y + h + 1.5;
}

/** Plain wrapped text in the muted tone; returns the y below. */
export function hint(
  doc: PdfDoc,
  text: string,
  x: number,
  y: number,
  w: number,
  o: { maxLines?: number; size?: number } = {},
): number {
  const size = o.size ?? 5.6;
  return paragraph(doc, text, x, y, w, { size, color: C.muted, lineH: size * 0.46, maxLines: o.maxLines });
}
