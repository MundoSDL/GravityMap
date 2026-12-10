// src/report/pages/cover.ts
// Sheet 1: the cover with the site's location and size, the contents of this report and the
// overview plan.
import { brandMark, chip, kvRows, legendRow, panel, rect, tile } from '../draw';
import { paragraph, txt } from '../font';
import { formatJtmCoords, isLocationInJordan } from '../../geo/jordan';
import { contextBounds, makeViewport } from '../geom';
import { drawBaseMap, drawMapBox, drawMapEdge, drawNorthArrow, drawScaleBar } from '../maps';
import { registerReportPage } from '../registry';
import { C } from '../style';
import { BODY, GAP, dateLabel, mapTitle, num } from './shared';

registerReportPage({
  id: 'cover',
  order: 100,
  title: 'Cover and site overview',
  sources: ['overture-buildings', 'overture-base', 'overture-transportation'],
  render(ctx, doc) {
    const { model, metrics } = ctx;
    const colW = 104;
    const x = BODY.x;

    // Title block.
    brandMark(doc, x + 3.4, BODY.y + 3.6, 1.1);
    txt(doc, 'SITE ANALYSIS REPORT', x + 9, BODY.y + 2.6, { size: 5.4, color: C.muted, charSpace: 0.2 });
    paragraph(doc, ctx.input.projectTitle, x, BODY.y + 12, colW, {
      size: 14,
      weight: 'medium',
      lineH: 6,
      maxLines: 2,
    });
    txt(doc, `Analysis date ${dateLabel(ctx.dateIso)}`, x, BODY.y + 25.4, { size: 6.2, color: C.muted });

    // Location.
    const jordan = isLocationInJordan(model.origin.lat, model.origin.lon);
    const locRows: Array<[string, string]> = [
      ['WGS84', `${model.origin.lat.toFixed(5)}° N, ${model.origin.lon.toFixed(5)}° E`],
      ['UTM', `${model.origin.utmEpsg} · ${model.origin.easting} E, ${model.origin.northing} N`],
    ];
    if (jordan) locRows.push(['Jordan grid (JTM)', formatJtmCoords(model.origin.lon, model.origin.lat)]);
    locRows.push(['Context buffer', `${num(model.contextBuffer_m)} m around the site`]);
    const locH = 9.5 + locRows.length * 5.4;
    const loc = panel(doc, { x, y: BODY.y + 29, w: colW, h: locH }, 'Location');
    kvRows(doc, loc.x, loc.y + 2.4, loc.w, locRows);

    // At a glance.
    const gy = BODY.y + 29 + locH + GAP;
    const tw = (colW - GAP) / 2;
    const th = 17;
    const tiles: Array<[string, string, string]> = [
      ['Site area', `${num(metrics.siteArea_ha, 2)} ha`, `${num(metrics.siteArea_m2)} m2`],
      ['Buildings', `${metrics.buildingsInsideSiteCount} on site`, `${metrics.buildingsInContextCount} in the context`],
      ['Footprint coverage', `${num(metrics.footprintCoverage_pct)} %`, `${num(metrics.buildingFootprintArea_m2)} m2 built`],
      ['Floor area ratio', num(metrics.estimatedFar, 2), `${num(metrics.estimatedGfa_m2)} m2 floor area`],
    ];
    tiles.forEach(([label, value, sub], i) => {
      tile(
        doc,
        { x: x + (i % 2) * (tw + GAP), y: gy + Math.floor(i / 2) * (th + 2.4), w: tw, h: th },
        label,
        value,
        sub,
        { valueSize: 10 },
      );
    });

    // Contents.
    const cy = gy + 2 * th + 2.4 + GAP;
    const rows = ctx.plan.slice(1);
    const rowH = Math.min(5.2, (BODY.y + BODY.h - cy - 11) / Math.max(1, rows.length));
    const cp = panel(doc, { x, y: cy, w: colW, h: BODY.y + BODY.h - cy }, 'Contents');
    let yy = cp.y + 3;
    for (const p of rows) {
      txt(doc, p.sheet, cp.x, yy, { size: 6, color: C.muted });
      txt(doc, p.title, cp.x + 11, yy, { size: 6.3, maxWidth: cp.w - 36 });
      if (!p.ready) chip(doc, 'Not run', cp.x + cp.w - 22, yy, { size: 4.8, color: C.muted });
      txt(doc, String(p.number), cp.x + cp.w, yy, { size: 6.3, weight: 'medium', align: 'right' });
      yy += rowH;
    }

    // Overview plan.
    const mx = x + colW + GAP;
    const box = { x: mx, y: BODY.y, w: BODY.x + BODY.w - mx, h: BODY.h };
    const vp = makeViewport(box, contextBounds(model), { pad: 3 });
    drawMapBox(doc, vp);
    drawBaseMap(doc, model, vp, { site: true });
    drawMapTitleAndLegend(doc, vp);
    drawNorthArrow(doc, vp);
    drawScaleBar(doc, vp);
    drawMapEdge(doc, vp);
    return { scale: vp.scaleLabel };
  },
});

function drawMapTitleAndLegend(doc: Parameters<typeof mapTitle>[0], vp: Parameters<typeof mapTitle>[1]): void {
  mapTitle(doc, vp, 'Site overview plan');
  const lx = vp.x + vp.w - 70;
  const ly = vp.y + vp.h - 11;
  rect(doc, { x: lx - 2, y: ly - 4, w: 68, h: 9 }, '#fbfaf7', C.linePanel, 0.15, 1.2);
  legendRow(
    doc,
    [
      { label: 'Site', color: C.site, shape: 'outline' },
      { label: 'Buildings', color: C.building },
      { label: 'Green', color: C.green },
      { label: 'Water', color: C.water },
    ],
    lx,
    ly + 0.2,
    lx + 64,
  );
}
