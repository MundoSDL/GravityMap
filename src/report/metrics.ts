// src/report/metrics.ts
// Numbers the report needs from the model: areas, coverage, floor area, height mix, land use and
// the solar angle table. Moved from report-pdf.ts without changes to the calculations.
import { area } from '@turf/area';
import { booleanIntersects } from '@turf/boolean-intersects';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { centroid } from '@turf/centroid';
import { computeSolarPosition, localTimeToUtcDate } from '../analysis/sun';
import { DATA_SOURCES, type DataSource } from '../data/sources';
import type { BuildingProps } from '../model/types';
import type { SiteReportComputedMetrics, SiteReportInput } from './types';

export const REPORT_DISCLAIMER_TEXT =
  'Generated with OpenSite / GravityMap - data may be incomplete; verify before design decisions.';

/**
 * Normalizes legacy/alias dataset IDs to their canonical `DATA_SOURCES` key so datasets
 * never appear twice on the sources page.
 */
export function canonicalizeSourceId(sourceId: string): string {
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

export function safeFeatureAreaM2(feature: GeoJSON.Feature | null | undefined): number {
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

export function parseAnalysisYear(dateStr: string | undefined): number {
  if (dateStr && /^\d{4}/.test(dateStr.trim())) {
    const parsed = Number.parseInt(dateStr.trim().slice(0, 4), 10);
    if (Number.isFinite(parsed) && parsed >= 1970 && parsed <= 2100) {
      return parsed;
    }
  }
  return 2026;
}

/**
 * Computes quantitative site, morphological, land-use, and solar metrics for the site report.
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
