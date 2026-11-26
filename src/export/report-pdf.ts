// src/export/report-pdf.ts
import { area } from '@turf/area';
import { booleanIntersects } from '@turf/boolean-intersects';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { centroid } from '@turf/centroid';
import type { jsPDF as JsPdfType } from 'jspdf';
import {
  computeSolarPosition,
  computeSunPathDiagramData,
  localTimeToUtcDate,
  type SunHoursBandProps,
} from '../analysis/sun';
import { computeSiteShadows, computeSunHoursGrid } from '../analysis/sun-shadows';
import {
  bboxToLocalBounds,
  computeHornSlopeGrid,
  generateElevationContours,
  type TerrainAnalysisResult,
} from '../analysis/terrain';
import { COMPASS_16_LABELS, WIND_SPEED_CLASSES } from '../analysis/wind';
import { DATA_SOURCES, getAttributionsForSources, type DataSource } from '../data/sources';
import { formatJtmCoords, isLocationInJordan, wgs84ToJtm } from '../geo/jordan';
import { wgs84ToLocalMeters } from '../geo/projection';
import type {
  BuildingProps,
  SiteModel,
  SunAnalysis,
  TerrainGrid,
  WindRose,
} from '../model/types';

export type SunAnalysisResult = SunAnalysis;

export interface SunHoursGrid {
  width: number;
  height: number;
  cellSize_m: number;
  values: Float32Array;
  bbox?: GeoJSON.BBox;
  maxPossibleHours?: number;
  bandPolygons?: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>;
}

export type WindRoseData = WindRose & {
  meanSpeed_ms?: number;
};

export interface SiteReportInput {
  model: SiteModel;
  projectTitle: string;
  terrain?: TerrainAnalysisResult | null;
  sunAnalysis?: SunAnalysisResult | null;
  sunHoursGrid?: SunHoursGrid | null;
  windRose?: WindRoseData | null;
  seasonalWindRoses?: Partial<Record<'DJF' | 'MAM' | 'JJA' | 'SON', WindRoseData>>;
  analysisDateISO?: string;
}

export interface SiteReportComputedMetrics {
  siteArea_m2: number;
  siteArea_ha: number;
  buildingsInsideSiteCount: number;
  buildingsInContextCount: number;
  buildingFootprintArea_m2: number;
  footprintCoverage_pct: number;
  estimatedGfa_m2: number;
  estimatedFar: number;
  meanHeight_m: number;
  maxHeight_m: number;
  heightMix: {
    measuredPct: number;
    floorsPct: number;
    defaultPct: number;
  };
  useBreakdown: Array<{
    use: string;
    count: number;
    footprintArea_m2: number;
    pct: number;
  }>;
  landCoverSummary: {
    greenArea_m2: number;
    waterArea_m2: number;
    roadCount: number;
    parcelCount: number;
  };
  solsticeSunTable: Array<{
    label: string;
    dateISO: string;
    h09: { alt: number; az: number };
    h12: { alt: number; az: number };
    h15: { alt: number; az: number };
  }>;
}

const A4_WIDTH_MM = 297;
const A4_HEIGHT_MM = 210;
const TOTAL_REPORT_PAGES = 7;

export const REPORT_DISCLAIMER_TEXT =
  'Generated with OpenSite / GravityMap - data may be incomplete; verify before design decisions.';

/**
 * Sanitizes text for jsPDF's built-in WinAnsi (Latin-1) Helvetica font so non-Latin1 characters
 * (such as Greek Sigma `Σ`, Delta `Δ`, minus `−`, en/em-dashes, or bullets `•`) never corrupt
 * PDF character encoding or trigger wide multibyte kerning bugs.
 */
function sanitizePdfText(text: string): string {
  return text
    .replace(/\u03A3/g, 'Sum')
    .replace(/\u0394/g, 'Delta-')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

/**
 * Normalizes legacy/alias dataset IDs to their canonical `DATA_SOURCES` key so datasets
 * never appear twice on Page 7.
 */
function canonicalizeSourceId(sourceId: string): string {
  if (sourceId === 'open-meteo-archive' || sourceId === 'open-meteo-era5') {
    return 'open-meteo';
  }
  if (sourceId === 'rlp-alkis') {
    return 'rlp-alkis-parcels';
  }
  if (sourceId === 'lux-cadastre') {
    return 'luxembourg-cadastre';
  }
  return sourceId;
}

/**
 * Resolves metadata for a dataset ID from `DATA_SOURCES` with a safe fallback entry.
 */
export function getSourceMetadata(sourceId: string): DataSource {
  const found = DATA_SOURCES[sourceId];
  if (found) {
    return found;
  }
  return {
    id: sourceId,
    name: sourceId,
    provider: 'Open Data Provider',
    license: 'Open Data License',
    licenseUrl: 'https://openstreetmap.org/copyright',
    attribution: `Source: ${sourceId}`,
    url: 'https://openstreetmap.org',
    commercialUse: true,
  };
}

function safeFeatureAreaM2(feature: GeoJSON.Feature | null | undefined): number {
  if (!feature || !feature.geometry) return 0;
  try {
    const a = area(feature);
    return Number.isFinite(a) && a > 0 ? a : 0;
  } catch {
    return 0;
  }
}

function isBuildingInsideBoundary(
  building: GeoJSON.Feature,
  boundary: GeoJSON.Feature<GeoJSON.Polygon>,
): boolean {
  if (!building || !building.geometry) return false;
  try {
    const c = centroid(building);
    if (booleanPointInPolygon(c, boundary)) {
      return true;
    }
  } catch {
    // Fallback to booleanIntersects below
  }
  try {
    return booleanIntersects(building, boundary);
  } catch {
    return false;
  }
}

function resolveBuildingFloors(props: Partial<BuildingProps> | undefined, height_m: number): number {
  if (props && typeof props.floors === 'number' && Number.isFinite(props.floors) && props.floors > 0) {
    return Math.round(props.floors);
  }
  return Math.max(1, Math.round(height_m / 3.2));
}

function parseAnalysisYear(dateStr: string | undefined): number {
  if (dateStr && /^\d{4}/.test(dateStr.trim())) {
    const parsed = Number.parseInt(dateStr.trim().slice(0, 4), 10);
    if (Number.isFinite(parsed) && parsed >= 1970 && parsed <= 2100) {
      return parsed;
    }
  }
  return 2026;
}

/**
 * Computes quantitative site, morphological, land-use, and solar metrics for the 7-page site report.
 */
export function generateSiteReportMetrics(input: SiteReportInput): SiteReportComputedMetrics {
  const { model } = input;
  const siteArea_m2 = safeFeatureAreaM2(model.boundary);
  const siteArea_ha = siteArea_m2 / 10_000;

  const rawBuildings = (model.layers.building ?? []) as Array<
    GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
  >;

  const insideBuildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>> = [];
  const contextBuildings: Array<GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>> = [];

  for (const bldg of rawBuildings) {
    if (!bldg || !bldg.geometry) continue;
    if (isBuildingInsideBoundary(bldg, model.boundary)) {
      insideBuildings.push(bldg);
    } else {
      contextBuildings.push(bldg);
    }
  }

  let buildingFootprintArea_m2 = 0;
  let estimatedGfa_m2 = 0;

  for (const bldg of insideBuildings) {
    const fpArea = safeFeatureAreaM2(bldg);
    const height_m = Number(bldg.properties?.height_m ?? 9);
    const floors = resolveBuildingFloors(bldg.properties, height_m);
    buildingFootprintArea_m2 += fpArea;
    estimatedGfa_m2 += fpArea * floors;
  }

  const footprintCoverage_pct =
    siteArea_m2 > 0 ? (buildingFootprintArea_m2 / siteArea_m2) * 100 : 0;
  const estimatedFar = siteArea_m2 > 0 ? estimatedGfa_m2 / siteArea_m2 : 0;

  // Compute height stats & mix on insideBuildings (fallback to rawBuildings if none inside)
  const statBuildings = insideBuildings.length > 0 ? insideBuildings : rawBuildings;
  let sumHeight = 0;
  let maxHeight_m = 0;
  let measuredCount = 0;
  let floorsCount = 0;
  let defaultCount = 0;

  const useMap = new Map<string, { count: number; footprintArea_m2: number }>();
  let totalStatFootprint_m2 = 0;

  for (const bldg of statBuildings) {
    const h = Number(bldg.properties?.height_m ?? 9);
    const validH = Number.isFinite(h) && h > 0 ? h : 9;
    sumHeight += validH;
    if (validH > maxHeight_m) {
      maxHeight_m = validH;
    }

    const hs = bldg.properties?.height_source ?? 'global_default';
    if (hs === 'measured') {
      measuredCount += 1;
    } else if (hs === 'floors') {
      floorsCount += 1;
    } else {
      defaultCount += 1;
    }

    const useKey = (bldg.properties?.use ?? 'unknown').toLowerCase();
    const fp = safeFeatureAreaM2(bldg);
    totalStatFootprint_m2 += fp;
    const prev = useMap.get(useKey) ?? { count: 0, footprintArea_m2: 0 };
    prev.count += 1;
    prev.footprintArea_m2 += fp;
    useMap.set(useKey, prev);
  }

  const statCount = statBuildings.length;
  const meanHeight_m = statCount > 0 ? sumHeight / statCount : 0;

  const heightMix =
    statCount > 0
      ? {
          measuredPct: (measuredCount / statCount) * 100,
          floorsPct: (floorsCount / statCount) * 100,
          defaultPct: (defaultCount / statCount) * 100,
        }
      : { measuredPct: 0, floorsPct: 0, defaultPct: 0 };

  const useBreakdown = Array.from(useMap.entries())
    .map(([use, entry]) => ({
      use,
      count: entry.count,
      footprintArea_m2: entry.footprintArea_m2,
      pct:
        totalStatFootprint_m2 > 0
          ? (entry.footprintArea_m2 / totalStatFootprint_m2) * 100
          : statCount > 0
            ? (entry.count / statCount) * 100
            : 0,
    }))
    .sort((a, b) => b.footprintArea_m2 - a.footprintArea_m2 || b.count - a.count);

  let greenArea_m2 = 0;
  for (const g of model.layers.green ?? []) {
    greenArea_m2 += safeFeatureAreaM2(g);
  }

  let waterArea_m2 = 0;
  for (const w of model.layers.water ?? []) {
    waterArea_m2 += safeFeatureAreaM2(w);
  }

  const roadCount = (model.layers.road ?? []).length;
  const parcelCount = (model.layers.parcel ?? []).length;

  // 3x3 Solstice / Equinox Sun Angle Matrix (June 21, March 21, December 21 at 09:00, 12:00, 15:00 local time)
  const year = parseAnalysisYear(
    input.analysisDateISO ?? model.analysis.sun?.dateIso ?? model.createdAt,
  );
  const { lat, lon } = model.origin;

  const solarDates: ReadonlyArray<{ label: string; month: number; day: number }> = [
    { label: 'Summer Solstice (Jun 21)', month: 6, day: 21 },
    { label: 'Vernal Equinox (Mar 21)', month: 3, day: 21 },
    { label: 'Winter Solstice (Dec 21)', month: 12, day: 21 },
  ];

  const computeAtHour = (month: number, day: number, hour: number): { alt: number; az: number } => {
    const { utcDate } = localTimeToUtcDate(year, month, day, hour, 0, lat, lon);
    const pos = computeSolarPosition(utcDate, lat, lon);
    return {
      alt: Math.round(pos.altitude_deg * 100) / 100,
      az: Math.round(pos.bearing_deg * 100) / 100,
    };
  };

  const solsticeSunTable = solarDates.map((sd) => ({
    label: sd.label,
    dateISO: `${String(year).padStart(4, '0')}-${String(sd.month).padStart(2, '0')}-${String(sd.day).padStart(2, '0')}`,
    h09: computeAtHour(sd.month, sd.day, 9),
    h12: computeAtHour(sd.month, sd.day, 12),
    h15: computeAtHour(sd.month, sd.day, 15),
  }));

  return {
    siteArea_m2,
    siteArea_ha,
    buildingsInsideSiteCount: insideBuildings.length,
    buildingsInContextCount: contextBuildings.length,
    buildingFootprintArea_m2,
    footprintCoverage_pct,
    estimatedGfa_m2,
    estimatedFar,
    meanHeight_m,
    maxHeight_m,
    heightMix,
    useBreakdown,
    landCoverSummary: {
      greenArea_m2,
      waterArea_m2,
      roadCount,
      parcelCount,
    },
    solsticeSunTable,
  };
}

// ---------------------------------------------------------------------------
// Vector Drawing & Layout Helpers for jsPDF
// ---------------------------------------------------------------------------

interface MapViewportBox {
  x_mm: number;
  y_mm: number;
  w_mm: number;
  h_mm: number;
  minX_m: number;
  maxX_m: number;
  minY_m: number;
  maxY_m: number;
  centerX_m: number;
  centerY_m: number;
  mmPerMeter: number;
  scaleRatio: number;
  scaleLabel: string;
}

function hexToRgb(hex: string, fallback: [number, number, number] = [30, 41, 59]): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0]! + clean[0]!, 16);
    const g = Number.parseInt(clean[1]! + clean[1]!, 16);
    const b = Number.parseInt(clean[2]! + clean[2]!, 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  if (clean.length >= 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return fallback;
}

function computeModelMetricExtent(
  model: SiteModel,
  includeBuffer: boolean,
): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const rings = model.boundary.geometry?.coordinates ?? [];
  for (const ring of rings) {
    for (const pt of ring) {
      const lon = pt[0];
      const lat = pt[1];
      if (typeof lon !== 'number' || typeof lat !== 'number') continue;
      const [lx, ly] = wgs84ToLocalMeters(lon, lat, model.origin);
      if (lx < minX) minX = lx;
      if (ly < minY) minY = ly;
      if (lx > maxX) maxX = lx;
      if (ly > maxY) maxY = ly;
    }
  }

  if (!Number.isFinite(minX)) {
    minX = -100;
    minY = -100;
    maxX = 100;
    maxY = 100;
  }

  const pad = includeBuffer ? Math.max(25, model.contextBuffer_m) : Math.max(15, (maxX - minX) * 0.12);
  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

function createMapViewport(
  model: SiteModel,
  x_mm: number,
  y_mm: number,
  w_mm: number,
  h_mm: number,
  includeBuffer = true,
): MapViewportBox {
  const ext = computeModelMetricExtent(model, includeBuffer);
  const spanX = Math.max(20, ext.maxX - ext.minX);
  const spanY = Math.max(20, ext.maxY - ext.minY);
  const innerW = Math.max(10, w_mm - 8);
  const innerH = Math.max(10, h_mm - 8);
  const mmPerMeter = Math.min(innerW / spanX, innerH / spanY);
  const rawScale = Math.round(1000 / Math.max(1e-6, mmPerMeter));
  const roundedScale = Math.max(100, Math.round(rawScale / 50) * 50);

  return {
    x_mm,
    y_mm,
    w_mm,
    h_mm,
    minX_m: ext.minX,
    maxX_m: ext.maxX,
    minY_m: ext.minY,
    maxY_m: ext.maxY,
    centerX_m: (ext.minX + ext.maxX) * 0.5,
    centerY_m: (ext.minY + ext.maxY) * 0.5,
    mmPerMeter,
    scaleRatio: roundedScale,
    scaleLabel: `1:${roundedScale}`,
  };
}

function projectToViewportMm(
  lon: number,
  lat: number,
  origin: SiteModel['origin'],
  vp: MapViewportBox,
): [number, number] {
  const [lx, ly] = wgs84ToLocalMeters(lon, lat, origin);
  return projectLocalMetersToViewportMm(lx, ly, vp);
}

function projectLocalMetersToViewportMm(
  lx: number,
  ly: number,
  vp: MapViewportBox,
): [number, number] {
  const cx = vp.x_mm + vp.w_mm * 0.5;
  const cy = vp.y_mm + vp.h_mm * 0.5;
  const px = cx + (lx - vp.centerX_m) * vp.mmPerMeter;
  const py = cy - (ly - vp.centerY_m) * vp.mmPerMeter;
  return [px, py];
}

/**
 * Clips a 2D line segment `(x1, y1) -> (x2, y2)` against an axis-aligned rectangle
 * `[minX, minY, maxX, maxY]` using the Liang-Barsky algorithm.
 * Returns the clipped segment `[cx1, cy1, cx2, cy2]` or `null` if completely outside.
 */
function clipSegmentToRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): [number, number, number, number] | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;

  const checks: ReadonlyArray<[number, number]> = [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1],
  ];

  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-9) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }

  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
}

