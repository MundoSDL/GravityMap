// src/export/fabricate-files.ts
// Writes the Fabricate sheets as SVG and DXF, and the parts list as CSV.
//
// Both formats are in millimetres at 1:1 (the file is the cutting size, not the drawing scale).
// Cut, score and engrave differ in colour and in line style, so they survive a tool that drops
// either one:
//   CUT      red   (ACI 1)  continuous
//   SCORE    blue  (ACI 5)  dashed
//   ENGRAVE  black (ACI 7)  dotted lines, and text
import { strToU8, zipSync } from 'fflate';
import { fmtCoord, sanitizeDxfAscii } from './dxf';
import {
  sheetGeometry,
  type FabPath,
  type FabPlan,
  type FabSheet,
  type FabText,
  type Pt,
} from './fabricate';

export const FAB_COLORS = { cut: '#ff0000', score: '#0000ff', engrave: '#000000' } as const;
/** Dash patterns in mm: [on, off]. Cut is solid. */
export const FAB_DASH = { score: [3, 1.5], engrave: [0.5, 0.8] } as const;
const STROKE_MM = 0.1;

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const n3 = (n: number): string => String(Math.round(n * 1000) / 1000);

function pathData(p: FabPath): string {
  const pts = p.pts;
  if (pts.length < 2) return '';
  const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${n3(x)} ${n3(y)}`).join('');
  return p.closed ? `${d}Z` : d;
}

function svgText(t: FabText): string {
  return `<text x="${n3(t.x)}" y="${n3(t.y)}" font-size="${n3(t.height)}">${esc(t.text)}</text>`;
}

function dashAttr(kind: 'score' | 'engrave'): string {
  return `${FAB_DASH[kind][0]} ${FAB_DASH[kind][1]}`;
}

/** One sheet as SVG: width and height in mm, one user unit per mm. */
export function sheetToSvg(
  sheet: FabSheet,
  plan: FabPlan,
  title: string,
  attribution: string,
): string {
  const g = sheetGeometry(sheet);
  const w = n3(sheet.width);
  const h = n3(sheet.height);
  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" data-units="mm" data-sheet="${sheet.index}" data-sheets="${plan.sheets.length}">`,
  );
  out.push(`<title>${esc(title)} - sheet ${sheet.index} of ${plan.sheets.length}</title>`);
  out.push(
    `<desc>Laser-cut sheet, 1 unit = 1 mm, drawn at cutting size. CUT = red solid, SCORE = blue dashed, ENGRAVE = black dotted and text. ${esc(attribution)}</desc>`,
  );
  out.push(
    `<g id="SHEET" fill="none" stroke="#9a9a9a" stroke-width="${STROKE_MM}"><rect x="0" y="0" width="${w}" height="${h}"/></g>`,
  );
  // Parts one by one, so each stays together if the file is edited.
  out.push(
    `<g id="CUT" fill="none" stroke="${FAB_COLORS.cut}" stroke-width="${STROKE_MM}" stroke-linejoin="round">`,
  );
  for (const part of g.parts) {
    for (const p of part.cut)
      out.push(`<path data-part="${esc(part.number)}" d="${pathData(p)}"/>`);
  }
  out.push('</g>');
  out.push(
    `<g id="SCORE" fill="none" stroke="${FAB_COLORS.score}" stroke-width="${STROKE_MM}" stroke-dasharray="${dashAttr('score')}" stroke-linejoin="round">`,
  );
  for (const part of g.parts) {
    for (const p of part.score)
      out.push(`<path data-part="${esc(part.number)}" d="${pathData(p)}"/>`);
  }
  out.push('</g>');
  out.push(
    `<g id="ENGRAVE" fill="none" stroke="${FAB_COLORS.engrave}" stroke-width="${STROKE_MM}" stroke-dasharray="${dashAttr('engrave')}">`,
  );
  for (const part of g.parts) {
    for (const p of part.engrave)
      out.push(`<path data-part="${esc(part.number)}" d="${pathData(p)}"/>`);
  }
  out.push('</g>');
  out.push(
    `<g id="ENGRAVE_TEXT" fill="${FAB_COLORS.engrave}" stroke="none" font-family="sans-serif">`,
  );
  for (const t of g.texts) out.push(svgText(t));
  if (g.caption.text) out.push(svgText(g.caption));
  out.push('</g>');
  out.push('</svg>');
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------------------------
// DXF (R12, ASCII), millimetres, Y up

function pushGroup(lines: string[], code: number, value: string | number): void {
  lines.push(String(code), String(value));
}

