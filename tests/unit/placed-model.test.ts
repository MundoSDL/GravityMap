import { describe, expect, it } from 'vitest';
import { computeUtmOrigin, localMetersToWgs84, wgs84ToLocalMeters } from '../../src/geo/projection';
import {
  deriveSlabs,
  groundSamplesOf,
  polygonArea,
  simplifyRing,
  slabStats,
  slabsToFeatures,
} from '../../src/analysis/model-slabs';
import {
  applyMat4,
  countMappedBuildings,
  defaultUpAxis,
  formatOfFileName,
  guessUnit,
  isUserModelFeature,
  modelMatrix,
  modelSize,
  normalizeModelMeta,
  rawBoundsOf,
  transformPositions,
  userModelIdOf,
  withUserModels,
  type PlacedModelMeta,
} from '../../src/model/placed-model';
import type { SiteModel } from '../../src/model/types';

/** A closed box as indexed triangles: x0..x1, y0..y1, z0..z1. */
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  const p = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const f = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [1, 2, 6],
    [1, 6, 5],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
  ];
  return { positions: p.flat(), indices: f.flat() };
}

/** Joins meshes into one. */
function join(...parts: Array<{ positions: number[]; indices: number[] }>) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const part of parts) {
    const offset = positions.length / 3;
    positions.push(...part.positions);
    indices.push(...part.indices.map((i) => i + offset));
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

const META = { unit: 'm', upAxis: 'z', scale: 1, heading_deg: 0, raise_m: 0 } as const;

describe('placing a model: matrix', () => {
  it('stands the model on z = 0 with the middle of its footprint on the anchor', () => {
    const raw = box(100, 200, 50, 110, 206, 62).positions;
    const bounds = rawBoundsOf(raw)!;
    const m = modelMatrix(bounds, META, [10, 20]);
    const placed = transformPositions(raw, m);
    const b = rawBoundsOf(placed)!;
    expect(b.min[0]).toBeCloseTo(5);
    expect(b.max[0]).toBeCloseTo(15);
    expect(b.min[1]).toBeCloseTo(17);
    expect(b.max[1]).toBeCloseTo(23);
    expect(b.min[2]).toBeCloseTo(0);
    expect(b.max[2]).toBeCloseTo(12);
  });

  it('turns Y-up models so their height is z and their front (-z in glTF) points north', () => {
    // A 4 wide, 10 tall, 6 deep box, y up; its front face is at z = -3.
    const raw = box(-2, 0, -3, 2, 10, 3).positions;
    const bounds = rawBoundsOf(raw)!;
    const m = modelMatrix(bounds, { ...META, upAxis: 'y' }, [0, 0]);
    const b = rawBoundsOf(transformPositions(raw, m))!;
    expect(b.max[2]).toBeCloseTo(10);
    expect(b.max[0] - b.min[0]).toBeCloseTo(4);
    expect(b.max[1] - b.min[1]).toBeCloseTo(6);
    // The glTF front point (0, 5, -3) is now on the north side (+y).
    const [, y] = applyMat4(m, 0, 5, -3);
    expect(y).toBeCloseTo(3);
  });

  it('applies units, scale, heading (clockwise from north) and raise', () => {
    const raw = box(0, 0, 0, 10000, 2000, 3000).positions; // millimetres
    const bounds = rawBoundsOf(raw)!;
    const meta = { unit: 'mm', upAxis: 'z', scale: 2, heading_deg: 90, raise_m: 1.5 } as const;
    const size = modelSize(bounds, meta);
    expect(size.width).toBeCloseTo(20);
    expect(size.depth).toBeCloseTo(4);
    expect(size.height).toBeCloseTo(6);
    const b = rawBoundsOf(transformPositions(raw, modelMatrix(bounds, meta, [0, 0])))!;
    // Turned 90° clockwise, the 20 m long side now runs north–south.
    expect(b.max[0] - b.min[0]).toBeCloseTo(4);
    expect(b.max[1] - b.min[1]).toBeCloseTo(20);
    expect(b.min[2]).toBeCloseTo(1.5);
    expect(b.max[2]).toBeCloseTo(7.5);
  });

  it('turns north to east at a heading of 90°', () => {
    const raw = box(-1, -1, 0, 1, 9, 2).positions; // the long side along +y
    const bounds = rawBoundsOf(raw)!;
    const m = modelMatrix(bounds, { ...META, heading_deg: 90 }, [0, 0]);
    // The model's northern end (0, 9) lands east of the middle.
    const [x, y] = applyMat4(m, 0, 9, 1);
    expect(x).toBeGreaterThan(4);
    expect(Math.abs(y)).toBeLessThan(1e-9);
  });
});

describe('footprint slabs (shadows and analysis)', () => {
  it('a box is one slab with its size and height', () => {
    const { positions, indices } = join(box(-5, -3, 0, 5, 3, 12));
    const r = deriveSlabs(positions, indices)!;
    expect(r.slabs).toHaveLength(1);
    const slab = r.slabs[0]!;
    expect(slab.minZ).toBeCloseTo(0, 1);
    expect(slab.maxZ).toBeCloseTo(12, 1);
    const area = slab.polygons.reduce((a, p) => a + polygonArea(p), 0);
    // 10 × 6 = 60 m²; the grid adds at most a cell (0.25 m) on each side.
    expect(area).toBeGreaterThan(60 - 1);
    expect(area).toBeLessThan(60 + 12);
    expect(r.height).toBeCloseTo(12);
  });

  it('a tower on a podium is two stacked slabs', () => {
    const { positions, indices } = join(box(-10, -10, 0, 10, 10, 6), box(-3, -3, 6, 3, 3, 30));
    const r = deriveSlabs(positions, indices)!;
    expect(r.slabs.length).toBeGreaterThanOrEqual(2);
    const first = r.slabs[0]!;
    const last = r.slabs[r.slabs.length - 1]!;
    const firstArea = first.polygons.reduce((a, p) => a + polygonArea(p), 0);
    const lastArea = last.polygons.reduce((a, p) => a + polygonArea(p), 0);
    expect(firstArea).toBeGreaterThan(380);
    expect(lastArea).toBeLessThan(60);
    expect(last.maxZ).toBeCloseTo(30, 0);
    // The podium's top is where the tower's slab begins.
    expect(first.maxZ).toBeGreaterThan(5);
    expect(first.maxZ).toBeLessThan(8.5);
  });

  it('a roof on nothing stays a thin slab at its height', () => {
    // A flat 10 × 10 sheet at z = 8, two triangles, no walls.
    const positions = new Float32Array([-5, -5, 8, 5, -5, 8, 5, 5, 8, -5, 5, 8]);
    const indices = new Uint32Array([0, 1, 2, 0, 2, 3]);
    const r = deriveSlabs(positions, indices)!;
    expect(r.slabs).toHaveLength(1);
    expect(r.slabs[0]!.maxZ).toBeCloseTo(8, 1);
    expect(r.slabs[0]!.minZ).toBeGreaterThan(7.5);
    expect(r.slabs[0]!.minZ).toBeLessThan(8);
  });

  it('keeps a courtyard open to the sky open', () => {
    // A square ring of walls 20 × 20, 4 m thick walls... built from four boxes, 9 m high.
    const { positions, indices } = join(
      box(-10, -10, 0, 10, -6, 9),
      box(-10, 6, 0, 10, 10, 9),
      box(-10, -6, 0, -6, 6, 9),
      box(6, -6, 0, 10, 6, 9),
    );
    const r = deriveSlabs(positions, indices)!;
    const area = r.slabs.reduce(
      (a, s) => a + s.polygons.reduce((b, p) => b + polygonArea(p), 0),
      0,
    );
    // 400 − 144 = 256 m² of building around a 12 × 12 court.
    expect(area).toBeGreaterThan(240);
    expect(area).toBeLessThan(300);
    const hasHole = r.slabs.some((s) => s.polygons.some((p) => p.length > 1));
    expect(hasHole).toBe(true);
  });

  it('follows a rotated footprint', () => {
    const { positions, indices } = join(box(-10, -2, 0, 10, 2, 5));
    const bounds = rawBoundsOf(positions)!;
    const m = modelMatrix(bounds, { ...META, heading_deg: 45 }, [0, 0]);
    const placed = transformPositions(positions, m);
    const r = deriveSlabs(placed, indices)!;
    const area = r.slabs.reduce(
      (a, s) => a + s.polygons.reduce((b, p) => b + polygonArea(p), 0),
      0,
    );
    // 20 × 4 = 80 m², a little generous on a diagonal.
    expect(area).toBeGreaterThan(75);
    expect(area).toBeLessThan(110);
  });

  it('works on a plain triangle list without indices', () => {
    const b = box(0, 0, 0, 4, 4, 4);
    const flat: number[] = [];
    for (const i of b.indices)
      flat.push(b.positions[i * 3]!, b.positions[i * 3 + 1]!, b.positions[i * 3 + 2]!);
    const r = deriveSlabs(new Float32Array(flat), null)!;
    expect(r.slabs).toHaveLength(1);
    expect(r.height).toBeCloseTo(4);
  });

  it('gives nothing for an empty or flat-on-a-point mesh', () => {
    expect(deriveSlabs(new Float32Array(), null)).toBeNull();
    expect(deriveSlabs(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), null)).toBeNull();
  });

  it('reports footprint, volume and height', () => {
    const { positions, indices } = join(box(-5, -5, 0, 5, 5, 10));
    const stats = slabStats(deriveSlabs(positions, indices)!);
    expect(stats.height).toBeCloseTo(10);
    expect(stats.footprintM2).toBeGreaterThan(99);
    expect(stats.volumeM3).toBeGreaterThan(990);
    expect(stats.volumeM3).toBeLessThan(1300);
  });

  it('simplifies a staircase to its line', () => {
    const ring: Array<[number, number]> = [];
    for (let i = 0; i < 10; i++) {
      ring.push([i, i], [i + 1, i]);
    }
    ring.push([10, 10], [0, 10]);
    const simple = simplifyRing(ring, 0.7);
    expect(simple.length).toBeLessThan(ring.length);
    expect(simple.length).toBeGreaterThanOrEqual(3);
  });
});