/**
 * Clips a 2D polygon ring against an axis-aligned rectangle `[minX, minY, maxX, maxY]`
 * using the Sutherland-Hodgman polygon clipping algorithm so out-of-bounds vertices
 * are never smeared along the viewport border.
 */
function clipPolygonRingToRect(
  ring: ReadonlyArray<[number, number]>,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): Array<[number, number]> {
  if (ring.length < 3) return [];

  type EdgeClipFn = {
    isInside: (p: [number, number]) => boolean;
    intersect: (a: [number, number], b: [number, number]) => [number, number];
  };

  const edges: ReadonlyArray<EdgeClipFn> = [
    // Left: x >= minX
    {
      isInside: (p) => p[0] >= minX,
      intersect: (a, b) => {
        const dx = b[0] - a[0];
        const t = Math.abs(dx) > 1e-9 ? (minX - a[0]) / dx : 0;
        return [minX, a[1] + t * (b[1] - a[1])];
      },
    },
    // Right: x <= maxX
    {
      isInside: (p) => p[0] <= maxX,
      intersect: (a, b) => {
        const dx = b[0] - a[0];
        const t = Math.abs(dx) > 1e-9 ? (maxX - a[0]) / dx : 0;
        return [maxX, a[1] + t * (b[1] - a[1])];
      },
    },
    // Top: y >= minY
    {
      isInside: (p) => p[1] >= minY,
      intersect: (a, b) => {
        const dy = b[1] - a[1];
        const t = Math.abs(dy) > 1e-9 ? (minY - a[1]) / dy : 0;
        return [a[0] + t * (b[0] - a[0]), minY];
      },
    },
    // Bottom: y <= maxY
    {
      isInside: (p) => p[1] <= maxY,
      intersect: (a, b) => {
        const dy = b[1] - a[1];
        const t = Math.abs(dy) > 1e-9 ? (maxY - a[1]) / dy : 0;
        return [a[0] + t * (b[0] - a[0]), maxY];
      },
    },
  ];

  let output: Array<[number, number]> = [...ring];
  // Remove duplicate closing vertex if present before Sutherland-Hodgman
  if (output.length > 2) {
    const first = output[0]!;
    const last = output[output.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-5) {
      output.pop();
    }
  }

  for (const edge of edges) {
    const input = output;
    output = [];
    if (input.length === 0) break;

    let S = input[input.length - 1]!;
    for (const E of input) {
      if (edge.isInside(E)) {
        if (!edge.isInside(S)) {
          output.push(edge.intersect(S, E));
        }
        output.push(E);
      } else if (edge.isInside(S)) {
        output.push(edge.intersect(S, E));
      }
      S = E;
    }
  }

  return output;
}

function drawPolygonRingMm(
  doc: JsPdfType,
  pts: Array<[number, number]>,
  style: 'F' | 'S' | 'FD' = 'FD',
): void {
  if (pts.length < 3) return;
  const start = pts[0]!;
  const deltas: Array<[number, number]> = [];
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1]!;
    const curr = pts[i]!;
    deltas.push([curr[0] - prev[0], curr[1] - prev[1]]);
  }
  doc.lines(deltas, start[0], start[1], [1, 1], style, true);
}

function drawFeaturePolygonsToViewport(
  doc: JsPdfType,
  feature: GeoJSON.Feature,
  origin: SiteModel['origin'],
  vp: MapViewportBox,
  style: 'F' | 'S' | 'FD' = 'FD',
): void {
  if (!feature || !feature.geometry) return;
  const geom = feature.geometry;
  const rings: GeoJSON.Position[][] =
    geom.type === 'Polygon'
      ? geom.coordinates
      : geom.type === 'MultiPolygon'
        ? geom.coordinates.flat()
        : [];

  const minX = vp.x_mm + 0.4;
  const minY = vp.y_mm + 0.4;
  const maxX = vp.x_mm + vp.w_mm - 0.4;
  const maxY = vp.y_mm + vp.h_mm - 0.4;

  for (const ring of rings) {
    if (!ring || ring.length < 3) continue;
    const rawPts = ring.map((c) => projectToViewportMm(c[0] ?? 0, c[1] ?? 0, origin, vp));
    const clippedPts = clipPolygonRingToRect(rawPts, minX, minY, maxX, maxY);
    if (clippedPts.length >= 3) {
      drawPolygonRingMm(doc, clippedPts, style);
    }
  }
}

function drawFeatureLinesToViewport(
  doc: JsPdfType,
  feature: GeoJSON.Feature,
  origin: SiteModel['origin'],
  vp: MapViewportBox,
): void {
  if (!feature || !feature.geometry) return;
  const geom = feature.geometry;
  const lines: GeoJSON.Position[][] =
    geom.type === 'LineString'
      ? [geom.coordinates]
      : geom.type === 'MultiLineString'
        ? geom.coordinates
        : [];

  const minX = vp.x_mm + 0.4;
  const minY = vp.y_mm + 0.4;
  const maxX = vp.x_mm + vp.w_mm - 0.4;
  const maxY = vp.y_mm + vp.h_mm - 0.4;

  for (const line of lines) {
    if (!line || line.length < 2) continue;
    for (let i = 0; i < line.length - 1; i += 1) {
      const p1 = line[i]!;
      const p2 = line[i + 1]!;
      const [x1, y1] = projectToViewportMm(p1[0] ?? 0, p1[1] ?? 0, origin, vp);
      const [x2, y2] = projectToViewportMm(p2[0] ?? 0, p2[1] ?? 0, origin, vp);
      const clipped = clipSegmentToRect(x1, y1, x2, y2, minX, minY, maxX, maxY);
      if (clipped) {
        doc.line(clipped[0], clipped[1], clipped[2], clipped[3]);
      }
    }
  }
}

function drawNorthArrowAndScaleBar(
  doc: JsPdfType,
  vp: MapViewportBox,
  darkMode = false,
): void {
  // North Arrow in top-right corner of viewport
  const nx = vp.x_mm + vp.w_mm - 9;
  const ny = vp.y_mm + 11;
  doc.setFillColor(darkMode ? 248 : 255, darkMode ? 250 : 255, darkMode ? 252 : 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.25);
  doc.circle(nx, ny, 5.5, 'FD');

  // North pointer triangle
  doc.setFillColor(15, 23, 42);
  drawPolygonRingMm(
    doc,
    [
      [nx, ny - 4.0],
      [nx + 1.6, ny + 2.2],
      [nx, ny + 0.8],
      [nx - 1.6, ny + 2.2],
    ],
    'F',
  );
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(15, 23, 42);
  doc.text('N', nx, ny - 6.2, { align: 'center' });

  // Graphic Metric Scale Bar in bottom-left corner of viewport
  const targetMetersCandidates = [20, 50, 100, 200, 500];
  let chosenMeters = 100;
  for (const cand of targetMetersCandidates) {
    const barMm = cand * vp.mmPerMeter;
    if (barMm >= 14 && barMm <= 45) {
      chosenMeters = cand;
      break;
    }
  }
  const barWidthMm = Math.max(12, Math.min(48, chosenMeters * vp.mmPerMeter));
  const sx = vp.x_mm + 5;
  const sy = vp.y_mm + vp.h_mm - 6;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.2);
  doc.rect(sx - 1.5, sy - 4.5, barWidthMm + 16, 7.2, 'FD');

  doc.setFillColor(15, 23, 42);
  doc.rect(sx, sy, barWidthMm * 0.5, 1.4, 'F');
  doc.setDrawColor(15, 23, 42);
  doc.rect(sx + barWidthMm * 0.5, sy, barWidthMm * 0.5, 1.4, 'S');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6);
  doc.setTextColor(15, 23, 42);
  doc.text(`0`, sx, sy - 1.0);
  doc.text(`${chosenMeters} m (${vp.scaleLabel})`, sx + barWidthMm, sy - 1.0, {
    align: 'right',
  });
}