const LAYERS = [
  { name: 'CUT', color: 1, lineType: 'CONTINUOUS' },
  { name: 'SCORE', color: 5, lineType: 'DASHED' },
  { name: 'ENGRAVE', color: 7, lineType: 'DOT' },
  { name: 'SHEET', color: 8, lineType: 'CONTINUOUS' },
] as const;

function polyline(
  lines: string[],
  layer: string,
  path: FabPath,
  flipY: (y: number) => number,
): void {
  const pts: Pt[] = path.pts;
  if (pts.length < 2) return;
  pushGroup(lines, 0, 'POLYLINE');
  pushGroup(lines, 8, layer);
  pushGroup(lines, 66, 1);
  pushGroup(lines, 10, '0.0');
  pushGroup(lines, 20, '0.0');
  pushGroup(lines, 30, '0.0');
  pushGroup(lines, 70, path.closed ? 1 : 0);
  for (const [x, y] of pts) {
    pushGroup(lines, 0, 'VERTEX');
    pushGroup(lines, 8, layer);
    pushGroup(lines, 10, fmtCoord(x));
    pushGroup(lines, 20, fmtCoord(flipY(y)));
    pushGroup(lines, 30, '0.0');
  }
  pushGroup(lines, 0, 'SEQEND');
  pushGroup(lines, 8, layer);
}

function textEntity(
  lines: string[],
  layer: string,
  t: FabText,
  flipY: (y: number) => number,
): void {
  pushGroup(lines, 0, 'TEXT');
  pushGroup(lines, 8, layer);
  pushGroup(lines, 10, fmtCoord(t.x));
  pushGroup(lines, 20, fmtCoord(flipY(t.y)));
  pushGroup(lines, 30, '0.0');
  pushGroup(lines, 40, fmtCoord(t.height));
  pushGroup(lines, 1, sanitizeDxfAscii(t.text));
}

