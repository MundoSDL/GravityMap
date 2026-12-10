// src/report/maps.ts
// Plan drawing for the report in the app's own map colours: land use, green, water, streets,
// buildings and the site outline, plus the north arrow and scale bar.
import { wgs84ToLocalMeters } from '../geo/projection';
import type { RoadProps, SiteModel } from '../model/types';
import { rect } from './draw';
import { txt } from './font';
import {
  drawFeature,
  drawFeatureLines,
  drawRing,
  fillColor,
  strokeColor,
  type Viewport,
} from './geom';
import { C, type RGB } from './style';
import type { PdfDoc } from './types';

export interface BaseMapOptions {
  landuse?: boolean;
  green?: boolean;
  water?: boolean;
  roads?: boolean;
  /** Buildings: the app's stone fill, a solid ink fill (figure-ground), or none. */
  buildings?: 'map' | 'solid' | 'none';
  buildingFill?: string;
  site?: boolean;
  /** Fill for the box behind the map. */
  background?: string;
}

/** Road widths in metres when the data gives none, by class. */
const ROAD_W: Record<string, number> = {
  motorway: 14,
  primary: 11,
  secondary: 9,
  tertiary: 8,
  residential: 6,
  service: 4,
  path: 1.5,
  cycleway: 2,
  footway: 1.5,
  rail: 3,
  tram: 3,
  subway: 3,
  other: 4,
};

export function drawMapBox(doc: PdfDoc, vp: Viewport, fill: string = C.canvas): void {
  rect(doc, vp, fill, null);
}

/** The thin outline over the map's edge, drawn last so clipped shapes end cleanly. */
export function drawMapEdge(doc: PdfDoc, vp: Viewport): void {
  rect(doc, vp, null, C.linePanel, 0.25, 1);
}

export function drawBaseMap(doc: PdfDoc, model: SiteModel, vp: Viewport, o: BaseMapOptions = {}): void {
  const { origin } = model;
  doc.setLineJoin('round');
  doc.setLineCap('round');
  if (o.landuse !== false) {
    fillColor(doc, C.landuse);
    for (const f of model.layers.landuse ?? []) drawFeature(doc, f.geometry, origin, vp, 'F');
  }
  if (o.green !== false) {
    fillColor(doc, C.green);
    for (const f of model.layers.green ?? []) drawFeature(doc, f.geometry, origin, vp, 'F');
  }
  if (o.water !== false) {
    fillColor(doc, C.water);
    for (const f of model.layers.water ?? []) drawFeature(doc, f.geometry, origin, vp, 'F');
    strokeColor(doc, C.water);
    doc.setLineWidth(Math.max(0.2, 3 * vp.mmPerM));
    for (const f of model.layers.waterway ?? []) drawFeatureLines(doc, f.geometry, origin, vp);
  }
  if (o.roads !== false) drawRoads(doc, model, vp);
  if (o.buildings !== 'none') {
    const solid = o.buildings === 'solid';
    fillColor(doc, o.buildingFill ?? (solid ? C.fg : C.building));
    strokeColor(doc, solid ? C.fg : C.buildingStroke);
    doc.setLineWidth(solid ? 0.05 : 0.1);
    for (const f of model.layers.building ?? []) {
      drawFeature(doc, f.geometry, origin, vp, solid ? 'F' : 'FD');
    }
  }
  if (o.site) drawSiteOutline(doc, model, vp);
}

export function drawRoads(doc: PdfDoc, model: SiteModel, vp: Viewport): void {
  const lines = (model.layers.road ?? []) as Array<GeoJSON.Feature<GeoJSON.Geometry, RoadProps>>;
  const widthOf = (f: GeoJSON.Feature<GeoJSON.Geometry, RoadProps>) =>
    f.properties?.width_m || ROAD_W[f.properties?.class ?? 'other'] || 4;
  strokeColor(doc, C.roadCasing);
  for (const f of lines) {
    doc.setLineWidth(Math.max(0.16, (widthOf(f) + 1.4) * vp.mmPerM));
    drawFeatureLines(doc, f.geometry, model.origin, vp);
  }
  strokeColor(doc, C.roadFill);
  for (const f of lines) {
    doc.setLineWidth(Math.max(0.08, widthOf(f) * vp.mmPerM));
    drawFeatureLines(doc, f.geometry, model.origin, vp);
  }
}

export function drawSiteOutline(doc: PdfDoc, model: SiteModel, vp: Viewport, color: string = C.site, lw = 0.45): void {
  strokeColor(doc, color);
  doc.setLineWidth(lw);
  drawFeature(doc, model.boundary.geometry, model.origin, vp, 'S');
}