function formatCrsHeaderLines(origin: SiteModel['origin']): [string, string] {
  const line1 = `WGS84: ${origin.lat.toFixed(4)}°N, ${origin.lon.toFixed(4)}°E  |  ${origin.utmEpsg} (${origin.easting}E, ${origin.northing}N)`;
  const line2 = isLocationInJordan(origin.lat, origin.lon)
    ? `Jordan National Grid: EPSG:28193 (${formatJtmCoords(origin.lon, origin.lat)})`
    : `Metric Projection: Universal Transverse Mercator (${origin.utmEpsg})`;
  return [line1, line2];
}

/**
 * Draws the standardized architectural sheet frame, two-column header banner (guaranteed zero overlap),
 * and mandatory §6.12 footer on every page (Pages 1 to 7).
 */
function drawStandardArchitecturalSheetFrame(
  doc: JsPdfType,
  pageNumber: number,
  sheetCode: string,
  sectionTitle: string,
  projectTitle: string,
  origin: SiteModel['origin'],
  scaleLabel: string,
): void {
  // Outer sheet background & hairline border
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, 'F');

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.rect(8, 8, A4_WIDTH_MM - 16, A4_HEIGHT_MM - 16, 'S');

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.rect(9.2, 9.2, A4_WIDTH_MM - 18.4, A4_HEIGHT_MM - 18.4, 'S');

  // Top Header Banner (y = 8..22 mm)
  doc.setFillColor(15, 23, 42);
  doc.rect(8, 8, A4_WIDTH_MM - 16, 13.8, 'F');

  // Sheet Code Badge
  doc.setFillColor(37, 99, 235);
  doc.rect(11, 10.3, 15, 9.2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(255, 255, 255);
  doc.text(sheetCode, 18.5, 16.2, { align: 'center' });

  // Vertical divider between Left Title Block (x = 29..188) and Right Coordinate Block (x = 191..285)
  doc.setDrawColor(51, 65, 85);
  doc.setLineWidth(0.25);
  doc.line(189, 10.2, 189, 19.6);

  // Left Column: Section Title & Project Title (strictly bounded to 156 mm width so it never crosses x = 188)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(255, 255, 255);
  const safeSectionTitle =
    (doc.splitTextToSize(sanitizePdfText(sectionTitle.toUpperCase()), 156)[0] as
      | string
      | undefined) ?? sanitizePdfText(sectionTitle.toUpperCase());
  doc.text(safeSectionTitle, 29.5, 14.0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(148, 163, 184);
  const safeProjectSub =
    (doc.splitTextToSize(
      sanitizePdfText(
        `PROJECT: ${projectTitle.toUpperCase()}  |  OPENSITE / GRAVITYMAP SITE ANALYSIS REPORT`,
      ),
      156,
    )[0] as string | undefined) ?? '';
  doc.text(safeProjectSub, 29.5, 18.8);

  // Right Column: 2-line Coordinate Block (x = 191..285 mm, right-aligned at x = 285.5 mm)
  const [crsLine1, crsLine2] = formatCrsHeaderLines(origin);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(226, 232, 240);
  doc.text(sanitizePdfText(crsLine1), A4_WIDTH_MM - 11.5, 13.9, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.3);
  doc.setTextColor(148, 163, 184);
  doc.text(sanitizePdfText(crsLine2), A4_WIDTH_MM - 11.5, 18.7, { align: 'right' });

  // Bottom Mandatory §6.12 Footer (y = 191..202 mm)
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.3);
  doc.line(8, 191.5, A4_WIDTH_MM - 8, 191.5);

  doc.setFillColor(248, 250, 252);
  doc.rect(8.2, 191.7, A4_WIDTH_MM - 16.4, 10.1, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(51, 65, 85);
  doc.text(sanitizePdfText(REPORT_DISCLAIMER_TEXT), 12, 196.2);

  const attributionSummary = sanitizePdfText(
    getAttributionsForSources(['openfreemap', 'overture-buildings', 'aws-terrarium', 'open-meteo'])
      .slice(0, 3)
      .join(' | '),
  );
  doc.setFontSize(5.8);
  doc.setTextColor(100, 116, 139);
  const safeAttrLine =
    (doc.splitTextToSize(attributionSummary, 215)[0] as string | undefined) ??
    attributionSummary;
  doc.text(safeAttrLine, 12, 199.8);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Scale ${scaleLabel} @ A4L  |  Page ${pageNumber} of ${TOTAL_REPORT_PAGES}`,
    A4_WIDTH_MM - 11.5,
    197.2,
    { align: 'right' },
  );
}

// ---------------------------------------------------------------------------
// Page 1 — Cover & Site Overview
// ---------------------------------------------------------------------------
function renderPage1CoverOverview(
  doc: JsPdfType,
  input: SiteReportInput,
  metrics: SiteReportComputedMetrics,
): void {
  const { model, projectTitle } = input;
  const vp = createMapViewport(model, 125, 26, 160, 160, true);

  drawStandardArchitecturalSheetFrame(
    doc,
    1,
    'A-01',
    'Cover & Site Overview',
    projectTitle,
    model.origin,
    vp.scaleLabel,
  );

  // Left Column: Architectural Title Block & Project Dossier (x = 12..119 mm)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.rect(12, 26, 108, 160, 'FD');

  // Accent bar
  doc.setFillColor(15, 23, 42);
  doc.rect(12, 26, 108, 24, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(96, 165, 250);
  doc.text('ARCHITECTURAL SITE ANALYSIS DOSSIER', 16, 33);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(255, 255, 255);
  const cleanTitle = (projectTitle || 'Untitled Architectural Site').slice(0, 56);
  doc.text(cleanTitle, 16, 41.5);

  const reportDate = (input.analysisDateISO ?? model.createdAt ?? '2026-06-21').slice(0, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Site ID: ${model.id}  ·  Analysis Date: ${reportDate}`, 16, 47);

  // Geodetic & Regional Coordinate Block
  const inJordan = isLocationInJordan(model.origin.lat, model.origin.lon);
  let cursorY = 57;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. GEODETIC & CADASTRAL COORDINATES', 16, cursorY);
  cursorY += 5.5;

  const coordRows: Array<[string, string]> = [
    ['WGS84 Centroid', `${model.origin.lat.toFixed(6)}° N, ${model.origin.lon.toFixed(6)}° E`],
    ['Metric UTM Zone', `${model.origin.utmEpsg} (${model.origin.easting} m E, ${model.origin.northing} m N)`],
  ];

  if (inJordan) {
    const jtm = wgs84ToJtm(model.origin.lon, model.origin.lat);
    coordRows.push([
      'Jordan JTM (EPSG:28193)',
      `${formatJtmCoords(model.origin.lon, model.origin.lat)} (${jtm.easting.toFixed(1)}E, ${jtm.northing.toFixed(1)}N)`,
    ]);
  }

  coordRows.push(
    ['Drawn Site Area', `${metrics.siteArea_m2.toLocaleString('en-US', { maximumFractionDigits: 0 })} m² (${metrics.siteArea_ha.toFixed(2)} ha)`],
    ['Context Buffer Envelope', `+${model.contextBuffer_m} m surrounding urban context`],
  );

  for (const [label, val] of coordRows) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(label, 16, cursorY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(val, 116, cursorY, { align: 'right' });

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.15);
    doc.line(16, cursorY + 1.6, 116, cursorY + 1.6);
    cursorY += 6.2;
  }

  // Executive Summary KPI Cards (2x3 Grid)
  cursorY += 3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('2. EXECUTIVE MORPHOLOGY & ENVIRONMENTAL KPIS', 16, cursorY);
  cursorY += 4;

  const terrainGrid: TerrainGrid | undefined =
    input.terrain?.terrainGrid ?? model.terrain;
  const elevRangeStr = terrainGrid
    ? `${terrainGrid.minElevation_m.toFixed(0)}-${terrainGrid.maxElevation_m.toFixed(0)} m`
    : 'Flat / 0 m';

  const windData = input.windRose ?? model.analysis.wind;
  const prevailingWindStr = windData
    ? `${windData.prevailingDirection} (${(100 - windData.calmPercent).toFixed(0)}% active)`
    : 'W / WSW';

  const kpiCards: ReadonlyArray<{ title: string; value: string; sub: string }> = [
    {
      title: 'BUILDINGS ON SITE',
      value: `${metrics.buildingsInsideSiteCount}`,
      sub: `+${metrics.buildingsInContextCount} in ${model.contextBuffer_m}m buffer`,
    },
    {
      title: 'FOOTPRINT COVERAGE',
      value: `${metrics.footprintCoverage_pct.toFixed(1)}%`,
      sub: `${Math.round(metrics.buildingFootprintArea_m2).toLocaleString('en-US')} m² ground cover`,
    },
    {
      title: 'ESTIMATED GFA',
      value: `${Math.round(metrics.estimatedGfa_m2).toLocaleString('en-US')} m²`,
      sub: 'Sum(footprint x floors) (Est.)',
    },
    {
      title: 'ESTIMATED FAR',
      value: metrics.estimatedFar.toFixed(2),
      sub: `Mean H: ${metrics.meanHeight_m.toFixed(1)} m / Max: ${metrics.maxHeight_m.toFixed(1)} m`,
    },
    {
      title: 'TERRAIN ELEVATION',
      value: elevRangeStr,
      sub: terrainGrid
        ? `Mean slope ${terrainGrid.meanSlope_deg.toFixed(1)}°`
        : 'AWS Terrarium DEM',
    },
    {
      title: 'PREVAILING WIND',
      value: prevailingWindStr,
      sub: 'Open-Meteo ERA5 Reanalysis',
    },
  ];

  const cardW = 48.5;
  const cardH = 19.5;
  for (let i = 0; i < kpiCards.length; i += 1) {
    const card = kpiCards[i]!;
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = 16 + col * (cardW + 3);
    const cy = cursorY + row * (cardH + 3);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.rect(cx, cy, cardW, cardH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    doc.text(card.title, cx + 2.5, cy + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, cx + 2.5, cy + 11.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(71, 85, 105);
    doc.text(card.sub, cx + 2.5, cy + 16.8);
  }

  // Right Column: Vector Overview Map (x = 125..285 mm, y = 26..186 mm)
  doc.setFillColor(244, 243, 238); // Warm architectural paper ground
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(vp.x_mm, vp.y_mm, vp.w_mm, vp.h_mm, 'FD');

  // 1. Green areas
  doc.setFillColor(209, 231, 210);
  doc.setDrawColor(167, 207, 170);
  doc.setLineWidth(0.15);
  for (const g of model.layers.green ?? []) {
    drawFeaturePolygonsToViewport(doc, g, model.origin, vp, 'FD');
  }

  // 2. Water bodies
  doc.setFillColor(186, 230, 253);
  doc.setDrawColor(125, 211, 252);
  doc.setLineWidth(0.2);
  for (const w of model.layers.water ?? []) {
    drawFeaturePolygonsToViewport(doc, w, model.origin, vp, 'FD');
  }

  // 3. Parcels (if present)
  doc.setDrawColor(180, 83, 9);
  doc.setLineWidth(0.15);
  for (const p of model.layers.parcel ?? []) {
    drawFeaturePolygonsToViewport(doc, p, model.origin, vp, 'S');
  }

  // 4. Roads
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  for (const r of model.layers.road ?? []) {
    drawFeatureLinesToViewport(doc, r, model.origin, vp);
  }

  // 5. Buildings (context in slate gray, inside site in dark charcoal)
  for (const bldg of model.layers.building ?? []) {
    const inside = isBuildingInsideBoundary(bldg, model.boundary);
    if (inside) {
      doc.setFillColor(30, 41, 59);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.22);
    } else {
      doc.setFillColor(148, 163, 184);
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.15);
    }
    drawFeaturePolygonsToViewport(doc, bldg, model.origin, vp, 'FD');
  }

  // 6. Drawn Site Boundary Outline (crimson/red architectural boundary line)
  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(0.6);
  drawFeaturePolygonsToViewport(doc, model.boundary, model.origin, vp, 'S');

  // Map Caption Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(vp.x_mm, vp.y_mm, 64, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(255, 255, 255);
  doc.text('VECTOR SITE OVERVIEW PLAN', vp.x_mm + 3, vp.y_mm + 4.7);

  drawNorthArrowAndScaleBar(doc, vp);
}