/** One sheet as an ASCII DXF: `$INSUNITS` 4 (millimetres), layers CUT, SCORE, ENGRAVE and SHEET. */
export function sheetToDxf(
  sheet: FabSheet,
  plan: FabPlan,
  title: string,
  attribution: string,
): string {
  const g = sheetGeometry(sheet);
  const flipY = (y: number) => sheet.height - y;
  const lines: string[] = [];
  pushGroup(
    lines,
    999,
    `GravityMap laser sheet ${sheet.index} of ${plan.sheets.length} - ${sanitizeDxfAscii(title)}`,
  );
  pushGroup(lines, 999, 'Units: millimetres, drawn at cutting size (1:1)');
  pushGroup(lines, 999, 'CUT = red continuous, SCORE = blue dashed, ENGRAVE = dotted and text');
  pushGroup(lines, 999, `Attribution: ${sanitizeDxfAscii(attribution)}`);

  pushGroup(lines, 0, 'SECTION');
  pushGroup(lines, 2, 'HEADER');
  pushGroup(lines, 9, '$ACADVER');
  pushGroup(lines, 1, 'AC1009');
  pushGroup(lines, 9, '$INSUNITS');
  pushGroup(lines, 70, 4);
  pushGroup(lines, 9, '$MEASUREMENT');
  pushGroup(lines, 70, 1);
  pushGroup(lines, 9, '$EXTMIN');
  pushGroup(lines, 10, '0.0');
  pushGroup(lines, 20, '0.0');
  pushGroup(lines, 30, '0.0');
  pushGroup(lines, 9, '$EXTMAX');
  pushGroup(lines, 10, fmtCoord(sheet.width));
  pushGroup(lines, 20, fmtCoord(sheet.height));
  pushGroup(lines, 30, '0.0');
  pushGroup(lines, 0, 'ENDSEC');

  pushGroup(lines, 0, 'SECTION');
  pushGroup(lines, 2, 'TABLES');
  pushGroup(lines, 0, 'TABLE');
  pushGroup(lines, 2, 'LTYPE');
  pushGroup(lines, 70, 3);
  pushGroup(lines, 0, 'LTYPE');
  pushGroup(lines, 2, 'CONTINUOUS');
  pushGroup(lines, 70, 0);
  pushGroup(lines, 3, 'Solid line');
  pushGroup(lines, 72, 65);
  pushGroup(lines, 73, 0);
  pushGroup(lines, 40, '0.0');
  for (const [name, desc, dash] of [
    ['DASHED', 'Dashed __ __ __', FAB_DASH.score],
    ['DOT', 'Dotted . . . .', FAB_DASH.engrave],
  ] as const) {
    pushGroup(lines, 0, 'LTYPE');
    pushGroup(lines, 2, name);
    pushGroup(lines, 70, 0);
    pushGroup(lines, 3, desc);
    pushGroup(lines, 72, 65);
    pushGroup(lines, 73, 2);
    pushGroup(lines, 40, fmtCoord(dash[0] + dash[1]));
    pushGroup(lines, 49, fmtCoord(dash[0]));
    pushGroup(lines, 49, fmtCoord(-dash[1]));
  }
  pushGroup(lines, 0, 'ENDTAB');
  pushGroup(lines, 0, 'TABLE');
  pushGroup(lines, 2, 'LAYER');
  pushGroup(lines, 70, LAYERS.length);
  for (const l of LAYERS) {
    pushGroup(lines, 0, 'LAYER');
    pushGroup(lines, 2, l.name);
    pushGroup(lines, 70, 0);
    pushGroup(lines, 62, l.color);
    pushGroup(lines, 6, l.lineType);
  }
  pushGroup(lines, 0, 'ENDTAB');
  pushGroup(lines, 0, 'ENDSEC');

  pushGroup(lines, 0, 'SECTION');
  pushGroup(lines, 2, 'ENTITIES');
  polyline(
    lines,
    'SHEET',
    {
      closed: true,
      pts: [
        [0, 0],
        [sheet.width, 0],
        [sheet.width, sheet.height],
        [0, sheet.height],
      ],
    },
    flipY,
  );
  for (const p of g.cut) polyline(lines, 'CUT', p, flipY);
  for (const p of g.score) polyline(lines, 'SCORE', p, flipY);
  for (const p of g.engrave) polyline(lines, 'ENGRAVE', p, flipY);
  for (const t of g.texts) textEntity(lines, 'ENGRAVE', t, flipY);
  if (g.caption.text) textEntity(lines, 'ENGRAVE', g.caption, flipY);
  pushGroup(lines, 0, 'ENDSEC');
  pushGroup(lines, 0, 'EOF');
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------------------------
// Parts list and files

const csvCell = (v: string | number): string => {
  const s = String(v);
  // A spreadsheet runs text that starts with these as a formula.
  const safe = /^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** The parts list: one row per part, with the sheet it is on. */
export function partsCsv(plan: FabPlan): string {
  const sheetOf = new Map<string, number>();
  for (const s of plan.sheets) for (const p of s.placed) sheetOf.set(p.part.number, s.index);
  const rows: Array<Array<string | number>> = [
    [
      'number',
      'kind',
      'name',
      'width_mm',
      'height_mm',
      'thickness_mm',
      'layers',
      'building_height_m',
      'sheet',
    ],
  ];
  for (const p of plan.parts) {
    rows.push([
      p.number,
      p.kind,
      p.name,
      p.width,
      p.height,
      p.thickness_mm || '',
      p.layers ?? '',
      p.height_m ?? '',
      sheetOf.get(p.number) ?? '',
    ]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export type SheetFormat = 'svg' | 'dxf';

function sheetFileName(base: string, index: number, total: number, format: SheetFormat): string {
  const pad = String(index).padStart(String(total).length, '0');
  return `${base}-sheet-${pad}.${format}`;
}

/**
 * The sheets as one download: the file itself for a single sheet, otherwise a zip with one file
 * per sheet.
 */
export function sheetsToBlob(
  plan: FabPlan,
  format: SheetFormat,
  baseName: string,
  title: string,
  attribution: string,
): { blob: Blob; filename: string } {
  const files: Record<string, Uint8Array> = {};
  const total = plan.sheets.length;
  for (const sheet of plan.sheets) {
    const text =
      format === 'svg'
        ? sheetToSvg(sheet, plan, title, attribution)
        : sheetToDxf(sheet, plan, title, attribution);
    files[sheetFileName(baseName, sheet.index, total, format)] = strToU8(text);
  }
  if (total === 1) {
    const [name, data] = Object.entries(files)[0]!;
    const type = format === 'svg' ? 'image/svg+xml' : 'application/dxf';
    return {
      blob: new Blob([data as BlobPart], { type: `${type};charset=utf-8` }),
      filename: name,
    };
  }
  files[`${baseName}-parts.csv`] = strToU8(partsCsv(plan));
  const zipped = zipSync(files);
  return {
    blob: new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' }),
    filename: `${baseName}-laser-${format}.zip`,
  };
}
