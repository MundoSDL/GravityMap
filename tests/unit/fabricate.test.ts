// @vitest-environment jsdom
// tests/unit/fabricate.test.ts
// The Fabricate tab (v0.22.0): laser-cut sheets with numbered parts, as SVG and DXF.
import DxfParser from 'dxf-parser';
import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FAB_OPTIONS,
  fabInputFromSiteModel,
  fitTextInside,
  modelSizeMm,
  planFabrication,
  sampleGrid,
  sheetGeometry,
  type FabInput,
  type FabOptions,
  type Pt,
} from '../../src/export/fabricate';
import { partsCsv, sheetToDxf, sheetToSvg, sheetsToBlob } from '../../src/export/fabricate-files';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import { computeUtmOrigin, localMetersToWgs84, wgs84ToLocalMeters } from '../../src/geo/projection';
import type { BuildingProps, SiteModel } from '../../src/model/types';

const square = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];

/** A 200 × 200 m context square with a 100 × 100 m site, a hill rising 0 to 12 m eastwards. */
function fixture(withTerrain = true): FabInput {
  const width = 20;
  const height = 20;
  const values = new Float32Array(width * height);
  for (let r = 0; r < height; r += 1)
    for (let c = 0; c < width; c += 1) values[r * width + c] = (c / (width - 1)) * 12;
  const b = (id: string, x0: number, y0: number, x1: number, y1: number, h: number) => ({
    id,
    height_m: h,
    polygons: [[square(x0, y0, x1, y1)]],
  });
  return {
    title: 'Test site',
    attribution: '© OpenStreetMap contributors',
    context: { minX: -100, minY: -100, maxX: 100, maxY: 100 },
    site: { minX: -50, minY: -50, maxX: 50, maxY: 50 },
    siteBoundary: [[square(-50, -50, 50, 50)]],
    buildings: [
      b('a', -40, -40, -10, -10, 9),
      b('b', 20, 20, 40, 50, 21),
      b('speck', 60, 60, 60.2, 60.2, 6),
    ],
    terrain: withTerrain
      ? {
          width,
          height,
          values,
          bounds: { minX: -100, minY: -100, maxX: 100, maxY: 100 },
          min: 0,
          max: 12,
        }
      : null,
  };
}

const opts = (o: Partial<FabOptions> = {}): FabOptions => ({ ...DEFAULT_FAB_OPTIONS, ...o });

function bboxOf(paths: Array<{ pts: Pt[] }>) {
  const xs = paths.flatMap((p) => p.pts.map((q) => q[0]));
  const ys = paths.flatMap((p) => p.pts.map((q) => q[1]));
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/** Layer name to line type, read from the LAYER table of a DXF. */
function layerLineTypes(dxf: string): Record<string, string> {
  const lines = dxf.split('\n');
  const out: Record<string, string> = {};
  let inLayerTable = false;
  let current: string | null = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i]!.trim();
    const value = lines[i + 1]!.trim();
    if (code === '2' && value === 'LAYER' && lines[i - 2]?.trim() === '0') inLayerTable = true;
    else if (code === '0' && value === 'ENDTAB') inLayerTable = false;
    if (!inLayerTable) continue;
    if (code === '2' && value !== 'LAYER') current = value;
    else if (code === '6' && current) out[current] = value;
  }
  return out;
}

