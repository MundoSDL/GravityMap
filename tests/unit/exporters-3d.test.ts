// @vitest-environment jsdom
// tests/unit/exporters-3d.test.ts
import { strFromU8, unzipSync } from 'fflate';
import { parseSkp } from 'openskp';
import { describe, expect, it } from 'vitest';
import { DEFAULT_EXPORT_3D_OPTIONS, extractSite3DGeometry } from '../../src/export/export-3d-types';
import { exportSiteToGlbBlob, serializeSiteToGlbBytes } from '../../src/export/glb';
import { exportSiteToObjZipBlob, generateObjAndMtlStrings } from '../../src/export/obj';
import {
  exportSiteTo3dmBlob,
  getRhino3dmModule,
  serializeSiteTo3dmBytes,
} from '../../src/export/rhino3dm';
import {
  exportSiteToSkpBlob,
  SKP_MAX_TEXT_CHARS,
  serializeSiteToSkpBytes,
  splitSkpTextLines,
} from '../../src/export/skp';
import { getCombinedAttribution } from '../../src/export/export-3d-types';
import {
  exportSiteToStlBlob,
  serializeSiteToStlBytes,
  verifyStlWatertightAndNormals,
} from '../../src/export/stl';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import { computeUtmOrigin, localMetersToWgs84 } from '../../src/geo/projection';
import type {
  AreaProps,
  BuildingProps,
  RoadProps,
  SiteModel,
  TerrainGrid,
} from '../../src/model/types';

