// tests/unit/building-edits.test.ts
// v0.21.0: demolish or replace a building. The geometry (parts that go with a building, what a
// footprint may look like), the saved form, and the actions that change the loaded site.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkFootprint,
  cleanRing,
  demolish,
  footprintRing,
  newBuildingFeature,
  ringAreaM2,
  ringSelfIntersects,
  type BuildingFeature,
} from '../../src/analysis/building-edits';
import type { BuildingProps, SiteModel } from '../../src/model/types';
import {
  buildingDraw,
  buildingDrawError,
  buildingEditsSignature,
  demolishedBuildings,
  newBuildings,
  normalizeBuildingEdits,
  snapshotBuildingEdits,
  type LonLat,
} from '../../src/state/building-edits';

const { createMetricRectanglePolygon } = await import('../../src/geo/area');
const { computeUtmOrigin, localMetersToWgs84 } = await import('../../src/geo/projection');
const loader = await import('../../src/data/site-loader');
const { buildAllSiteBuildingMeshes } = await import('../../src/three/meshes');
const { computeSiteMetrics } = await import('../../src/analysis/metrics');

const boundary = createMetricRectanglePolygon(6.6414, 49.7567, 200, 200);
const origin = computeUtmOrigin(boundary);

function ringAt(x0: number, y0: number, x1: number, y1: number): LonLat[] {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ].map(([x, y]) => localMetersToWgs84(x!, y!, origin) as LonLat);
}

function bldg(
  id: string,
  ring: LonLat[],
  height: number,
  layer: 'building' | 'building_part' = 'building',
  extra: Partial<BuildingProps> = {},
): BuildingFeature {
  return {
    type: 'Feature',
    properties: {
      layer,
      id,
      height_m: height,
      height_source: 'measured',
      min_height_m: 0,
      source: { sourceId: 'overture-buildings', originalId: id },
      ...extra,
    },
    geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]!]] },
  };
}

