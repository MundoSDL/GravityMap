// src/report/pages/key-figures.ts
// Sheet 2: key figures of the site and its buildings, "Findings at a glance" (one neutral line
// per study with results) and how the numbers are made.
import { bar, kvRows, panel } from '../draw';
import { paragraph, txt, wrap } from '../font';
import { fillColor } from '../geom';
import { keyFindings } from '../findings';
import { registerReportPage } from '../registry';
import { C } from '../style';
import { BODY, GAP, num } from './shared';

registerReportPage({
  id: 'key-figures',
  order: 200,
  title: 'Key figures and findings',
  sources: ['overture-buildings', 'overture-base'],
  render(ctx, doc) {
    const m = ctx.metrics;
    const lw = 135;
    const rx = BODY.x + lw + GAP;
    const rw = BODY.w - lw - GAP;

    // Left: site and buildings.
    const rows: Array<[string, string]> = [
      ['Site area', `${num(m.siteArea_m2)} m2 (${num(m.siteArea_ha, 2)} ha)`],
      ['Buildings on the site', num(m.buildingsInsideSiteCount)],
      ['Buildings in the context', num(m.buildingsInContextCount)],
      ['Building footprint on the site', `${num(m.buildingFootprintArea_m2)} m2`],
      ['Footprint coverage', `${num(m.footprintCoverage_pct, 1)} %`],
      ['Estimated floor area', `${num(m.estimatedGfa_m2)} m2`],
      ['Floor area ratio (estimate)', num(m.estimatedFar, 2)],
      ['Mean building height', `${num(m.meanHeight_m, 1)} m`],
      ['Tallest building', `${num(m.maxHeight_m, 1)} m`],
    ];
    const h1 = 12 + rows.length * 6.6;
    const p1 = panel(doc, { x: BODY.x, y: BODY.y, w: lw, h: h1 }, 'Site and buildings');
    kvRows(doc, p1.x, p1.y + 3.4, p1.w, rows, { size: 7.4, rowH: 6.6 });

    // Left: where building heights come from.
    const y2 = BODY.y + h1 + GAP;
    const h2 = 14 + 3 * 10;
    const p2 = panel(doc, { x: BODY.x, y: y2, w: lw, h: h2 }, 'Where building heights come from');
    const mix: Array<[string, number, string]> = [
      ['Measured height in the data', m.heightMix.measuredPct, C.clay],
      ['Worked out from the number of floors', m.heightMix.floorsPct, C.apricot],
      ['Typical height for the building class', m.heightMix.defaultPct, '#9a7b6c'],
    ];
    let yy = p2.y + 3.8;
    for (const [label, share, color] of mix) {
      txt(doc, label, p2.x, yy, { size: 7 });
      txt(doc, `${num(share)} %`, p2.x + p2.w, yy, { size: 7, weight: 'medium', align: 'right' });
      bar(doc, p2.x, yy + 1.8, p2.w, share / 100, color, 1.8);
      yy += 10;
    }

    // Left: method note.
    const y3 = y2 + h2 + GAP;
    const p3 = panel(doc, { x: BODY.x, y: y3, w: lw, h: BODY.y + BODY.h - y3 }, 'How the numbers are made');
    paragraph(
      doc,
      'Floor area is the footprint times the floor count of each building whose centre lies on the site. ' +
        'Where the data gives no floor count, one floor is taken for every 3.2 m of height. Height comes from ' +
        'the first of: a measured height, the floor count times 3.2 m, a typical height for the building class, ' +
        'or 9 m. Areas are computed on the ground surface, in the local metric projection.',
      p3.x,
      p3.y + 3.4,
      p3.w,
      { size: 6.4, color: C.muted, lineH: 3.2 },
    );

    // Right: findings.
    const findings = keyFindings(ctx);
    const lines = findings.map((f) => wrap(doc, f, rw - 13, { size: 7.4 }));
    const textH = lines.reduce((a, l) => a + l.length * 3.7 + 2.4, 0);
    const h4 = Math.max(26, 13 + textH);
    const p4 = panel(doc, { x: rx, y: BODY.y, w: rw, h: h4 }, 'Findings at a glance');
    let fy = p4.y + 4;
    lines.forEach((ls) => {
      fillColor(doc, C.clay);
      doc.circle(p4.x + 1, fy - 1.3, 0.9, 'F');
      for (const line of ls) {
        txt(doc, line, p4.x + 4.6, fy, { size: 7.4 });
        fy += 3.7;
      }
      fy += 2.4;
    });
    if (findings.length === 0) txt(doc, 'No study has results yet.', p4.x, p4.y + 5, { size: 7, color: C.muted });

    // Right: land cover and streets.
    const y5 = BODY.y + h4 + GAP;
    const lc: Array<[string, string]> = [
      ['Green space', `${num(m.landCoverSummary.greenArea_m2)} m2`],
      ['Water', `${num(m.landCoverSummary.waterArea_m2)} m2`],
      ['Street segments', num(m.landCoverSummary.roadCount)],
      ['Parcels', num(m.landCoverSummary.parcelCount)],
    ];
    const h5 = 12 + lc.length * 6.6;
    const p5 = panel(doc, { x: rx, y: y5, w: rw, h: h5 }, 'Land cover and streets in the context');
    kvRows(doc, p5.x, p5.y + 3.4, p5.w, lc, { size: 7.4, rowH: 6.6 });

    // Right: use mix.
    const y6 = y5 + h5 + GAP;
    const top = m.useBreakdown.slice(0, 6);
    const p6 = panel(doc, { x: rx, y: y6, w: rw, h: Math.min(BODY.y + BODY.h - y6, 14 + top.length * 9) }, 'Building use by footprint');
    let uy = p6.y + 3.8;
    for (const u of top) {
      txt(doc, `${u.use.charAt(0).toUpperCase()}${u.use.slice(1)}  ·  ${u.count}`, p6.x, uy, { size: 7, maxWidth: p6.w - 16 });
      txt(doc, `${num(u.pct)} %`, p6.x + p6.w, uy, { size: 7, weight: 'medium', align: 'right' });
      bar(doc, p6.x, uy + 1.8, p6.w, u.pct / 100, C.clay, 1.8);
      uy += 9;
    }
  },
});