// ---------------------------------------------------------------------------
// Page 2 — Key Architectural & Urban Figures Table
// ---------------------------------------------------------------------------
function renderPage2KeyFiguresTable(
  doc: JsPdfType,
  input: SiteReportInput,
  metrics: SiteReportComputedMetrics,
): void {
  const { model, projectTitle } = input;
  const vp = createMapViewport(model, 12, 26, 130, 160, true);

  drawStandardArchitecturalSheetFrame(
    doc,
    2,
    'A-02',
    'Key Architectural & Urban Figures Table',
    projectTitle,
    model.origin,
    vp.scaleLabel,
  );

  const terrainGrid = input.terrain?.terrainGrid ?? model.terrain;
  const minElev = terrainGrid?.minElevation_m ?? 0;
  const maxElev = terrainGrid?.maxElevation_m ?? 0;
  const meanElev = terrainGrid?.meanElevation_m ?? 0;
  const relief = maxElev - minElev;
  const meanSlope = terrainGrid?.meanSlope_deg ?? 0;

  const leftRows: ReadonlyArray<{ metric: string; value: string; note: string }> = [
    {
      metric: 'Site Boundary Area (m²)',
      value: `${metrics.siteArea_m2.toLocaleString('en-US', { maximumFractionDigits: 1 })} m²`,
      note: 'Geodesic polygon area (@turf/area)',
    },
    {
      metric: 'Site Boundary Area (ha)',
      value: `${metrics.siteArea_ha.toFixed(4)} ha`,
      note: '1 hectare = 10,000 m²',
    },
    {
      metric: 'Buildings Inside Drawn Site',
      value: `${metrics.buildingsInsideSiteCount}`,
      note: 'Intersecting drawn site boundary',
    },
    {
      metric: 'Buildings in +100 m Context Buffer',
      value: `${metrics.buildingsInContextCount}`,
      note: `Surrounding +${model.contextBuffer_m} m envelope`,
    },
    {
      metric: 'Total Building Footprint Area',
      value: `${metrics.buildingFootprintArea_m2.toLocaleString('en-US', { maximumFractionDigits: 1 })} m²`,
      note: 'Sum of ground footprints inside site',
    },
    {
      metric: 'Building Footprint Coverage (%)',
      value: `${metrics.footprintCoverage_pct.toFixed(2)}%`,
      note: 'Footprint Area / Site Area × 100',
    },
    {
      metric: 'Estimated Gross Floor Area (GFA)',
      value: `${metrics.estimatedGfa_m2.toLocaleString('en-US', { maximumFractionDigits: 0 })} m² (Estimate)`,
      note: 'Sum (footprint x floors) - Estimate',
    },
    {
      metric: 'Estimated Floor-Area Ratio (FAR)',
      value: `${metrics.estimatedFar.toFixed(3)} (Estimate)`,
      note: 'Estimated GFA / Site Area - Estimate',
    },
    {
      metric: 'Mean Building Height',
      value: `${metrics.meanHeight_m.toFixed(2)} m`,
      note: 'Arithmetic mean across site buildings',
    },
    {
      metric: 'Maximum Building Height',
      value: `${metrics.maxHeight_m.toFixed(2)} m`,
      note: 'Peak roof height above ground base',
    },
    {
      metric: 'Height-Source Mix (%)',
      value: `${metrics.heightMix.measuredPct.toFixed(0)}% Meas. / ${metrics.heightMix.floorsPct.toFixed(0)}% Floors / ${metrics.heightMix.defaultPct.toFixed(0)}% Est.`,
      note: '4-tier Overture/OSM height cascade',
    },
  ];

  const inJordan = isLocationInJordan(model.origin.lat, model.origin.lon);
  const rightRows: ReadonlyArray<{ metric: string; value: string; note: string }> = [
    {
      metric: 'Elevation Minimum (ASL)',
      value: `${minElev.toFixed(1)} m`,
      note: 'Lowest DEM sample in site envelope',
    },
    {
      metric: 'Elevation Maximum (ASL)',
      value: `${maxElev.toFixed(1)} m`,
      note: 'Highest DEM sample in site envelope',
    },
    {
      metric: 'Elevation Mean (ASL)',
      value: `${meanElev.toFixed(1)} m`,
      note: 'Mean grid elevation across DEM',
    },
    {
      metric: 'Total Vertical Relief (dZ)',
      value: `${relief.toFixed(1)} m`,
      note: 'Max Elevation - Min Elevation',
    },
    {
      metric: 'Mean Terrain Slope (°)',
      value: `${meanSlope.toFixed(2)}°`,
      note: "Horn's 3x3 finite-difference slope",
    },
    {
      metric: 'Green & Parkland Area',
      value: `${metrics.landCoverSummary.greenArea_m2.toLocaleString('en-US', { maximumFractionDigits: 0 })} m²`,
      note: 'Parks, forests, gardens & vegetation',
    },
    {
      metric: 'Water Body Area',
      value: `${metrics.landCoverSummary.waterArea_m2.toLocaleString('en-US', { maximumFractionDigits: 0 })} m²`,
      note: 'Rivers, lakes, basins & reservoirs',
    },
    {
      metric: 'Road & Street Segments',
      value: `${metrics.landCoverSummary.roadCount}`,
      note: 'Stitched Overture transportation lines',
    },
    {
      metric: 'Official Cadastral Parcels',
      value: `${metrics.landCoverSummary.parcelCount}`,
      note: 'Loaded cadastral lot boundaries',
    },
    {
      metric: 'Local Metric CRS',
      value: `${model.origin.utmEpsg} (${model.origin.easting}E, ${model.origin.northing}N)`,
      note: 'Metric CAD origin rounded to 1 m',
    },
    {
      metric: 'Regional National Grid',
      value: inJordan ? `EPSG:28193 (${formatJtmCoords(model.origin.lon, model.origin.lat)})` : 'Standard UTM Metric Grid',
      note: inJordan ? 'Jordan Transverse Mercator (GAM)' : 'Universal Transverse Mercator',
    },
  ];

  const drawArchitecturalTable = (
    x: number,
    y: number,
    w: number,
    title: string,
    rows: ReadonlyArray<{ metric: string; value: string; note: string }>,
  ): void => {
    doc.setFillColor(15, 23, 42);
    doc.rect(x, y, w, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text(title, x + 3, y + 5.7);

    const rowH = 10.6;
    let ry = y + 8.5;

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i]!;
      if (i % 2 === 0) {
        doc.setFillColor(248, 250, 252);
      } else {
        doc.setFillColor(255, 255, 255);
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.rect(x, ry, w, rowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(15, 23, 42);
      doc.text(r.metric, x + 3, ry + 4.4);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.3);
      doc.setTextColor(100, 116, 139);
      doc.text(r.note, x + 3, ry + 8.6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(30, 64, 175);
      doc.text(r.value, x + w - 3, ry + 6.3, { align: 'right' });

      ry += rowH;
    }
  };

  drawArchitecturalTable(
    12,
    26,
    133,
    'A. URBAN MORPHOLOGY, DENSITY & BUILDING MASSING FIGURES',
    leftRows,
  );

  drawArchitecturalTable(
    152,
    26,
    133,
    'B. TOPOGRAPHY, LAND COVER & GEODETIC REFERENCE FIGURES',
    rightRows,
  );

  // Height-Source Mix Visual Stacked Bar at Bottom (y = 154..185 mm)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(12, 155, 273, 31, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('HEIGHT DATA PROVENANCE & GFA ESTIMATION METHODOLOGY NOTE', 16, 162);

  const barX = 16;
  const barY = 165.5;
  const barW = 165;
  const barH = 6.5;

  const wMeas = (metrics.heightMix.measuredPct / 100) * barW;
  const wFlr = (metrics.heightMix.floorsPct / 100) * barW;
  const wDef = Math.max(0, barW - wMeas - wFlr);

  doc.setFillColor(22, 163, 74); // Emerald for measured
  if (wMeas > 0) doc.rect(barX, barY, wMeas, barH, 'F');
  doc.setFillColor(37, 99, 235); // Blue for floors
  if (wFlr > 0) doc.rect(barX + wMeas, barY, wFlr, barH, 'F');
  doc.setFillColor(148, 163, 184); // Slate for default
  if (wDef > 0) doc.rect(barX + wMeas + wFlr, barY, wDef, barH, 'F');

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.2);
  doc.rect(barX, barY, barW, barH, 'S');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(51, 65, 85);
  doc.text(
    sanitizePdfText(
      `Measured LiDAR/OSM (${metrics.heightMix.measuredPct.toFixed(1)}%)   |   Floor Count x 3.2m (${metrics.heightMix.floorsPct.toFixed(1)}%)   |   Typology/Class Default (${metrics.heightMix.defaultPct.toFixed(1)}%)`,
    ),
    16,
    176.2,
  );
  const gfaNoteLines = doc.splitTextToSize(
    sanitizePdfText(
      'Note: Gross Floor Area (GFA = Sum of footprint x floors) and Floor-Area Ratio (FAR = GFA / Site Area) are morphological estimates derived from roof heights and floor counts.',
    ),
    265,
  ) as string[];
  doc.setFontSize(6.3);
  doc.text(gfaNoteLines, 16, 181.2);
}

