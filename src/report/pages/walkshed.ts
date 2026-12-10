// src/report/pages/walkshed.ts
// Sheet 4: the streets reachable on foot in 5, 10 and 15 minutes and the everyday places along
// them. Needs the Walkshed run in the Analysis tab (it fetches streets and places); until then
// the sheet reads "Not run".
import { walkNote } from '../../analysis/tool-notes';
import { WALK_MINUTES, WALK_SPEED_MS } from '../../analysis/walkshed';
import { fillColor, makeViewport, boundsAround, drawLocalLine, strokeColor } from '../geom';
import { hint, kvRows, legendRow, noteBlock, panel, rect } from '../draw';
import { txt } from '../font';
import { drawMapBox, drawMapEdge, drawNorthArrow, drawScaleBar, drawSiteOutline, siteCentre } from '../maps';
import { registerReportPage } from '../registry';
import { WALK_RESULT } from '../results';
import { C, WALK_COLORS } from '../style';
import { BODY, GAP, mapTitle, noteText, num } from './shared';

registerReportPage({
  id: 'walkshed',
  order: 400,
  title: 'Walkshed and everyday facilities',
  sources: ['overture-transportation', 'overture-places'],
  availability: (ctx) =>
    ctx.result(WALK_RESULT)
      ? true
      : {
          reason: 'The walkshed has not been run.',
          hint: 'Open the Analysis tab, choose Walkshed and press Run. It loads the streets and places around the site. Then make the report again.',
        },
  render(ctx, doc) {
    const data = ctx.result(WALK_RESULT)!;
    const r = data.walkshed;
    const mapW = 178;

    const pts: Array<[number, number]> = [r.start];
    for (const s of r.segments) pts.push(s.line[0], s.line[1]);
    const vp = makeViewport({ x: BODY.x, y: BODY.y, w: mapW, h: BODY.h }, boundsAround(pts, 60), { pad: 3 });
    drawMapBox(doc, vp);
    doc.setLineCap('round');
    for (let band = WALK_MINUTES.length - 1; band >= 0; band--) {
      strokeColor(doc, WALK_COLORS[band]!);
      doc.setLineWidth(band === 0 ? 0.5 : 0.4);
      for (const s of r.segments) if (s.band === band) drawLocalLine(doc, s.line, vp);
    }
    drawSiteOutline(doc, ctx.model, vp, C.site, 0.4);
    const [sx, sy] = vp.pt(...(r.start ?? siteCentre(ctx.model)));
    fillColor(doc, C.paper);
    doc.circle(sx, sy, 1.9, 'F');
    fillColor(doc, C.fg);
    doc.circle(sx, sy, 1.1, 'F');
    mapTitle(doc, vp, 'Walkshed from the site centre');
    drawNorthArrow(doc, vp);
    drawScaleBar(doc, vp);
    rect(doc, { x: vp.x + vp.w - 62, y: vp.y + vp.h - 11, w: 60, h: 9 }, '#fbfaf7', C.linePanel, 0.15, 1.2);
    legendRow(
      doc,
      WALK_MINUTES.map((min, i) => ({ label: `${min} min`, color: WALK_COLORS[i]!, shape: 'line' as const })),
      vp.x + vp.w - 59,
      vp.y + vp.h - 5.4,
      vp.x + vp.w - 3,
    );
    drawMapEdge(doc, vp);

    const rx = BODY.x + mapW + GAP;
    const rw = BODY.w - mapW - GAP;
    const km = (i: number) => `${r.cutBand !== null && i >= r.cutBand ? 'over ' : ''}${num((r.lengthM[i] ?? 0) / 1000, 1)} km`;
    const rows: Array<[string, string]> = WALK_MINUTES.map((min, i) => [`Streets within ${min} min`, km(i)]);
    rows.push(['Walking speed', `${num(WALK_SPEED_MS * 3.6, 1)} km/h`]);
    rows.push(['Nearest street from the centre', `${num(r.accessM)} m`]);
    const h1 = 10.5 + rows.length * 5.4;
    const p1 = panel(doc, { x: rx, y: BODY.y, w: rw, h: h1 }, 'Reach');
    kvRows(doc, p1.x, p1.y + 2.6, p1.w, rows);
    const notes: string[] = [];
    if (r.cutBand !== null) {
      notes.push('The longer walks reach the edge of the loaded streets, so their lengths are lower bounds.');
    }
    if (data.loadedOnly) notes.push('Only the streets loaded with the site were used.');
    let y2 = BODY.y + h1 + 1;
    if (notes.length > 0) {
      y2 = hint(doc, notes.join(' '), rx, y2 + 2.6, rw, { size: 5, maxLines: 3 }) + 0.4;
    }
    y2 += GAP - 1;
    const dn = noteText(walkNote(r));
    const noteH = dn ? 24 : 0;
    const placesH = BODY.y + BODY.h - y2 - (dn ? noteH + GAP : 0);
    const p2 = panel(doc, { x: rx, y: y2, w: rw, h: placesH }, 'Places along the walk');
    let yy = p2.y + 2;
    if (!data.places) {
      txt(doc, 'Places were not counted.', p2.x, yy + 3, { size: 6.2, color: C.muted });
    } else if (data.places.length === 0) {
      txt(doc, 'No facilities or businesses within 15 minutes.', p2.x, yy + 3, { size: 6.2, color: C.muted });
    } else {
      const cw = 12;
      WALK_MINUTES.forEach((min, i) =>
        txt(doc, `${min} MIN`, p2.x + p2.w - (WALK_MINUTES.length - 1 - i) * cw, yy + 1, {
          size: 4.8,
          color: C.muted,
          align: 'right',
        }),
      );
      yy += 5;
      const maxRows = Math.floor((p2.y + p2.h - yy - 6) / 4.6);
      data.places.slice(0, maxRows).forEach((p) => {
        fillColor(doc, p.color);
        doc.circle(p2.x + 1.2, yy - 1, 1.1, 'F');
        txt(doc, p.name, p2.x + 4, yy, { size: 6, maxWidth: p2.w - 4 - 3 * cw });
        p.counts.forEach((c, i) => {
          const lower = r.cutBand !== null && i >= r.cutBand;
          txt(doc, `${num(c)}${lower ? '+' : ''}`, p2.x + p2.w - (WALK_MINUTES.length - 1 - i) * cw, yy, {
            size: 6,
            weight: 'medium',
            align: 'right',
          });
        });
        yy += 4.6;
      });
    }
    txt(doc, 'Counts include the shorter walks. A + marks a lower bound.', p2.x, p2.y + p2.h - 0.5, {
      size: 4.8,
      color: C.muted,
    });
    if (dn) noteBlock(doc, rx, y2 + placesH + GAP, rw, 'Design note', dn, { maxLines: 5 });
    return { scale: vp.scaleLabel };
  },
});
