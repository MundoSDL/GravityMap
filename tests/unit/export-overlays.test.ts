// @vitest-environment jsdom
// tests/unit/export-overlays.test.ts
// v0.8.0: analysis overlays that are on export to SVG and DXF as their own layers, coloured
// per feature as on the map.
import DxfParser from 'dxf-parser';
import { describe, expect, it } from 'vitest';
import { serializeSiteToDxfString } from '../../src/export/dxf';
import { aciRgb, hexToAci, rampColor, type ExportOverlay } from '../../src/export/overlays';
import { serializeSiteToSvgString } from '../../src/export/svg';
import { DEFAULT_EXPORT_2D_OPTIONS } from '../../src/export/types';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import { computeUtmOrigin, localMetersToWgs84 } from '../../src/geo/projection';
import { NOISE_STOPS } from '../../src/map/analysis-layers';
import type { SiteModel } from '../../src/model/types';
import { SOFT_CONTEXT_PRESET } from '../../src/style/presets';

function site(): SiteModel {
  const boundary = createMetricRectanglePolygon(6.6414, 49.7567, 200, 200);
  const origin = computeUtmOrigin(boundary);
  return {
    id: 'site-overlays',
    createdAt: '2026-12-03T12:00:00.000Z',
    boundary,
    contextBuffer_m: 100,
    origin,
    layers: {
      building: [],
      building_part: [],
      road: [],
      rail: [],
      water: [],
      waterway: [],
      green: [],
      landuse: [],
      parcel: [],
      contour: [],
      tree: [],
    },
    analysis: {},
    sourcesUsed: ['openfreemap'],
  };
}

function overlays(model: SiteModel): ExportOverlay[] {
  const o = model.origin;
  const cell = (x: number, y: number): GeoJSON.Polygon => ({
    type: 'Polygon',
    coordinates: [
      [
        localMetersToWgs84(x, y, o),
        localMetersToWgs84(x + 10, y, o),
        localMetersToWgs84(x + 10, y + 10, o),
        localMetersToWgs84(x, y + 10, o),
        localMetersToWgs84(x, y, o),
      ],
    ],
  });
  return [
    {
      id: 'noise',
      label: 'Traffic noise',
      dxfLayer: 'NOISE',
      legend: '45 → 75+ dB(A), daytime',
      fillOpacity: 0.62,
      strokeWidth_mm: 0.05,
      features: [
        { type: 'Feature', properties: { color: rampColor(45, NOISE_STOPS) }, geometry: cell(0, 0) },
        { type: 'Feature', properties: { color: rampColor(75, NOISE_STOPS) }, geometry: cell(10, 0) },
      ],
    },
    {
      id: 'facade-sun',
      label: 'Facade sunlight',
      dxfLayer: 'FACADE_SUN',
      legend: '0 → 5+ kWh/m² a day',
      fillOpacity: 1,
      strokeWidth_mm: 0.6,
      features: [
        {
          type: 'Feature',
          properties: { color: '#c9572e' },
          geometry: {
            type: 'LineString',
            coordinates: [localMetersToWgs84(-20, -20, o), localMetersToWgs84(20, -20, o)],
          },
        },
      ],
    },
  ];
}

