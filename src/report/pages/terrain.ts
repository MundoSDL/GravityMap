// src/report/pages/terrain.ts
// Sheet 5: contours and slope classes on the site plan, with elevation figures.
import {
  bboxToLocalBounds,
  computeHornSlopeGrid,
  generateElevationContours,
  type ContourProps,
} from '../../analysis/terrain';
import { barRow, kvRows, legendRow, panel } from '../draw';
import { txt } from '../font';
import { contextBounds, drawFeature, drawFeatureLines, fillColor, makeViewport, strokeColor } from '../geom';
import { terrainGridOf } from '../findings';
import { drawBaseMap, drawMapBox, drawMapEdge, drawNorthArrow, drawScaleBar } from '../maps';
import { registerReportPage } from '../registry';
import { C, SLOPE_COLORS } from '../style';
import { wgs84ToLocalMeters } from '../../geo/projection';
import { BODY, GAP, mapTitle, num } from './shared';

const SLOPE_LABELS = [
  ['Flat', '0 to 5°'],
  ['Gentle', '5 to 15°'],
  ['Moderate', '15 to 30°'],
  ['Steep', 'over 30°'],
] as const;

registerReportPage({
  id: 'terrain',
  order: 500,
  title: 'Terrain: contours and slope',
  sources: ['aws-terrarium'],
  availability: (ctx) =>
    terrainGridOf(ctx)
      ? true
      : {
          reason: 'No terrain was loaded.',
          hint: 'Open the Analysis tab, choose Terrain and load the terrain for the site. Then make the report again.',
        },
  render(ctx, doc) {
    const { model } = ctx;
    const terrain = ctx.input.terrain;
    const grid = terrainGridOf(ctx)!;
    const mapW = 178;
    const vp = makeViewport({ x: BODY.x, y: BODY.y, w: mapW, h: BODY.h }, contextBounds(model), { pad: 3 });
    drawMapBox(doc, vp);

    // Slope classes under everything else.
    const classIndex: Record<string, number> = { flat: 0, gentle: 1, moderate: 2, steep: 3 };
    for (const sp of terrain?.slopePolygons ?? []) {
      const i = classIndex[sp.properties?.slopeClass ?? 'flat'] ?? 0;
      fillColor(doc, SLOPE_COLORS[i]!);
      drawFeature(doc, sp.geometry, model.origin, vp, 'F');
    }
    drawBaseMap(doc, model, vp, {
      landuse: false,
      green: false,
      water: false,
      roads: false,
      buildings: 'map',
      buildingFill: '#e7e3da',
      site: true,
    });

    const contours =
      terrain?.contours && terrain.contours.length > 0
        ? terrain.contours
        : model.layers.contour && model.layers.contour.length > 0
          ? (model.layers.contour as GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString, ContourProps>[])
          : generateElevationContours(
              grid,
              model.origin,
              bboxToLocalBounds([grid.bbox[0], grid.bbox[1], grid.bbox[2], grid.bbox[3]], model.origin),
              2,
            );
    for (const c of contours) {
      const isIndex = Boolean(c.properties?.isIndex);
      strokeColor(doc, isIndex ? C.contourIndex : C.contour);
      doc.setLineWidth(isIndex ? 0.3 : 0.12);
      drawFeatureLines(doc, c.geometry, model.origin, vp);
    }
    // Labels on index contours, at the middle vertex when it lies well inside the plan.
    for (const c of contours) {
      if (!c.properties?.isIndex || !c.geometry) continue;
      const line = c.geometry.type === 'LineString' ? c.geometry.coordinates : c.geometry.coordinates[0];
      if (!line || line.length < 2) continue;
      const mid = line[Math.floor(line.length / 2)]!;
      const [lx, ly] = wgs84ToLocalMeters(mid[0] ?? 0, mid[1] ?? 0, model.origin);
      const [px, py] = vp.pt(lx, ly);
      if (px < vp.x + 8 || px > vp.x + vp.w - 8 || py < vp.y + 12 || py > vp.y + vp.h - 8) continue;
      fillColor(doc, '#fbfaf7');
      doc.rect(px - 4, py - 1.6, 8, 3, 'F');
      txt(doc, c.properties.label ?? `${c.properties.elevation_m} m`, px, py + 0.6, {
        size: 4.6,
        color: C.contourIndex,
        align: 'center',
      });
    }
    mapTitle(doc, vp, 'Contours and slope');
    drawNorthArrow(doc, vp);
    drawScaleBar(doc, vp);
    legendRow(
      doc,
      [
        ...SLOPE_LABELS.map(([n], i) => ({ label: n, color: SLOPE_COLORS[i]! })),
        { label: 'Contour', color: C.contour, shape: 'line' as const },
        { label: 'Index contour', color: C.contourIndex, shape: 'line' as const },
      ],
      vp.x + 3,
      vp.y + vp.h - 20,
      vp.x + vp.w - 60,
    );
    drawMapEdge(doc, vp);

    // Figures.
    const rx = BODY.x + mapW + GAP;
    const rw = BODY.w - mapW - GAP;
    const meanDeg = grid.meanSlope_deg ?? 0;
    const elevs = [...new Set(contours.map((c) => c.properties?.elevation_m).filter((v): v is number => typeof v === 'number'))].sort((a, b) => a - b);
    let gap = Infinity;
    for (let i = 1; i < elevs.length; i++) gap = Math.min(gap, elevs[i]! - elevs[i - 1]!);
    const rows: Array<[string, string]> = [
      ['Lowest ground', `${num(grid.minElevation_m, 1)} m`],
      ['Highest ground', `${num(grid.maxElevation_m, 1)} m`],
      ['Mean elevation', `${num(grid.meanElevation_m, 1)} m`],
      ['Fall across the plan', `${num(grid.maxElevation_m - grid.minElevation_m, 1)} m`],
      ['Mean slope', `${num(meanDeg, 1)}° (${num(Math.tan((meanDeg * Math.PI) / 180) * 100, 1)} %)`],
      ['Contour interval', Number.isFinite(gap) ? `${num(gap, 1)} m` : 'n/a'],
      ['Grid cell size', `${num(grid.cellSize_m, 1)} m`],
    ];
    const h1 = 10.5 + rows.length * 5.4;
    const p1 = panel(doc, { x: rx, y: BODY.y, w: rw, h: h1 }, 'Elevation (above sea level)');
    kvRows(doc, p1.x, p1.y + 2.6, p1.w, rows);

    const y2 = BODY.y + h1 + GAP;
    const p2 = panel(doc, { x: rx, y: y2, w: rw, h: 68 }, 'Slope classes (share of the plan)');
    const dist = terrain?.slopeClassDistribution ?? computeHornSlopeGrid(grid).distribution;
    const shares = [dist.flatPct, dist.gentlePct, dist.moderatePct, dist.steepPct];
    let yy = p2.y + 3.5;
    SLOPE_LABELS.forEach(([name, range], i) => {
      yy = barRow(doc, p2.x, yy, p2.w, `${name}, ${range}`, `${num(shares[i] ?? 0, 1)} %`, (shares[i] ?? 0) / 100, i === 0 ? '#7fa377' : SLOPE_COLORS[i]!, { gap: 8.6 });
    });
    txt(doc, "Slope by Horn's method on the elevation grid.", p2.x, p2.y + p2.h - 0.5, { size: 4.8, color: C.muted });
    return { scale: vp.scaleLabel };
  },
});
