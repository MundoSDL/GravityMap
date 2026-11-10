// tests/unit/phase6-meshes-jordan.test.ts
import { describe, expect, it } from 'vitest';
import {
  formatJtmCoords,
  getEffectiveBuildingHeightForSite,
  isLocationInJordan,
  resolveJordanBuildingHeightDefault,
  wgs84ToJtm,
} from '../../src/geo/jordan';
import { computeUtmOrigin, localMetersToWgs84 } from '../../src/geo/projection';
import {
  satelliteVisible,
  syncSatelliteMapLayer,
  toggleSatelliteImagery,
} from '../../src/map/satellite-layers';
import type { BuildingProps, TerrainGrid } from '../../src/model/types';
import {
  buildExtrudedBuildingMeshData,
  buildTerrainMeshData,
  sampleTerrainElevationAtLocalXY,
} from '../../src/three/meshes';
import {
  active3DFacadeMode,
  generateLimestoneFacadeRgba,
  generateModernCurtainWallRgba,
  getOrCreateProceduralTextures,
  setActive3DFacadeMode,
} from '../../src/three/textures';

describe('Phase 6 — Jordan Regional Support (JTM EPSG:28193 & GAM Building Typology)', () => {
  it('accurately detects locations inside Jordan (Amman, Aqaba) vs Europe (Trier)', () => {
    // Amman Citadel / Abdali (31.9539° N, 35.9106° E)
    expect(isLocationInJordan(31.9539, 35.9106)).toBe(true);
    // Aqaba (29.5321° N, 35.0063° E)
    expect(isLocationInJordan(29.5321, 35.0063)).toBe(true);
    // Trier Hauptmarkt (49.7567° N, 6.6414° E)
    expect(isLocationInJordan(49.7567, 6.6414)).toBe(false);
  });

  it('projects Amman WGS84 coordinates into Jordan Transverse Mercator (EPSG:28193) in meters', () => {
    const jtm = wgs84ToJtm(35.9106, 31.9539);
    expect(jtm.epsg).toBe('EPSG:28193');
    // Amman is ~103 km west of Central Meridian 37° E -> Easting ~397,000 m
    expect(jtm.easting).toBeGreaterThan(390_000);
    expect(jtm.easting).toBeLessThan(405_000);
    // Northing in JTM for 31.9539° N is ~536,000 m
    expect(jtm.northing).toBeGreaterThan(450_000);
    expect(jtm.northing).toBeLessThan(650_000);

    const formatted = formatJtmCoords(35.9106, 31.9539);
    expect(formatted).toMatch(/^JTM \d+E, \d+N$/);
  });

  it('resolves Jordanian / Amman Sakani & Tijari architectural height defaults when unmeasured', () => {
    const sakani = resolveJordanBuildingHeightDefault('residential', 'class_default');
    expect(sakani.height_m).toBe(14.5);
    expect(sakani.floors).toBe(4);

    const tijari = resolveJordanBuildingHeightDefault('commercial', 'class_default');
    expect(tijari.height_m).toBe(19.5);
    expect(tijari.floors).toBe(6);

    const civic = resolveJordanBuildingHeightDefault('education', 'class_default');
    expect(civic.height_m).toBe(13.0);

    const industrial = resolveJordanBuildingHeightDefault('industrial', 'class_default');
    expect(industrial.height_m).toBe(9.0);

    const baseProps: BuildingProps = {
      layer: 'building',
      id: 'overture:amman-1',
      height_m: 9,
      height_source: 'global_default',
      min_height_m: 0,
      use: 'residential',
      source: { sourceId: 'overture-buildings' },
    };

    // In Amman -> upgraded to 14.5 m Sakani apartment block
    expect(getEffectiveBuildingHeightForSite(baseProps, 31.9539, 35.9106)).toBe(14.5);
    // In Trier -> stays at 9.0 m European default
    expect(getEffectiveBuildingHeightForSite(baseProps, 49.7567, 6.6414)).toBe(9);
  });
});

