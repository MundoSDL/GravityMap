// tests/unit/fixtures/report-site.ts
// A made-up site on a street grid (about 1.1 ha in Jabal Amman) with streets, buildings, green
// space, terrain, wind, a walkshed and sections: enough for every report page to have data.
import { buildSectionScene, computeSectionProfile } from '../../../src/analysis/section-profile';
import {
  computeHornSlopeGrid,
  generateElevationContours,
  generateSlopeClassPolygons,
  bboxToLocalBounds,
  type TerrainAnalysisResult,
} from '../../../src/analysis/terrain';
import { monthlyNormals } from '../../../src/analysis/climate-normals';
import { computeWalkshed } from '../../../src/analysis/walkshed';
import { COMPASS_16_LABELS } from '../../../src/analysis/wind';
import { siteToLocal } from '../../../src/analysis/metrics';
import { computeUtmOrigin, localMetersToWgs84 } from '../../../src/geo/projection';
import type { BuildingProps, RoadClass, SiteModel, TerrainGrid } from '../../../src/model/types';
import { WALK_RESULT, SECTIONS_RESULT } from '../../../src/report/results';
import { CLIMATE } from '../../../src/report/pages/climate';
import type { SiteReportInput, WindRoseData } from '../../../src/report/types';
import { build, DRY_SUMMER } from './climate-daily';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

type XY = [number, number];

export interface SampleOptions {
  lon?: number;
  lat?: number;
  /** Leave the terrain out of the model. */
  noTerrain?: boolean;
}

function rectRing(origin: SiteModel['origin'], x0: number, y0: number, x1: number, y1: number): GeoJSON.Position[] {
  const pts: XY[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ];
  return pts.map(([x, y]) => localMetersToWgs84(x, y, origin));
}