function buildFixture3DSiteModel(): SiteModel {
  // 240 m × 240 m site centered at Trier Hauptmarkt (6.6414° E, 49.7567° N)
  const centerLon = 6.6414;
  const centerLat = 49.7567;
  const boundary = createMetricRectanglePolygon(centerLon, centerLat, 240, 240);
  const origin = computeUtmOrigin(boundary);

  // 1. In-site 40 m × 40 m building with courtyard hole (-20..+20 m, height 15 m)
  const bldgOuter: GeoJSON.Position[] = [
    localMetersToWgs84(-20, -20, origin),
    localMetersToWgs84(20, -20, origin),
    localMetersToWgs84(20, 20, origin),
    localMetersToWgs84(-20, 20, origin),
    localMetersToWgs84(-20, -20, origin),
  ];
  const bldgHole: GeoJSON.Position[] = [
    localMetersToWgs84(-8, -8, origin),
    localMetersToWgs84(-8, 8, origin),
    localMetersToWgs84(8, 8, origin),
    localMetersToWgs84(8, -8, origin),
    localMetersToWgs84(-8, -8, origin),
  ];

  const building1: GeoJSON.Feature<GeoJSON.Polygon, BuildingProps> = {
    type: 'Feature',
    id: 'overture-buildings:bldg-courtyard',
    properties: {
      layer: 'building',
      id: 'overture-buildings:bldg-courtyard',
      height_m: 15,
      height_source: 'measured',
      min_height_m: 0,
      floors: 4,
      use: 'commercial',
      name: 'Hauptmarkt Courtyard',
      source: { sourceId: 'overture-buildings', originalId: 'bldg-courtyard' },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [bldgOuter, bldgHole],
    },
  };

  // 2. Second building (20 m × 15 m, height 9.6 m)
  const bldg2Outer: GeoJSON.Position[] = [
    localMetersToWgs84(35, 10, origin),
    localMetersToWgs84(55, 10, origin),
    localMetersToWgs84(55, 25, origin),
    localMetersToWgs84(35, 25, origin),
    localMetersToWgs84(35, 10, origin),
  ];

  const building2: GeoJSON.Feature<GeoJSON.Polygon, BuildingProps> = {
    type: 'Feature',
    id: 'overture-buildings:bldg-2',
    properties: {
      layer: 'building',
      id: 'overture-buildings:bldg-2',
      height_m: 9.6,
      height_source: 'floors',
      min_height_m: 0,
      floors: 3,
      use: 'residential',
      source: { sourceId: 'overture-buildings', originalId: 'bldg-2' },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [bldg2Outer],
    },
  };

  // 3. Road segment
  const roadFeature: GeoJSON.Feature<GeoJSON.LineString, RoadProps> = {
    type: 'Feature',
    id: 'overture-transportation:simeonstr',
    properties: {
      layer: 'road',
      id: 'overture-transportation:simeonstr',
      class: 'primary',
      width_m: 8,
      name: 'Simeonstraße',
      source: { sourceId: 'overture-transportation', originalId: 'simeonstr' },
    },
    geometry: {
      type: 'LineString',
      coordinates: [localMetersToWgs84(-80, -35, origin), localMetersToWgs84(80, -35, origin)],
    },
  };

  // 4. Water & Green polygons
  const waterPoly: GeoJSON.Feature<GeoJSON.Polygon, AreaProps> = {
    type: 'Feature',
    id: 'overture-base:water-1',
    properties: {
      layer: 'water',
      id: 'overture-base:water-1',
      class: 'pond',
      source: { sourceId: 'overture-base', originalId: 'water-1' },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          localMetersToWgs84(-70, 30, origin),
          localMetersToWgs84(-40, 30, origin),
          localMetersToWgs84(-40, 55, origin),
          localMetersToWgs84(-70, 55, origin),
          localMetersToWgs84(-70, 30, origin),
        ],
      ],
    },
  };

  const greenPoly: GeoJSON.Feature<GeoJSON.Polygon, AreaProps> = {
    type: 'Feature',
    id: 'overture-base:green-1',
    properties: {
      layer: 'green',
      id: 'overture-base:green-1',
      class: 'park',
      source: { sourceId: 'overture-base', originalId: 'green-1' },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          localMetersToWgs84(30, -70, origin),
          localMetersToWgs84(75, -70, origin),
          localMetersToWgs84(75, -45, origin),
          localMetersToWgs84(30, -45, origin),
          localMetersToWgs84(30, -70, origin),
        ],
      ],
    },
  };

  // 5. Contours (140 m and 145 m)
  const contour140: GeoJSON.Feature<GeoJSON.LineString> = {
    type: 'Feature',
    id: 'contour:140',
    properties: {
      layer: 'contour',
      id: 'contour:140',
      elevation_m: 140,
      isIndex: true,
      label: '140 m',
      source: { sourceId: 'aws-terrarium' },
    },
    geometry: {
      type: 'LineString',
      coordinates: [
        localMetersToWgs84(-100, -50, origin),
        localMetersToWgs84(0, -45, origin),
        localMetersToWgs84(100, -40, origin),
      ],
    },
  };

  const contour145: GeoJSON.Feature<GeoJSON.LineString> = {
    type: 'Feature',
    id: 'contour:145',
    properties: {
      layer: 'contour',
      id: 'contour:145',
      elevation_m: 145,
      isIndex: false,
      label: '145 m',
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

  // 6. Synthetic 8x8 TerrainGrid with gentle slope from 136 m to 146 m
  const gridW = 8;
  const gridH = 8;
  const values = new Float32Array(gridW * gridH);
  for (let r = 0; r < gridH; r += 1) {
    for (let c = 0; c < gridW; c += 1) {
      values[r * gridW + c] = 136 + (r / (gridH - 1)) * 6 + (c / (gridW - 1)) * 4;
    }
  }
  const [minLon, minLat] = localMetersToWgs84(-220, -220, origin);
  const [maxLon, maxLat] = localMetersToWgs84(220, 220, origin);

  const terrain: TerrainGrid = {
    width: gridW,
    height: gridH,
    bbox: [minLon, minLat, maxLon, maxLat],
    cellSize_m: 55,
    values,
    minElevation_m: 136,
    maxElevation_m: 146,
    meanElevation_m: 141,
    meanSlope_deg: 2.5,
  };

  return {
    id: 'site-trier-3d-fixture',
    createdAt: '2026-11-10T12:00:00.000Z',
    boundary,
    contextBuffer_m: 100,
    origin,
    layers: {
      building: [building1, building2],
      building_part: [],
      road: [roadFeature],
      rail: [],
      water: [waterPoly],
      waterway: [],
      green: [greenPoly],
      landuse: [],
      parcel: [],
      contour: [contour140, contour145],
      tree: [],
    },
    terrain,
    analysis: {},
    sourcesUsed: [
      'openfreemap',
      'overture-buildings',
      'overture-transportation',
      'overture-base',
      'aws-terrarium',
    ],
  };
}

describe('Phase 6 — 3D CAD & 3D Printing Exporters (3DM, SKP, STL, OBJ+MTL, GLB)', () => {
  describe('1. Rhino 3DM Round-Trip Validation (rhino3dm WASM)', () => {
    it('exports a valid .3dm file and reads back Meters unit system, CAD layers, meshes, curves, and attribution user strings', async () => {
      const model = buildFixture3DSiteModel();
      const bytes = await serializeSiteTo3dmBytes(model, {
        ...DEFAULT_EXPORT_3D_OPTIONS,
        format: '3dm',
      });
      expect(bytes.byteLength).toBeGreaterThan(1000);

      const rhino = await getRhino3dmModule();
      const readDoc = rhino.File3dm.fromByteArray(bytes);
      expect(readDoc).not.toBeNull();

      // 1. Verify unit system is Meters
      expect(readDoc.settings().modelUnitSystem).toBe(rhino.UnitSystem.Meters);

      // 2. Verify layers exist (buildings, terrain, roads, contours, water, green, site_boundary)
      const layerCount = readDoc.layers().count;
      const layerNames: string[] = [];
      for (let i = 0; i < layerCount; i += 1) {
        const layer = readDoc.layers().get(i);
        layerNames.push(layer.name);
      }
      expect(layerNames).toContain('buildings');
      expect(layerNames).toContain('terrain');
      expect(layerNames).toContain('roads');
      expect(layerNames).toContain('contours');
      expect(layerNames).toContain('water');
      expect(layerNames).toContain('green');
      expect(layerNames).toContain('site_boundary');

      // 3. Verify objects count > 0 (2 buildings + 1 terrain + 1 water + 1 green + 1 road + 2 contours + 1 boundary = 9 objects)
      const objCount = readDoc.objects().count;
      expect(objCount).toBeGreaterThanOrEqual(8);

      // 4. Verify document user strings store origin and attribution
      const stringTable = readDoc.strings() as unknown as {
        count: number;
        getvalue: (key: string) => string;
      };
      expect(stringTable.count).toBeGreaterThanOrEqual(2);
      const attrVal = stringTable.getvalue('opensite:attribution');
      const originVal = stringTable.getvalue('opensite:origin');
      expect(originVal).toContain('EPSG:32632');
      expect(attrVal).toContain('OpenStreetMap contributors');
      expect(attrVal).toContain('Overture Maps');

      // 5. Verify Blob wrapper
      const blob = await exportSiteTo3dmBlob(model);
      expect(blob.size).toBeGreaterThan(1000);
    });
  });

  describe('2. SketchUp SKP Round-Trip Validation (openskp)', () => {
    it('exports a legacy SketchUp .skp file and parses back layers, materials, building & terrain faces, polylines, and attribution text', async () => {
      const model = buildFixture3DSiteModel();
      const skpBytes = serializeSiteToSkpBytes(model, {
        ...DEFAULT_EXPORT_3D_OPTIONS,
        format: 'skp',
      });
      expect(skpBytes.byteLength).toBeGreaterThan(1000);

      // Copy to standalone ArrayBuffer for parseSkp
      const arrayBuf = skpBytes.buffer.slice(
        skpBytes.byteOffset,
        skpBytes.byteOffset + skpBytes.byteLength,
      ) as ArrayBuffer;
      const parsed = parseSkp(arrayBuf);

      // Verify layers exist
      const layerNames = parsed.layers.map((l) => l.name);
      expect(layerNames).toContain('buildings');
      expect(layerNames).toContain('terrain');
      expect(layerNames).toContain('roads');
      expect(layerNames).toContain('contours');

      // Verify materials exist
      const materialNames = parsed.materials.map((m) => m.name);
      expect(materialNames).toContain('Buildings');
      expect(materialNames).toContain('Terrain');

      // Verify root definition contains faces, edges, and attribution text
      expect(parsed.root.faces.length).toBeGreaterThan(20);
      expect(parsed.root.edges.length).toBeGreaterThan(40);
      expect(parsed.root.texts.length).toBeGreaterThanOrEqual(1);
      expect(parsed.root.texts[0]?.text).toContain('OpenStreetMap contributors');

      const blob = await exportSiteToSkpBlob(model);
      expect(blob.size).toBe(skpBytes.byteLength);
    });

    it('splits long attribution (many sources, e.g. RLP parcels) into notes under the 255-char limit without losing text', () => {
      const model = {
        ...buildFixture3DSiteModel(),
        sourcesUsed: [
          'openfreemap',
          'overture-buildings',
          'overture-transportation',
          'overture-base',
          'aws-terrarium',
          'open-meteo-archive',
          'photon-osm',
          'rlp-alkis',
          'esri-world',
          'rlp-dop20',
        ],
      };
      const attribution = getCombinedAttribution(model.sourcesUsed);
      expect(attribution.length).toBeGreaterThan(SKP_MAX_TEXT_CHARS);

      const skpBytes = serializeSiteToSkpBytes(model, {
        ...DEFAULT_EXPORT_3D_OPTIONS,
        format: 'skp',
      });
      const arrayBuf = skpBytes.buffer.slice(
        skpBytes.byteOffset,
        skpBytes.byteOffset + skpBytes.byteLength,
      ) as ArrayBuffer;
      const texts = parseSkp(arrayBuf).root.texts.map((t) => t.text ?? '');
      expect(texts.length).toBeGreaterThan(1);
      expect(texts[0]).toMatch(/^GravityMap \(EPSG:/);
      for (const t of texts) expect(t.length).toBeLessThanOrEqual(SKP_MAX_TEXT_CHARS);
      const squash = (v: string) => v.replace(/[\s·|]+/g, '');
      expect(squash(texts.join(' '))).toContain(squash(attribution));
    });

    it('splitSkpTextLines hard-wraps text with no separators', () => {
      const lines = splitSkpTextLines('x'.repeat(600));
      expect(lines.map((l) => l.length)).toEqual([254, 254, 92]);
      expect(splitSkpTextLines('short')).toEqual(['short']);
    });
  });

  describe('3. Binary STL Normal & Watertight 2-Manifold Validation', () => {
    it('produces a 100% watertight 2-manifold mesh with unit-length normals when watertightBasePlate is enabled on sloped terrain', async () => {
      const model = buildFixture3DSiteModel();
      const stlBytes = serializeSiteToStlBytes(model, {
        ...DEFAULT_EXPORT_3D_OPTIONS,
        format: 'stl',
        watertightBasePlate: true,
        flattenTerrain: false,
        basePlateThickness_m: 4,
        stlScaleRatio: 1,
      });

      const report = verifyStlWatertightAndNormals(stlBytes);
      expect(report.triangleCount).toBeGreaterThan(100);
      expect(report.allNormalsUnitLength).toBe(true);
      expect(report.isWatertightManifold).toBe(true);

      const blob = await exportSiteToStlBlob(model, {
        watertightBasePlate: true,
      });
      expect(blob.size).toBe(stlBytes.byteLength);
    });

    it('maintains watertight 2-manifold topology when flattenTerrain is true and scales coordinates for 1:1000 3D printing in mm', () => {
      const model = buildFixture3DSiteModel();
      const stlMeters = serializeSiteToStlBytes(model, {
        ...DEFAULT_EXPORT_3D_OPTIONS,
        format: 'stl',
        watertightBasePlate: true,
        flattenTerrain: true,
        stlScaleRatio: 1,
      });
      const reportMeters = verifyStlWatertightAndNormals(stlMeters);
      expect(reportMeters.triangleCount).toBeGreaterThan(100);
      expect(reportMeters.allNormalsUnitLength).toBe(true);
      expect(reportMeters.isWatertightManifold).toBe(true);

      // Now export at 1:500 scale (1 m -> 2 mm)
      const stl1to500 = serializeSiteToStlBytes(model, {
        ...DEFAULT_EXPORT_3D_OPTIONS,
        format: 'stl',
        watertightBasePlate: true,
        flattenTerrain: true,
        stlScaleRatio: 500,
      });
      const report500 = verifyStlWatertightAndNormals(stl1to500);
      expect(report500.triangleCount).toBe(reportMeters.triangleCount);
      expect(report500.allNormalsUnitLength).toBe(true);
      expect(report500.isWatertightManifold).toBe(true);

      // Compare first vertex X coordinate: at 1:500 in mm, coordinates are 2.0x the 1:1 meter value
      const view1 = new DataView(stlMeters.buffer, stlMeters.byteOffset, stlMeters.byteLength);
      const view500 = new DataView(stl1to500.buffer, stl1to500.byteOffset, stl1to500.byteLength);
      const xMeters = view1.getFloat32(84 + 12, true);
      const x500Mm = view500.getFloat32(84 + 12, true);
      expect(Math.abs(x500Mm - xMeters * 2)).toBeLessThan(1e-3);
    });

    it('exports stepped terraces as a watertight 2-manifold with flat treads at whole steps', () => {
      const model = buildFixture3DSiteModel();
      for (const step of [1, 2]) {
        const stl = serializeSiteToStlBytes(model, {
          ...DEFAULT_EXPORT_3D_OPTIONS,
          format: 'stl',
          watertightBasePlate: true,
          terrainMode: 'stepped',
          terrainStep_m: step,
          stlScaleRatio: 1,
        });
        const report = verifyStlWatertightAndNormals(stl);
        expect(report.allNormalsUnitLength).toBe(true);
        expect(report.isWatertightManifold).toBe(true);

        const geom = extractSite3DGeometry(model, {
          terrainMode: 'stepped',
          terrainStep_m: step,
          watertightBasePlate: true,
        });
        expect(geom.terrain?.stepped).toBe(true);
        const ups = geom.terrain!.triangles.filter((t) => t.normal.z > 0.99);
        expect(ups.length).toBeGreaterThan(0);
        for (const t of ups) {
          expect(t.v0.z).toBe(t.v1.z);
          expect(Math.abs(t.v0.z / step - Math.round(t.v0.z / step))).toBeLessThan(1e-6);
        }
        // The fixture slopes by 10 m, so there is more than one terrace and some risers.
        expect(new Set(ups.map((t) => t.v0.z)).size).toBeGreaterThan(1);
        expect(geom.terrain!.triangles.some((t) => Math.abs(t.normal.z) < 1e-6)).toBe(true);
        for (const b of geom.buildings) {
          expect(Math.abs(b.baseZ / step - Math.round(b.baseZ / step))).toBeLessThan(1e-6);
        }
      }
    });

    it('keeps flattenTerrain working and lets terrainMode take over', () => {
      const model = buildFixture3DSiteModel();
      const flat = extractSite3DGeometry(model, { flattenTerrain: true });
      expect(flat.terrain!.topVertices.every((v) => v.z === 0)).toBe(true);
      const smooth = extractSite3DGeometry(model, { flattenTerrain: true, terrainMode: 'smooth' });
      expect(smooth.terrain!.topVertices.some((v) => v.z > 0)).toBe(true);
      expect(smooth.terrain!.stepped).toBeUndefined();
    });
  });

  describe('4. Wavefront OBJ + MTL Zip Archive Validation (fflate)', () => {
    it('generates zipped site.obj + site.mtl with layer groups, material assignments, and UTM origin + attribution comments', async () => {
      const model = buildFixture3DSiteModel();
      const { obj, mtl } = generateObjAndMtlStrings(model);

      expect(obj).toContain('mtllib site.mtl');
      expect(obj).toContain('EPSG:32632');
      expect(obj).toContain('OpenStreetMap contributors');
      expect(obj).toContain('g buildings');
      expect(obj).toContain('g terrain');
      expect(obj).toContain('g roads');
      expect(obj).toContain('g water');
      expect(obj).toContain('g green');
      expect(mtl).toContain('newmtl Buildings');
      expect(mtl).toContain('newmtl Terrain');

      const zipBlob = await exportSiteToObjZipBlob(model);
      expect(zipBlob.type).toBe('application/zip');
      const zipBytes = new Uint8Array(await zipBlob.arrayBuffer());
      const unzipped = unzipSync(zipBytes);

      expect(unzipped['site.obj']).toBeDefined();
      expect(unzipped['site.mtl']).toBeDefined();

      const objText = strFromU8(unzipped['site.obj']!);
      const mtlText = strFromU8(unzipped['site.mtl']!);
      expect(objText).toContain('g buildings');
      expect(mtlText).toContain('newmtl Buildings');
    });
  });

  describe('5. Binary glTF 2.0 (.glb) Validation', () => {
    it('constructs a valid glTF 2.0 binary container with magic header 0x46546C67, layer nodes, and asset.extras origin + attribution', async () => {
      const model = buildFixture3DSiteModel();
      const glbBytes = serializeSiteToGlbBytes(model);
      expect(glbBytes.byteLength).toBeGreaterThan(500);
      expect(glbBytes.byteLength % 4).toBe(0);

      const view = new DataView(glbBytes.buffer, glbBytes.byteOffset, glbBytes.byteLength);
      const magic = view.getUint32(0, true);
      const version = view.getUint32(4, true);
      const totalLen = view.getUint32(8, true);

      expect(magic).toBe(0x46546c67); // "glTF"
      expect(version).toBe(2);
      expect(totalLen).toBe(glbBytes.byteLength);

      const jsonChunkLen = view.getUint32(12, true);
      const jsonChunkType = view.getUint32(16, true);
      expect(jsonChunkType).toBe(0x4e4f534a); // "JSON"

      const jsonBytes = glbBytes.subarray(20, 20 + jsonChunkLen);
      const gltf = JSON.parse(new TextDecoder().decode(jsonBytes)) as {
        asset: {
          version: string;
          extras: {
            origin: { utmEpsg: string };
            attribution: string;
          };
        };
        nodes: Array<{ name: string }>;
        meshes: Array<{ name: string }>;
      };

      expect(gltf.asset.version).toBe('2.0');
      expect(gltf.asset.extras.origin.utmEpsg).toBe('EPSG:32632');
      expect(gltf.asset.extras.attribution).toContain('OpenStreetMap contributors');

      const nodeNames = gltf.nodes.map((n) => n.name);
      expect(nodeNames).toContain('buildings');
      expect(nodeNames).toContain('terrain');
      expect(nodeNames).toContain('roads');
      expect(nodeNames).toContain('water');
      expect(nodeNames).toContain('green');

      const blob = await exportSiteToGlbBlob(model);
      expect(blob.size).toBe(glbBytes.byteLength);

      // Also verify geometry extraction helper metrics
      const extracted = extractSite3DGeometry(model);
      expect(extracted.buildings).toHaveLength(2);
      expect(extracted.buildings[0]?.topZ).toBeGreaterThan(extracted.buildings[0]?.baseZ ?? 0);
    });
  });
});
