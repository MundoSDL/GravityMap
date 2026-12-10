// src/report/pages/sky-shade.ts
// Sheet 8: how much sky is open above the open ground of the site (sky view factor) and how much
// of that ground lies in shade at each daylight hour of the chosen day.
import { SVF_ENCLOSED, SVF_OPEN } from '../../analysis/sky-view';
import { shadeNote, skyViewNote } from '../../analysis/tool-notes';
import { SHADE_PROFILE, SKY_GRID, SKY_VIEW, ensureShade, ensureSkyView } from '../analyses';
import { lineChart } from '../charts';
import { barRow, kvRows, noteBlock, panel, rampBar, rect } from '../draw';
import { txt } from '../font';
import { contextBounds, makeViewport } from '../geom';
import { drawBaseMap, drawMapBox, drawMapEdge, drawNorthArrow, drawScaleBar, drawValueGrid } from '../maps';
import { registerReportPage } from '../registry';
import { C, SKY_STOPS, ramp } from '../style';
import { BODY, GAP, dateLabel, mapTitle, noteText, num } from './shared';

registerReportPage({
  id: 'sky-shade',
  order: 800,
  title: 'Sky view and shade',
  sources: ['overture-buildings'],
  prepare(ctx) {
    ensureSkyView(ctx);
    ensureShade(ctx);
  },
  availability: (ctx) =>
    (ctx.result(SKY_VIEW)?.points.length ?? 0) > 0
      ? true
      : {
          reason: 'The site has no open ground to measure.',
          hint: 'Sky view and shade are measured on ground inside the site that no building covers. Draw a site that includes some, then make the report again.',
        },
  render(ctx, doc) {
    const { model } = ctx;
    const sky = ctx.result(SKY_VIEW)!;
    const mapW = 150;
    const vp = makeViewport({ x: BODY.x, y: BODY.y, w: mapW, h: BODY.h }, contextBounds(model), { pad: 3 });
    drawMapBox(doc, vp);
    drawBaseMap(doc, model, vp, { buildings: 'none' });
    drawBaseMap(doc, model, vp, { landuse: false, green: false, water: false, roads: false, buildings: 'map', site: true });
    const grid = ctx.result(SKY_GRID);
    if (grid) drawValueGrid(doc, vp, grid, (v) => ramp(SKY_STOPS, v));
    drawBaseMap(doc, model, vp, { landuse: false, green: false, water: false, roads: false, buildings: 'none', site: true });
    mapTitle(doc, vp, 'Sky view factor on open ground');
    drawNorthArrow(doc, vp);
    drawScaleBar(doc, vp);
    rect(doc, { x: vp.x + vp.w - 55, y: vp.y + vp.h - 17, w: 52, h: 14 }, '#fbfaf7', C.linePanel, 0.15, 1.2);
    rampBar(doc, vp.x + vp.w - 52.5, vp.y + vp.h - 14, 47, SKY_STOPS, ['0.2 enclosed', '0.95 open']);
    drawMapEdge(doc, vp);

    const rx = BODY.x + mapW + GAP;
    const rw = BODY.w - mapW - GAP;

    // Sky view numbers.
    const h1 = 72;
    const p1 = panel(doc, { x: rx, y: BODY.y, w: rw, h: h1 }, 'Sky view factor');
    let yy = kvRows(
      doc,
      p1.x,
      p1.y + 2.6,
      p1.w,
      [
        ['Mean', num(sky.mean, 2)],
        ['Lowest / highest', `${num(sky.min, 2)} / ${num(sky.max, 2)}`],
        ['Points measured', num(sky.points.length)],
      ],
      { rowH: 5 },
    );
    yy += 1.5;
    yy = barRow(doc, p1.x, yy, p1.w, `Enclosed (below ${SVF_ENCLOSED})`, `${num(sky.bands.enclosed * 100)} %`, sky.bands.enclosed, '#5878a8', { gap: 7.4 });
    yy = barRow(doc, p1.x, yy, p1.w, `Partly open (${SVF_ENCLOSED} to ${SVF_OPEN})`, `${num(sky.bands.partly * 100)} %`, sky.bands.partly, '#9ec1df', { gap: 7.4 });
    yy = barRow(doc, p1.x, yy, p1.w, `Open (above ${SVF_OPEN})`, `${num(sky.bands.open * 100)} %`, sky.bands.open, '#c5d9e8', { gap: 7.4 });
    const skyNote = noteText(skyViewNote(sky));
    if (skyNote) noteBlock(doc, p1.x, yy - 1, p1.w, 'Design note', skyNote, { maxLines: 4 });

    // Shade by hour.
    const y2 = BODY.y + h1 + GAP;
    const p2 = panel(doc, { x: rx, y: y2, w: rw, h: BODY.y + BODY.h - y2 }, `Open ground in shade, ${dateLabel(ctx.dateIso)}`);
    const shade = ctx.result(SHADE_PROFILE);
    if (shade && shade.hours.length > 1 && shade.points > 0) {
      const pts = shade.hours.map((h) => [h.minutes / 60, h.shaded * 100] as [number, number]);
      const x0 = Math.floor(pts[0]![0]);
      const x1 = Math.ceil(pts[pts.length - 1]![0]);
      lineChart(
        doc,
        { x: p2.x + 8, y: p2.y + 3, w: p2.w - 10, h: 38 },
        [{ points: pts, color: C.clay, fill: true }],
        {
          x0,
          x1,
          y0: 0,
          y1: 100,
          xTicks: pts.map((p) => p[0]).filter((_, i) => i % 2 === 0),
          yTicks: [0, 50, 100],
          xLabel: (v) => String(v),
          yLabel: (v) => `${v} %`,
        },
      );
      txt(doc, 'Hour of the day (local time)', p2.x + p2.w / 2 + 4, p2.y + 48.6, { size: 4.8, color: C.muted, align: 'center' });
      const sn = noteText(shadeNote(shade));
      if (sn) noteBlock(doc, p2.x, p2.y + 52, p2.w, 'Design note', sn, { maxLines: 5 });
    } else {
      txt(doc, 'The sun is not above the horizon on this day.', p2.x, p2.y + 5, { size: 6.2, color: C.muted });
    }
    return { scale: vp.scaleLabel };
  },
});