function model(): SiteModel {
  return {
    id: 'site-1',
    createdAt: '2026-12-10T12:00:00.000Z',
    boundary,
    contextBuffer_m: 100,
    origin,
    layers: {
      building: [
        bldg('a', ringAt(-30, -30, -10, -10), 12, 'building', { use: 'residential', name: 'Villa' }),
        bldg('b', ringAt(10, 10, 30, 30), 20),
      ],
      building_part: [
        bldg('a-top', ringAt(-28, -28, -20, -20), 15, 'building_part'),
        bldg('b-top', ringAt(12, 12, 20, 20), 25, 'building_part'),
      ],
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
  } as SiteModel;
}

const ids = (m: SiteModel | null, layer: 'building' | 'building_part' = 'building') =>
  (m?.layers[layer] ?? []).map((f) => (f.properties as BuildingProps).id);

beforeEach(() => {
  loader.clearSiteContext();
  buildingDraw.value = null;
  buildingDrawError.value = null;
  loader.siteModel.value = model();
});

describe('footprint geometry', () => {
  it('measures a rectangle drawn in metres', () => {
    // The site's metric grid is UTM, which differs from true ground area by under half a percent.
    expect(Math.abs(ringAreaM2(ringAt(0, 0, 10, 20)) - 200)).toBeLessThan(1.5);
  });

  it('finds a bow-tie but not a simple outline', () => {
    const [a, b, c, d] = ringAt(0, 0, 10, 10) as [LonLat, LonLat, LonLat, LonLat];
    expect(ringSelfIntersects([a, b, c, d])).toBe(false);
    expect(ringSelfIntersects([a, c, b, d])).toBe(true);
  });

  it('drops doubled corners from a double-click and a repeated first corner', () => {
    const r = ringAt(0, 0, 10, 10);
    const cleaned = cleanRing([r[0]!, r[1]!, r[1]!, r[2]!, r[3]!, r[0]!]);
    expect(cleaned).toHaveLength(4);
  });

  it('refuses too few corners, a tiny footprint and a crossing outline', () => {
    const r = ringAt(0, 0, 10, 10);
    expect(checkFootprint([r[0]!, r[1]!]).problem).toBe('editsErrTooFew');
    expect(checkFootprint(ringAt(0, 0, 1.5, 1.5)).problem).toBe('editsErrTooSmall');
    expect(checkFootprint([r[0]!, r[2]!, r[1]!, r[3]!]).problem).toBe('editsErrCrossing');
    expect(checkFootprint(r).problem).toBeNull();
  });

  it('turns a clockwise outline counter-clockwise', () => {
    const r = ringAt(0, 0, 10, 10);
    const cw = [...r].reverse();
    const out = checkFootprint(cw).ring;
    const signed = out.reduce((s, p, i) => {
      const q = out[(i + 1) % out.length]!;
      return s + (p[0] * q[1] - q[0] * p[1]);
    }, 0);
    expect(signed).toBeGreaterThan(0);
  });

  it('takes the parts inside a building with it and leaves the rest', () => {
    const m = model();
    const split = demolish(
      m.layers.building as BuildingFeature[],
      m.layers.building_part as BuildingFeature[],
      'a',
    );
    expect(split.buildings.map((f) => f.properties.id)).toEqual(['b']);
    expect(split.parts.map((f) => f.properties.id)).toEqual(['b-top']);
    expect(split.removed.map((f) => f.properties.id)).toEqual(['a', 'a-top']);
    expect(demolish(split.buildings, split.parts, 'nope').removed).toEqual([]);
  });

  it('builds the feature of a new building and reads a footprint back', () => {
    const ring = ringAt(0, 0, 10, 10);
    const f = newBuildingFeature({ id: 'user-drawn:x', ring, height_m: 18, use: 'public' });
    expect(f.properties).toMatchObject({ id: 'user-drawn:x', height_m: 18, use: 'public', layer: 'building' });
    expect(f.properties.source.sourceId).toBe('user-drawn');
    expect(footprintRing(f)).toHaveLength(4);
  });
});

describe('saved edits', () => {
  it('keeps valid entries and drops the rest', () => {
    const ring = ringAt(0, 0, 10, 10);
    const out = normalizeBuildingEdits({
      demolished: [{ id: 'a', height_m: 12, use: 'residential' }, { id: 'a' }, { nope: 1 }, { id: 'c', use: 'bogus' }],
      added: [
        { id: 'user-drawn:1', ring, height_m: 9.04, use: 'public' },
        { id: 'user-drawn:2', ring: ring.slice(0, 2), height_m: 9 },
        { id: 'user-drawn:3', ring, height_m: -4 },
        { id: 'user-drawn:4', ring: [[999, 0], [1, 1], [2, 2]], height_m: 5 },
      ],
    });
    expect(out.demolished.map((d) => d.id)).toEqual(['a', 'c']);
    expect(out.demolished[1]!.use).toBeUndefined();
    expect(out.added).toHaveLength(1);
    expect(out.added[0]).toMatchObject({ id: 'user-drawn:1', height_m: 9, use: 'public' });
    expect(normalizeBuildingEdits(null)).toEqual({ demolished: [], added: [] });
  });
});

describe('demolishing a building on the loaded site', () => {
  it('removes it and its parts from the site, the 3D meshes and the metrics', () => {
    expect(loader.demolishBuilding('a')).toBe(true);
    expect(ids(loader.siteModel.value)).toEqual(['b']);
    expect(ids(loader.siteModel.value, 'building_part')).toEqual(['b-top']);
    expect(demolishedBuildings.value).toEqual([
      { id: 'a', name: 'Villa', use: 'residential', height_m: 12 },
    ]);
    const meshIds = buildAllSiteBuildingMeshes(loader.siteModel.value!).map((m) => m.buildingId);
    expect(meshIds).not.toContain('a');
    expect(meshIds).not.toContain('a-top');
    expect(meshIds).toContain('b');
    expect(computeSiteMetrics(loader.siteModel.value!)).toBeDefined();
  });

  it('puts it back with the heights the user had set', () => {
    loader.setBuildingHeightOverride('a', 30);
    loader.demolishBuilding('a');
    expect(loader.restoreBuilding('a')).toBe(true);
    expect(demolishedBuildings.value).toEqual([]);
    expect(ids(loader.siteModel.value).sort()).toEqual(['a', 'b']);
    expect(ids(loader.siteModel.value, 'building_part').sort()).toEqual(['a-top', 'b-top']);
    const a = loader.siteModel.value!.layers.building.find(
      (f) => (f.properties as BuildingProps).id === 'a',
    )!;
    expect((a.properties as BuildingProps).height_m).toBe(30);
  });

  it('changes the analysis signature and refuses what is not there or not context', () => {
    const before = buildingEditsSignature.value;
    expect(loader.demolishBuilding('missing')).toBe(false);
    expect(buildingEditsSignature.value).toBe(before);
    loader.demolishBuilding('a');
    expect(buildingEditsSignature.value).not.toBe(before);

    const m = loader.siteModel.value!;
    loader.siteModel.value = {
      ...m,
      layers: {
        ...m.layers,
        building: [
          ...m.layers.building,
          bldg('user-model:1', ringAt(40, 40, 50, 50), 5, 'building', {
            source: { sourceId: 'user-model' },
          }),
        ],
      },
    };
    expect(loader.demolishBuilding('user-model:1')).toBe(false);
  });
});

describe('replacing a building', () => {
  it('keeps the footprint at a new height', () => {
    const id = loader.replaceBuilding({ replaces: 'a', height_m: 24.04, ring: null });
    expect(id).not.toBeNull();
    expect(ids(loader.siteModel.value)).toEqual(['b', id]);
    expect(ids(loader.siteModel.value, 'building_part')).toEqual(['b-top']);
    const added = loader.siteModel.value!.layers.building.find(
      (f) => (f.properties as BuildingProps).id === id,
    )!;
    expect((added.properties as BuildingProps).height_m).toBe(24);
    expect((added.properties as BuildingProps).use).toBe('residential');
    expect(newBuildings.value[0]).toMatchObject({ replaces: 'a', height_m: 24, name: 'Villa' });
    expect(demolishedBuildings.value.map((d) => d.id)).toEqual(['a']);
    expect(loader.selectedBuildingId.value).toBe(id);
  });

  it('draws a new footprint, and only when the outline is sound', () => {
    buildingDraw.value = { replaces: 'b', height_m: 15, use: 'unknown' };
    const r = ringAt(40, 40, 60, 55);
    expect(loader.finishBuildingDraw([r[0]!, r[1]!])).toBe(false);
    expect(buildingDrawError.value).toBe('editsErrTooFew');
    expect(buildingDraw.value).not.toBeNull();
    expect(ids(loader.siteModel.value)).toEqual(['a', 'b']);

    expect(loader.finishBuildingDraw(r)).toBe(true);
    expect(buildingDraw.value).toBeNull();
    expect(ids(loader.siteModel.value)).toHaveLength(2);
    expect(ids(loader.siteModel.value)).not.toContain('b');
    expect(ids(loader.siteModel.value, 'building_part')).toEqual(['a-top']);
    expect(newBuildings.value[0]!.height_m).toBe(15);
  });

  it('refuses a height that is not a height', () => {
    expect(loader.replaceBuilding({ replaces: 'a', height_m: 0, ring: null })).toBeNull();
    expect(loader.replaceBuilding({ replaces: 'a', height_m: 5000, ring: null })).toBeNull();
    expect(loader.replaceBuilding({ replaces: 'missing', height_m: 9, ring: null })).toBeNull();
    expect(ids(loader.siteModel.value)).toEqual(['a', 'b']);
  });

  it('takes a new building away again', () => {
    const id = loader.replaceBuilding({ replaces: 'a', height_m: 24, ring: null })!;
    expect(loader.removeNewBuilding(id)).toBe(true);
    expect(newBuildings.value).toEqual([]);
    expect(ids(loader.siteModel.value)).toEqual(['b']);
    // The demolished one stays off until it is restored.
    expect(demolishedBuildings.value.map((d) => d.id)).toEqual(['a']);
    loader.restoreBuilding('a');
    expect(ids(loader.siteModel.value).sort()).toEqual(['a', 'b']);
  });
});

describe('edits come back with the site', () => {
  it('applies saved edits to a site that is loaded again', () => {
    const id = loader.replaceBuilding({ replaces: 'a', height_m: 24, ring: null })!;
    const saved = JSON.parse(JSON.stringify(snapshotBuildingEdits()));
    expect(saved.added).toHaveLength(1);

    // A fresh load of the same site brings 'a' back and has no drawn building.
    loader.siteModel.value = model();
    loader.reapplyBuildingEdits();
    expect(ids(loader.siteModel.value)).toEqual(['b', id]);
    expect(ids(loader.siteModel.value, 'building_part')).toEqual(['b-top']);

    // Clearing the edits and re-applying restores the site as loaded.
    demolishedBuildings.value = [];
    newBuildings.value = [];
    loader.reapplyBuildingEdits();
    expect(ids(loader.siteModel.value).sort()).toEqual(['a', 'b']);
    expect(ids(loader.siteModel.value, 'building_part').sort()).toEqual(['a-top', 'b-top']);
  });

  it('clears the edits with the site data', () => {
    loader.demolishBuilding('a');
    loader.clearSiteContext();
    expect(demolishedBuildings.value).toEqual([]);
    expect(newBuildings.value).toEqual([]);
  });
});
