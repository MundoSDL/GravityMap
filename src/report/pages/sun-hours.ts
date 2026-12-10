// src/report/pages/sun-hours.ts
// Sheet 7: direct sun hours on the chosen day over the plan, and the facade radiation rose.
import { FACADE_LABELS } from '../../analysis/facade-radiation';
import { facadeNote } from '../../analysis/tool-notes';
import { FACADE, SUN_HOURS, ensureFacade, ensureSunHours, sunHoursLocal, sunHoursOnSite } from '../analyses';
import { facadeRose } from '../charts';
import { barRow, kvRows, legendRow, noteBlock, panel, rampBar, rect } from '../draw';
import { txt } from '../font';
import { contextBounds, makeViewport } from '../geom';
import { drawBaseMap, drawMapBox, drawMapEdge, drawNorthArrow, drawRaster, drawScaleBar } from '../maps';
import { registerReportPage } from '../registry';
import { C, FACADE_STOPS, SUN_HOUR_COLORS } from '../style';
import { BODY, GAP, dateLabel, mapTitle, noteText, num, withOpacity } from './shared';

/** The app's steps: under 0.5 h, 0.5–2, 2–4, 4–6, 6–8, 8–10, 10 or more. */
const STEPS = [0.5, 2, 4, 6, 8, 10];
const classOf = (v: number): number => STEPS.filter((s) => v >= s).length;
const STEP_LABELS = ['under 0.5 h', '0.5 to 2 h', '2 to 4 h', '4 to 6 h', '6 to 8 h', '8 to 10 h', '10 h or more'];

registerReportPage({
  id: 'sun-hours',
  order: 700,
  title: 'Sun hours and facade sunlight',
  sources: ['overture-buildings'],
  prepare(ctx) {
    ensureSunHours(ctx);
    ensureFacade(ctx);
  },
  render(ctx, doc) {
    const { model } = ctx;
    const mapW = 150;
    const vp = makeViewport({ x: BODY.x, y: BODY.y, w: mapW, h: BODY.h }, contextBounds(model), { pad: 3 });
    drawMapBox(doc, vp);
    drawBaseMap(doc, model, vp, { buildings: 'none' });
    const grid = ctx.result(SUN_HOURS);
    const g = grid ? sunHoursLocal(grid, model.origin) : null;
    if (g) withOpacity(doc, 0.7, () => drawRaster(doc, vp, g, classOf, SUN_HOUR_COLORS));
    drawBaseMap(doc, model, vp, { landuse: false, green: false, water: false, roads: false, buildings: 'map', buildingFill: '#efece6', site: true });
    mapTitle(doc, vp, `Direct sun hours, ${dateLabel(ctx.dateIso)}`);
    drawNorthArrow(doc, vp);
    drawScaleBar(doc, vp);
    const maxH = g?.maxPossible ?? 12;
    const shown = STEP_LABELS.map((label, i) => ({ label, color: SUN_HOUR_COLORS[i]!, from: [0, ...STEPS][i]! })).filter((s) => s.from < maxH);
    const lgH = 5 + Math.ceil(shown.length / 2) * 4;
    rect(doc, { x: vp.x + vp.w - 61, y: vp.y + vp.h - lgH - 3, w: 58, h: lgH }, '#fbfaf7', C.linePanel, 0.15, 1.2);
    legendRow(doc, shown.map((s) => ({ label: s.label, color: s.color })), vp.x + vp.w - 58.5, vp.y + vp.h - lgH + 1.6, vp.x + vp.w - 4);
    drawMapEdge(doc, vp);

    const rx = BODY.x + mapW + GAP;
    const rw = BODY.w - mapW - GAP;

    // Sun hours on the open ground.
    const stats = sunHoursOnSite(ctx);
    const h1 = 66;
    const p1 = panel(doc, { x: rx, y: BODY.y, w: rw, h: h1 }, 'Direct sun on the open ground of the site');
    if (stats) {
      kvRows(
        doc,
        p1.x,
        p1.y + 2.6,
        p1.w,
        [
          ['Daylight that day', `${num(stats.maxPossible, 1)} h`],
          ['Mean direct sun', `${num(stats.mean, 1)} h`],
          ['Least / most', `${num(stats.min, 1)} h / ${num(stats.max, 1)} h`],
        ],
        { size: 6.4, rowH: 5 },
      );
      let yy = p1.y + 22;
      const labels = ['under 2 h', '2 to 4 h', '4 to 6 h', '6 h or more'];
      const colors = [SUN_HOUR_COLORS[1]!, SUN_HOUR_COLORS[2]!, SUN_HOUR_COLORS[4]!, SUN_HOUR_COLORS[5]!];
      stats.bands.forEach((share, i) => {
        yy = barRow(doc, p1.x, yy, p1.w, labels[i]!, `${num(share * 100)} %`, share, colors[i]!, { gap: 7.6 });
      });
    } else {
      txt(doc, 'The site has no open ground to measure.', p1.x, p1.y + 5, { size: 6.2, color: C.muted });
    }

    // Facade rose.
    const y2 = BODY.y + h1 + GAP;
    const p2 = panel(doc, { x: rx, y: y2, w: rw, h: BODY.y + BODY.h - y2 }, `Facade sunlight, ${dateLabel(ctx.dateIso)}`);
    const f = ctx.result(FACADE);
    if (!f || f.rose.totalKwh <= 0) {
      txt(doc, 'There are no buildings on the site.', p2.x, p2.y + 5, { size: 6.2, color: C.muted });
    } else {
      const cx = p2.x + 25;
      const cy = p2.y + 27;
      facadeRose(doc, cx, cy, 20, f.rose.kwhPerM2, 5);
      const k = f.rose.kwhPerM2;
      let best = 0;
      let worst = 0;
      k.forEach((v, i) => {
        if (v > (k[best] ?? 0)) best = i;
        if (v < (k[worst] ?? 0)) worst = i;
      });
      kvRows(
        doc,
        p2.x + 54,
        p2.y + 10,
        p2.w - 54,
        [
          ['Sunniest wall', `${FACADE_LABELS[best]} · ${num(k[best] ?? 0, 1)}`],
          ['Dimmest wall', `${FACADE_LABELS[worst]} · ${num(k[worst] ?? 0, 1)}`],
          ['Mean over all walls', num(f.rose.meanKwhPerM2, 1)],
          ['All walls, per day', `${num(f.rose.totalKwh)} kWh`],
        ],
        { size: 5.8, rowH: 5 },
      );
      txt(doc, 'kWh/m2 on a wall, clear sky', p2.x + 54, p2.y + 34, { size: 4.8, color: C.muted });
      rampBar(doc, p2.x, p2.y + 52, p2.w, FACADE_STOPS, ['0', '5 kWh/m2']);
      const dn = noteText(facadeNote(f.rose));
      if (dn) noteBlock(doc, p2.x, p2.y + 63, p2.w, 'Design note', dn, { maxLines: 5 });
    }
    return { scale: vp.scaleLabel };
  },
});
