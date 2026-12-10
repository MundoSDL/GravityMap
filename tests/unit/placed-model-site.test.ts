// @vitest-environment jsdom
// A model placed on the site reaches the map, the analysis, the 3D view's meshes and the 3D exports.
import { beforeEach, describe, expect, it } from 'vitest';
import { computeSiteMetrics } from '../../src/analysis/metrics';
import { buildAllSiteBuildingMeshes } from '../../src/three/meshes';
import { siteModel } from '../../src/data/site-loader';
import { extractSite3DGeometry } from '../../src/export/export-3d-types';
import { serializeSiteToGlbBytes } from '../../src/export/glb';
import { generateObjAndMtlStrings } from '../../src/export/obj';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import { computeUtmOrigin, wgs84ToLocalMeters } from '../../src/geo/projection';
import { isUserModelFeature } from '../../src/model/placed-model';
import type { SiteModel } from '../../src/model/types';
import {
  addModelFromFile,
  placedModels,
  removePlacedModel,
  resetPlacedModelsForTests,
  restoreModelsFromFile,
  snapshotModelsForFile,
  startPlacedModelSync,
  updatePlacedModel,
} from '../../src/state/placed-models';
import { vi } from 'vitest';

// A 20 × 10 m footprint, 12 m high box, Z up.
function boxObj(w: number, d: number, h: number): string {
  const v = [
    [0, 0, 0],
    [w, 0, 0],
    [w, d, 0],
    [0, d, 0],
    [0, 0, h],
    [w, 0, h],
    [w, d, h],
    [0, d, h],
  ];
  const f = [
    [1, 3, 2],
    [1, 4, 3],
    [5, 6, 7],
    [5, 7, 8],
    [1, 2, 6],
    [1, 6, 5],
    [2, 3, 7],
    [2, 7, 6],
    [3, 4, 8],
    [3, 8, 7],
    [4, 1, 5],
    [4, 5, 8],
  ];
  return [...v.map((p) => `v ${p.join(' ')}`), ...f.map((t) => `f ${t.join(' ')}`)].join('\n');
}

function emptySite(): SiteModel {
  const boundary = createMetricRectanglePolygon(35.9, 31.95, 200, 200);
  const origin = computeUtmOrigin(boundary);
  const empty = (): GeoJSON.Feature[] => [];
  return {
    id: 'site-1',
    createdAt: '',
    boundary,
    contextBuffer_m: 100,
    origin,
    layers: {
      building: empty(),
      building_part: empty(),
      road: empty(),
      rail: empty(),
      water: empty(),
      waterway: empty(),
      green: empty(),
      landuse: empty(),
      parcel: empty(),
      contour: empty(),
      tree: empty(),
    },
    analysis: {},
    sourcesUsed: [],
  };
}

const file = (text: string, name: string): File => new File([text], name);

async function settled(): Promise<void> {
  await vi.waitFor(
    () => {
      const m = siteModel.value;
      expect(m).not.toBeNull();
      expect(m!.userModels?.length ?? 0).toBeGreaterThan(0);
    },
    { timeout: 4000 },
  );
}