export function buildSampleSite(opts: SampleOptions = {}): SiteModel {
  const lon = opts.lon ?? 35.9205;
  const lat = opts.lat ?? 31.9535;
  const half = { x: 52, y: 55 };
  // A first origin from a rough boundary; the real one is computed from the final boundary.
  const rough: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [lon - 0.0005, lat - 0.0005],
          [lon + 0.0005, lat - 0.0005],
          [lon + 0.0005, lat + 0.0005],
          [lon - 0.0005, lat + 0.0005],
          [lon - 0.0005, lat - 0.0005],
        ],
      ],
    },
  };
  const origin = computeUtmOrigin(rough);
  const boundary: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [rectRing(origin, -half.x, -half.y, half.x, half.y)] },
  };

  const rand = rng(7);
  const buildings: Array<GeoJSON.Feature<GeoJSON.Polygon, BuildingProps>> = [];
  const roads: Array<GeoJSON.Feature<GeoJSON.LineString>> = [];
  const green: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  const landuse: GeoJSON.Feature<GeoJSON.Polygon>[] = [];

  // Streets every 70 m east-west and 80 m north-south, 300 m each way.
  const ext = 320;
  let rid = 0;
  const road = (a: XY, b: XY, cls: RoadClass, width: number) => {
    roads.push({
      type: 'Feature',
      id: `r${rid}`,
      properties: {
        layer: 'road',
        id: `overture-transportation:r${rid++}`,
        class: cls,
        width_m: width,
        source: { sourceId: 'overture-transportation' },
      } as unknown as GeoJSON.GeoJsonProperties,
      geometry: { type: 'LineString', coordinates: [localMetersToWgs84(a[0], a[1], origin), localMetersToWgs84(b[0], b[1], origin)] },
    });
  };
  const ys: number[] = [];
  const xs: number[] = [];
  for (let y = -ext; y <= ext; y += 70) ys.push(y);
  for (let x = -ext + 20; x <= ext; x += 80) xs.push(x);
  // Every block edge is its own segment, so the streets join at their ends.
  ys.forEach((y) => {
    for (let i = 1; i < xs.length; i++) road([xs[i - 1]!, y], [xs[i]!, y], y === -70 ? 'primary' : 'residential', y === -70 ? 11 : 6);
  });
  xs.forEach((x) => {
    for (let j = 1; j < ys.length; j++) road([x, ys[j - 1]!], [x, ys[j]!], x % 160 === 20 ? 'secondary' : 'residential', x % 160 === 20 ? 9 : 6);
  });

  let bid = 0;
  const uses = ['residential', 'residential', 'residential', 'commercial', 'public'] as const;
  for (let by = -ext + 8; by < ext - 8; by += 70) {
    for (let bx = -ext + 28; bx < ext - 28; bx += 80) {
      const cols = 2;
      const rows = 2;
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          if (rand() < 0.15) continue;
          const w = 14 + rand() * 12;
          const d = 12 + rand() * 12;
          const x0 = bx + i * 33 + rand() * 5;
          const y0 = by + 4 + j * 28 + rand() * 4;
          // Keep a courtyard open on the site: skip some buildings inside the boundary.
          const inside = x0 > -half.x && x0 + w < half.x && y0 > -half.y && y0 + d < half.y;
          if (inside && rand() < 0.45) continue;
          const floors = 2 + Math.floor(rand() * 5);
          const measured = rand() < 0.35;
          buildings.push({
            type: 'Feature',
            id: `b${bid}`,
            properties: {
              layer: 'building',
              id: `overture-buildings:b${bid++}`,
              height_m: measured ? floors * 3.2 + 0.4 : floors * 3.2,
              height_source: measured ? 'measured' : rand() < 0.6 ? 'floors' : 'class_default',
              min_height_m: 0,
              floors,
              use: uses[Math.floor(rand() * uses.length)]!,
              source: { sourceId: 'overture-buildings' },
            },
            geometry: { type: 'Polygon', coordinates: [rectRing(origin, x0, y0, x0 + w, y0 + d)] },
          });
        }
      }
    }
  }
  green.push({
    type: 'Feature',
    properties: { layer: 'green', id: 'g1', class: 'park', source: { sourceId: 'overture-base' } } as unknown as GeoJSON.GeoJsonProperties,
    geometry: { type: 'Polygon', coordinates: [rectRing(origin, 90, -140, 150, -60)] },
  });
  landuse.push({
    type: 'Feature',
    properties: { layer: 'landuse', id: 'l1', class: 'residential', source: { sourceId: 'overture-base' } } as unknown as GeoJSON.GeoJsonProperties,
    geometry: { type: 'Polygon', coordinates: [rectRing(origin, -ext, -ext, ext, ext)] },
  });

  // Terrain: a slope falling to the north-west with a bump.
  const n = 48;
  const cell = (2 * ext) / (n - 1);
  const values = new Float32Array(n * n);
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = -ext + i * cell;
      const y = ext - j * cell; // row 0 is north
      const z = 780 + 0.06 * (x - y) + 7 * Math.sin(x / 70) * Math.cos(y / 90);
      values[j * n + i] = z;
      min = Math.min(min, z);
      max = Math.max(max, z);
      sum += z;
    }
  }
  const sw = localMetersToWgs84(-ext, -ext, origin);
  const ne = localMetersToWgs84(ext, ext, origin);
  const terrain: TerrainGrid = {
    width: n,
    height: n,
    bbox: [sw[0], sw[1], ne[0], ne[1]],
    cellSize_m: cell,
    values,
    minElevation_m: min,
    maxElevation_m: max,
    meanElevation_m: sum / values.length,
    meanSlope_deg: 0,
  };
  terrain.meanSlope_deg = computeHornSlopeGrid(terrain).meanSlope_deg;

  const layers = {
    building: buildings,
    building_part: [],
    road: roads,
    rail: [],
    water: [],
    waterway: [],
    green,
    landuse,
    parcel: [],
    contour: [],
    tree: [],
  } as unknown as SiteModel['layers'];

  return {
    id: 'sample-site',
    createdAt: '2026-12-10T09:00:00.000Z',
    boundary,
    contextBuffer_m: 100,
    origin,
    layers,
    terrain: opts.noTerrain ? undefined : terrain,
    analysis: {},
    sourcesUsed: ['openfreemap', 'overture-buildings', 'overture-transportation', 'overture-base', 'aws-terrarium', 'open-meteo'],
  };
}