describe('Phase 6 — 3D Terrain Mesh & Extruded Building Geometry Engine', () => {
  const siteBoundary: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [35.909, 31.952],
          [35.912, 31.952],
          [35.912, 31.955],
          [35.909, 31.955],
          [35.909, 31.952],
        ],
      ],
    },
  };

  const origin = computeUtmOrigin(siteBoundary);

  // Create a sloped 10x10 TerrainGrid covering [-200..200] m in X and Y
  // where elevation increases linearly with X: elev(c, r) = 750 + c * 4 + r * 2
  const [minLon, minLat] = localMetersToWgs84(-200, -200, origin);
  const [maxLon, maxLat] = localMetersToWgs84(200, 200, origin);

  const width = 10;
  const height = 10;
  const values = new Float32Array(width * height);
  let minElev = Number.POSITIVE_INFINITY;
  let maxElev = Number.NEGATIVE_INFINITY;

  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      const elev = 750 + c * 4 + r * 2;
      values[r * width + c] = elev;
      if (elev < minElev) minElev = elev;
      if (elev > maxElev) maxElev = elev;
    }
  }

  const slopedTerrain: TerrainGrid = {
    width,
    height,
    bbox: [minLon, minLat, maxLon, maxLat],
    cellSize_m: 40,
    values,
    minElevation_m: minElev, // 750 m
    maxElevation_m: maxElev, // 804 m
    meanElevation_m: (minElev + maxElev) * 0.5,
    meanSlope_deg: 8.5,
  };

  it('builds a valid 3D terrain mesh with unit-length normals, perimeter skirt, and indices multiple of 3', () => {
    const mesh = buildTerrainMeshData(
      slopedTerrain,
      siteBoundary,
      origin,
      100,
      false,
    );

    expect(mesh.width).toBe(10);
    expect(mesh.height).toBe(10);
    expect(mesh.positions.length).toBeGreaterThan(10 * 10 * 3);
    expect(mesh.positions.length).toBe(mesh.normals.length);
    expect(mesh.indices.length).toBeGreaterThan(0);
    expect(mesh.indices.length % 3).toBe(0);

    // Lowest point on terrain is shifted to Z = 0 m
    expect(mesh.minZ_m).toBeCloseTo(0, 3);
    expect(mesh.maxZ_m).toBeCloseTo(maxElev - minElev, 2);

    // Every vertex normal must be unit length (1.0 ± 1e-3)
    const vertexCount = mesh.normals.length / 3;
    for (let v = 0; v < vertexCount; v += 1) {
      const nx = mesh.normals[v * 3]!;
      const ny = mesh.normals[v * 3 + 1]!;
      const nz = mesh.normals[v * 3 + 2]!;
      const len = Math.hypot(nx, ny, nz);
      expect(len).toBeCloseTo(1.0, 3);
    }
  });

  it('extrudes a building on sloped terrain with baseZ_m anchored to the minimum footprint vertex terrain elevation', () => {
    // Footprint spanning local X: [0..40] m, Y: [0..30] m inside the site boundary
    const p00 = localMetersToWgs84(0, 0, origin);
    const p10 = localMetersToWgs84(40, 0, origin);
    const p11 = localMetersToWgs84(40, 30, origin);
    const p01 = localMetersToWgs84(0, 30, origin);

    const buildingFeature: GeoJSON.Feature<GeoJSON.Polygon, BuildingProps> = {
      type: 'Feature',
      properties: {
        layer: 'building',
        id: 'overture:test-bldg-1',
        height_m: 16,
        height_source: 'measured',
        min_height_m: 0,
        floors: 5,
        use: 'commercial',
        source: { sourceId: 'overture-buildings' },
      },
      geometry: {
        type: 'Polygon',
        coordinates: [[p00, p10, p11, p01, p00]],
      },
    };

    const vertexElevations = [
      sampleTerrainElevationAtLocalXY(0, 0, slopedTerrain, origin),
      sampleTerrainElevationAtLocalXY(40, 0, slopedTerrain, origin),
      sampleTerrainElevationAtLocalXY(40, 30, slopedTerrain, origin),
      sampleTerrainElevationAtLocalXY(0, 30, slopedTerrain, origin),
    ];
    const expectedMinElev = Math.min(...vertexElevations);
    const expectedMaxElev = Math.max(...vertexElevations);
    // Confirm the terrain is genuinely sloped across the building footprint
    expect(expectedMaxElev).toBeGreaterThan(expectedMinElev + 1.0);

    const extruded = buildExtrudedBuildingMeshData(
      buildingFeature,
      origin,
      slopedTerrain,
      siteBoundary.geometry,
      { flattenZ: false, zeroBaseToMinTerrain: true },
    );

    expect(extruded).not.toBeNull();
    if (!extruded) return;

    expect(extruded.isInsideBoundary).toBe(true);
    const expectedBaseZ = expectedMinElev - slopedTerrain.minElevation_m;
    expect(extruded.baseZ_m).toBeCloseTo(expectedBaseZ, 3);
    expect(extruded.topZ_m).toBeCloseTo(expectedBaseZ + 16, 3);

    expect(extruded.positions.length).toBeGreaterThan(0);
    expect(extruded.positions.length % 3).toBe(0);
    expect(extruded.indices.length).toBeGreaterThan(0);
    expect(extruded.indices.length % 3).toBe(0);

    // Every normal in the extruded building (walls + earcut roof/floor caps) must be unit length
    const vCount = extruded.normals.length / 3;
    for (let i = 0; i < vCount; i += 1) {
      const nx = extruded.normals[i * 3]!;
      const ny = extruded.normals[i * 3 + 1]!;
      const nz = extruded.normals[i * 3 + 2]!;
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1.0, 3);
    }
  });
});

