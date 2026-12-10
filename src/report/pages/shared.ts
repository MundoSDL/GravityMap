// src/report/pages/shared.ts
// Small helpers the report pages share.
import type { DesignNote } from '../../analysis/design-notes';
import { translateIn } from '../../i18n/index';
import { rect } from '../draw';
import { txt, textWidth } from '../font';
import type { Viewport } from '../geom';
import { C, PAGE } from '../style';
import type { PdfDoc } from '../types';

/** The body of a sheet between the header and the footer. */
export const BODY = {
  x: PAGE.margin,
  y: PAGE.bodyTop,
  w: PAGE.w - 2 * PAGE.margin,
  h: PAGE.bodyBottom - PAGE.bodyTop,
} as const;

export const GAP = 4;

/** Runs `fn` with fills and strokes at the given opacity. */
export function withOpacity(doc: PdfDoc, opacity: number, fn: () => void): void {
  const GState = (doc as unknown as { GState: new (o: object) => object }).GState;
  doc.saveGraphicsState();
  doc.setGState(new GState({ opacity, 'stroke-opacity': opacity }) as never);
  fn();
  doc.restoreGraphicsState();
}

/** The label card in the top left corner of a plan. */
export function mapTitle(doc: PdfDoc, vp: Viewport, text: string): void {
  const w = textWidth(doc, text.toUpperCase(), { size: 5.2, charSpace: 0.16 }) + 5;
  rect(doc, { x: vp.x + 3, y: vp.y + 3, w, h: 6.2 }, '#fbfaf7', C.linePanel, 0.15, 1.2);
  txt(doc, text.toUpperCase(), vp.x + 5.5, vp.y + 7.1, { size: 5.2, color: C.muted, charSpace: 0.16 });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "21 Dec 2026" from YYYY-MM-DD. */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1] ?? ''} ${y}`;
}

/** "21 Dec" from YYYY-MM-DD. */
export function dayMonth(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  if (!m || !d) return iso;
  return `${d} ${MONTHS[m - 1] ?? ''}`;
}

const NF = new Map<number, Intl.NumberFormat>();

/** A number with a fixed count of decimals and thousands separators (English, always). */
export function num(v: number, digits = 0): string {
  let f = NF.get(digits);
  if (!f) {
    f = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    NF.set(digits, f);
  }
  return f.format(Number.isFinite(v) ? v : 0);
}

/** A share 0–1 as "14 %". */
export function pct(share: number, digits = 0): string {
  return `${num(share * 100, digits)} %`;
}

/** The English text of a design note (the report is always in English). */
export function noteText(note: DesignNote | null): string | null {
  return note ? translateIn('en', note.key, note.params) : null;
}

/** Hours:minutes from minutes after midnight. */
export function clock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Mean wind speed in m/s of a rose (the stored mean, or estimated from the speed classes). */
export function meanWindSpeed(rose: {
  meanSpeed_ms?: number;
  calmPercent: number;
  sectors: Array<{ bins: number[] }>;
}): number {
  if (typeof rose.meanSpeed_ms === 'number' && Number.isFinite(rose.meanSpeed_ms)) return rose.meanSpeed_ms;
  const mids = [1.25, 3.0, 5.0, 7.0, 9.0, 11.5];
  let sum = 0;
  let total = rose.calmPercent;
  for (const s of rose.sectors) {
    s.bins.forEach((f, b) => {
      sum += f * (mids[b] ?? 5);
      total += f;
    });
  }
  return total > 0 ? sum / total : 0;
}

/** Share of hours (0–1) the wind comes from the prevailing direction. */
export function prevailingShare(rose: { prevailingDirection: string; sectors: Array<{ label: string; bins: number[] }> }): number {
  const sec = rose.sectors.find((s) => s.label === rose.prevailingDirection);
  return sec ? sec.bins.reduce((a, b) => a + b, 0) / 100 : 0;
}
