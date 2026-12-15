// tests/unit/report-pdf.test.ts
import { describe, expect, it } from 'vitest';
import type { TerrainAnalysisResult } from '../../src/analysis/terrain';
import { COMPASS_16_LABELS } from '../../src/analysis/wind';
import { buildReport } from '../../src/report/build';
import {
  exportSiteReportPdfBlob,
  exportSiteReportPdfBytes,
  generateSiteReportMetrics,
  REPORT_DISCLAIMER_TEXT,
  type SiteReportInput,
  type WindRoseData,
} from '../../src/export/report-pdf';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import { computeUtmOrigin, localMetersToWgs84 } from '../../src/geo/projection';
import type { BuildingProps, SiteModel } from '../../src/model/types';

function createLocalRectPolygon(
  origin: SiteModel['origin'],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): GeoJSON.Polygon {
  const p1 = localMetersToWgs84(minX, minY, origin);
  const p2 = localMetersToWgs84(maxX, minY, origin);
  const p3 = localMetersToWgs84(maxX, maxY, origin);
  const p4 = localMetersToWgs84(minX, maxY, origin);
  return {
    type: 'Polygon',
    coordinates: [[p1, p2, p3, p4, p1]],
  };
}

function buildSyntheticSiteModel(centerLon = 6.6414, centerLat = 49.7567): SiteModel {
  // 100 m x 100 m drawn site boundary (~10,000 m² = 1.0 ha)
  const exactBoundary = createMetricRectanglePolygon(centerLon, centerLat, 100, 100);
  const origin = computeUtmOrigin(exactBoundary);

  // 4 buildings inside the drawn site boundary (-50..50 m):
  // 1. 20x20 m (400 m²), height 16 m (measured), 5 floors, commercial -> GFA = 2,000 m²
  // 2. 10x20 m (200 m²), height 9.6 m (floors), 3 floors, residential -> GFA = 600 m²
  // 3. 10x10 m (100 m²), height 12 m (measured), 4 floors, residential -> GFA = 400 m²
  // 4. 10x10 m (100 m²), height 9 m (class_default), 3 floors, public -> GFA = 300 m²
  // Total inside footprint = 800 m² (~8.0% of 10,000 m²), Total inside GFA = 3,300 m² (FAR ~0.33)
  // Height mix inside site: 2 measured (50%), 1 floors (25%), 1 default (25%)
  const insideBuildings: Array<GeoJSON.Feature<GeoJSON.Polygon, BuildingProps>> = [
    {
      type: 'Feature',
      id: 'bldg-in-1',
      properties: {
        layer: 'building',
        id: 'overture-buildings:in-1',
        height_m: 16,
        height_source: 'measured',
        min_height_m: 0,
        floors: 5,
        use: 'commercial',
        name: 'Hauptmarkt Commercial Block',
        source: { sourceId: 'overture-buildings', originalId: 'in-1' },
      },
      geometry: createLocalRectPolygon(origin, -30, -30, -10, -10),
    },
    {
      type: 'Feature',
      id: 'bldg-in-2',
      properties: {
        layer: 'building',
        id: 'overture-buildings:in-2',
        height_m: 9.6,
        height_source: 'floors',
        min_height_m: 0,
        floors: 3,
        use: 'residential',
        source: { sourceId: 'overture-buildings', originalId: 'in-2' },
      },
      geometry: createLocalRectPolygon(origin, 5, -25, 15, -5),
    },
    {
      type: 'Feature',
      id: 'bldg-in-3',
      properties: {
        layer: 'building',
        id: 'overture-buildings:in-3',
        height_m: 12,
        height_source: 'measured',
        min_height_m: 0,
        floors: 4,
        use: 'residential',
        source: { sourceId: 'overture-buildings', originalId: 'in-3' },
      },
      geometry: createLocalRectPolygon(origin, -25, 10, -15, 20),
    },
    {
      type: 'Feature',
      id: 'bldg-in-4',
      properties: {
        layer: 'building',
        id: 'overture-buildings:in-4',
        height_m: 9,
        height_source: 'class_default',
        min_height_m: 0,
        floors: 3,
        use: 'public',
        source: { sourceId: 'overture-buildings', originalId: 'in-4' },
      },
      geometry: createLocalRectPolygon(origin, 15, 15, 25, 25),
    },
  ];

  // 1 context building outside the 100x100m site boundary (at +80..+95 m in the +100 m buffer)
  const contextBuilding: GeoJSON.Feature<GeoJSON.Polygon, BuildingProps> = {
    type: 'Feature',
    id: 'bldg-ctx-1',
    properties: {
      layer: 'building',
      id: 'overture-buildings:ctx-1',
      height_m: 22,
      height_source: 'measured',
      min_height_m: 0,
      floors: 7,
      use: 'commercial',
      source: { sourceId: 'overture-buildings', originalId: 'ctx-1' },
    },
    geometry: createLocalRectPolygon(origin, 75, 75, 90, 90),
  };

  const greenFeature: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    id: 'green-1',
    properties: {
      layer: 'green',
      id: 'overture-base:green-1',
      class: 'park',
      source: { sourceId: 'overture-base' },
    },
    geometry: createLocalRectPolygon(origin, -45, 25, -25, 45), // 20x20 m = 400 m²
  };

  const roadFeature: GeoJSON.Feature<GeoJSON.LineString> = {
    type: 'Feature',
    id: 'road-1',
    properties: {
      layer: 'road',
      id: 'overture-transportation:road-1',
      class: 'primary',
      width_m: 9,
      source: { sourceId: 'overture-transportation' },
    },
    geometry: {
      type: 'LineString',
      coordinates: [
        localMetersToWgs84(-60, 0, origin),
        localMetersToWgs84(60, 0, origin),
      ],
    },
  };

  const parcelFeature: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    id: 'parcel-1',
    properties: {
      layer: 'parcel',
      id: 'rlp-alkis-parcels:102/4',
      label: '102/4',
      area_m2: 1200,
      source: { sourceId: 'rlp-alkis-parcels' },
    },
    geometry: createLocalRectPolygon(origin, -35, -35, 0, 0),
  };

  return {
    id: 'test-site-trier-001',
    createdAt: '2026-06-21T12:00:00.000Z',
    boundary: exactBoundary,
    contextBuffer_m: 100,
    origin,
    layers: {
      building: [...insideBuildings, contextBuilding],
      building_part: [],
      road: [roadFeature],
      rail: [],
      water: [],
      waterway: [],
      green: [greenFeature],
      landuse: [],
      parcel: [parcelFeature],
      contour: [],
      tree: [],
    },
    terrain: {
      width: 4,
      height: 4,
      bbox: [6.639, 49.755, 6.643, 49.758],
      cellSize_m: 25,
      values: new Float32Array([
        136, 138, 140, 142,
        137, 139, 141, 144,
        138, 140, 143, 146,
        140, 142, 145, 148,
      ]),
      minElevation_m: 136,
      maxElevation_m: 148,
      meanElevation_m: 141.2,
      meanSlope_deg: 4.5,
    },
    analysis: {},
    sourcesUsed: [
      'openfreemap',
      'overture-buildings',
      'overture-transportation',
      'overture-base',
      'aws-terrarium',
      'open-meteo',
      'rlp-alkis-parcels',
    ],
  };
}

