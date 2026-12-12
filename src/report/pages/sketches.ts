// src/report/pages/sketches.ts
// Sheet "Site notes": the sketch notes drawn on the map (access arrows, sightlines, freehand lines
// and zones) over the site plan, numbered, with a table that says what each one is. The sheet is
// left out of the report when nothing was sketched.
import { panel } from '../draw';
import { sanitizePdfText, txt, textWidth } from '../font';
import {
  boundsAround,
  contextBounds,
  drawLocalLine,
  drawLocalPolygon,
  fillColor,
  makeViewport,
  strokeColor,
} from '../geom';
import { drawBaseMap, drawMapBox, drawMapEdge, drawNorthArrow, drawScaleBar } from '../maps';
import { registerReportPage } from '../registry';
import { SKETCHES_RESULT, SKETCH_LABEL_IMAGES } from '../results';
import { needsTextImage, renderTextImage } from '../text-image';
import type { SketchReportItem } from '../sketch-items';
import { C } from '../style';
import { BODY, GAP, mapTitle, num, withOpacity } from './shared';

const KIND_NAME: Record<SketchReportItem['kind'], string> = {
  access: 'Access arrow',
  sightline: 'Sightline',
  freehand: 'Freehand line',
  zone: 'Zone',
};

/** Most rows the table shows; the rest are counted in a last line. */
const MAX_ROWS = 22;

function sizeText(it: SketchReportItem): string {
  if (it.kind === 'zone') return it.size >= 10_000 ? `${num(it.size / 10_000, 2)} ha` : `${num(it.size)} m²`;
  return `${num(it.size)} m`;
}

registerReportPage({
  id: 'sketches',
  order: 1150,
  title: 'Site notes',
  sources: ['overture-buildings'],
  optional: true,
  // Labels in a script the report font lacks (Arabic …) are drawn by the browser into pictures.
  prepare(ctx) {
    const byLabel: Record<string, { dataUrl: string; aspect: number }> = {};
    for (const it of ctx.result(SKETCHES_RESULT)?.items ?? []) {
      const label = it.label.trim();
      if (!label || byLabel[label] || !needsTextImage(label)) continue;
      const img = renderTextImage(label, C.fg);
      if (img) byLabel[label] = img;
    }
    ctx.setResult(SKETCH_LABEL_IMAGES, { byLabel });
  },
  availability: (ctx) =>
    (ctx.result(SKETCHES_RESULT)?.items.length ?? 0) > 0
      ? true
      : {
          reason: 'No sketch notes were drawn.',
          hint: 'Use Sketch notes in the left panel to draw access arrows, sightlines or zones. Then make the report again.',
        },
  render(ctx, doc) {
    // The report font is Latin only. A label in another script is placed as a picture; when no
    // picture could be made, it falls back to the kind's name.
    const pictures = ctx.result(SKETCH_LABEL_IMAGES)?.byLabel ?? {};
    const items = ctx.result(SKETCHES_RESULT)!.items.map((it) => {
      const picture = pictures[it.label.trim()];
      return { ...it, picture, label: picture ? it.label.trim() : sanitizePdfText(it.label).trim() };
    });
    const { model } = ctx;
    const leftW = 178;
    const base = contextBounds(model);
    const pts = items.flatMap((it) => [...it.path, ...(it.head ?? [])]);
    const sk = boundsAround(pts, 12);
    const bounds = {
      minX: Math.min(base.minX, sk.minX),
      minY: Math.min(base.minY, sk.minY),
      maxX: Math.max(base.maxX, sk.maxX),
      maxY: Math.max(base.maxY, sk.maxY),
    };
    const vp = makeViewport({ x: BODY.x, y: BODY.y, w: leftW, h: BODY.h }, bounds, { pad: 3 });
    drawMapBox(doc, vp);
    drawBaseMap(doc, model, vp, { site: true });
    mapTitle(doc, vp, 'Site notes');

    doc.setLineJoin('round');
    doc.setLineCap('round');
    // Zones first, then lines, so arrows are never hidden under a fill.
    for (const it of items.filter((i) => i.kind === 'zone')) {
      withOpacity(doc, 0.25, () => {
        fillColor(doc, it.color);
        drawLocalPolygon(doc, [it.path], vp, 'F');
      });
      strokeColor(doc, it.color);
      doc.setLineWidth(0.5);
      drawLocalPolygon(doc, [it.path], vp, 'S');
    }
    for (const it of items.filter((i) => i.kind !== 'zone')) {
      strokeColor(doc, it.color);
      doc.setLineWidth(it.kind === 'freehand' ? 0.45 : 0.7);
      if (it.kind === 'sightline') doc.setLineDashPattern([1.8, 1.2], 0);
      drawLocalLine(doc, it.path, vp);
      doc.setLineDashPattern([], 0);
      if (it.head) drawLocalLine(doc, it.head, vp);
    }
    // Numbers on top.
    const numbered = items.map((it, i) => ({ it, n: i + 1 }));
    for (const { it, n } of numbered) {
      const [x, y] = vp.pt(it.anchor[0], it.anchor[1]);
      const [minX, minY, maxX, maxY] = vp.inner(2);
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      fillColor(doc, it.color);
      doc.circle(x, y, 2.1, 'F');
      txt(doc, String(n), x, y + 0.85, { size: 4.6, color: '#ffffff', weight: 'medium', align: 'center' });
    }
    drawNorthArrow(doc, vp);
    drawScaleBar(doc, vp);
    drawMapEdge(doc, vp);

    // The notes.
    const rx = BODY.x + leftW + GAP;
    const rw = BODY.w - leftW - GAP;
    const p = panel(doc, { x: rx, y: BODY.y, w: rw, h: BODY.h }, 'Sketch notes');
    let y = p.y + 3;
    const shown = numbered.slice(0, MAX_ROWS);
    for (const { it, n } of shown) {
      fillColor(doc, it.color);
      doc.circle(p.x + 2, y - 1.1, 1.9, 'F');
      txt(doc, String(n), p.x + 2, y - 0.25, { size: 4.2, color: '#ffffff', weight: 'medium', align: 'center' });
      const size = sizeText(it);
      const sw = textWidth(doc, size, { size: 6 });
      if (it.picture) {
        // About the height of 6.4 pt text; squeezed to fit when the label is long.
        const h = 3.4;
        const maxW = p.w - 8 - sw;
        const w = Math.min(h * it.picture.aspect, maxW);
        doc.addImage(it.picture.dataUrl, 'PNG', p.x + 6, y - 2.5, w, w < h * it.picture.aspect ? w / it.picture.aspect : h);
      } else {
        txt(doc, it.label || KIND_NAME[it.kind], p.x + 6, y, {
          size: 6.4,
          weight: it.label ? 'medium' : 'normal',
          maxWidth: p.w - 8 - sw,
        });
      }
      txt(doc, size, p.x + p.w, y, { size: 6, color: C.muted, align: 'right' });
      if (it.label) txt(doc, KIND_NAME[it.kind], p.x + 6, y + 2.7, { size: 4.8, color: C.muted });
      y += it.label ? 6.4 : 5.2;
    }
    if (numbered.length > shown.length) {
      txt(doc, `and ${numbered.length - shown.length} more`, p.x + 6, y, { size: 5.6, color: C.muted });
    }
    return { scale: vp.scaleLabel };
  },
});