/** The site's centre in local metres. */
export function siteCentre(model: SiteModel): [number, number] {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const p of model.boundary.geometry?.coordinates[0] ?? []) {
    const [x, y] = wgs84ToLocalMeters(p[0] ?? 0, p[1] ?? 0, model.origin);
    sx += x;
    sy += y;
    n += 1;
  }
  return n ? [sx / n, sy / n] : [0, 0];
}

export function drawNorthArrow(doc: PdfDoc, vp: Viewport): void {
  const nx = vp.x + vp.w - 7.5;
  const ny = vp.y + 9.5;
  rect(doc, { x: nx - 5, y: ny - 7.2, w: 10, h: 13.4 }, '#fbfaf7', C.linePanel, 0.15, 1.2);
  fillColor(doc, C.fg);
  drawRing(
    doc,
    [
      [nx, ny - 4.4],
      [nx + 1.9, ny + 3.4],
      [nx, ny + 1.9],
      [nx - 1.9, ny + 3.4],
    ],
    'F',
  );
  txt(doc, 'N', nx, ny + 5.3, { size: 5.2, weight: 'medium', align: 'center' });
}

const BAR_CHOICES = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

export function drawScaleBar(doc: PdfDoc, vp: Viewport): void {
  const target = 22 / vp.mmPerM;
  const metres = BAR_CHOICES.find((m) => m >= target) ?? 1000;
  const wMm = metres * vp.mmPerM;
  const label = metres >= 1000 ? `${metres / 1000} km` : `${metres} m`;
  const x = vp.x + 3;
  const y = vp.y + vp.h - 3;
  rect(doc, { x: x - 1.6, y: y - 7, w: wMm + 3.2 + 12, h: 9.6 }, '#fbfaf7', C.linePanel, 0.15, 1.2);
  fillColor(doc, C.fg);
  doc.rect(x, y - 2.2, wMm / 2, 1.2, 'F');
  strokeColor(doc, C.fg);
  doc.setLineWidth(0.15);
  doc.rect(x + wMm / 2, y - 2.2, wMm / 2, 1.2, 'S');
  txt(doc, '0', x, y - 3.2, { size: 4.8, color: C.muted });
  txt(doc, label, x + wMm, y - 3.2, { size: 4.8, color: C.muted, align: 'center' });
  txt(doc, vp.scaleLabel, x + wMm + 2.4, y - 0.6, { size: 4.8, color: C.muted });
}

function fillRect(doc: PdfDoc, vp: Viewport, x0: number, y0: number, x1: number, y1: number): void {
  const [bx0, by0, bx1, by1] = vp.inner(0.3);
  const ax = Math.max(bx0, Math.min(x0, x1));
  const bx = Math.min(bx1, Math.max(x0, x1));
  const ay = Math.max(by0, Math.min(y0, y1));
  const by = Math.min(by1, Math.max(y0, y1));
  if (bx > ax && by > ay) doc.rect(ax, ay, bx - ax + 0.04, by - ay + 0.04, 'F');
}

/** A grid of square cells centred on local points, coloured by value. */
export function drawValueGrid(
  doc: PdfDoc,
  vp: Viewport,
  grid: { step: number; cells: Array<{ x: number; y: number; value: number }> },
  colorOf: (v: number) => RGB,
): void {
  const h = grid.step / 2;
  for (const c of grid.cells) {
    const [x0, y0] = vp.pt(c.x - h, c.y + h);
    const [x1, y1] = vp.pt(c.x + h, c.y - h);
    const col = colorOf(c.value);
    doc.setFillColor(col[0], col[1], col[2]);
    fillRect(doc, vp, x0, y0, x1, y1);
  }
}

/** The sun-hours raster as runs of equal colour, row by row. */
export function drawRaster(
  doc: PdfDoc,
  vp: Viewport,
  g: { minX: number; minY: number; stepX: number; stepY: number; width: number; height: number; values: Float32Array },
  classOf: (v: number) => number,
  colors: readonly string[],
): void {
  for (let j = 0; j < g.height; j++) {
    let i = 0;
    while (i < g.width) {
      const k = classOf(g.values[j * g.width + i] ?? 0);
      let e = i + 1;
      while (e < g.width && classOf(g.values[j * g.width + e] ?? 0) === k) e++;
      fillColor(doc, colors[k] ?? colors[0]!);
      const [x0, y0] = vp.pt(g.minX + i * g.stepX, g.minY + (j + 1) * g.stepY);
      const [x1, y1] = vp.pt(g.minX + e * g.stepX, g.minY + j * g.stepY);
      fillRect(doc, vp, x0, y0, x1, y1);
      i = e;
    }
  }
}