describe('a placed model on the site', () => {
  beforeEach(() => {
    resetPlacedModelsForTests();
    siteModel.value = emptySite();
    startPlacedModelSync();
  });

  it('adds stepped footprints and the real mesh, and takes them away again', async () => {
    const res = await addModelFromFile(file(boxObj(20, 10, 12), 'block.obj'));
    expect(res.ok).toBe(true);
    // OBJ is Y-up by default: a 12 m depth, 10 m height. Say it is Z-up.
    const id = (res as { id: string }).id;
    updatePlacedModel(id, { upAxis: 'z' });
    await settled();
    await vi.waitFor(() => {
      const feats = siteModel.value!.layers.building.filter(isUserModelFeature);
      expect(feats.length).toBeGreaterThan(0);
      expect(
        Math.max(...feats.map((f) => (f.properties as { height_m: number }).height_m)),
      ).toBeCloseTo(12, 0);
    });
    const model = siteModel.value!;
    expect(model.userModels).toHaveLength(1);
    expect(model.userModels![0]!.indices.length).toBe(36);
    // It stands at the middle of the site.
    const feats = model.layers.building.filter(isUserModelFeature);
    const [lon, lat] = (feats[0]!.geometry as GeoJSON.Polygon).coordinates[0]![0]!;
    const [x, y] = wgs84ToLocalMeters(lon!, lat!, model.origin);
    expect(Math.abs(x)).toBeLessThan(15);
    expect(Math.abs(y)).toBeLessThan(10);

    removePlacedModel(id);
    await vi.waitFor(() => {
      expect(siteModel.value!.layers.building.filter(isUserModelFeature)).toHaveLength(0);
      expect(siteModel.value!.userModels).toBeUndefined();
    });
  });

  it('moves with the position and heading you give it', async () => {
    const res = await addModelFromFile(file(boxObj(20, 10, 12), 'block.obj'));
    const id = (res as { id: string }).id;
    updatePlacedModel(id, { upAxis: 'z' });
    await settled();
    const site = siteModel.value!;
    const spot = (await import('../../src/geo/projection')).localMetersToWgs84(50, 30, site.origin);
    updatePlacedModel(id, { lon: spot[0], lat: spot[1], heading_deg: 90 });
    await vi.waitFor(() => {
      const mesh = siteModel.value!.userModels![0]!;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < mesh.positions.length; i += 3) {
        minX = Math.min(minX, mesh.positions[i]!);
        maxX = Math.max(maxX, mesh.positions[i]!);
        minY = Math.min(minY, mesh.positions[i + 1]!);
        maxY = Math.max(maxY, mesh.positions[i + 1]!);
      }
      // Turned a quarter, the 20 m side runs north-south, centred on (50, 30).
      expect(maxX - minX).toBeCloseTo(10, 0);
      expect(maxY - minY).toBeCloseTo(20, 0);
      expect((minX + maxX) / 2).toBeCloseTo(50, 0);
      expect((minY + maxY) / 2).toBeCloseTo(30, 0);
    });
  });

  it('counts as one building in the metrics', async () => {
    const res = await addModelFromFile(file(boxObj(20, 10, 12), 'block.obj'));
    updatePlacedModel((res as { id: string }).id, { upAxis: 'z' });
    await settled();
    await vi.waitFor(() => {
      const m = computeSiteMetrics(siteModel.value!);
      expect(m.buildingCount).toBe(1);
      expect(m.footprintM2).toBeGreaterThan(190);
      expect(m.footprintM2).toBeLessThan(260);
      expect(m.maxHeightM).toBeCloseTo(12, 0);
      // 12 m high: four 3 m floors on the footprint.
      expect(m.gfaM2).toBeGreaterThan(190 * 3.5);
    });
  });

  it('is drawn from its own mesh in the 3D view, and as footprints elsewhere', async () => {
    const res = await addModelFromFile(file(boxObj(20, 10, 12), 'block.obj'));
    updatePlacedModel((res as { id: string }).id, { upAxis: 'z' });
    await settled();
    const model = siteModel.value!;
    expect(buildAllSiteBuildingMeshes(model, { skipUserModels: true })).toHaveLength(0);
    expect(buildAllSiteBuildingMeshes(model).length).toBeGreaterThan(0);
  });

  it('is in the 3D exports as the real mesh, once', async () => {
    const res = await addModelFromFile(file(boxObj(20, 10, 12), 'block.obj'));
    updatePlacedModel((res as { id: string }).id, { upAxis: 'z' });
    await settled();
    const model = siteModel.value!;
    const geom = extractSite3DGeometry(model, { includeTerrain: false, clipMode: 'buffer' });
    const own = geom.buildings.filter((b) => b.freeform);
    expect(own).toHaveLength(1);
    expect(geom.buildings).toHaveLength(1);
    expect(own[0]!.triangles).toHaveLength(12);
    expect(own[0]!.topZ - own[0]!.baseZ).toBeCloseTo(12, 1);
    expect(own[0]!.baseZ).toBeCloseTo(0, 1);

    const glb = serializeSiteToGlbBytes(model, { includeTerrain: false });
    expect(glb.length).toBeGreaterThan(100);
    const { obj } = generateObjAndMtlStrings(model, { includeTerrain: false });
    expect(obj).toContain('g buildings');
    const group = obj.split('g buildings')[1]!.split(/^g /m)[0]!;
    expect((group.match(/^v /gm) ?? []).length).toBe(36);
  });

  it('lifts the model by its raise in the export', async () => {
    const res = await addModelFromFile(file(boxObj(20, 10, 12), 'block.obj'));
    const id = (res as { id: string }).id;
    updatePlacedModel(id, { upAxis: 'z', raise_m: 4 });
    await vi.waitFor(() => {
      const geom = extractSite3DGeometry(siteModel.value!, { includeTerrain: false });
      const own = geom.buildings.find((b) => b.freeform);
      expect(own).toBeDefined();
      expect(own!.baseZ).toBeCloseTo(4, 1);
      expect(own!.topZ).toBeCloseTo(16, 1);
    });
  });

  it('survives a trip through the project file', async () => {
    const res = await addModelFromFile(file(boxObj(20, 10, 12), 'block.obj'));
    updatePlacedModel((res as { id: string }).id, { upAxis: 'z', heading_deg: 30 });
    const saved = snapshotModelsForFile();
    expect(saved).toHaveLength(1);
    expect(typeof saved[0]!.data).toBe('string');
    const json = JSON.parse(JSON.stringify(saved)) as unknown;

    resetPlacedModelsForTests();
    expect(placedModels.value).toHaveLength(0);
    expect(await restoreModelsFromFile(json)).toBe(1);
    expect(placedModels.value[0]!.heading_deg).toBe(30);
    expect(placedModels.value[0]!.upAxis).toBe('z');
    await settled();

    // Broken entries are skipped.
    expect(
      await restoreModelsFromFile([{ id: 'x', format: 'glb', lon: 1, lat: 1, data: '###' }]),
    ).toBe(0);
    expect(placedModels.value).toHaveLength(0);
  });

  it('says why a file was refused', async () => {
    const { modelStatus } = await import('../../src/state/placed-models');
    expect(await addModelFromFile(file('x', 'drawing.dwg'))).toEqual({
      ok: false,
      problem: 'format',
    });
    expect(modelStatus.value.kind).toBe('error');
    const bad = await addModelFromFile(file('not a model', 'empty.obj'));
    expect(bad.ok).toBe(false);
    expect(placedModels.value).toHaveLength(0);
  });

  it('does not take a model standing outside the loaded area into the analysis', async () => {
    const res = await addModelFromFile(file(boxObj(20, 10, 12), 'block.obj'));
    const id = (res as { id: string }).id;
    updatePlacedModel(id, { upAxis: 'z' });
    await settled();
    updatePlacedModel(id, { lon: 36.5, lat: 32.5 });
    await vi.waitFor(() => {
      expect(siteModel.value!.userModels).toBeUndefined();
      expect(siteModel.value!.layers.building.filter(isUserModelFeature)).toHaveLength(0);
    });
    // It is still in the list.
    expect(placedModels.value).toHaveLength(1);
  });
});