describe('fabricate: parts and scale', () => {
  it('cuts the base plate at the true model size', () => {
    const plan = planFabrication(fixture(), opts({ scale: 1000 }));
    const base = plan.parts.find((p) => p.kind === 'base')!;
    expect(base.number).toBe('1');
    const box = bboxOf(base.cut);
    expect(box.w).toBeCloseTo(200, 2); // 200 m at 1:1000
    expect(box.h).toBeCloseTo(200, 2);
    expect(plan.summary.modelWidth_mm).toBeCloseTo(200, 2);
    expect(modelSizeMm(fixture(), 'site', 500)).toEqual({ width: 200, height: 200 });
  });

  it('makes one ground plate per thickness-worth of height', () => {
    // 3 mm at 1:1000 is 3 m of height: a 12 m hill gives levels at 3, 6, 9 and 12 m.
    const plan = planFabrication(fixture(), opts({ scale: 1000, terrainThickness_mm: 3 }));
    expect(plan.summary.groundPlates).toBe(4);
    const ground = plan.parts.filter((p) => p.kind === 'ground');
    // Each plate sits inside the one below it: the hill narrows going up.
    const widths = ground.map((p) => p.width);
    for (let i = 1; i < widths.length; i += 1) expect(widths[i]!).toBeLessThan(widths[i - 1]!);
    expect(plan.summary.plateStep_m).toBe(3);
  });

  it('exaggerating the relief adds plates, and flat ground adds none', () => {
    const tall = planFabrication(fixture(), opts({ relief: 2 }));
    expect(tall.summary.groundPlates).toBeGreaterThan(
      planFabrication(fixture(), opts()).summary.groundPlates,
    );
    const flat = planFabrication(fixture(false), opts());
    expect(flat.summary.groundPlates).toBe(0);
    expect(flat.warnings.noTerrain).toBe(true);
    const thick = planFabrication(fixture(), opts({ scale: 5000, terrainThickness_mm: 6 }));
    expect(thick.warnings.flat).toBe(true);
    expect(thick.summary.groundPlates).toBe(0);
  });

  it('cuts buildings in layers that add up to their height, and leaves out specks', () => {
    const plan = planFabrication(fixture(), opts({ scale: 1000, buildingThickness_mm: 3 }));
    // The tallest (21 m = 21 mm = 7 layers) is numbered first among the buildings.
    const tall = plan.parts.filter((p) => p.kind === 'building' && p.layers === 7);
    expect(tall).toHaveLength(7);
    expect(tall[0]!.width).toBeCloseTo(20, 2);
    expect(tall[0]!.height).toBeCloseTo(30, 2);
    const first = tall[0]!.number.split('-')[0]!;
    expect(tall.map((p) => p.number)).toEqual([1, 2, 3, 4, 5, 6, 7].map((i) => `${first}-${i}`));
    const small = plan.parts.filter((p) => p.kind === 'building' && p.layers === 3);
    expect(small).toHaveLength(3); // 9 m = 9 mm = 3 layers
    expect(plan.warnings.tiny).toBe(1);
    expect(plan.summary.buildingCount).toBe(2);
    expect(plan.summary.buildingPieces).toBe(10);
  });

  it('numbers every part once, plates first and the name plate last', () => {
    const plan = planFabrication(fixture(), opts());
    const numbers = plan.parts.map((p) => p.number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(plan.parts[0]!.kind).toBe('base');
    expect(plan.parts[plan.parts.length - 1]!.kind).toBe('nameplate');
    // The plates engrave their own number.
    for (const p of plan.parts.filter((q) => q.kind === 'base' || q.kind === 'ground')) {
      expect(p.texts.some((t) => t.text === p.number)).toBe(true);
    }
  });

  it('leaves the numbers off when asked', () => {
    const plan = planFabrication(fixture(), opts({ numbers: false }));
    const base = plan.parts[0]!;
    expect(base.texts).toEqual([]);
  });

  it('scores guides inside each plate: next outline, boundary and footprints', () => {
    const plan = planFabrication(fixture(), opts({ scale: 1000 }));
    const base = plan.parts[0]!;
    expect(base.score.length).toBeGreaterThan(0);
    for (const plate of plan.parts.filter((p) => p.kind === 'base' || p.kind === 'ground')) {
      for (const path of plate.score) {
        for (const [x, y] of path.pts) {
          expect(x).toBeGreaterThanOrEqual(-0.01);
          expect(x).toBeLessThanOrEqual(plate.width + 0.01);
          expect(y).toBeGreaterThanOrEqual(-0.01);
          expect(y).toBeLessThanOrEqual(plate.height + 0.01);
        }
      }
    }
    const without = planFabrication(fixture(), opts({ guides: false }));
    expect(without.parts.every((p) => p.score.length === 0)).toBe(true);
  });

  it('samples the ground with the same cell-centre convention as the plates', () => {
    const t = fixture().terrain!;
    expect(sampleGrid(t, -100, 0)).toBeCloseTo(0, 5);
    expect(sampleGrid(t, 100, 0)).toBeCloseTo(12, 5);
    expect(sampleGrid(t, 0, 0)).toBeCloseTo(6, 1);
  });

  it('fits a label inside an outline and says no when it does not fit', () => {
    const ring: Pt[] = [
      [0, 0],
      [20, 0],
      [20, 10],
      [0, 10],
    ];
    const spot = fitTextInside([ring], '12', [2.5, 2]);
    expect(spot).not.toBeNull();
    expect(spot!.x).toBeGreaterThan(0);
    expect(
      fitTextInside(
        [
          [
            [0, 0],
            [2, 0],
            [2, 2],
            [0, 2],
          ],
        ],
        '12-3',
        [2.5],
      ),
    ).toBeNull();
  });
});

describe('fabricate: sheets', () => {
  it('keeps every part inside its sheet and apart from the others', () => {
    const plan = planFabrication(fixture(), opts({ scale: 2000, sheet: 'a3' }));
    expect(plan.sheets.length).toBeGreaterThan(0);
    for (const s of plan.sheets) {
      for (const { part, x, y } of s.placed) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + part.width).toBeLessThanOrEqual(s.width + 1e-6);
        expect(y + part.height).toBeLessThanOrEqual(s.height + 1e-6);
      }
      for (let i = 0; i < s.placed.length; i += 1) {
        for (let j = i + 1; j < s.placed.length; j += 1) {
          const a = s.placed[i]!;
          const b = s.placed[j]!;
          const apart =
            a.x + a.part.width <= b.x ||
            b.x + b.part.width <= a.x ||
            a.y + a.part.height <= b.y ||
            b.y + b.part.height <= a.y;
          expect(apart).toBe(true);
        }
      }
    }
    expect(plan.sheets.flatMap((s) => s.placed)).toHaveLength(plan.parts.length);
  });

  it('gives a part bigger than the sheet its own sheet and says so', () => {
    const plan = planFabrication(fixture(), opts({ scale: 500, sheet: 'a4' }));
    expect(plan.warnings.oversize).toBeGreaterThan(0);
    expect(plan.sheets.some((s) => s.oversize)).toBe(true);
  });
});