describe('placed models in the site model', () => {
  const boundary: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [35.9, 31.95],
          [35.901, 31.95],
          [35.901, 31.951],
          [35.9, 31.951],
          [35.9, 31.95],
        ],
      ],
    },
  };
  const origin = computeUtmOrigin(boundary);
  const meta = { id: 'mabc', name: 'Tower', raise_m: 0 };

  it('turns slabs into building features with a base and a top', () => {
    const { positions, indices } = join(box(-10, -10, 0, 10, 10, 6), box(-3, -3, 6, 3, 3, 30));
    const result = deriveSlabs(positions, indices)!;
    const features = slabsToFeatures(meta, result, origin);
    expect(features.length).toBeGreaterThanOrEqual(2);
    for (const f of features) {
      expect(isUserModelFeature(f)).toBe(true);
      expect(userModelIdOf(f)).toBe('mabc');
      expect(f.properties.layer).toBe('building');
      expect(f.properties.height_m).toBeGreaterThan(f.properties.min_height_m);
    }
    expect(Math.max(...features.map((f) => f.properties.height_m))).toBeCloseTo(30, 0);
    const ids = new Set(features.map((f) => f.properties.id));
    expect(ids.size).toBe(features.length);
    // The footprints land at the site origin.
    const [lon, lat] = features[0]!.geometry.coordinates[0]![0]!;
    const [x, y] = wgs84ToLocalMeters(lon!, lat!, origin);
    expect(Math.abs(x)).toBeLessThan(12);
    expect(Math.abs(y)).toBeLessThan(12);
    expect(localMetersToWgs84(0, 0, origin)[0]).toBeCloseTo(origin.lon, 4);
  });

  it('lifts the slabs by the raise', () => {
    const { positions, indices } = join(box(-5, -5, 0, 5, 5, 10));
    const features = slabsToFeatures(
      { ...meta, raise_m: 3 },
      deriveSlabs(positions, indices)!,
      origin,
    );
    expect(features[0]!.properties.min_height_m).toBeCloseTo(3, 1);
    expect(features[0]!.properties.height_m).toBeCloseTo(13, 1);
  });

  it('samples the ground along the lowest outline', () => {
    const { positions, indices } = join(box(-5, -5, 0, 5, 5, 10));
    const samples = groundSamplesOf(deriveSlabs(positions, indices)!);
    expect(samples.length).toBeGreaterThanOrEqual(4);
    expect(samples.length).toBeLessThanOrEqual(25);
  });

  function site(): SiteModel {
    const existing: GeoJSON.Feature = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
      properties: { id: 'overture:1', source: { sourceId: 'overture-buildings' } },
    };
    return {
      id: 's',
      createdAt: '',
      boundary,
      contextBuffer_m: 100,
      origin,
      layers: {
        building: [existing],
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
      sourcesUsed: [],
    };
  }

  it('adds and replaces a model without touching mapped buildings', () => {
    const { positions, indices } = join(box(-5, -5, 0, 5, 5, 10));
    const result = deriveSlabs(positions, indices)!;
    const contribution = {
      features: slabsToFeatures(meta, result, origin),
      meshes: [
        { id: 'mabc', name: 'Tower', positions, indices, groundSamples: groundSamplesOf(result) },
      ],
    };
    const base = site();
    const once = withUserModels(base, contribution);
    expect(once.layers.building).toHaveLength(1 + contribution.features.length);
    expect(once.userModels).toHaveLength(1);
    expect(countMappedBuildings(once.layers.building)).toBe(1);

    // Applying again replaces, never duplicates.
    const twice = withUserModels(once, contribution);
    expect(twice.layers.building).toHaveLength(1 + contribution.features.length);

    // Taking every model away restores the mapped buildings.
    const none = withUserModels(twice, { features: [], meshes: [] });
    expect(none.layers.building).toHaveLength(1);
    expect(none.userModels).toBeUndefined();
    // A site that never had a model is returned as it is.
    expect(withUserModels(base, { features: [], meshes: [] })).toBe(base);
  });
});

