// src/report/pages/sun-shadows.ts
// Sheet 6: the sun path over the year and the shadows the buildings cast at 09:00, 12:00 and
// 15:00 on the summer solstice, the equinox and the winter solstice.
import { computeSolarPosition, computeSunPathDiagramData, localTimeToUtcDate } from '../../analysis/sun';
import { computeSiteShadows } from '../../analysis/sun-shadows';
import type { BuildingProps } from '../../model/types';
import { sunPathDiagram } from '../charts';
import { legendRow, panel, rect, table } from '../draw';
import { txt } from '../font';
import { fillColor, makeViewport, siteBounds, drawFeature } from '../geom';
import { drawBaseMap, drawMapBox, drawMapEdge, drawSiteOutline } from '../maps';
import { registerReportPage } from '../registry';
import { C } from '../style';
import { BODY, GAP, clock, dayMonth, withOpacity } from './shared';

const HOURS = [9, 12, 15];

registerReportPage({
  id: 'sun-shadows',
  order: 600,
  title: 'Sun path and seasonal shadows',
  sources: ['overture-buildings'],
  render(ctx, doc) {
    const { model, metrics, year } = ctx;
    const { lat, lon } = model.origin;
    const leftW = 96;

    // Sun path.
    const diagram = computeSunPathDiagramData(lat, lon, year, 6, 21, 12 * 60);
    const h1 = 104;
    const p1 = panel(doc, { x: BODY.x, y: BODY.y, w: leftW, h: h1 }, `Sun path, ${diagram.ianaTimezone}`);
    sunPathDiagram(doc, p1.x + p1.w / 2, p1.y + 42, 38, diagram);
    legendRow(
      doc,
      [
        { label: dayMonth(diagram.tracks.summerSolstice.dateIso), color: C.clay, shape: 'line' },
        { label: dayMonth(diagram.tracks.equinox.dateIso), color: C.apricot, shape: 'line' },
        { label: dayMonth(diagram.tracks.winterSolstice.dateIso), color: C.umber, shape: 'line' },
      ],
      p1.x + 4,
      p1.y + h1 - 18,
      p1.x + p1.w,
    );
    txt(doc, 'Stereographic view from above: north at the top, the centre is straight overhead.', p1.x, p1.y + h1 - 10, {
      size: 4.8,
      color: C.muted,
      maxWidth: p1.w,
    });

    // Sun angles table.
    const y2 = BODY.y + h1 + GAP;
    const p2 = panel(doc, { x: BODY.x, y: y2, w: leftW, h: BODY.y + BODY.h - y2 }, 'Sun height and bearing');
    const cell = (v: { alt: number; az: number }) => (v.alt > 0 ? `${Math.round(v.alt)}° · ${Math.round(v.az)}°` : 'below horizon');
    table(
      doc,
      p2.x,
      p2.y + 3,
      [
        { label: 'Date', w: 24 },
        ...HOURS.map((h) => ({ label: clock(h * 60), w: 21.8, align: 'right' as const })),
      ],
      metrics.solsticeSunTable.map((r) => [dayMonth(r.dateISO), cell(r.h09), cell(r.h12), cell(r.h15)]),
      { rowH: 5.6, size: 6.2 },
    );
    txt(doc, 'Height above the horizon · bearing from north, local time.', p2.x, p2.y + p2.h - 0.5, {
      size: 4.8,
      color: C.muted,
    });

    // 3 x 3 shadows.
    const gx = BODY.x + leftW + GAP;
    const gw = BODY.w - leftW - GAP;
    const cw = (gw - 2 * GAP) / 3;
    const ch = (BODY.h - 2 * GAP) / 3;
    const buildings = (model.layers.building ?? []) as Array<
      GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
    >;
    const bounds = siteBounds(model, 30);
    let scale = '';
    metrics.solsticeSunTable.forEach((row, r) => {
      const [yy, mm, dd] = row.dateISO.split('-').map(Number);
      HOURS.forEach((hour, c) => {
        const box = { x: gx + c * (cw + GAP), y: BODY.y + r * (ch + GAP), w: cw, h: ch };
        const vp = makeViewport(box, bounds, { pad: 2 });
        scale = vp.scaleLabel;
        drawMapBox(doc, vp);
        drawBaseMap(doc, model, vp, { buildings: 'none' });
        const { utcDate } = localTimeToUtcDate(yy ?? year, mm ?? 6, dd ?? 21, hour, 0, lat, lon);
        const pos = computeSolarPosition(utcDate, lat, lon);
        if (pos.isDaylight && buildings.length > 0) {
          const shadows = computeSiteShadows(buildings, model.boundary, model.origin, model.contextBuffer_m, pos.altitude_rad, pos.bearing_rad);
          withOpacity(doc, 0.5, () => {
            fillColor(doc, '#4a4a4a');
            for (const s of shadows) drawFeature(doc, s.geometry, model.origin, vp, 'F');
          });
        }
        drawBaseMap(doc, model, vp, { landuse: false, green: false, water: false, roads: false, buildings: 'map', site: false });
        drawSiteOutline(doc, model, vp, C.site, 0.35);
        // Label card.
        const label = `${dayMonth(row.dateISO)}  ·  ${clock(hour * 60)}`;
        rect(doc, { x: box.x + 2, y: box.y + 2, w: 30, h: 5.4 }, '#fbfaf7', C.linePanel, 0.12, 1);
        txt(doc, label, box.x + 3.6, box.y + 5.7, { size: 5, weight: 'medium' });
        if (pos.isDaylight) {
          txt(doc, `sun ${Math.round(pos.altitude_deg)}° high`, box.x + box.w - 2.4, box.y + box.h - 2.2, { size: 4.6, color: C.muted, align: 'right' });
        } else {
          txt(doc, 'Sun below the horizon', box.x + box.w / 2, box.y + box.h / 2, { size: 5.4, color: C.muted, align: 'center' });
        }
        drawMapEdge(doc, vp);
      });
    });
    return { scale };
  },
});