describe('v0.8.0 overlay export', () => {
  it('reads colours off a ramp as the map interpolates them', () => {
    expect(rampColor(40, NOISE_STOPS)).toBe('#d9dfcf');
    expect(rampColor(45, NOISE_STOPS)).toBe('#d9dfcf');
    expect(rampColor(90, NOISE_STOPS)).toBe('#7a2e17');
    // Halfway between #d9dfcf (45) and #f0c9a5 (55).
    expect(rampColor(50, NOISE_STOPS)).toBe('#e5d4ba');
  });

  it('maps colours to the nearest AutoCAD colour index, never 7', () => {
    expect(hexToAci('#ff0000')).toBe(1);
    expect(hexToAci('#0000ff')).toBe(5);
    expect(hexToAci('#ffffff')).not.toBe(7);
    const [r, g, b] = aciRgb(hexToAci('#c9572e'));
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
  });

  it('writes each overlay as its own Inkscape layer with per-feature colours', () => {
    const model = site();
    const svg = serializeSiteToSvgString(model, SOFT_CONTEXT_PRESET, DEFAULT_EXPORT_2D_OPTIONS, {
      overlays: overlays(model),
    });
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const noise = doc.getElementById('overlay-noise');
    expect(noise?.getAttribute('inkscape:label')).toBe('Traffic noise');
    const fills = [...(noise?.querySelectorAll('path') ?? [])].map((p) => p.getAttribute('fill'));
    expect(fills).toEqual(['#d9dfcf', '#7a2e17']);
    const wall = doc.getElementById('overlay-facade-sun')?.querySelector('path');
    expect(wall?.getAttribute('fill')).toBe('none');
    expect(wall?.getAttribute('stroke')).toBe('#c9572e');
    // Overlays sit under the site boundary.
    expect(svg.indexOf('overlay-facade-sun')).toBeLessThan(svg.indexOf('id="site_boundary"'));
  });

  it('embeds a satellite layer as an image in SVG and leaves it out of DXF (v0.13.0)', () => {
    const model = site();
    const [lon, lat] = [model.origin.lon, model.origin.lat];
    const image: ExportOverlay = {
      id: 'land-cover',
      label: 'Land cover',
      dxfLayer: 'LAND_COVER',
      legend: 'ESA WorldCover',
      features: [],
      fillOpacity: 1,
      strokeWidth_mm: 0,
      image: {
        url: 'data:image/png;base64,iVBORw0KGgo=',
        corners: [
          [lon - 0.001, lat + 0.001],
          [lon + 0.001, lat + 0.001],
          [lon + 0.001, lat - 0.001],
          [lon - 0.001, lat - 0.001],
        ],
        opacity: 0.6,
      },
    };
    const svg = serializeSiteToSvgString(model, SOFT_CONTEXT_PRESET, DEFAULT_EXPORT_2D_OPTIONS, {
      overlays: [image],
    });
    expect(svg).toContain('id="overlay-land-cover"');
    expect(svg).toMatch(/<image [^>]*opacity="0.6"[^>]*href="data:image\/png;base64,/);
    const dxf = serializeSiteToDxfString(
      model,
      SOFT_CONTEXT_PRESET,
      { ...DEFAULT_EXPORT_2D_OPTIONS, format: 'dxf' },
      { overlays: [image] },
    );
    expect(dxf).not.toContain('LAND_COVER');
  });

  it('writes no overlay groups when none are on', () => {
    const svg = serializeSiteToSvgString(site(), SOFT_CONTEXT_PRESET, DEFAULT_EXPORT_2D_OPTIONS, {
      overlays: [],
    });
    expect(svg).not.toContain('overlay-');
  });

  it('adds a DXF layer per overlay with coloured entities and an ASCII legend line', () => {
    const model = site();
    const dxf = serializeSiteToDxfString(
      model,
      SOFT_CONTEXT_PRESET,
      { ...DEFAULT_EXPORT_2D_OPTIONS, format: 'dxf' },
      { overlays: overlays(model) },
    );
    const parsed = new DxfParser().parseSync(dxf) as unknown as {
      tables: { layer: { layers: Record<string, unknown> } };
      entities: Array<{ type: string; layer: string; colorIndex?: number; text?: string }>;
    };
    expect(Object.keys(parsed.tables.layer.layers)).toEqual(
      expect.arrayContaining(['NOISE', 'FACADE_SUN']),
    );
    const noise = parsed.entities.filter((e) => e.layer === 'NOISE');
    expect(noise).toHaveLength(2);
    expect(noise[0]!.colorIndex).not.toBe(noise[1]!.colorIndex);
    expect(parsed.entities.filter((e) => e.layer === 'FACADE_SUN')).toHaveLength(1);
    const info = parsed.entities.filter((e) => e.type === 'TEXT').map((e) => e.text ?? '');
    expect(info).toContain('FACADE_SUN: Facade sunlight - 0 to 5+ kWh/m2 a day');
    expect([...dxf].every((c) => c.charCodeAt(0) < 128)).toBe(true);
  });
});
