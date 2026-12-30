// src/report/font.ts
// Montserrat in the PDF, and every piece of text the report draws. Text goes through txt() so it
// is cleaned for the font's glyphs and noted for the tests (the PDF stores glyph numbers, not
// readable text).
import { MANROPE_SEMIBOLD_B64, MONTSERRAT_MEDIUM_B64, MONTSERRAT_REGULAR_B64 } from './fonts-data';
import { rgb, type RGB } from './style';
import type { PdfDoc } from './types';

export const FONT = 'Montserrat';
/** The wordmark face (Manrope SemiBold), used only for the name "GravityMap" beside the logo. */
export const WORDMARK_FONT = 'Manrope';
export type Weight = 'normal' | 'medium' | 'wordmark';

export function registerReportFonts(doc: PdfDoc): void {
  doc.addFileToVFS('Montserrat-Regular.ttf', MONTSERRAT_REGULAR_B64);
  doc.addFont('Montserrat-Regular.ttf', FONT, 'normal');
  doc.addFileToVFS('Montserrat-Medium.ttf', MONTSERRAT_MEDIUM_B64);
  // Montserrat has two weights (400, 500), as in the app; "bold" is the 500.
  doc.addFont('Montserrat-Medium.ttf', FONT, 'bold');
  doc.addFileToVFS('Manrope-SemiBold.ttf', MANROPE_SEMIBOLD_B64);
  doc.addFont('Manrope-SemiBold.ttf', WORDMARK_FONT, 'normal');
}

/**
 * Keeps what the font can draw: Latin-1 and the punctuation of its Latin subset. Symbols it lacks
 * are written out (≥ as >=), anything else is dropped so no square boxes reach the page.
 */
export function sanitizePdfText(text: string): string {
  return text
    .replace(/\u03A3/g, 'Sum')
    .replace(/\u0394/g, 'Delta ')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u2192/g, '->')
    .replace(/\u2248/g, '~')
    .replace(/[\u2010\u2011\u2012]/g, '-')
    .replace(/[\u2000-\u200B\u202F]/g, ' ')
    .replace(
      /[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u2032\u2033\u2212\u2191\u2193\u20AC]/g,
      '',
    );
}

const logs = new WeakMap<object, string[]>();

/** Starts noting the text drawn on a document (returns the list the notes go to). */
export function startTextLog(doc: PdfDoc): string[] {
  const list: string[] = [];
  logs.set(doc, list);
  return list;
}

export interface TextStyle {
  size?: number;
  weight?: Weight;
  color?: string | RGB;
  align?: 'left' | 'center' | 'right';
  /** Letter spacing, millimetres. */
  charSpace?: number;
  /** Cut with an ellipsis to this width, millimetres. */
  maxWidth?: number;
}

export function applyFont(doc: PdfDoc, s: Pick<TextStyle, 'size' | 'weight' | 'color'> = {}): void {
  if (s.weight === 'wordmark') doc.setFont(WORDMARK_FONT, 'normal');
  else doc.setFont(FONT, s.weight === 'medium' ? 'bold' : 'normal');
  doc.setFontSize(s.size ?? 7);
  const c = typeof s.color === 'string' ? rgb(s.color) : (s.color ?? rgb('#1e1e1e'));
  doc.setTextColor(c[0], c[1], c[2]);
}

export function textWidth(doc: PdfDoc, text: string, s: TextStyle = {}): number {
  applyFont(doc, s);
  const clean = sanitizePdfText(text);
  return doc.getTextWidth(clean) + (s.charSpace ?? 0) * Math.max(0, clean.length - 1);
}

/** The text cut with an ellipsis so it is no wider than maxWidth. */
export function fit(doc: PdfDoc, text: string, maxWidth: number, s: TextStyle = {}): string {
  const clean = sanitizePdfText(text);
  if (textWidth(doc, clean, s) <= maxWidth) return clean;
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(doc, `${clean.slice(0, mid).trimEnd()}…`, s) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${clean.slice(0, lo).trimEnd()}…`;
}

/** Draws one line of text; (x, y) is the baseline start (or end / middle by align). */
export function txt(doc: PdfDoc, text: string, x: number, y: number, s: TextStyle = {}): void {
  applyFont(doc, s);
  let clean = sanitizePdfText(text);
  if (s.maxWidth !== undefined) clean = fit(doc, clean, s.maxWidth, s);
  if (clean === '') return;
  logs.get(doc)?.push(clean);
  const align = s.align ?? 'left';
  const opts: { align?: 'left' | 'center' | 'right'; charSpace?: number } = {};
  if (align !== 'left') opts.align = align;
  if (s.charSpace) opts.charSpace = s.charSpace;
  doc.text(clean, x, y, opts);
}

/** Wraps text to a width; returns the lines. */
export function wrap(doc: PdfDoc, text: string, width: number, s: TextStyle = {}): string[] {
  applyFont(doc, s);
  return doc.splitTextToSize(sanitizePdfText(text), width) as string[];
}

/** Draws wrapped text; returns the y below the last line. */
export function paragraph(
  doc: PdfDoc,
  text: string,
  x: number,
  y: number,
  width: number,
  s: TextStyle & { lineH?: number; maxLines?: number } = {},
): number {
  const size = s.size ?? 6.6;
  const lineH = s.lineH ?? size * 0.4;
  let lines = wrap(doc, text, width, s);
  if (s.maxLines !== undefined && lines.length > s.maxLines) {
    lines = lines.slice(0, s.maxLines);
    lines[lines.length - 1] = fit(doc, `${lines[lines.length - 1]!} …`, width, s);
  }
  let yy = y;
  for (const line of lines) {
    txt(doc, line, x, yy, { ...s, maxWidth: undefined });
    yy += lineH;
  }
  return yy;
}