export function windRose(season: WindRoseData['season'] = 'annual', prevailing = 12): WindRoseData {
  return {
    year: 2025,
    season,
    calmPercent: 6.5,
    prevailingDirection: COMPASS_16_LABELS[prevailing] ?? 'W',
    meanSpeed_ms: 4,
    sectors: COMPASS_16_LABELS.map((label, i) => {
      const d = Math.min(Math.abs(i - prevailing), 16 - Math.abs(i - prevailing));
      const f = Math.max(0.15, 1 - d / 5);
      return {
        direction_deg: i * 22.5,
        label,
        bins: [2.2 * f, 2.4 * f, 1.6 * f, 0.7 * f, 0.2 * f, 0.04 * f],
      };
    }),
  };
}

export function terrainResult(model: SiteModel): TerrainAnalysisResult {
  const grid = model.terrain!;
  const slope = computeHornSlopeGrid(grid);
  const localBounds = bboxToLocalBounds([grid.bbox[0], grid.bbox[1], grid.bbox[2], grid.bbox[3]], model.origin);
  return {
    terrainGrid: grid,
    localBounds,
    slopeValues_deg: slope.slopeValues_deg,
    slopeClassDistribution: slope.distribution,
    contours: generateElevationContours(grid, model.origin, localBounds, 2),
    slopePolygons: generateSlopeClassPolygons(slope.slopeValues_deg, grid.width, grid.height, model.origin, localBounds),
  };
}

/** A complete input: every study has data, so all twelve sheets are drawn. */
export function buildFullReportInput(model: SiteModel = buildSampleSite()): SiteReportInput {
  const local = siteToLocal(model);
  const walkshed = computeWalkshed(local.site, local.roads.map((r) => ({ line: r.line, class: r.class })))!;
  const scene = buildSectionScene(model);
  const ends: Array<[string, 'long' | 'cross', XY, XY]> = [
    ['A', 'long', [-120, -10], [120, 20]],
    ['B', 'cross', [-10, -130], [20, 130]],
  ];
  const results = new Map<string, unknown>();
  results.set(WALK_RESULT.id, {
    walkshed,
    loadedOnly: false,
    places: [
      { id: 'school', name: 'Schools', color: '#e8a05f', counts: [1, 3, 6] },
      { id: 'pharmacy', name: 'Pharmacies', color: '#d9633f', counts: [2, 4, 8] },
      { id: 'cafe', name: 'Cafes', color: '#9a7b6c', counts: [4, 11, 21] },
    ],
  });
  results.set(SECTIONS_RESULT.id, {
    relief: 2,
    depth: 60,
    items: ends.map(([tag, kind, a, b]) => ({
      tag,
      kind,
      a,
      b,
      profile: computeSectionProfile(scene, a, b, 1, 60),
    })),
  });
  results.set(CLIMATE.id, monthlyNormals(build(DRY_SUMMER, 2015, 2024)));
  return {
    model,
    projectTitle: 'Jabal Amman Infill Site (sample data)',
    terrain: model.terrain ? terrainResult(model) : null,
    windRose: windRose('annual'),
    seasonalWindRoses: {
      DJF: windRose('DJF', 13),
      MAM: windRose('MAM', 12),
      JJA: windRose('JJA', 11),
      SON: windRose('SON', 12),
    },
    analysisDateISO: '2026-12-21',
    results,
    offline: true,
  };
}

