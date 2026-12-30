// src/report/frame.ts
// What every sheet has: the header in the look of the app's top bar (brand mark, "GravityMap",
// "Site report", the sheet code, the page title and the site's coordinates) and the footer with
// the disclaimer, the credits and the scale and page number.
import { getAttributionsForSources } from '../data/sources';
import { formatJtmCoords, isLocationInJordan } from '../geo/jordan';
import type { SiteModel } from '../model/types';
import { brandMark, chip, rect } from './draw';
import { txt } from './font';
import { strokeColor } from './geom';
import { REPORT_DISCLAIMER_TEXT } from './metrics';
import { C, PAGE } from './style';
import type { PdfDoc } from './types';

function hemisphere(v: number, pos: string, neg: string): string {
  return `${Math.abs(v).toFixed(4)}°${v >= 0 ? pos : neg}`;
}

/** The two coordinate lines under the header's right edge. */
export function crsLines(origin: SiteModel['origin']): [string, string] {
  const line1 = `WGS84 ${hemisphere(origin.lat, 'N', 'S')}, ${hemisphere(origin.lon, 'E', 'W')}  ·  ${origin.utmEpsg} (${origin.easting} E, ${origin.northing} N)`;
  const line2 = isLocationInJordan(origin.lat, origin.lon)
    ? `Jordan National Grid: EPSG:28193 (${formatJtmCoords(origin.lon, origin.lat)})`
    : `Metric projection: Universal Transverse Mercator (${origin.utmEpsg})`;
  return [line1, line2];
}

export function drawHeader(
  doc: PdfDoc,
  o: { sheet: string; title: string; projectTitle: string; origin: SiteModel['origin'] },
): void {
  rect(doc, { x: 0, y: 0, w: PAGE.w, h: PAGE.headerH }, C.bg, null);
  strokeColor(doc, C.linePanel);
  doc.setLineWidth(0.25);
  doc.line(0, PAGE.headerH, PAGE.w, PAGE.headerH);

  brandMark(doc, 14.2, 8, 1);
  txt(doc, 'GravityMap', 18.7, 9.1, { size: 8.6, weight: 'wordmark' });
  strokeColor(doc, C.linePanel);
  doc.setLineWidth(0.2);
  doc.line(44, 4.6, 44, 11.4);
  txt(doc, 'Site report', 47, 9, { size: 6.4, color: C.muted });
  const cw = chip(doc, o.sheet, 67, 9);
  const tx = 67 + cw + 4;
  txt(doc, o.title, tx, 7.1, { size: 9, weight: 'medium', maxWidth: 186 - tx });
  txt(doc, o.projectTitle, tx, 11.6, { size: 5.8, color: C.muted, maxWidth: 186 - tx });

  const [l1, l2] = crsLines(o.origin);
  txt(doc, l1, PAGE.w - PAGE.margin, 7, { size: 5.6, align: 'right', maxWidth: 98 });
  txt(doc, l2, PAGE.w - PAGE.margin, 11.4, { size: 5.4, color: C.muted, align: 'right', maxWidth: 98 });
}

export const FOOTER_SOURCES = ['openfreemap', 'overture-buildings', 'aws-terrarium', 'open-meteo'];

/** The right-hand footer text: the scale (when the sheet has a plan) and the page number. */
export function drawFooterText(o: { scale: string; page: number; total: number }): string {
  return o.scale === 'n/a'
    ? `Page ${o.page} of ${o.total}`
    : `Scale ${o.scale} @ A4L  ·  Page ${o.page} of ${o.total}`;
}

export function drawFooter(doc: PdfDoc, o: { scale: string; page: number; total: number }): void {
  strokeColor(doc, C.linePanel);
  doc.setLineWidth(0.25);
  doc.line(PAGE.margin, PAGE.footerY, PAGE.w - PAGE.margin, PAGE.footerY);
  txt(doc, REPORT_DISCLAIMER_TEXT, PAGE.margin, PAGE.footerY + 4.6, { size: 5.8 });
  const credits = getAttributionsForSources(FOOTER_SOURCES).slice(0, 3).join(' | ');
  txt(doc, credits, PAGE.margin, PAGE.footerY + 8.2, { size: 4.8, color: C.muted, maxWidth: 212 });
  const label = drawFooterText(o);
  txt(doc, label, PAGE.w - PAGE.margin, PAGE.footerY + 4.6, { size: 6, weight: 'medium', align: 'right' });
}