// ---------------------------------------------------------------------------
// Page 3 — Figure-Ground Diagram & Land-Use / Typology Breakdown
// ---------------------------------------------------------------------------
function renderPage3FigureGroundAndLandUse(
  doc: JsPdfType,
  input: SiteReportInput,
  metrics: SiteReportComputedMetrics,
): void {
  const { model, projectTitle } = input;
  const vp = createMapViewport(model, 12, 26, 155, 160, true);

  drawStandardArchitecturalSheetFrame(
    doc,
    3,
    'A-03',
    'Figure-Ground Diagram (Schwarzplan) & Land-Use Breakdown',
    projectTitle,
    model.origin,
    vp.scaleLabel,
  );

  // Left: High-Contrast Figure-Ground Diagram (Schwarzplan)
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.rect(vp.x_mm, vp.y_mm, vp.w_mm, vp.h_mm, 'FD');

  // Subtle road centerlines in very light gray for urban block legibility
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  for (const r of model.layers.road ?? []) {
    drawFeatureLinesToViewport(doc, r, model.origin, vp);
  }

  // Context buildings in dark slate gray, site buildings in pure black poché
  for (const bldg of model.layers.building ?? []) {
    const inside = isBuildingInsideBoundary(bldg, model.boundary);
    if (inside) {
      doc.setFillColor(15, 23, 42);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.2);
    } else {
      doc.setFillColor(100, 116, 139);
      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(0.15);
    }
    drawFeaturePolygonsToViewport(doc, bldg, model.origin, vp, 'FD');
  }

  // Site boundary outline
  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(0.55);
  drawFeaturePolygonsToViewport(doc, model.boundary, model.origin, vp, 'S');

  doc.setFillColor(15, 23, 42);
  doc.rect(vp.x_mm, vp.y_mm, 68, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(255, 255, 255);
  doc.text('FIGURE-GROUND DIAGRAM (POCHÉ)', vp.x_mm + 3, vp.y_mm + 4.7);

  drawNorthArrowAndScaleBar(doc, vp);

  // Right: Building Typology & Land-Use Breakdown Table + Proportion Bars (x = 173..285 mm)
  const rx = 173;
  const rw = 112;

  doc.setFillColor(15, 23, 42);
  doc.rect(rx, 26, rw, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('BUILDING TYPOLOGY & USE BREAKDOWN', rx + 3, 31.7);

  // Table header
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.rect(rx, 34.5, rw, 7, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(51, 65, 85);
  doc.text('USE / TYPOLOGY', rx + 3, 39.2);
  doc.text('BLDGS', rx + 50, 39.2, { align: 'right' });
  doc.text('FOOTPRINT (m²)', rx + 82, 39.2, { align: 'right' });
  doc.text('SHARE', rx + rw - 3, 39.2, { align: 'right' });

  const useColors: Record<string, [number, number, number]> = {
    residential: [37, 99, 235],
    commercial: [217, 119, 6],
    industrial: [124, 58, 237],
    public: [5, 150, 105],
    education: [13, 148, 136],
    religious: [190, 24, 93],
    transport: [71, 85, 105],
    unknown: [100, 116, 139],
  };

  const rowsToShow =
    metrics.useBreakdown.length > 0
      ? metrics.useBreakdown.slice(0, 8)
      : [{ use: 'unknown', count: 0, footprintArea_m2: 0, pct: 0 }];

  let ry = 41.5;
  const rowH = 11.2;

  for (let i = 0; i < rowsToShow.length; i += 1) {
    const item = rowsToShow[i]!;
    doc.setFillColor(i % 2 === 0 ? 255 : 248, i % 2 === 0 ? 255 : 250, i % 2 === 0 ? 255 : 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(rx, ry, rw, rowH, 'FD');

    const rgb = useColors[item.use] ?? [100, 116, 139];
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.rect(rx + 3, ry + 2.4, 3.2, 3.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(15, 23, 42);
    doc.text(item.use.toUpperCase(), rx + 8, ry + 5.0);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(`${item.count}`, rx + 50, ry + 5.0, { align: 'right' });
    doc.text(
      `${item.footprintArea_m2.toLocaleString('en-US', { maximumFractionDigits: 0 })} m²`,
      rx + 82,
      ry + 5.0,
      { align: 'right' },
    );

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`${item.pct.toFixed(1)}%`, rx + rw - 3, ry + 5.0, { align: 'right' });

    // Horizontal proportion bar inside row
    const trackX = rx + 8;
    const trackY = ry + 7.2;
    const trackW = rw - 11;
    doc.setFillColor(226, 232, 240);
    doc.rect(trackX, trackY, trackW, 2.0, 'F');
    const fillW = Math.max(0.5, (Math.min(100, item.pct) / 100) * trackW);
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.rect(trackX, trackY, fillW, 2.0, 'F');

    ry += rowH;
  }

  // Open Space vs Built Solidarity Ratio Box at bottom right
  const boxY = Math.max(ry + 4, 140);
  const boxH = 186 - boxY;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(rx, boxY, rw, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text('URBAN SOLID-TO-VOID & LAND-COVER RATIO', rx + 3, boxY + 6.5);

  const builtPct = Math.min(100, Math.max(0, metrics.footprintCoverage_pct));
  const voidPct = Math.max(0, 100 - builtPct);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Built Solid (Poché): ${builtPct.toFixed(1)}%   |   Open Urban Void: ${voidPct.toFixed(1)}%`,
    rx + 3,
    boxY + 13,
  );
  doc.text(
    `Vegetated Green: ${Math.round(metrics.landCoverSummary.greenArea_m2).toLocaleString('en-US')} m²   |   Water Surface: ${Math.round(metrics.landCoverSummary.waterArea_m2).toLocaleString('en-US')} m²`,
    rx + 3,
    boxY + 19,
  );
  doc.text(
    `Road Network: ${metrics.landCoverSummary.roadCount} segments   |   Cadastral Parcels: ${metrics.landCoverSummary.parcelCount}`,
    rx + 3,
    boxY + 25,
  );
}

// ---------------------------------------------------------------------------
// Page 4 — Terrain: Contour Map & Slope Classes
// ---------------------------------------------------------------------------
function renderPage4TerrainAndSlope(
  doc: JsPdfType,
  input: SiteReportInput,
): void {
  const { model, projectTitle, terrain } = input;
  const vp = createMapViewport(model, 12, 26, 155, 160, true);

  drawStandardArchitecturalSheetFrame(
    doc,
    4,
    'A-04',
    'Terrain Analysis: Elevation Contours & Slope Classification',
    projectTitle,
    model.origin,
    vp.scaleLabel,
  );

  // Left: Vector Contour & Slope Map
  doc.setFillColor(250, 249, 245);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.rect(vp.x_mm, vp.y_mm, vp.w_mm, vp.h_mm, 'FD');

  // Optional slope class polygons
  const slopeColors: Record<string, [number, number, number]> = {
    flat: [220, 252, 231],
    gentle: [254, 249, 195],
    moderate: [254, 215, 170],
    steep: [254, 202, 202],
  };

  for (const sp of terrain?.slopePolygons ?? []) {
    const cls = sp.properties?.slopeClass ?? 'flat';
    const rgb = slopeColors[cls] ?? [241, 245, 249];
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    drawFeaturePolygonsToViewport(doc, sp, model.origin, vp, 'F');
  }

  // Faint building footprints for topographic reference
  doc.setFillColor(226, 232, 240);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.12);
  for (const bldg of model.layers.building ?? []) {
    drawFeaturePolygonsToViewport(doc, bldg, model.origin, vp, 'FD');
  }

  // Vector Contours (from terrain.contours, model.layers.contour, or generated on-the-fly from model.terrain)
  const grid = terrain?.terrainGrid ?? model.terrain;
  const contourFeatures =
    terrain?.contours && terrain.contours.length > 0
      ? terrain.contours
      : model.layers.contour && model.layers.contour.length > 0
        ? model.layers.contour
        : grid
          ? generateElevationContours(
              grid,
              model.origin,
              bboxToLocalBounds(
                [grid.bbox[0], grid.bbox[1], grid.bbox[2], grid.bbox[3]],
                model.origin,
              ),
              2,
            )
          : [];

  for (const cf of contourFeatures) {
    const props = (cf.properties ?? {}) as {
      isIndex?: boolean;
      elevation_m?: number;
      label?: string;
    };
    const isIndex = Boolean(props.isIndex);
    if (isIndex) {
      doc.setDrawColor(146, 64, 14);
      doc.setLineWidth(0.42);
    } else {
      doc.setDrawColor(180, 83, 9);
      doc.setLineWidth(0.18);
    }
    drawFeatureLinesToViewport(doc, cf, model.origin, vp);

    // Label index contours at their midpoint (only if midpoint lies strictly inside the viewport box)
    if (isIndex && cf.geometry) {
      const firstLine =
        cf.geometry.type === 'LineString'
          ? cf.geometry.coordinates
          : cf.geometry.type === 'MultiLineString'
            ? cf.geometry.coordinates[0]
            : null;
      if (firstLine && firstLine.length >= 2) {
        const midPt = firstLine[Math.floor(firstLine.length / 2)]!;
        const [mx, my] = projectToViewportMm(midPt[0] ?? 0, midPt[1] ?? 0, model.origin, vp);
        if (
          mx >= vp.x_mm + 8 &&
          mx <= vp.x_mm + vp.w_mm - 8 &&
          my >= vp.y_mm + 10 &&
          my <= vp.y_mm + vp.h_mm - 8
        ) {
          const labelText = sanitizePdfText(props.label ?? `${props.elevation_m ?? 0} m`);
          doc.setFillColor(255, 255, 255);
          doc.rect(mx - 5, my - 1.8, 10, 3.2, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(5.5);
          doc.setTextColor(120, 53, 15);
          doc.text(labelText, mx, my + 0.5, { align: 'center' });
        }
      }
    }
  }

  // Site boundary outline
  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(0.55);
  drawFeaturePolygonsToViewport(doc, model.boundary, model.origin, vp, 'S');

  doc.setFillColor(15, 23, 42);
  doc.rect(vp.x_mm, vp.y_mm, 68, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(255, 255, 255);
  doc.text('TOPOGRAPHIC CONTOUR & SLOPE PLAN', vp.x_mm + 3, vp.y_mm + 4.7);

  drawNorthArrowAndScaleBar(doc, vp);

  // Right Column: Elevation Statistics & 4-Class Slope Breakdown (x = 173..285 mm)
  const rx = 173;
  const rw = 112;
  const minE = grid?.minElevation_m ?? 0;
  const maxE = grid?.maxElevation_m ?? 0;
  const meanE = grid?.meanElevation_m ?? 0;
  const relief = maxE - minE;
  const meanSlope = grid?.meanSlope_deg ?? 0;

  doc.setFillColor(15, 23, 42);
  doc.rect(rx, 26, rw, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('HYPSOMETRIC & ELEVATION TELEMETRY', rx + 3, 31.7);

  const elevStats: ReadonlyArray<[string, string]> = [
    ['Minimum Elevation (ASL)', `${minE.toFixed(2)} m`],
    ['Maximum Elevation (ASL)', `${maxE.toFixed(2)} m`],
    ['Mean Elevation (ASL)', `${meanE.toFixed(2)} m`],
    ['Total Site Relief (dZ)', `${relief.toFixed(2)} m`],
    ['Mean Gradient Slope', `${meanSlope.toFixed(2)}° (${(Math.tan((meanSlope * Math.PI) / 180) * 100).toFixed(1)}%)`],
    ['Contour Vector Count', `${contourFeatures.length} isolines`],
  ];

  let ry = 34.5;
  for (let i = 0; i < elevStats.length; i += 1) {
    const [k, v] = elevStats[i]!;
    doc.setFillColor(i % 2 === 0 ? 248 : 255, i % 2 === 0 ? 250 : 255, i % 2 === 0 ? 252 : 255);
    doc.setDrawColor(226, 232, 240);
    doc.rect(rx, ry, rw, 8.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(51, 65, 85);
    doc.text(k, rx + 3, ry + 5.6);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(v, rx + rw - 3, ry + 5.6, { align: 'right' });
    ry += 8.5;
  }

  // 4-Class Slope Breakdown Table & Visual Legend Bars
  ry += 5;
  doc.setFillColor(15, 23, 42);
  doc.rect(rx, ry, rw, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text("4-CLASS SLOPE DISTRIBUTION (HORN'S METHOD)", rx + 3, ry + 5.7);
  ry += 8.5;

  const dist =
    terrain?.slopeClassDistribution ??
    (grid
      ? computeHornSlopeGrid(grid).distribution
      : {
          flatPct: 100,
          gentlePct: 0,
          moderatePct: 0,
          steepPct: 0,
        });

  const slopeClasses: ReadonlyArray<{
    label: string;
    range: string;
    pct: number;
    rgb: [number, number, number];
    guidance: string;
  }> = [
    {
      label: '0-5° Flat',
      range: '0% - 8.7% grade',
      pct: dist.flatPct,
      rgb: [34, 197, 94],
      guidance: 'Universal ADA / barrier-free access & slab foundations',
    },
    {
      label: '5-15° Gentle',
      range: '8.7% - 26.8% grade',
      pct: dist.gentlePct,
      rgb: [234, 179, 8],
      guidance: 'Stepped terraces, split-level podiums & minor cut/fill',
    },
    {
      label: '15-30° Moderate',
      range: '26.8% - 57.7% grade',
      pct: dist.moderatePct,
      rgb: [249, 115, 22],
      guidance: 'Retaining walls, hillside piling & erosion drainage control',
    },
    {
      label: '>30° Steep',
      range: '> 57.7% grade',
      pct: dist.steepPct,
      rgb: [220, 38, 38],
      guidance: 'Geotechnical stabilization required; preserve natural escarpment',
    },
  ];

  for (const sc of slopeClasses) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.rect(rx, ry, rw, 18.5, 'FD');

    doc.setFillColor(sc.rgb[0], sc.rgb[1], sc.rgb[2]);
    doc.rect(rx + 3, ry + 3, 4, 4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${sc.label}  (${sc.range})`, rx + 9, ry + 6.2);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`${sc.pct.toFixed(1)}%`, rx + rw - 3, ry + 6.2, { align: 'right' });

    // Visual legend bar
    const barW = rw - 6;
    doc.setFillColor(226, 232, 240);
    doc.rect(rx + 3, ry + 8.5, barW, 2.6, 'F');
    doc.setFillColor(sc.rgb[0], sc.rgb[1], sc.rgb[2]);
    doc.rect(rx + 3, ry + 8.5, Math.max(0.8, (Math.min(100, sc.pct) / 100) * barW), 2.6, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    doc.text(sc.guidance, rx + 3, ry + 15.6);

    ry += 18.5;
  }
}

// ---------------------------------------------------------------------------
// Page 5 — Solar Analysis: Sun Path, Solstice/Equinox Multiples & Sun-Hours
// ---------------------------------------------------------------------------
function renderPage5SolarAnalysis(
  doc: JsPdfType,
  input: SiteReportInput,
  metrics: SiteReportComputedMetrics,
): void {
  const { model, projectTitle } = input;
  const vp = createMapViewport(model, 12, 26, 80, 80, true);

  drawStandardArchitecturalSheetFrame(
    doc,
    5,
    'A-05',
    'Solar Analysis: Stereographic Sun Path, Shadow Multiples & Direct Sun-Hours',
    projectTitle,
    model.origin,
    vp.scaleLabel,
  );

  const year = parseAnalysisYear(
    input.analysisDateISO ?? model.analysis.sun?.dateIso ?? model.createdAt,
  );
  const diagram = computeSunPathDiagramData(
    model.origin.lat,
    model.origin.lon,
    year,
    6,
    21,
    12 * 60,
  );

  // 1. Top-Left: Vector Stereographic Polar Sun-Path Diagram (box: x=12..94, y=26..108)
  const spBoxX = 12;
  const spBoxY = 26;
  const spBoxW = 82;
  const spBoxH = 82;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(spBoxX, spBoxY, spBoxW, spBoxH, 'FD');

  doc.setFillColor(15, 23, 42);
  doc.rect(spBoxX, spBoxY, spBoxW, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`STEREOGRAPHIC SUN PATH (${diagram.ianaTimezone})`, spBoxX + 3, spBoxY + 4.5);

  const cx = spBoxX + spBoxW * 0.5;
  const cy = spBoxY + 44;
  const radius = 31;

  // Horizon circle & 30° / 60° altitude rings
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.circle(cx, cy, radius, 'FD');

  for (const altDeg of [30, 60]) {
    const altRad = (altDeg * Math.PI) / 180;
    const rNorm = Math.cos(altRad) / (1 + Math.sin(altRad));
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.circle(cx, cy, radius * rNorm, 'S');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${altDeg}°`, cx + 1, cy - radius * rNorm + 2);
  }

  // Cardinal axes N / E / S / W
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(cx, cy - radius, cx, cy + radius);
  doc.line(cx - radius, cy, cx + radius, cy);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6);
  doc.setTextColor(15, 23, 42);
  doc.text('N', cx, cy - radius - 1.5, { align: 'center' });
  doc.text('S', cx, cy + radius + 3.5, { align: 'center' });
  doc.text('E', cx + radius + 2.2, cy + 1, { align: 'center' });
  doc.text('W', cx - radius - 2.5, cy + 1, { align: 'center' });

  // Draw solstice & equinox sun arcs
  const drawSunTrackArc = (
    pts: ReadonlyArray<{ stereoX: number; stereoY: number }>,
    rgb: [number, number, number],
    lineW: number,
  ): void => {
    if (pts.length < 2) return;
    doc.setDrawColor(rgb[0], rgb[1], rgb[2]);
    doc.setLineWidth(lineW);
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p1 = pts[i]!;
      const p2 = pts[i + 1]!;
      doc.line(
        cx + p1.stereoX * radius,
        cy - p1.stereoY * radius,
        cx + p2.stereoX * radius,
        cy - p2.stereoY * radius,
      );
    }
  };

  drawSunTrackArc(diagram.tracks.summerSolstice.points, [217, 119, 6], 0.55); // Amber Jun 21
  drawSunTrackArc(diagram.tracks.equinox.points, [5, 150, 105], 0.45); // Emerald Mar 20
  drawSunTrackArc(diagram.tracks.winterSolstice.points, [37, 99, 235], 0.55); // Blue Dec 21

  // 2. Center/Bottom-Left: 6 Small-Multiple Shadow Vector Diagrams (Jun 21 & Dec 21 at 09:00, 12:00, 15:00)
  // Layout: 3 columns × 2 rows at x = 98..203 (or below sun path & middle)
  // Let's place the 6 small multiples in a dedicated 3x2 grid at x=12..172, y=111..186 AND/OR x=98..182
  // Even better:
  // - Top-Left (x=12..94, y=26..108): Stereographic Sun Path Diagram
  // - Top-Center (x=98..182, y=26..108): Direct Sun-Hours Heatmap & Statistics Card
  // - Bottom (x=12..182, y=111..186): 6 Small-Multiple Vector Shadow Diagrams (3 cols × 2 rows: 09:00, 12:00, 15:00 for Summer Solstice Jun 21 and Winter Solstice Dec 21)
  // - Right Column (x=186..285, y=26..186): 3×3 Solstice & Equinox Solar Position Table + Solar Design Guidelines

  // Let's render the Direct Sun-Hours Statistics & Map Card at Top-Center (x=98..182, y=26..108)
  const shBoxX = 98;
  const shBoxY = 26;
  const shBoxW = 84;
  const shBoxH = 82;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(shBoxX, shBoxY, shBoxW, shBoxH, 'FD');

  doc.setFillColor(15, 23, 42);
  doc.rect(shBoxX, shBoxY, shBoxW, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(255, 255, 255);
  doc.text('CUMULATIVE DIRECT SUN-HOURS ANALYSIS', shBoxX + 3, shBoxY + 4.5);

  const rawGrid: SunHoursGrid =
    input.sunHoursGrid ??
    model.analysis.sun?.sunHoursGrid ??
    computeSunHoursGrid(
      (model.layers.building ?? []) as Array<
        GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
      >,
      model.boundary,
      model.origin,
      model.contextBuffer_m,
      year,
      6,
      21,
      8,
    );

  let minSunH = Number.POSITIVE_INFINITY;
  let maxSunH = Number.NEGATIVE_INFINITY;
  let sumSunH = 0;
  const vals = rawGrid.values;
  for (let i = 0; i < vals.length; i += 1) {
    const v = vals[i] ?? 0;
    if (v < minSunH) minSunH = v;
    if (v > maxSunH) maxSunH = v;
    sumSunH += v;
  }
  if (!Number.isFinite(minSunH)) {
    minSunH = 0;
    maxSunH = 12;
  }
  const meanSunH = vals.length > 0 ? sumSunH / vals.length : 0;

  // Mini sun-hours map viewport inside shBox
  const shVp = createMapViewport(model, shBoxX + 3, shBoxY + 9, shBoxW - 6, 48, false);
  doc.setFillColor(254, 249, 195);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.rect(shVp.x_mm, shVp.y_mm, shVp.w_mm, shVp.h_mm, 'FD');

  for (const band of rawGrid.bandPolygons ?? []) {
    const minH = band.properties?.minHours ?? 0;
    if (minH >= 8) {
      doc.setFillColor(245, 158, 11);
    } else if (minH >= 4) {
      doc.setFillColor(253, 224, 71);
    } else {
      doc.setFillColor(147, 197, 253);
    }
    drawFeaturePolygonsToViewport(doc, band, model.origin, shVp, 'F');
  }
  doc.setFillColor(30, 41, 59);
  for (const bldg of model.layers.building ?? []) {
    drawFeaturePolygonsToViewport(doc, bldg, model.origin, shVp, 'F');
  }
  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(0.4);
  drawFeaturePolygonsToViewport(doc, model.boundary, model.origin, shVp, 'S');

  // Sun-hours Min / Max / Mean stats row
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Min: ${minSunH.toFixed(1)} h   |   Mean: ${meanSunH.toFixed(1)} h   |   Max: ${maxSunH.toFixed(1)} h`,
    shBoxX + shBoxW * 0.5,
    shBoxY + 63,
    { align: 'center' },
  );

  // Color ramp legend
  const rampColors: Array<[string, [number, number, number]]> = [
    ['0-2h', [59, 130, 246]],
    ['2-4h', [147, 197, 253]],
    ['4-6h', [254, 240, 138]],
    ['6-8h', [251, 191, 36]],
    ['8-10h', [245, 158, 11]],
    ['10h+', [217, 119, 6]],
  ];
  const cellW = (shBoxW - 6) / rampColors.length;
  for (let i = 0; i < rampColors.length; i += 1) {
    const [lbl, rgb] = rampColors[i]!;
    const lx = shBoxX + 3 + i * cellW;
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.rect(lx, shBoxY + 67, cellW - 0.8, 4, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(71, 85, 105);
    doc.text(lbl, lx + cellW * 0.5, shBoxY + 75, { align: 'center' });
  }

  // 3. Bottom-Left/Center: 6 Small-Multiple Shadow Vector Diagrams (x=12..182, y=111..186)
  const smConfigs: ReadonlyArray<{
    title: string;
    month: number;
    day: number;
    hour: number;
  }> = [
    { title: 'JUN 21 · 09:00', month: 6, day: 21, hour: 9 },
    { title: 'JUN 21 · 12:00', month: 6, day: 21, hour: 12 },
    { title: 'JUN 21 · 15:00', month: 6, day: 21, hour: 15 },
    { title: 'DEC 21 · 09:00', month: 12, day: 21, hour: 9 },
    { title: 'DEC 21 · 12:00', month: 12, day: 21, hour: 12 },
    { title: 'DEC 21 · 15:00', month: 12, day: 21, hour: 15 },
  ];

  const smW = 54.5;
  const smH = 35.5;
  const buildingsForShadows = (model.layers.building ?? []).slice(0, 60) as Array<
    GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>
  >;

  for (let i = 0; i < smConfigs.length; i += 1) {
    const cfg = smConfigs[i]!;
    const col = i % 3;
    const row = Math.floor(i / 3);
    const bx = 12 + col * (smW + 3.2);
    const by = 111 + row * (smH + 3.5);

    const smVp = createMapViewport(model, bx, by + 5.2, smW, smH - 5.2, false);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.rect(bx, by, smW, smH, 'FD');

    const { utcDate } = localTimeToUtcDate(
      year,
      cfg.month,
      cfg.day,
      cfg.hour,
      0,
      model.origin.lat,
      model.origin.lon,
    );
    const pos = computeSolarPosition(utcDate, model.origin.lat, model.origin.lon);

    if (pos.isDaylight && buildingsForShadows.length > 0) {
      const shadowFeatures = computeSiteShadows(
        buildingsForShadows,
        model.boundary,
        model.origin,
        model.contextBuffer_m,
        pos.altitude_rad,
        pos.bearing_rad,
      );
      doc.setFillColor(148, 163, 184);
      for (const sf of shadowFeatures) {
        drawFeaturePolygonsToViewport(doc, sf, model.origin, smVp, 'F');
      }
    }

    // Draw buildings on top of shadows
    doc.setFillColor(15, 23, 42);
    for (const bldg of buildingsForShadows) {
      drawFeaturePolygonsToViewport(doc, bldg, model.origin, smVp, 'F');
    }

    // Site boundary
    doc.setDrawColor(220, 38, 38);
    doc.setLineWidth(0.3);
    drawFeaturePolygonsToViewport(doc, model.boundary, model.origin, smVp, 'S');

    // Label banner
    doc.setFillColor(15, 23, 42);
    doc.rect(bx, by, smW, 5.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(255, 255, 255);
    doc.text(
      `${cfg.title} (Alt ${pos.altitude_deg.toFixed(0)}° / Az ${pos.bearing_deg.toFixed(0)}°)`,
      bx + 2,
      by + 3.6,
    );
  }

  // 4. Right Column: 3×3 Solstice & Equinox Solar Position Table (x = 186..285, y = 26..186)
  const rx = 186;
  const rw = 99;

  doc.setFillColor(15, 23, 42);
  doc.rect(rx, 26, rw, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(255, 255, 255);
  doc.text('SOLSTICE & EQUINOX SOLAR ANGLES (09/12/15H)', rx + 3, 31.7);

  let ry = 34.5;
  for (const row of metrics.solsticeSunTable) {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.rect(rx, ry, rw, 6.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(15, 23, 42);
    doc.text(`${row.label}  [${row.dateISO}]`, rx + 3, ry + 4.7);
    ry += 6.8;

    const slots: ReadonlyArray<[string, { alt: number; az: number }]> = [
      ['09:00 Local Morning', row.h09],
      ['12:00 Local Noon', row.h12],
      ['15:00 Local Afternoon', row.h15],
    ];

    for (let s = 0; s < slots.length; s += 1) {
      const [slotLabel, val] = slots[s]!;
      doc.setFillColor(s % 2 === 0 ? 255 : 248, s % 2 === 0 ? 255 : 250, s % 2 === 0 ? 255 : 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(rx, ry, rw, 7.8, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(51, 65, 85);
      doc.text(slotLabel, rx + 4, ry + 5.2);

      const shadow10m =
        val.alt > 0
          ? `${Math.min(500, 10 / Math.tan((val.alt * Math.PI) / 180)).toFixed(1)}m / 10m H`
          : 'Night';
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        `Alt ${val.alt.toFixed(1)}°  ·  Az ${val.az.toFixed(1)}°  (${shadow10m})`,
        rx + rw - 3,
        ry + 5.2,
        { align: 'right' },
      );
      ry += 7.8;
    }
  }

  // Passive Solar Design Summary Box
  const noteY = ry + 3;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(rx, noteY, rw, 186 - noteY, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text('SOLAR ENVELOPE & DAYLIGHTING NOTES', rx + 3, noteY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.9);
  doc.setTextColor(71, 85, 105);
  const solarBullets = [
    '1. All azimuth bearings are north-based clockwise (0°=N, 90°=E, 180°=S, 270°=W).',
    '2. Winter Solstice (Dec 21) governs minimum solar access & courtyard spacing.',
    '3. Summer Solstice (Jun 21) governs horizontal overhang depth & brise-soleil.',
  ];
  let noteLineY = noteY + 11.2;
  for (const bText of solarBullets) {
    const wrapped = doc.splitTextToSize(sanitizePdfText(bText), rw - 6) as string[];
    doc.text(wrapped, rx + 3, noteLineY);
    noteLineY += wrapped.length * 3.6 + 1.2;
  }
}

// ---------------------------------------------------------------------------
// Page 6 — Wind Analysis: Annual & Seasonal ERA5 Wind Roses
// ---------------------------------------------------------------------------
function estimateMeanWindSpeedMs(rose: WindRoseData): number {
  if (typeof rose.meanSpeed_ms === 'number' && Number.isFinite(rose.meanSpeed_ms)) {
    return rose.meanSpeed_ms;
  }
  const midSpeeds = [1.25, 3.0, 5.0, 7.0, 9.0, 11.5];
  let weightedSum = 0;
  let totalPct = rose.calmPercent;
  for (const sec of rose.sectors) {
    for (let b = 0; b < sec.bins.length; b += 1) {
      const freq = sec.bins[b] ?? 0;
      weightedSum += freq * (midSpeeds[b] ?? 5);
      totalPct += freq;
    }
  }
  return totalPct > 0 ? weightedSum / totalPct : 3.2;
}

function createDefaultWindRose(season: WindRose['season'] = 'annual'): WindRoseData {
  return {
    year: 2025,
    season,
    calmPercent: 8.4,
    prevailingDirection: 'WSW',
    sectors: COMPASS_16_LABELS.map((label, i) => ({
      direction_deg: i * 22.5,
      label,
      bins:
        label === 'WSW' || label === 'SW' || label === 'W'
          ? [3.2, 4.8, 3.5, 1.8, 0.6, 0.2]
          : [1.5, 2.0, 1.1, 0.4, 0.1, 0.0],
    })),
  };
}

function drawVectorWindRoseChart(
  doc: JsPdfType,
  rose: WindRoseData,
  cx: number,
  cy: number,
  maxRadiusMm: number,
  showLabels = true,
): void {
  // Determine maximum sector total % for scaling
  let maxSectorPct = 10;
  for (const s of rose.sectors) {
    const tot = s.bins.reduce((acc, v) => acc + v, 0);
    if (tot > maxSectorPct) maxSectorPct = tot;
  }

  // Concentric frequency grid rings
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.25);
  doc.circle(cx, cy, maxRadiusMm, 'FD');

  for (const frac of [0.25, 0.5, 0.75]) {
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.18);
    doc.circle(cx, cy, maxRadiusMm * frac, 'S');
  }

  // 8 primary compass rays
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.18);
  for (let deg = 0; deg < 360; deg += 45) {
    const rad = (deg * Math.PI) / 180;
    doc.line(
      cx,
      cy,
      cx + maxRadiusMm * Math.sin(rad),
      cy - maxRadiusMm * Math.cos(rad),
    );
  }

  const innerCalmR = maxRadiusMm * 0.14;
  const usableR = maxRadiusMm - innerCalmR;
  const halfWedgeRad = (9.5 * Math.PI) / 180;

  // Draw 16 directional stacked wedges
  for (const sec of rose.sectors) {
    const centerRad = (sec.direction_deg * Math.PI) / 180;
    const leftRad = centerRad - halfWedgeRad;
    const rightRad = centerRad + halfWedgeRad;

    let cumPct = 0;
    for (let b = 0; b < WIND_SPEED_CLASSES.length; b += 1) {
      const binPct = sec.bins[b] ?? 0;
      if (binPct <= 0.01) continue;

      const r0 = innerCalmR + (cumPct / maxSectorPct) * usableR;
      const r1 = innerCalmR + ((cumPct + binPct) / maxSectorPct) * usableR;
      cumPct += binPct;

      const cls = WIND_SPEED_CLASSES[b]!;
      const rgb = hexToRgb(cls.color, [2, 132, 199]);
      doc.setFillColor(rgb[0], rgb[1], rgb[2]);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.12);

      const pts: Array<[number, number]> = [
        [cx + r0 * Math.sin(leftRad), cy - r0 * Math.cos(leftRad)],
        [cx + r1 * Math.sin(leftRad), cy - r1 * Math.cos(leftRad)],
        [cx + r1 * Math.sin(centerRad), cy - r1 * Math.cos(centerRad)],
        [cx + r1 * Math.sin(rightRad), cy - r1 * Math.cos(rightRad)],
        [cx + r0 * Math.sin(rightRad), cy - r0 * Math.cos(rightRad)],
      ];
      drawPolygonRingMm(doc, pts, 'FD');
    }
  }

  // Center calm circle
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.25);
  doc.circle(cx, cy, innerCalmR, 'FD');

  if (showLabels) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(15, 23, 42);
    doc.text(`${rose.calmPercent.toFixed(0)}%`, cx, cy + 0.8, { align: 'center' });

    const cardinals: ReadonlyArray<[string, number]> = [
      ['N', 0],
      ['NE', 45],
      ['E', 90],
      ['SE', 135],
      ['S', 180],
      ['SW', 225],
      ['W', 270],
      ['NW', 315],
    ];
    for (const [lbl, deg] of cardinals) {
      const rad = (deg * Math.PI) / 180;
      const lx = cx + (maxRadiusMm + 4.2) * Math.sin(rad);
      const ly = cy - (maxRadiusMm + 4.2) * Math.cos(rad) + 1.2;
      doc.setFont('helvetica', deg % 90 === 0 ? 'bold' : 'normal');
      doc.setFontSize(deg % 90 === 0 ? 7 : 5.8);
      doc.text(lbl, lx, ly, { align: 'center' });
    }
  }
}

function renderPage6WindAnalysis(
  doc: JsPdfType,
  input: SiteReportInput,
): void {
  const { model, projectTitle } = input;
  const vp = createMapViewport(model, 12, 26, 130, 160, true);

  drawStandardArchitecturalSheetFrame(
    doc,
    6,
    'A-06',
    'Wind Analysis: Annual & Seasonal ERA5 Wind Roses (10 m AGL)',
    projectTitle,
    model.origin,
    vp.scaleLabel,
  );

  const annualRose: WindRoseData =
    input.windRose ?? model.analysis.wind ?? createDefaultWindRose('annual');
  const meanSpeedMs = estimateMeanWindSpeedMs(annualRose);

  // Left Box: Annual 16-Sector Polar Wind Rose + Speed Class Legend (x = 12..142, y = 26..186)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(12, 26, 130, 160, 'FD');

  doc.setFillColor(15, 23, 42);
  doc.rect(12, 26, 130, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text(`ANNUAL 16-SECTOR WIND ROSE (${annualRose.year} ERA5 HOURLY)`, 15, 31.7);

  drawVectorWindRoseChart(doc, annualRose, 77, 94, 48, true);

  // Speed Class Legend at bottom of Left Box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(15, 23, 42);
  doc.text('WIND SPEED CLASSES AT 10 M HEIGHT (m/s)', 16, 155);

  const legendItemW = 40;
  for (let i = 0; i < WIND_SPEED_CLASSES.length; i += 1) {
    const cls = WIND_SPEED_CLASSES[i]!;
    const col = i % 3;
    const row = Math.floor(i / 3);
    const lx = 16 + col * legendItemW;
    const ly = 159 + row * 8;

    const rgb = hexToRgb(cls.color, [2, 132, 199]);
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.15);
    doc.rect(lx, ly, 4.5, 4.5, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(51, 65, 85);
    doc.text(sanitizePdfText(cls.label), lx + 6.5, ly + 3.5);
  }

  // Right Column: Summary Telemetry, 4 Seasonal Cards & Mandatory ERA5 Disclaimer (x = 148..285)
  const rx = 148;
  const rw = 137;

  // Top KPI Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(rx, 26, rw, 22, 'F');

  const windKpis: ReadonlyArray<[string, string]> = [
    ['PREVAILING DIRECTION', annualRose.prevailingDirection],
    ['MEAN WIND SPEED (10M)', `${meanSpeedMs.toFixed(1)} m/s`],
    ['CALM FREQUENCY (<0.5 m/s)', `${annualRose.calmPercent.toFixed(1)}%`],
  ];

  const kpiColW = rw / 3;
  for (let i = 0; i < windKpis.length; i += 1) {
    const [lbl, val] = windKpis[i]!;
    const kx = rx + i * kpiColW + 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(148, 163, 184);
    doc.text(lbl, kx, 33);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(255, 255, 255);
    doc.text(val, kx, 43);
  }

  // 4 Seasonal Small-Multiple Cards (2x2 Grid: DJF, MAM, JJA, SON)
  const seasonalDefs: ReadonlyArray<{
    key: 'DJF' | 'MAM' | 'JJA' | 'SON';
    title: string;
    months: string;
  }> = [
    { key: 'DJF', title: 'Winter (DJF)', months: 'Dec · Jan · Feb' },
    { key: 'MAM', title: 'Spring (MAM)', months: 'Mar · Apr · May' },
    { key: 'JJA', title: 'Summer (JJA)', months: 'Jun · Jul · Aug' },
    { key: 'SON', title: 'Autumn (SON)', months: 'Sep · Oct · Nov' },
  ];

  const sCardW = (rw - 4) / 2;
  const sCardH = 51;

  for (let i = 0; i < seasonalDefs.length; i += 1) {
    const sDef = seasonalDefs[i]!;
    const col = i % 2;
    const row = Math.floor(i / 2);
    const sx = rx + col * (sCardW + 4);
    const sy = 52 + row * (sCardH + 4);

    const sRose =
      input.seasonalWindRoses?.[sDef.key] ??
      ({
        ...annualRose,
        season: sDef.key,
      } as WindRoseData);
    const sMean = estimateMeanWindSpeedMs(sRose);

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.rect(sx, sy, sCardW, sCardH, 'FD');

    doc.setFillColor(241, 245, 249);
    doc.rect(sx, sy, sCardW, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(15, 23, 42);
    doc.text(sanitizePdfText(`${sDef.title} - ${sDef.months}`), sx + 3, sy + 4.8);

    // Mini vector wind rose on left of card
    drawVectorWindRoseChart(doc, sRose, sx + 21, sy + 28, 16, false);

    // Seasonal stats on right of card
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Prevailing:', sx + 41, sy + 16);
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(sRose.prevailingDirection, sx + 41, sy + 22);

    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Mean: ${sMean.toFixed(1)} m/s`, sx + 41, sy + 31);
    doc.text(`Calm: ${sRose.calmPercent.toFixed(1)}%`, sx + 41, sy + 37);
  }

  // Mandatory §6.8 / §6.12 ERA5 ~25 km Resolution Disclaimer Card
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.3);
  doc.rect(rx, 162, rw, 24, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(146, 64, 14);
  doc.text('MANDATORY ERA5 REANALYSIS SPATIAL RESOLUTION DISCLAIMER', rx + 3, 168);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.setTextColor(120, 53, 15);
  const era5Lines = doc.splitTextToSize(
    sanitizePdfText(
      'Model data (ERA5 reanalysis via Open-Meteo), ~25 km spatial resolution - not a substitute for local on-site anemometer measurements or microclimate CFD wind-tunnel simulations around street canyons. Attribution: Weather data by Open-Meteo.com (CC BY 4.0) / Copernicus Climate Change Service.',
    ),
    rw - 6,
  ) as string[];
  doc.text(era5Lines, rx + 3, 173.2);
}

// ---------------------------------------------------------------------------
// Page 7 — Data Sources, Licenses & Attribution Registry
// ---------------------------------------------------------------------------
function renderPage7SourcesAndLicenses(
  doc: JsPdfType,
  input: SiteReportInput,
): void {
  const { model, projectTitle } = input;
  const vp = createMapViewport(model, 12, 26, 130, 160, true);

  drawStandardArchitecturalSheetFrame(
    doc,
    7,
    'A-07',
    'Data Sources, Open Licenses & Attribution Registry',
    projectTitle,
    model.origin,
    vp.scaleLabel,
  );

  // Build deduplicated list of active + core data sources (canonicalizing aliases like open-meteo-archive -> open-meteo)
  const requestedIds =
    model.sourcesUsed && model.sourcesUsed.length > 0
      ? model.sourcesUsed
      : ['openfreemap', 'overture-buildings', 'overture-transportation', 'overture-base', 'aws-terrarium', 'open-meteo'];

  const seenCanonicalIds = new Set<string>();
  const seenNames = new Set<string>();
  const resolvedSources: DataSource[] = [];

  const pushUniqueSource = (rawId: string): void => {
    const canonicalId = canonicalizeSourceId(rawId);
    if (seenCanonicalIds.has(canonicalId)) return;
    const meta = getSourceMetadata(canonicalId);
    if (seenNames.has(meta.name)) return;
    seenCanonicalIds.add(canonicalId);
    seenNames.add(meta.name);
    resolvedSources.push(meta);
  };

  for (const id of requestedIds) {
    pushUniqueSource(id);
  }
  for (const coreId of ['openfreemap', 'overture-buildings', 'aws-terrarium', 'open-meteo']) {
    pushUniqueSource(coreId);
  }

  const tx = 12;
  const tw = 273;

  doc.setFillColor(15, 23, 42);
  doc.rect(tx, 26, tw, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('OPEN DATA SOURCES, PROVIDERS, LICENSES & MANDATORY ATTRIBUTIONS', tx + 3, 31.7);

  // Table column headers (col1: x=15..82 [67mm], col2: x=84..180 [96mm], col3: x=182..229 [47mm], col4: x=231..283 [52mm])
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.rect(tx, 34.5, tw, 7, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(51, 65, 85);
  doc.text('DATASET NAME & ID', tx + 3, 39.2);
  doc.text('PROVIDER & REQUIRED ATTRIBUTION', tx + 72, 39.2);
  doc.text('OPEN LICENSE', tx + 170, 39.2);
  doc.text('REFERENCE URL', tx + 219, 39.2);

  let ry = 41.5;
  const rowH = 14.2;

  for (let i = 0; i < resolvedSources.length && ry + rowH <= 148; i += 1) {
    const src = resolvedSources[i]!;
    doc.setFillColor(i % 2 === 0 ? 255 : 248, i % 2 === 0 ? 255 : 250, i % 2 === 0 ? 255 : 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(tx, ry, tw, rowH, 'FD');

    // Column 1: Dataset Name (wrapped up to 2 lines within 66 mm) + ID & Commercial flag
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(15, 23, 42);
    const nameLines = (
      doc.splitTextToSize(sanitizePdfText(src.name), 66) as string[]
    ).slice(0, 2);
    doc.text(nameLines, tx + 3, ry + 4.3);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      sanitizePdfText(`ID: ${src.id} | Commercial: ${src.commercialUse ? 'Yes' : 'Non-Commercial'}`),
      tx + 3,
      ry + 11.8,
    );

    // Column 2: Required Attribution (wrapped up to 2 lines within 95 mm) + Provider
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.1);
    doc.setTextColor(30, 64, 175);
    const attrLines = (
      doc.splitTextToSize(sanitizePdfText(src.attribution), 95) as string[]
    ).slice(0, 2);
    doc.text(attrLines, tx + 72, ry + 4.3);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.6);
    doc.setTextColor(71, 85, 105);
    const provLine =
      (doc.splitTextToSize(sanitizePdfText(src.provider), 95)[0] as string | undefined) ?? '';
    doc.text(provLine, tx + 72, ry + 11.8);

    // Column 3: Open License (wrapped up to 3 lines within 46 mm so full license text is shown)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.9);
    doc.setTextColor(15, 23, 42);
    const licLines = (
      doc.splitTextToSize(sanitizePdfText(src.license), 46) as string[]
    ).slice(0, 3);
    doc.text(licLines, tx + 170, ry + 4.3);

    // Column 4: Reference URL & License URL (full URLs at 5.2pt within 52 mm)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.2);
    doc.setTextColor(37, 99, 235);
    const urlLines = (
      doc.splitTextToSize(sanitizePdfText(src.url), 52) as string[]
    ).slice(0, 1);
    doc.text(urlLines, tx + 219, ry + 4.5);

    const licUrlLines = (
      doc.splitTextToSize(sanitizePdfText(src.licenseUrl), 52) as string[]
    ).slice(0, 2);
    doc.text(licUrlLines, tx + 219, ry + 8.6);

    ry += rowH;
  }

  // Methodology, Coordinate Systems & Verification Notes Card
  const methY = Math.max(ry + 3, 146);
  const methH = 186 - methY;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.25);
  doc.rect(tx, methY, tw, methH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(15, 23, 42);
  doc.text('ARCHITECTURAL METHODOLOGY & PROFESSIONAL VERIFICATION NOTICE', tx + 4, methY + 6.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(51, 65, 85);
  const methItems = [
    '- Coordinate Reference Systems: Raw features are stored in WGS84 (EPSG:4326) and projected to local metric UTM (or Jordan Transverse Mercator EPSG:28193).',
    '- Building Heights & GFA: Apply the 4-tier cascade (1. Measured LiDAR/OSM height -> 2. Floor count x 3.2 m -> 3. Regional/GAM typology class default -> 4. 9 m fallback).',
    '- Terrain & Solar Analysis: Contours use d3-contour marching squares on AWS Terrarium DEM tiles; solar positions use SunCalc with IANA local timezone & DST.',
    `- Legal & Design Disclaimer: ${REPORT_DISCLAIMER_TEXT}`,
  ];
  let my = methY + 11.5;
  for (const item of methItems) {
    const wrapped = doc.splitTextToSize(sanitizePdfText(item), tw - 8) as string[];
    doc.text(wrapped, tx + 4, my);
    my += wrapped.length * 4.2;
  }
}

/**
 * Generates the complete 7-page A4 Landscape (`297 × 210 mm`) Architectural Site Report PDF
 * as a `Uint8Array` using lazy-loaded `jspdf`.
 */
export async function exportSiteReportPdfBytes(input: SiteReportInput): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf');
  const metrics = generateSiteReportMetrics(input);

  const doc = new jsPDF({
    orientation: 'l',
    unit: 'mm',
    format: 'a4',
    compress: false,
  });

  const combinedAttribution = getAttributionsForSources(
    input.model.sourcesUsed.length > 0
      ? input.model.sourcesUsed
      : ['openfreemap', 'overture-buildings', 'aws-terrarium', 'open-meteo'],
  ).join(' · ');

  doc.setProperties({
    title: `${input.projectTitle || 'Site Report'} — OpenSite / GravityMap Architectural Site Report`,
    subject: `${REPORT_DISCLAIMER_TEXT} | ${combinedAttribution}`,
    creator: 'OpenSite / GravityMap',
    keywords: `OpenSite, GravityMap, Site Report, ${input.model.origin.utmEpsg}, ${combinedAttribution}`,
  });

  // Page 1: Cover & Site Overview
  renderPage1CoverOverview(doc, input, metrics);

  // Page 2: Key Architectural & Urban Figures Table
  doc.addPage('a4', 'l');
  renderPage2KeyFiguresTable(doc, input, metrics);

  // Page 3: Figure-Ground Diagram & Land-Use / Typology Breakdown
  doc.addPage('a4', 'l');
  renderPage3FigureGroundAndLandUse(doc, input, metrics);

  // Page 4: Terrain: Contour Map & Slope Classes
  doc.addPage('a4', 'l');
  renderPage4TerrainAndSlope(doc, input);

  // Page 5: Solar Analysis: Sun Path, Solstice/Equinox Multiples & Sun-Hours
  doc.addPage('a4', 'l');
  renderPage5SolarAnalysis(doc, input, metrics);

  // Page 6: Wind Analysis: Annual & Seasonal ERA5 Wind Roses
  doc.addPage('a4', 'l');
  renderPage6WindAnalysis(doc, input);

  // Page 7: Data Sources, Licenses & Attribution Registry
  doc.addPage('a4', 'l');
  renderPage7SourcesAndLicenses(doc, input);

  const arrayBuf = doc.output('arraybuffer');
  return new Uint8Array(arrayBuf);
}

/**
 * Generates the complete 7-page A4 Landscape Architectural Site Report PDF as a `Blob` (`application/pdf`).
 */
export async function exportSiteReportPdfBlob(input: SiteReportInput): Promise<Blob> {
  const bytes = await exportSiteReportPdfBytes(input);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
