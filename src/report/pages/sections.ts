// src/report/pages/sections.ts
// Sheet 11: the site sections drawn in the Section tab, with a locator plan. Without section
// lines the sheet reads "Not run".
import { sectionPalette, scaleBarLength } from '../../analysis/section-svg';
import { panel, table } from '../draw';
import { txt } from '../font';
import {
  NICE_SCALES,
  boundsAround,
  contextBounds,
  drawLocalLine,
  drawRing,
  fillColor,
  formatScale,
  makeViewport,
  strokeColor,
} from '../geom';
import { drawBaseMap, drawMapBox, drawMapEdge, drawNorthArrow, drawScaleBar } from '../maps';
import { registerReportPage } from '../registry';
import { SECTIONS_RESULT, type SectionReportItem } from '../results';
import { C } from '../style';
import { BODY, GAP, mapTitle, num, withOpacity } from './shared';

const POCHE_MM = 2.6;

registerReportPage({
  id: 'sections',
  order: 1100,
  title: 'Site sections',
  sources: ['aws-terrarium', 'overture-buildings'],
  availability: (ctx) =>
    (ctx.result(SECTIONS_RESULT)?.items.length ?? 0) > 0
      ? true
      : {
          reason: 'No sections were drawn.',
          hint: 'Open the Section tab and draw up to four section lines across the site. Then make the report again.',
        },
  render(ctx, doc) {
    const data = ctx.result(SECTIONS_RESULT)!;
    const { model } = ctx;
    const leftW = 86;

    // Locator plan.
    const bounds = boundsAround(
      [...data.items.flatMap((i) => [i.a, i.b]), ...contextCorners(contextBounds(model))],
      4,
    );
    const mapH = 86;
    const vp = makeViewport({ x: BODY.x, y: BODY.y, w: leftW, h: mapH }, bounds, { pad: 3 });
    drawMapBox(doc, vp);
    drawBaseMap(doc, model, vp, { site: true });
    mapTitle(doc, vp, 'Locator plan');
    for (const it of data.items) {
      strokeColor(doc, C.clay);
      doc.setLineWidth(0.5);
      drawLocalLine(doc, [it.a, it.b], vp);
      endTag(doc, vp, it.a, it.tag);
      endTag(doc, vp, it.b, `${it.tag}′`);
    }
    drawNorthArrow(doc, vp);
    drawScaleBar(doc, vp);
    drawMapEdge(doc, vp);

    const y2 = BODY.y + mapH + GAP;
    const p2 = panel(doc, { x: BODY.x, y: y2, w: leftW, h: BODY.y + BODY.h - y2 }, 'Sections drawn');
    table(
      doc,
      p2.x,
      p2.y + 3,
      [
        { label: 'Section', w: 22 },
        { label: 'Type', w: 22 },
        { label: 'Length', w: 18, align: 'right' },
      ],
      data.items.map((it) => [`${it.tag}–${it.tag}′`, it.kind === 'long' ? 'Long' : 'Cross', `${num(it.profile.length)} m`]),
      { rowH: 5.4, size: 6.2 },
    );
    txt(doc, `Ground drawn ${data.relief} times higher than the buildings.`, p2.x, p2.y + p2.h - 0.5, { size: 4.8, color: C.muted });

    // Profiles.
    const px = BODY.x + leftW + GAP;
    const pw = BODY.w - leftW - GAP;
    const n = data.items.length;
    const ph = (BODY.h - (n - 1) * GAP) / n;
    const innerW = pw - 6.4 - 12;
    const innerH = ph - 8 - 8;
    const scale = commonScale(data.items, data.relief, innerW, innerH);
    const mmPerM = 1000 / scale;
    data.items.forEach((it, i) => {
      const box = { x: px, y: BODY.y + i * (ph + GAP), w: pw, h: ph };
      const title = `${it.kind === 'long' ? 'Long' : 'Cross'} section ${it.tag}–${it.tag}′  ·  ${num(it.profile.length)} m`;
      const p = panel(doc, box, title);
      drawProfile(doc, it, { x: p.x + 12, y: p.y, w: innerW, h: p.h - 1 }, mmPerM, data.relief, data.depth);
    });
    return { scale: formatScale(scale) };
  },
});

function contextCorners(b: { minX: number; minY: number; maxX: number; maxY: number }): Array<[number, number]> {
  return [
    [b.minX, b.minY],
    [b.maxX, b.maxY],
  ];
}

function endTag(doc: Parameters<typeof txt>[0], vp: ReturnType<typeof makeViewport>, at: [number, number], label: string): void {
  const [x, y] = vp.pt(at[0], at[1]);
  fillColor(doc, C.clay);
  doc.circle(x, y, 2.3, 'F');
  txt(doc, label, x, y + 0.9, { size: 4.6, weight: 'medium', color: '#ffffff', align: 'center' });
}

