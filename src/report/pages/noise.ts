// src/report/pages/noise.ts
// Sheet 10: an estimate of daytime street noise on the open ground of the site, from road class
// and distance only.
import { NOISE_LOUD, NOISE_QUIET } from '../../analysis/noise';
import { noiseNote, roadClassKey } from '../../analysis/tool-notes';
import { translateIn } from '../../i18n/index';
import { NOISE, NOISE_GRID, ensureNoise } from '../analyses';
import { barRow, hint, kvRows, noteBlock, panel, rampBar, rect } from '../draw';
import { contextBounds, makeViewport } from '../geom';
import { drawBaseMap, drawMapBox, drawMapEdge, drawNorthArrow, drawScaleBar, drawValueGrid } from '../maps';
import { registerReportPage } from '../registry';
import { C, NOISE_STOPS, ramp } from '../style';
import { BODY, GAP, mapTitle, noteText, num } from './shared';

registerReportPage({
  id: 'noise',
  order: 1000,
  title: 'Street noise (estimate)',
  sources: ['overture-transportation'],
  prepare: ensureNoise,
  availability: (ctx) =>
    (ctx.result(NOISE)?.points ?? 0) > 0
      ? true
      : {
          reason: 'The site has no open ground to measure.',
          hint: 'Noise is estimated on ground inside the site that no building covers. Draw a site that includes some, then make the report again.',
        },
  render(ctx, doc) {
    const { model } = ctx;
    const noise = ctx.result(NOISE)!;
    const mapW = 150;
    const vp = makeViewport({ x: BODY.x, y: BODY.y, w: mapW, h: BODY.h }, contextBounds(model), { pad: 3 });
    drawMapBox(doc, vp);
    drawBaseMap(doc, model, vp, { buildings: 'map', buildingFill: '#e7e3da' });
    const grid = ctx.result(NOISE_GRID);
    if (grid) drawValueGrid(doc, vp, grid, (v) => ramp(NOISE_STOPS, v));
    drawBaseMap(doc, model, vp, { landuse: false, green: false, water: false, roads: false, buildings: 'none', site: true });
    mapTitle(doc, vp, 'Estimated street noise, dB(A)');
    drawNorthArrow(doc, vp);
    drawScaleBar(doc, vp);
    rect(doc, { x: vp.x + vp.w - 55, y: vp.y + vp.h - 17, w: 52, h: 14 }, '#fbfaf7', C.linePanel, 0.15, 1.2);
    rampBar(doc, vp.x + vp.w - 52.5, vp.y + vp.h - 14, 47, NOISE_STOPS, ['45', '75 dB(A)']);
    drawMapEdge(doc, vp);

    const rx = BODY.x + mapW + GAP;
    const rw = BODY.w - mapW - GAP;
    const db = (v: number) => `${num(v)} dB(A)`;
    const rows: Array<[string, string]> = [
      ['Mean on open ground', db(noise.mean)],
      ['Quietest to loudest', `${num(noise.min)} to ${num(noise.max)} dB(A)`],
    ];
    if (noise.loudestClass) {
      rows.push(['Loudest road class', translateIn('en', roadClassKey(noise.loudestClass))]);
    }
    rows.push(['Points measured', num(noise.points)]);
    const h1 = 84;
    const p1 = panel(doc, { x: rx, y: BODY.y, w: rw, h: h1 }, 'Noise on the open ground of the site');
    let yy = kvRows(doc, p1.x, p1.y + 2.6, p1.w, rows, { rowH: 5 }) + 1.5;
    yy = barRow(doc, p1.x, yy, p1.w, `Quiet (below ${NOISE_QUIET} dB(A))`, `${num(noise.bands.quiet * 100)} %`, noise.bands.quiet, '#b9c4a6', { gap: 7.4 });
    yy = barRow(doc, p1.x, yy, p1.w, `Moderate (${NOISE_QUIET} to ${NOISE_LOUD})`, `${num(noise.bands.moderate * 100)} %`, noise.bands.moderate, C.apricot, { gap: 7.4 });
    yy = barRow(doc, p1.x, yy, p1.w, `Loud (${NOISE_LOUD} and above)`, `${num(noise.bands.loud * 100)} %`, noise.bands.loud, C.clay, { gap: 7.4 });
    const nn = noteText(noiseNote(noise));
    if (nn) noteBlock(doc, p1.x, yy, p1.w, 'Design note', nn, { maxLines: 4 });

    const y2 = BODY.y + h1 + GAP;
    const p2 = panel(doc, { x: rx, y: y2, w: rw, h: 40 }, 'What this estimate is');
    hint(
      doc,
      'A quick estimate, not a noise map. Each road gets a typical daytime level for its class at 10 m, ' +
        'falling with distance from the road, and the levels of all roads add up on top of a 40 dB(A) background. ' +
        'Traffic counts, speeds, road surface, and screening by buildings and walls are not modelled. ' +
        'Use it to compare parts of the site, and measure or model on site before design decisions.',
      p2.x,
      p2.y + 3,
      p2.w,
      { size: 5.8 },
    );
    return { scale: vp.scaleLabel };
  },
});
