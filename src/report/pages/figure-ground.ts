// src/report/pages/figure-ground.ts
// Sheet 3: the figure-ground plan (buildings solid on white), solid and void shares, land cover on
// the plan and the building use table.
import { bar, legendRow, panel, rect, table } from '../draw';
import { txt } from '../font';
import { clipRing, contextBounds, makeViewport, type Bounds } from '../geom';
import { drawBaseMap, drawMapBox, drawMapEdge, drawNorthArrow, drawScaleBar } from '../maps';
import { registerReportPage } from '../registry';
import { C } from '../style';
import { wgs84ToLocalMeters } from '../../geo/projection';
import type { SiteModel } from '../../model/types';
import { BODY, GAP, mapTitle, num, pct } from './shared';

function ringArea(ring: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j]![0] + ring[i]![0]) * (ring[i]![1] - ring[j]![1]);
  }
  return Math.abs(a / 2);
}

/** Area in m2 of the polygons of the features that falls inside the bounds (holes subtracted). */
export function areaWithin(features: GeoJSON.Feature[] | undefined, model: SiteModel, b: Bounds): number {
  const box: [number, number, number, number] = [b.minX, b.minY, b.maxX, b.maxY];
  let total = 0;
  for (const f of features ?? []) {
    const g = f.geometry;
    const polys: GeoJSON.Position[][][] =
      g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) {
      poly.forEach((ring, i) => {
        const pts = ring.map((p) => wgs84ToLocalMeters(p[0] ?? 0, p[1] ?? 0, model.origin));
        const a = ringArea(clipRing(pts, box));
        total += i === 0 ? a : -a;
      });
    }
  }
  return Math.max(0, total);
}

registerReportPage({
  id: 'figure-ground',
  order: 300,
  title: 'Figure-ground, land use and building types',
  sources: ['overture-buildings', 'overture-base'],
  render(ctx, doc) {
    const { model, metrics } = ctx;
    const mapW = 178;
    const vp = makeViewport({ x: BODY.x, y: BODY.y, w: mapW, h: BODY.h }, contextBounds(model), { pad: 3 });
    drawMapBox(doc, vp, C.paper);
    drawBaseMap(doc, model, vp, { landuse: false, green: false, water: false, roads: false, buildings: 'solid', site: true });
    mapTitle(doc, vp, 'Figure-ground plan');
    drawNorthArrow(doc, vp);
    drawScaleBar(doc, vp);
    rect(doc, { x: vp.x + vp.w - 36, y: vp.y + vp.h - 11, w: 33, h: 8.4 }, '#fbfaf7', C.linePanel, 0.15, 1.2);
    legendRow(
      doc,
      [
        { label: 'Buildings', color: C.fg },
        { label: 'Site', color: C.site, shape: 'outline' },
      ],
      vp.x + vp.w - 34,
      vp.y + vp.h - 5.6,
      vp.x + vp.w - 3,
    );
    drawMapEdge(doc, vp);

    const rx = BODY.x + mapW + GAP;
    const rw = BODY.w - mapW - GAP;

    // Solid and void.
    const bounds = contextBounds(model);
    const planArea = (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY);
    const built = areaWithin(model.layers.building, model, bounds);
    const green = areaWithin(model.layers.green, model, bounds);
    const water = areaWithin(model.layers.water, model, bounds);
    const h1 = 50;
    const p1 = panel(doc, { x: rx, y: BODY.y, w: rw, h: h1 }, 'Solid and void');
    let yy = p1.y + 3;
    const rows: Array<[string, number, string]> = [
      ['Built, on the site', metrics.footprintCoverage_pct / 100, C.clay],
      ['Built, on this plan', planArea > 0 ? built / planArea : 0, C.clay],
      ['Green space, on this plan', planArea > 0 ? green / planArea : 0, '#7fa377'],
      ['Water, on this plan', planArea > 0 ? water / planArea : 0, '#7aa9c9'],
    ];
    for (const [label, share, color] of rows) {
      txt(doc, label, p1.x, yy, { size: 6.4 });
      txt(doc, pct(share, share < 0.1 ? 1 : 0), p1.x + p1.w, yy, { size: 6.4, weight: 'medium', align: 'right' });
      bar(doc, p1.x, yy + 1.5, p1.w, share, color);
      yy += 8.2;
    }
    txt(doc, `Plan area ${num(planArea / 10000, 1)} ha (the site and its context).`, p1.x, yy - 1, { size: 5.2, color: C.muted });

    // Use table.
    const y2 = BODY.y + h1 + GAP;
    const useRows = Math.min(9, metrics.useBreakdown.length);
    const p2 = panel(doc, { x: rx, y: y2, w: rw, h: Math.min(BODY.y + BODY.h - y2, 18 + useRows * 5.2) }, 'Building use');
    const tw = p2.w;
    const rowsU = metrics.useBreakdown.slice(0, 9).map((u) => [
      `${u.use.charAt(0).toUpperCase()}${u.use.slice(1)}`,
      num(u.count),
      num(u.footprintArea_m2),
      `${num(u.pct)} %`,
    ]);
    table(
      doc,
      p2.x,
      p2.y + 3,
      [
        { label: 'Use', w: tw - 54 },
        { label: 'Buildings', w: 16, align: 'right' },
        { label: 'Footprint m2', w: 24, align: 'right' },
        { label: 'Share', w: 14, align: 'right' },
      ],
      rowsU,
      { rowH: 5.2, size: 6.2 },
    );
    return { scale: vp.scaleLabel };
  },
});