/** The smallest standard scale at which every profile fits the width and height given. */
function commonScale(items: SectionReportItem[], relief: number, w: number, h: number): number {
  for (const s of NICE_SCALES) {
    const k = 1000 / s;
    const ok = items.every((it) => {
      const p = it.profile;
      let top = 0;
      for (const [, z] of p.ground) top = Math.max(top, (z - p.minZ) * relief);
      for (const c of [...p.cuts, ...p.beyond]) top = Math.max(top, (c.groundZ - p.minZ) * relief + c.topH);
      return p.length * k <= w && top * k <= h;
    });
    if (ok) return s;
  }
  return NICE_SCALES[NICE_SCALES.length - 1]!;
}

function drawProfile(
  doc: Parameters<typeof txt>[0],
  it: SectionReportItem,
  box: { x: number; y: number; w: number; h: number },
  k: number,
  relief: number,
  depth: number,
): void {
  const p = it.profile;
  const pal = sectionPalette(false);
  const baseY = box.y + box.h - POCHE_MM - 5;
  const X = (s: number) => box.x + s * k;
  const rel = (z: number) => (z - p.minZ) * relief;
  const Y = (h: number) => baseY - h * k;

  // The site's stretch.
  for (const [s0, s1] of p.site) {
    withOpacity(doc, 0.1, () => {
      fillColor(doc, pal.clay);
      doc.rect(X(s0), box.y + 2, (s1 - s0) * k, baseY + POCHE_MM - box.y - 2, 'F');
    });
    strokeColor(doc, pal.clay);
    doc.setLineWidth(0.5);
    doc.line(X(s0), box.y + 2, X(s1), box.y + 2);
  }
  // Beyond the cut.
  for (const b of p.beyond) {
    const fade = 1 - 0.55 * Math.min(1, b.d / Math.max(1, depth));
    withOpacity(doc, fade, () => {
      fillColor(doc, pal.beyondFill);
      strokeColor(doc, pal.beyondStroke);
      doc.setLineWidth(0.12);
      doc.rect(X(b.s0), Y(rel(b.groundZ) + b.topH), (b.s1 - b.s0) * k, (b.topH - b.minH) * k, 'FD');
    });
  }
  // Ground.
  if (p.ground.length >= 2) {
    const top = p.ground.map(([s, z]) => [X(s), Y(rel(z))] as [number, number]);
    fillColor(doc, pal.ground);
    drawRing(doc, [[X(0), baseY + POCHE_MM], ...top, [X(p.length), baseY + POCHE_MM]], 'F');
    strokeColor(doc, pal.ink);
    doc.setLineWidth(0.4);
    for (let i = 1; i < top.length; i++) doc.line(top[i - 1]![0], top[i - 1]![1], top[i]![0], top[i]![1]);
  }
  // Cut buildings.
  for (const c of p.cuts) {
    fillColor(doc, c.isSite ? pal.cutSite : pal.cutContext);
    strokeColor(doc, pal.ink);
    doc.setLineWidth(0.35);
    doc.rect(X(c.s0), Y(rel(c.groundZ) + c.topH), (c.s1 - c.s0) * k, (c.topH - c.minH) * k, 'FD');
  }
  // Tags, elevations, scale bar.
  txt(doc, it.tag, X(0), box.y + 1.6, { size: 6, weight: 'medium' });
  txt(doc, `${it.tag}′`, X(p.length), box.y + 1.6, { size: 6, weight: 'medium', align: 'right' });
  if (p.hasTerrain) {
    txt(doc, `${Math.round(p.minZ)} m`, X(0) - 1.5, Y(0) + 0.8, { size: 4.6, color: C.muted, align: 'right' });
    if ((p.maxGroundZ - p.minZ) * relief * k >= 5) {
      txt(doc, `${Math.round(p.maxGroundZ)} m`, X(0) - 1.5, Y(rel(p.maxGroundZ)) + 0.8, { size: 4.6, color: C.muted, align: 'right' });
    }
  }
  const bar = scaleBarLength(p.length);
  const bx = box.x + box.w - bar * k;
  const by = box.y + box.h - 1.2;
  fillColor(doc, C.fg);
  doc.rect(bx, by - 1.2, (bar * k) / 2, 0.9, 'F');
  strokeColor(doc, C.fg);
  doc.setLineWidth(0.1);
  doc.rect(bx + (bar * k) / 2, by - 1.2, (bar * k) / 2, 0.9, 'S');
  txt(doc, `${bar} m`, bx - 1, by - 0.4, { size: 4.4, color: C.muted, align: 'right' });
}