describe('Site report PDF (src/export/report-pdf.ts)', () => {
  it('generateSiteReportMetrics accurately computes area, coverage %, GFA, FAR, height mix, and solstice/equinox solar angles', () => {
    const model = buildSyntheticSiteModel(6.6414, 49.7567);
    const metrics = generateSiteReportMetrics({
      model,
      projectTitle: 'Trier Hauptmarkt Urban Study',
      analysisDateISO: '2026-06-21',
    });

    // 1. Site area: 100 m x 100 m = 10,000 m² (1.0 ha) within ±0.5%
    expect(metrics.siteArea_m2).toBeGreaterThan(9950);
    expect(metrics.siteArea_m2).toBeLessThan(10050);
    expect(metrics.siteArea_ha).toBeCloseTo(1.0, 2);

    // 2. Inside buildings vs. +100 m context buffer buildings
    expect(metrics.buildingsInsideSiteCount).toBe(4);
    expect(metrics.buildingsInContextCount).toBe(1);

    // 3. Footprint area (400 + 200 + 100 + 100 = 800 m²) and coverage (~8.0%)
    expect(metrics.buildingFootprintArea_m2).toBeGreaterThan(794);
    expect(metrics.buildingFootprintArea_m2).toBeLessThan(806);
    expect(metrics.footprintCoverage_pct).toBeCloseTo(8.0, 1);

    // 4. Estimated GFA (400*5 + 200*3 + 100*4 + 100*3 = 3,300 m²) & FAR (~0.33)
    expect(metrics.estimatedGfa_m2).toBeGreaterThan(3280);
    expect(metrics.estimatedGfa_m2).toBeLessThan(3320);
    expect(metrics.estimatedFar).toBeCloseTo(0.33, 2);

    // 5. Heights: (16 + 9.6 + 12 + 9) / 4 = 11.65 m mean, 16 m max
    expect(metrics.meanHeight_m).toBeCloseTo(11.65, 2);
    expect(metrics.maxHeight_m).toBe(16);

    // 6. Height-source mix: 2 measured (50%), 1 floors (25%), 1 default (25%)
    expect(metrics.heightMix.measuredPct).toBeCloseTo(50, 1);
    expect(metrics.heightMix.floorsPct).toBeCloseTo(25, 1);
    expect(metrics.heightMix.defaultPct).toBeCloseTo(25, 1);

    // 7. Use breakdown & land cover summary
    expect(metrics.useBreakdown.length).toBe(3);
    const commUse = metrics.useBreakdown.find((u) => u.use === 'commercial');
    expect(commUse?.count).toBe(1);
    expect(commUse?.pct).toBeCloseTo(50, 1); // 400 m² / 800 m² = 50%

    expect(metrics.landCoverSummary.greenArea_m2).toBeGreaterThan(395);
    expect(metrics.landCoverSummary.roadCount).toBe(1);
    expect(metrics.landCoverSummary.parcelCount).toBe(1);

    // 8. 3x3 Solstice / Equinox Sun Angle Matrix (Jun 21, Mar 21, Dec 21 at 09:00, 12:00, 15:00)
    expect(metrics.solsticeSunTable).toHaveLength(3);
    const summer = metrics.solsticeSunTable[0]!;
    const equinox = metrics.solsticeSunTable[1]!;
    const winter = metrics.solsticeSunTable[2]!;

    expect(summer.dateISO).toBe('2026-06-21');
    expect(equinox.dateISO).toBe('2026-03-21');
    expect(winter.dateISO).toBe('2026-12-21');

    // Summer solstice noon altitude > equinox noon altitude > winter solstice noon altitude in Trier (49.75°N)
    expect(summer.h12.alt).toBeGreaterThan(55);
    expect(equinox.h12.alt).toBeGreaterThan(35);
    expect(equinox.h12.alt).toBeLessThan(summer.h12.alt);
    expect(winter.h12.alt).toBeGreaterThan(14);
    expect(winter.h12.alt).toBeLessThan(20);

    // Morning azimuth is East-Southeast (< 180°), afternoon azimuth is Southwest (> 180°)
    expect(summer.h09.az).toBeLessThan(180);
    expect(summer.h15.az).toBeGreaterThan(180);
  });

  function trierInput(model = buildSyntheticSiteModel(6.6414, 49.7567)): SiteReportInput {
    const mockTerrain: TerrainAnalysisResult = {
      terrainGrid: model.terrain!,
      localBounds: { minX: -150, minY: -150, maxX: 150, maxY: 150 },
      slopeValues_deg: new Float32Array(16).fill(4.5),
      slopeClassDistribution: { flatPct: 68.5, gentlePct: 24.0, moderatePct: 6.5, steepPct: 1.0 },
      contours: [
        {
          type: 'Feature',
          properties: {
            layer: 'contour',
            id: 'contour-140',
            elevation_m: 140,
            isIndex: true,
            label: '140 m',
            source: { sourceId: 'aws-terrarium' },
          },
          geometry: {
            type: 'LineString',
            coordinates: [
              localMetersToWgs84(-45, -20, model.origin),
              localMetersToWgs84(0, -15, model.origin),
              localMetersToWgs84(45, -10, model.origin),
            ],
          },
        },
      ],
      slopePolygons: [],
    };
    const mockWindRose: WindRoseData = {
      year: 2025,
      season: 'annual',
      calmPercent: 7.5,
      prevailingDirection: 'WSW',
      meanSpeed_ms: 3.8,
      sectors: COMPASS_16_LABELS.map((label, i) => ({
        direction_deg: i * 22.5,
        label,
        bins: label === 'WSW' ? [4.0, 5.5, 3.2, 1.4, 0.5, 0.1] : [1.2, 1.8, 0.9, 0.3, 0.0, 0.0],
      })),
    };
    return {
      model,
      projectTitle: 'Trier Hauptmarkt Architectural Site Report',
      terrain: mockTerrain,
      windRose: mockWindRose,
      seasonalWindRoses: {
        DJF: { ...mockWindRose, season: 'DJF', prevailingDirection: 'SW' },
        MAM: { ...mockWindRose, season: 'MAM', prevailingDirection: 'WSW' },
        JJA: { ...mockWindRose, season: 'JJA', prevailingDirection: 'W' },
        SON: { ...mockWindRose, season: 'SON', prevailingDirection: 'SSW' },
      },
      analysisDateISO: '2026-06-21',
      offline: true,
    };
  }

  it('exportSiteReportPdfBytes makes a valid A4 landscape PDF with a sheet for every report page', async () => {
    const reportInput = trierInput();
    const pdfBytes = await exportSiteReportPdfBytes(reportInput);
    expect(pdfBytes).toBeInstanceOf(Uint8Array);
    expect(pdfBytes.byteLength).toBeGreaterThan(15_000);

    const ascii = new TextDecoder('latin1').decode(pdfBytes);
    expect(ascii.slice(0, 5)).toBe('%PDF-');

    // Thirteen sheets; the studies that were not run (walkshed, sections) still have their sheet.
    expect(ascii.includes('/Count 13')).toBe(true);
    const pageObjectMatches = ascii.match(/\/Type\s*\/Page\b/g) ?? [];
    expect(pageObjectMatches.length).toBe(13);
    // A4 landscape in points.
    const box = /\/MediaBox\s*\[([^\]]*)\]/.exec(ascii)?.[1] ?? '';
    const [, , w, h] = box.trim().split(/\s+/).map(Number);
    expect(w).toBeCloseTo(841.89, 1);
    expect(h).toBeCloseTo(595.28, 1);
    // Montserrat is embedded (the app's font), not a built-in one.
    expect(ascii.includes('Montserrat')).toBe(true);

    const blob = await exportSiteReportPdfBlob(reportInput);
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBe(pdfBytes.byteLength);
  });

  it('puts the disclaimer, the page numbers and the credits on the sheets', async () => {
    const built = await buildReport(trierInput());
    expect(built.errors).toEqual([]);
    expect(built.text).toHaveLength(13);
    built.text.forEach((lines, i) => {
      expect(lines).toContain(REPORT_DISCLAIMER_TEXT);
      expect(lines.some((l) => l.includes(`Page ${i + 1} of 13`))).toBe(true);
      expect(lines).toContain('Trier Hauptmarkt Architectural Site Report');
    });
    const all = built.text.flat().join(' | ');
    expect(all).toContain('OpenFreeMap');
    expect(all).toContain('Overture Maps Foundation');
    expect(all).toContain('AWS Open Data');
    expect(all).toContain('Open-Meteo.com');
    expect(all).toContain('LVermGeoRP');
  });

  it('draws a "Not run" sheet for a study that has not been run, and can leave it out', async () => {
    const built = await buildReport(trierInput());
    const notRun = built.plan.filter((p) => !p.ready).map((p) => p.id);
    expect(notRun).toEqual(['walkshed', 'climate', 'sections']);
    const walkSheet = built.text[built.plan.findIndex((p) => p.id === 'walkshed')]!;
    expect(walkSheet).toContain('NOT RUN');
    expect(walkSheet).toContain('The walkshed has not been run.');

    const omitted = await buildReport({ ...trierInput(), missingPages: 'omit' });
    expect(omitted.plan.map((p) => p.id)).not.toContain('walkshed');
    expect(omitted.plan).toHaveLength(10);
    expect(omitted.plan.map((p) => p.sheet)).toEqual(
      Array.from({ length: 10 }, (_, i) => `A-${String(i + 1).padStart(2, '0')}`),
    );
    expect(omitted.text.at(-1)!.some((l) => l.includes('Page 10 of 10'))).toBe(true);
  });

  it('includes Jordan Transverse Mercator (EPSG:28193 / JTM) coordinates on the sheets for Amman sites', async () => {
    // Amman Citadel coordinates (31.9539° N, 35.9349° E)
    const built = await buildReport({
      ...trierInput(buildSyntheticSiteModel(35.9349, 31.9539)),
      projectTitle: 'Amman Jabal Al-Qalaa Site Study',
    });
    const cover = built.text[0]!.join(' | ');
    expect(cover).toContain('EPSG:28193');
    expect(cover).toContain('JTM');
  });
});