describe('fabricate: SVG and DXF', () => {
  const plan = planFabrication(fixture(), opts({ scale: 2000, sheet: 'a3' }));
  const first = plan.sheets[0]!;

  it('writes the SVG in millimetres with three different line styles', () => {
    const svg = sheetToSvg(first, plan, 'Test site', '© OpenStreetMap contributors');
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const root = doc.documentElement;
    expect(root.getAttribute('width')).toBe(`${first.width}mm`);
    expect(root.getAttribute('viewBox')).toBe(`0 0 ${first.width} ${first.height}`);
    const cut = doc.getElementById('CUT')!;
    const score = doc.getElementById('SCORE')!;
    const engrave = doc.getElementById('ENGRAVE')!;
    expect(cut.getAttribute('stroke')).toBe('#ff0000');
    expect(score.getAttribute('stroke')).toBe('#0000ff');
    expect(engrave.getAttribute('stroke')).toBe('#000000');
    expect(cut.getAttribute('stroke-dasharray')).toBeNull();
    expect(score.getAttribute('stroke-dasharray')).toBe('3 1.5');
    expect(engrave.getAttribute('stroke-dasharray')).toBe('0.5 0.8');
    expect(cut.querySelectorAll('path').length).toBeGreaterThan(0);
    // The caption carries the attribution.
    expect(svg).toContain('© OpenStreetMap contributors');
    // Nothing in the file points at another site.
    expect(svg.replace('http://www.w3.org/2000/svg', '')).not.toMatch(/https?:\/\//);
  });

  it('draws the base plate at 1 unit per millimetre', () => {
    const base = plan.sheets.flatMap((s) => s.placed).find((p) => p.part.kind === 'base')!;
    const sheet = plan.sheets.find((s) => s.placed.includes(base))!;
    const svg = sheetToSvg(sheet, plan, 'Test site', 'x');
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const d = doc.querySelector('#CUT path[data-part="1"]')!.getAttribute('d')!;
    const nums = [...d.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
    const xs = nums.filter((_, i) => i % 2 === 0);
    const ys = nums.filter((_, i) => i % 2 === 1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(100, 2); // 200 m at 1:2000
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(100, 2);
  });

  it('writes a DXF that parses, in millimetres, with the line types on the layers', () => {
    const dxf = sheetToDxf(first, plan, 'Test site', '© OpenStreetMap contributors');
    const parsed = new DxfParser().parseSync(dxf)!;
    expect(parsed.header['$INSUNITS']).toBe(4);
    const layers = parsed.tables.layer.layers as Record<string, { colorIndex: number }>;
    expect(layers.CUT!.colorIndex).toBe(1);
    expect(layers.SCORE!.colorIndex).toBe(5);
    // dxf-parser drops the line type of a layer, so read the layer table directly.
    expect(layerLineTypes(dxf)).toEqual({
      CUT: 'CONTINUOUS',
      SCORE: 'DASHED',
      ENGRAVE: 'DOT',
      SHEET: 'CONTINUOUS',
    });
    const ltypes = Object.keys(parsed.tables.lineType.lineTypes);
    expect(ltypes).toEqual(expect.arrayContaining(['CONTINUOUS', 'DASHED', 'DOT']));
    const geo = sheetGeometry(first);
    const entities = parsed.entities;
    const cutEntities = entities.filter((e) => e.layer === 'CUT');
    expect(cutEntities.length).toBe(geo.cut.length);
    // Y is flipped to Y-up: nothing leaves the sheet.
    for (const e of entities) {
      for (const v of (e as { vertices?: Array<{ x: number; y: number }> }).vertices ?? []) {
        expect(v.x).toBeGreaterThanOrEqual(-1e-6);
        expect(v.x).toBeLessThanOrEqual(first.width + 1e-6);
        expect(v.y).toBeGreaterThanOrEqual(-1e-6);
        expect(v.y).toBeLessThanOrEqual(first.height + 1e-6);
      }
    }
    expect(entities.some((e) => e.type === 'TEXT' && e.layer === 'ENGRAVE')).toBe(true);
  });

  it('keeps the cut size in the DXF the same as in the SVG', () => {
    const dxf = new DxfParser().parseSync(sheetToDxf(first, plan, 'Test site', 'x'))!;
    const geo = sheetGeometry(first);
    const dxfW = Math.max(
      ...dxf.entities
        .filter((e) => e.layer === 'CUT')
        .flatMap((e) =>
          (e as unknown as { vertices: Array<{ x: number }> }).vertices.map((v) => v.x),
        ),
    );
    const svgW = Math.max(...geo.cut.flatMap((p) => p.pts.map((q) => q[0])));
    expect(dxfW).toBeCloseTo(svgW, 3);
  });

  it('lists every part in the CSV, with its sheet', () => {
    const csv = partsCsv(plan).trim().split('\r\n');
    expect(csv[0]).toBe(
      'number,kind,name,width_mm,height_mm,thickness_mm,layers,building_height_m,sheet',
    );
    expect(csv).toHaveLength(plan.parts.length + 1);
    expect(csv[1]).toMatch(
      /^1,base,Base plate,200,200,3,,,\d+$|^1,base,Base plate,100,100,3,,,\d+$/,
    );
  });

  it('downloads one file for one sheet and a zip for several', () => {
    const one = planFabrication(
      fixture(false),
      opts({ scale: 5000, sheet: '900x600', buildings: false }),
    );
    expect(one.sheets).toHaveLength(1);
    const single = sheetsToBlob(one, 'svg', 'site', 'Site', 'x');
    expect(single.filename).toBe('site-sheet-1.svg');
    const many = planFabrication(fixture(), opts({ scale: 1000, sheet: 'a4' }));
    expect(many.sheets.length).toBeGreaterThan(1);
    const zip = sheetsToBlob(many, 'dxf', 'site', 'Site', 'x');
    expect(zip.filename).toBe('site-laser-dxf.zip');
    return zip.blob.arrayBuffer().then((buf) => {
      const files = unzipSync(new Uint8Array(buf));
      const names = Object.keys(files);
      expect(names.filter((n) => n.endsWith('.dxf'))).toHaveLength(many.sheets.length);
      expect(names).toContain('site-parts.csv');
      expect(strFromU8(files['site-parts.csv']!)).toContain('number,kind');
    });
  });
});

describe('fabricate: from a loaded site', () => {
  it('reads buildings and the boundary from a site model in metres', () => {
    const boundary = createMetricRectanglePolygon(6.6414, 49.7567, 100, 100);
    const origin = computeUtmOrigin(boundary);
    const ring = [
      localMetersToWgs84(-10, -10, origin),
      localMetersToWgs84(10, -10, origin),
      localMetersToWgs84(10, 10, origin),
      localMetersToWgs84(-10, 10, origin),
      localMetersToWgs84(-10, -10, origin),
    ];
    const props: BuildingProps = {
      layer: 'building',
      id: 'x:1',
      height_m: 12,
      height_source: 'measured',
      min_height_m: 0,
      source: { sourceId: 'overture-buildings' },
    };
    const model = {
      id: 'm',
      createdAt: '',
      boundary,
      contextBuffer_m: 100,
      origin,
      layers: {
        building: [
          {
            type: 'Feature',
            properties: props,
            geometry: { type: 'Polygon', coordinates: [ring] },
          },
        ],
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
      sourcesUsed: ['overture-buildings'],
    } as unknown as SiteModel;
    const input = fabInputFromSiteModel(model, 'My site');
    expect(input.buildings).toHaveLength(1);
    expect(input.buildings[0]!.height_m).toBe(12);
    const size = modelSizeMm(input, 'site', 1000);
    expect(size.width).toBeGreaterThan(95);
    expect(size.width).toBeLessThan(110);
    const [lon, lat] = localMetersToWgs84(0, 0, origin);
    expect(wgs84ToLocalMeters(lon, lat, origin)[0]).toBeCloseTo(0, 3);
    const plan = planFabrication(input, opts());
    expect(plan.summary.buildingPieces).toBe(4); // 12 m at 1:1000, 3 mm layers
    expect(plan.parts.at(-1)!.kind).toBe('nameplate');
  });
});
