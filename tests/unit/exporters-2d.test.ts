// @vitest-environment jsdom
// tests/unit/exporters-2d.test.ts
import DxfParser from 'dxf-parser';
import { describe, expect, it } from 'vitest';
import { serializeSiteToDxfString } from '../../src/export/dxf';
import { exportSiteToPdfBlob } from '../../src/export/pdf';
import {
  computePngPixelDimensions,
  exportSiteToPngBlob,
} from '../../src/export/png';
import {
  exportSiteToSvgBlob,
  serializeSiteToSvgString,
} from '../../src/export/svg';
import {
  DEFAULT_EXPORT_2D_OPTIONS,
  getCombinedAttribution,
  getPaperDimensionsMm,
  type Export2DOptions,
} from '../../src/export/types';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import {
  computeUtmOrigin,
  localMetersToWgs84,
} from '../../src/geo/projection';
import type {
  BuildingProps,
  RoadProps,
  SiteModel,
} from '../../src/model/types';
import {
  cloneStylePreset,
  HEIGHTS_PRESET,
  SOFT_CONTEXT_PRESET,
} from '../../src/style/presets';
import {
  buildExportFilename,
  generateDxfExport,
  generateSvgExport,
  runExport2D,
} from '../../src/workers/export.worker';

function buildFixtureSiteModel(): SiteModel {
  // 300 m × 300 m site centered at Trier Hauptmarkt (6.6414° E, 49.7567° N)
  const centerLon = 6.6414;
  const centerLat = 49.7567;
  const boundary = createMetricRectanglePolygon(centerLon, centerLat, 300, 300);
  const origin = computeUtmOrigin(boundary);

  // Create an exact 40 m × 40 m building footprint in local UTM meters (-20..+20 m in X and Y)
  const bldgRing: GeoJSON.Position[] = [
    localMetersToWgs84(-20, -20, origin),
    localMetersToWgs84(20, -20, origin),
    localMetersToWgs84(20, 20, origin),
    localMetersToWgs84(-20, 20, origin),
    localMetersToWgs84(-20, -20, origin),
  ];

  const buildingFeature: GeoJSON.Feature<GeoJSON.Polygon, BuildingProps> = {
    type: 'Feature',
    id: 'overture-buildings:bldg-40x40',
    properties: {
      layer: 'building',
      id: 'overture-buildings:bldg-40x40',
      height_m: 14.5,
      height_source: 'measured',
      min_height_m: 0,
      floors: 4,
      use: 'commercial',
      name: 'Hauptmarkt 1',
      source: { sourceId: 'overture-buildings', originalId: 'bldg-40x40' },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [bldgRing],
    },
  };

  // Second building (20 m × 15 m)
  const bldg2Ring: GeoJSON.Position[] = [
    localMetersToWgs84(40, 10, origin),
    localMetersToWgs84(60, 10, origin),
    localMetersToWgs84(60, 25, origin),
    localMetersToWgs84(40, 25, origin),
    localMetersToWgs84(40, 10, origin),
  ];

  const buildingFeature2: GeoJSON.Feature<GeoJSON.Polygon, BuildingProps> = {
    type: 'Feature',
    id: 'overture-buildings:bldg-20x15',
    properties: {
      layer: 'building',
      id: 'overture-buildings:bldg-20x15',
      height_m: 9.0,
      height_source: 'class_default',
      min_height_m: 0,
      use: 'residential',
      source: { sourceId: 'overture-buildings', originalId: 'bldg-20x15' },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [bldg2Ring],
    },
  };

  // Road segment (100 m East-West street)
  const roadFeature: GeoJSON.Feature<GeoJSON.LineString, RoadProps> = {
    type: 'Feature',
    id: 'overture-transportation:road-1',
    properties: {
      layer: 'road',
      id: 'overture-transportation:road-1',
      class: 'primary',
      width_m: 8,
      name: 'Simeonstraße',
      source: { sourceId: 'overture-transportation', originalId: 'road-1' },
    },
    geometry: {
      type: 'LineString',
      coordinates: [
        localMetersToWgs84(-80, -35, origin),
        localMetersToWgs84(80, -35, origin),
      ],
    },
  };

  // Two elevation contours: 140 m (intermediate) and 150 m (index contour)
  const contour140: GeoJSON.Feature<GeoJSON.LineString> = {
    type: 'Feature',
    id: 'contour:140',
    properties: {
      layer: 'contour',
      id: 'contour:140',
      elevation_m: 140,
      isIndex: false,
      label: '140 m',
      source: { sourceId: 'aws-terrarium' },
    },
    geometry: {
      type: 'LineString',
      coordinates: [
        localMetersToWgs84(-100, -60, origin),
        localMetersToWgs84(0, -55, origin),
        localMetersToWgs84(100, -50, origin),
      ],
    },
  };

  const contour150: GeoJSON.Feature<GeoJSON.LineString> = {
    type: 'Feature',
    id: 'contour:150',
    properties: {
      layer: 'contour',
      id: 'contour:150',
      elevation_m: 150,
      isIndex: true,
      label: '150 m',
      source: { sourceId: 'aws-terrarium' },
    },
    geometry: {
      type: 'LineString',
      coordinates: [
        localMetersToWgs84(-100, 40, origin),
        localMetersToWgs84(0, 45, origin),
        localMetersToWgs84(100, 50, origin),
      ],
    },
  };

  // Cast shadow polygon
  const shadowPoly: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    id: 'shadow:bldg-40x40',
    properties: {
      layer: 'shadow',
      buildingId: 'overture-buildings:bldg-40x40',
    },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          localMetersToWgs84(-20, 20, origin),
          localMetersToWgs84(20, 20, origin),
          localMetersToWgs84(20, 32, origin),
          localMetersToWgs84(-20, 32, origin),
          localMetersToWgs84(-20, 20, origin),
        ],
      ],
    },
  };

  return {
    id: 'site-trier-fixture',
    createdAt: '2026-11-10T12:00:00.000Z',
    boundary,
    contextBuffer_m: 100,
    origin,
    layers: {
      building: [buildingFeature, buildingFeature2],
      building_part: [],
      road: [roadFeature],
      rail: [],
      water: [],
      waterway: [],
      green: [],
      landuse: [],
      parcel: [],
      contour: [contour140, contour150],
      tree: [],
    },
    analysis: {
      sun: {
        dateIso: '2026-06-21T12:00:00',
        altitude_deg: 63.68,
        bearing_deg: 180.0,
        shadows: [shadowPoly],
      },
    },
    sourcesUsed: [
      'openfreemap',
      'overture-buildings',
      'overture-transportation',
      'aws-terrarium',
    ],
  };
}