describe('model files and saved entries', () => {
  it('reads the format from the file name', () => {
    expect(formatOfFileName('Tower.GLB')).toBe('glb');
    expect(formatOfFileName('a.b.obj')).toBe('obj');
    expect(formatOfFileName('x.stl')).toBe('stl');
    expect(formatOfFileName('x.gltf')).toBe('gltf');
    expect(formatOfFileName('x.3dm')).toBeNull();
    expect(formatOfFileName('noextension')).toBeNull();
  });

  it('guesses units and axes', () => {
    expect(guessUnit('glb', 5000)).toBe('m');
    expect(guessUnit('obj', 30)).toBe('m');
    expect(guessUnit('obj', 12000)).toBe('mm');
    expect(guessUnit('stl', 1500)).toBe('cm');
    expect(defaultUpAxis('glb')).toBe('y');
    expect(defaultUpAxis('stl')).toBe('z');
  });

  it('normalises a saved entry and drops a broken one', () => {
    const ok = normalizeModelMeta({
      id: 'm1',
      name: '  House  ',
      format: 'glb',
      fileName: 'house.glb',
      bytes: 1234,
      unit: 'cm',
      upAxis: 'y',
      lon: 35.9,
      lat: 31.95,
      heading_deg: -90,
      scale: 0,
      raise_m: 9999,
    })!;
    expect(ok.name).toBe('House');
    expect(ok.heading_deg).toBe(270);
    expect(ok.scale).toBe(0.001);
    expect(ok.raise_m).toBe(500);
    expect(ok.unit).toBe('cm');
    expect(normalizeModelMeta(null)).toBeNull();
    expect(normalizeModelMeta({ id: 'x y', format: 'glb', lon: 1, lat: 1 })).toBeNull();
    expect(normalizeModelMeta({ id: 'm', format: 'dwg', lon: 1, lat: 1 })).toBeNull();
    expect(normalizeModelMeta({ id: 'm', format: 'glb', lon: 500, lat: 1 })).toBeNull();
    const meta: PlacedModelMeta = ok;
    expect(meta.id).toBe('m1');
  });
});