describe('Phase 6 — Procedural Architectural Textures & EOX Satellite Layer', () => {
  it('generates procedural Jordanian Limestone & Modern Curtain Wall RGBA textures in headless environments', () => {
    const limestone = generateLimestoneFacadeRgba(64, false);
    expect(limestone.length).toBe(64 * 64 * 4);

    const modern = generateModernCurtainWallRgba(64, false);
    expect(modern.length).toBe(64 * 64 * 4);

    const texSet = getOrCreateProceduralTextures();
    expect(texSet.limestoneSiteWall).toBeDefined();
    expect(texSet.modernSiteWall).toBeDefined();

    setActive3DFacadeMode('clay');
    expect(active3DFacadeMode.value).toBe('clay');
    setActive3DFacadeMode('textured-limestone');
  });

  it('toggles and syncs the EOX Sentinel-2 cloudless satellite layer cleanly', () => {
    expect(satelliteVisible.value).toBe(false);
    toggleSatelliteImagery(true);
    expect(satelliteVisible.value).toBe(true);

    const addedSources: Record<string, unknown> = {};
    const addedLayers: Array<{ id: string; beforeId?: string }> = [];

    const mockMap = {
      isStyleLoaded: () => true,
      getSource: (id: string) => addedSources[id],
      addSource: (id: string, spec: unknown) => {
        addedSources[id] = spec;
      },
      getLayer: (id: string) =>
        id === 'gravitymap-layer-road-casing' ||
        addedLayers.some((l) => l.id === id)
          ? { id }
          : undefined,
      addLayer: (spec: { id: string }, beforeId?: string) => {
        addedLayers.push({ id: spec.id, beforeId });
      },
      setLayoutProperty: () => {},
      moveLayer: () => {},
    };

    syncSatelliteMapLayer(mockMap as never, true);
    expect(addedSources['gravitymap-eox-sentinel2']).toBeDefined();
    expect(addedLayers[0]).toEqual({
      id: 'gravitymap-layer-satellite',
      beforeId: 'gravitymap-layer-road-casing',
    });

    toggleSatelliteImagery(false);
  });
});