describe('Phase 5 — 2D Architectural Exporters (SVG, PNG, PDF, DXF)', () => {
  describe('1. Paper Dimensions & Attribution Helpers', () => {
    it('computes exact ISO A-series paper dimensions in mm and scale labels', () => {
      const a3Landscape = getPaperDimensionsMm('A3', 'landscape', 1000, 300, 300);
      expect(a3Landscape.width_mm).toBe(420);
      expect(a3Landscape.height_mm).toBe(297);
      expect(a3Landscape.effectiveScaleRatio).toBe(1000);
      expect(a3Landscape.scaleLabel).toBe('1:1000 @ A3');

      const a4Portrait = getPaperDimensionsMm('A4', 'portrait', 500, 200, 200);
      expect(a4Portrait.width_mm).toBe(210);
      expect(a4Portrait.height_mm).toBe(297);
      expect(a4Portrait.effectiveScaleRatio).toBe(500);
      expect(a4Portrait.scaleLabel).toBe('1:500 @ A4');
    });

    it('includes mandatory attribution for OpenStreetMap, Overture Maps, and AWS Terrain Tiles', () => {
      const attr = getCombinedAttribution([
        'openfreemap',
        'overture-buildings',
        'aws-terrarium',
      ]);
      expect(attr).toContain('© OpenStreetMap contributors');
      expect(attr).toContain('Overture Maps');
      expect(attr).toContain('AWS Terrain Tiles');
    });
  });

  describe('2. Vector SVG Serializer & DOMParser Validation', () => {
    it('parses with DOMParser, includes Illustrator/Inkscape layer groups, hatches, scale bar, and exact 1:1000 metric geometry', async () => {
      const model = buildFixtureSiteModel();
      const style = cloneStylePreset(SOFT_CONTEXT_PRESET);
      style.layers.building.hatch = 'diagonal';

      const options: Export2DOptions = {
        ...DEFAULT_EXPORT_2D_OPTIONS,
        format: 'svg',
        paperSize: 'A3',
        orientation: 'landscape',
        scale: 1000,
        clipMode: 'buffer',
      };

      const svgString = serializeSiteToSvgString(model, style, options);
      expect(svgString).toContain('<?xml version="1.0" encoding="UTF-8"?>');

      const parser = new DOMParser();
      const doc = parser.parseFromString(svgString, 'image/svg+xml');
      const svgRoot = doc.querySelector('svg');
      expect(svgRoot).not.toBeNull();
      expect(svgRoot?.getAttribute('width')).toBe('420mm');
      expect(svgRoot?.getAttribute('height')).toBe('297mm');
      expect(svgRoot?.getAttribute('viewBox')).toBe('0 0 420 297');

      // Verify Illustrator & Inkscape layer groups exist for every enabled layer
      const expectedLayerIds = [
        'background',
        'building',
        'road',
        'contour',
        'shadow',
        'site_boundary',
        'annotations',
      ];
      for (const layerId of expectedLayerIds) {
        const group = doc.querySelector(`g[id="${layerId}"]`);
        expect(group, `Expected <g id="${layerId}"> to exist`).not.toBeNull();
        expect(group?.getAttribute('inkscape:groupmode')).toBe('layer');
        expect(group?.getAttribute('inkscape:label')).toBeTruthy();
      }

      // Verify <pattern> hatch elements exist when building hatch is set to 'diagonal'
      const patternEl = doc.querySelector('defs pattern[id="hatch-building-diagonal"]');
      expect(patternEl).not.toBeNull();
      expect(patternEl?.getAttribute('patternUnits')).toBe('userSpaceOnUse');

      const buildingGroup = doc.querySelector('g[id="building"]');
      const hatchOverlayPath = buildingGroup?.querySelector(
        'path[data-feature-id="overture-buildings:bldg-40x40-hatch"]',
      );
      expect(hatchOverlayPath).not.toBeNull();
      expect(hatchOverlayPath?.getAttribute('fill')).toBe(
        'url(#hatch-building-diagonal)',
      );

      // Verify at 1:1000 on A3, the 100 m scale bar measures 100.0 mm (±0.01 mm)
      const scaleBarRect = doc.querySelector('#scale-bar-rect');
      expect(scaleBarRect).not.toBeNull();
      expect(Number(scaleBarRect?.getAttribute('data-scale-meters'))).toBe(100);
      const scaleBarWidthMm = Number(scaleBarRect?.getAttribute('width'));
      expect(Math.abs(scaleBarWidthMm - 100.0)).toBeLessThanOrEqual(0.01);

      // Verify the 40 m × 40 m building footprint spans 40.0 mm × 40.0 mm in SVG coordinates at 1:1000
      const bldgPath = buildingGroup?.querySelector(
        'path[data-feature-id="overture-buildings:bldg-40x40"]',
      );
      expect(bldgPath).not.toBeNull();
      const dAttr = bldgPath?.getAttribute('d') ?? '';
      const coordTokens = [...dAttr.matchAll(/[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g)];
      expect(coordTokens.length).toBeGreaterThanOrEqual(4);

      const xs = coordTokens.map((m) => Number(m[1]));
      const ys = coordTokens.map((m) => Number(m[2]));
      const spanX_mm = Math.max(...xs) - Math.min(...xs);
      const spanY_mm = Math.max(...ys) - Math.min(...ys);
      expect(Math.abs(spanX_mm - 40.0)).toBeLessThanOrEqual(0.02);
      expect(Math.abs(spanY_mm - 40.0)).toBeLessThanOrEqual(0.02);

      // Verify mandatory attribution in <g id="annotations"> and <metadata>
      const attributionEl = doc.querySelector('g[id="annotations"] text[id="attribution"]');
      expect(attributionEl).not.toBeNull();
      const attrText = attributionEl?.textContent ?? '';
      expect(attrText).toContain('© OpenStreetMap contributors');
      expect(attrText).toContain('Overture Maps');
      expect(attrText).toContain('AWS Terrain Tiles');

      const metadataEl = doc.querySelector('metadata[id="opensite-metadata"]');
      expect(metadataEl).not.toBeNull();
      const metadataJson = JSON.parse(metadataEl?.textContent ?? '{}') as Record<
        string,
        unknown
      >;
      expect(metadataJson.scaleLabel).toBe('1:1000 @ A3');
      expect(String(metadataJson.attribution)).toContain(
        '© OpenStreetMap contributors',
      );

      // Verify Blob wrapper and choropleth byAttribute support
      const heightsSvg = serializeSiteToSvgString(
        model,
        HEIGHTS_PRESET,
        options,
      );
      expect(heightsSvg).toContain('#facc15');
      const blob = exportSiteToSvgBlob(model, style, options);
      expect(blob.type).toContain('image/svg+xml');
      expect(blob.size).toBeGreaterThan(1000);
    });
  });

  describe('3. AutoCAD R12 DXF Round-Trip Validation (dxf-parser)', () => {
    it('parses cleanly with dxf-parser, sets $INSUNITS = 6 (Meters), defines CAD layers, and preserves contour Z elevations and _INFO attribution', () => {
      const model = buildFixtureSiteModel();
      const options: Export2DOptions = {
        ...DEFAULT_EXPORT_2D_OPTIONS,
        format: 'dxf',
      };

      const dxfString = serializeSiteToDxfString(
        model,
        SOFT_CONTEXT_PRESET,
        options,
      );
      expect(dxfString).toContain('AC1009');
      expect(dxfString).toContain('$INSUNITS');

      const parser = new DxfParser();
      const parsed = parser.parseSync(dxfString);
      expect(parsed).not.toBeNull();

      // 1. Assert units = Meters ($INSUNITS === 6)
      expect(parsed?.header['$INSUNITS']).toBe(6);

      // 2. Assert required CAD layers exist in LAYER table
      const layers = parsed?.tables.layer.layers ?? {};
      expect(layers.BUILDINGS).toBeDefined();
      expect(layers.ROADS).toBeDefined();
      expect(layers.CONTOURS).toBeDefined();
      expect(layers.SHADOWS).toBeDefined();
      expect(layers.SITE_BOUNDARY).toBeDefined();
      expect(layers._INFO).toBeDefined();

      // 3. Count entities per layer and verify geometry & Z elevations
      const entities = parsed?.entities ?? [];
      const buildingEntities = entities.filter((e) => e.layer === 'BUILDINGS');
      const roadEntities = entities.filter((e) => e.layer === 'ROADS');
      const contourEntities = entities.filter((e) => e.layer === 'CONTOURS');
      const boundaryEntities = entities.filter(
        (e) => e.layer === 'SITE_BOUNDARY',
      );
      const infoEntities = entities.filter((e) => e.layer === '_INFO');

      expect(buildingEntities).toHaveLength(2);
      expect(roadEntities).toHaveLength(1);
      expect(contourEntities).toHaveLength(2);
      expect(boundaryEntities).toHaveLength(1);
      expect(infoEntities.length).toBeGreaterThanOrEqual(3);

      // Verify contour vertices carry actual elevation_m (140 m and 150 m) in Z
      const contourElevations = contourEntities.map((entity) => {
        const poly = entity as unknown as {
          vertices: Array<{ x: number; y: number; z: number }>;
        };
        return poly.vertices[0]?.z;
      });
      expect(contourElevations).toContain(140);
      expect(contourElevations).toContain(150);

      // Verify _INFO TEXT entities contain origin and attribution
      const infoTexts = infoEntities.map(
        (e) => (e as unknown as { text?: string }).text ?? '',
      );
      expect(infoTexts.some((t) => t.includes('Origin: EPSG:32632'))).toBe(
        true,
      );
      expect(
        infoTexts.some(
          (t) =>
            t.includes('OpenStreetMap contributors') &&
            t.includes('Overture Maps'),
        ),
      ).toBe(true);
    });
  });

  describe('4. Vector PDF, High-Res PNG & Export Worker Validation', () => {
    it('exports a valid vector PDF starting with %PDF- containing scale and attribution', async () => {
      const model = buildFixtureSiteModel();
      const options: Export2DOptions = {
        ...DEFAULT_EXPORT_2D_OPTIONS,
        format: 'pdf',
        paperSize: 'A3',
        orientation: 'landscape',
        scale: 1000,
      };

      const pdfBlob = await exportSiteToPdfBlob(
        model,
        SOFT_CONTEXT_PRESET,
        options,
      );
      expect(pdfBlob.type).toBe('application/pdf');
      expect(pdfBlob.size).toBeGreaterThan(500);

      const bytes = new Uint8Array(await pdfBlob.arrayBuffer());
      const pdfText = new TextDecoder('latin1').decode(bytes);
      expect(pdfText.startsWith('%PDF-')).toBe(true);
      expect(pdfText).toContain('1:1000 @ A3');
      expect(pdfText).toContain('OpenStreetMap contributors');
    });

    it('computes 150/300 DPI PNG pixel dimensions and dispatches via export.worker.ts', async () => {
      const model = buildFixtureSiteModel();
      const dims = getPaperDimensionsMm('A3', 'landscape', 1000, 300, 300);
      const px300 = computePngPixelDimensions(dims, 300);
      expect(px300.widthPx).toBe(4961);
      expect(px300.heightPx).toBe(3508);

      const pngBlob = await exportSiteToPngBlob(model, SOFT_CONTEXT_PRESET, {
        ...DEFAULT_EXPORT_2D_OPTIONS,
        format: 'png',
        dpi: 150,
      });
      expect(pngBlob.type).toBe('image/png');
      expect(pngBlob.size).toBeGreaterThan(50);

      const workerSvg = await generateSvgExport(
        model,
        SOFT_CONTEXT_PRESET,
        DEFAULT_EXPORT_2D_OPTIONS,
      );
      expect(workerSvg).toContain('<svg');

      const workerDxf = await generateDxfExport(model, SOFT_CONTEXT_PRESET, {
        ...DEFAULT_EXPORT_2D_OPTIONS,
        format: 'dxf',
      });
      expect(workerDxf).toContain('ENTITIES');

      const dispatchedBlob = await runExport2D(model, SOFT_CONTEXT_PRESET, {
        ...DEFAULT_EXPORT_2D_OPTIONS,
        format: 'dxf',
      });
      expect(dispatchedBlob.size).toBeGreaterThan(500);

      const filename = buildExportFilename(model, DEFAULT_EXPORT_2D_OPTIONS);
      expect(filename).toContain('a3-1-1000');
      expect(filename.endsWith('.svg')).toBe(true);
    });
  });
});
