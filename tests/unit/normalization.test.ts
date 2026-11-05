// tests/unit/normalization.test.ts
import { describe, it, expect } from 'vitest';
import type { Feature, Polygon } from 'geojson';
import type { BuildingProps } from '../../src/model/types';
import {
  resolveBuildingHeight,
  mapBuildingUse,
  computeHeightSourceStats,
} from '../../src/model/height-rules';
import { mapRoadClass, resolveRoadWidth, DEFAULT_ROAD_WIDTH_M } from '../../src/model/roads';
import {
  normalizeOvertureBuildingFeature,
  normalizeOvertureBuildings,
  extractOvertureName,
} from '../../src/data/adapters/overture-buildings';
import {
  normalizeOvertureSegmentFeature,
  normalizeOvertureTransportation,
  parseRoadFlags,
} from '../../src/data/adapters/overture-transportation';
import { normalizeOvertureBaseLayers } from '../../src/data/adapters/overture-base';

describe('Building Height Cascade (Section 5)', () => {
  it('Tier 1: uses measured height when finite and > 0', () => {
    const res = resolveBuildingHeight({ height: 18.5, num_floors: 3, rawClass: 'residential' });
    expect(res.height_m).toBe(18.5);
    expect(res.height_source).toBe('measured');
    expect(res.use).toBe('residential');
    expect(res.floors).toBe(3);
  });

  it('Tier 1: handles numeric string height', () => {
    const res = resolveBuildingHeight({ height: '24.2' });
    expect(res.height_m).toBe(24.2);
    expect(res.height_source).toBe('measured');
  });

  it('Tier 2: calculates height from num_floors (residential = floors * 3.2)', () => {
    const res = resolveBuildingHeight({ num_floors: 4, rawClass: 'residential' });
    expect(res.height_m).toBe(12.8);
    expect(res.height_source).toBe('floors');
    expect(res.floors).toBe(4);
    expect(res.use).toBe('residential');
  });

  it('Tier 2: calculates height from num_floors with commercial bonus (+1.0m)', () => {
    const res = resolveBuildingHeight({ num_floors: 4, rawClass: 'commercial' });
    expect(res.height_m).toBe(13.8);
    expect(res.height_source).toBe('floors');
    expect(res.floors).toBe(4);
    expect(res.use).toBe('commercial');
  });

  it('Tier 3: falls back to class defaults when height and floors are missing', () => {
    // Commercial -> 12m
    const comm = resolveBuildingHeight({ rawClass: 'commercial' });
    expect(comm.height_m).toBe(12);
    expect(comm.height_source).toBe('class_default');
    expect(comm.use).toBe('commercial');

    // Industrial -> 8m
    const ind = resolveBuildingHeight({ rawClass: 'industrial' });
    expect(ind.height_m).toBe(8);
    expect(ind.height_source).toBe('class_default');
    expect(ind.use).toBe('industrial');

    // Garage/shed -> 3m
    const garage = resolveBuildingHeight({ rawClass: 'garage' });
    expect(garage.height_m).toBe(3);
    expect(garage.height_source).toBe('class_default');

    const shed = resolveBuildingHeight({ rawClass: 'shed' });
    expect(shed.height_m).toBe(3);
    expect(shed.height_source).toBe('class_default');

    // House / Residential -> 9m
    const house = resolveBuildingHeight({ rawClass: 'house' });
    expect(house.height_m).toBe(9);
    expect(house.height_source).toBe('class_default');
    expect(house.use).toBe('residential');

    // Civic / Education / Religious -> 11m
    const school = resolveBuildingHeight({ rawClass: 'school' });
    expect(school.height_m).toBe(11);
    expect(school.height_source).toBe('class_default');
    expect(school.use).toBe('education');
  });

  it('Tier 4: uses global default (9m) for unknown class with no height or floors', () => {
    const res = resolveBuildingHeight({ rawClass: 'monument_or_unknown_structure' });
    expect(res.height_m).toBe(9);
    expect(res.height_source).toBe('global_default');
    expect(res.use).toBe('unknown');
  });

  it('Tier 0: overrideHeightM overrides all rules', () => {
    const res = resolveBuildingHeight({
      height: 18.5,
      num_floors: 6,
      rawClass: 'commercial',
      overrideHeightM: 25,
    });
    expect(res.height_m).toBe(25);
    expect(res.height_source).toBe('measured');
    expect(res.floors).toBe(6);
    expect(res.use).toBe('commercial');
  });

  it('maps various building classes and subtypes to canonical BuildingUse', () => {
    expect(mapBuildingUse('apartments')).toBe('residential');
    expect(mapBuildingUse('retail')).toBe('commercial');
    expect(mapBuildingUse('warehouse')).toBe('industrial');
    expect(mapBuildingUse('hospital')).toBe('public');
    expect(mapBuildingUse('church')).toBe('religious');
    expect(mapBuildingUse('university')).toBe('education');
    expect(mapBuildingUse('barn')).toBe('agricultural');
    expect(mapBuildingUse('train_station')).toBe('transport');
    expect(mapBuildingUse('roof')).toBe('other');
    expect(mapBuildingUse('xyz123')).toBe('unknown');
  });
});

describe('computeHeightSourceStats', () => {
  it('handles empty collection gracefully', () => {
    const stats = computeHeightSourceStats([]);
    expect(stats.total).toBe(0);
    expect(stats.measuredPct).toBe(0);
    expect(stats.floorsPct).toBe(0);
    expect(stats.estimatedPct).toBe(0);
    expect(stats.summaryText).toBe('No buildings loaded');
  });

  it('calculates accurate percentages and summary string (50% measured, 25% floors, 25% estimated)', () => {
    const sampleBuildings: Feature<Polygon, BuildingProps>[] = [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [] },
        properties: {
          layer: 'building',
          id: 'b1',
          height_m: 20,
          height_source: 'measured',
          min_height_m: 0,
          source: { sourceId: 'overture-buildings' },
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [] },
        properties: {
          layer: 'building',
          id: 'b2',
          height_m: 15,
          height_source: 'measured',
          min_height_m: 0,
          source: { sourceId: 'overture-buildings' },
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [] },
        properties: {
          layer: 'building',
          id: 'b3',
          height_m: 12.8,
          height_source: 'floors',
          min_height_m: 0,
          source: { sourceId: 'overture-buildings' },
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [] },
        properties: {
          layer: 'building',
          id: 'b4',
          height_m: 9,
          height_source: 'class_default',
          min_height_m: 0,
          source: { sourceId: 'overture-buildings' },
        },
      },
    ];

    const stats = computeHeightSourceStats(sampleBuildings);
    expect(stats.total).toBe(4);
    expect(stats.measuredCount).toBe(2);
    expect(stats.floorsCount).toBe(1);
    expect(stats.estimatedCount).toBe(1);
    expect(stats.measuredPct).toBe(50);
    expect(stats.floorsPct).toBe(25);
    expect(stats.estimatedPct).toBe(25);
    expect(stats.summaryText).toBe('50% measured, 25% from floors, 25% estimated');
  });
});

describe('Roads and Transportation (src/model/roads.ts)', () => {
  it('provides default road widths for all road classes', () => {
    expect(DEFAULT_ROAD_WIDTH_M.motorway).toBe(14);
    expect(DEFAULT_ROAD_WIDTH_M.primary).toBe(10);
    expect(DEFAULT_ROAD_WIDTH_M.secondary).toBe(8);
    expect(DEFAULT_ROAD_WIDTH_M.tertiary).toBe(7);
    expect(DEFAULT_ROAD_WIDTH_M.residential).toBe(6);
    expect(DEFAULT_ROAD_WIDTH_M.service).toBe(4);
    expect(DEFAULT_ROAD_WIDTH_M.cycleway).toBe(2.5);
    expect(DEFAULT_ROAD_WIDTH_M.footway).toBe(2);
    expect(DEFAULT_ROAD_WIDTH_M.path).toBe(2);
    expect(DEFAULT_ROAD_WIDTH_M.rail).toBe(4);
    expect(DEFAULT_ROAD_WIDTH_M.tram).toBe(3.5);
    expect(DEFAULT_ROAD_WIDTH_M.subway).toBe(4);
    expect(DEFAULT_ROAD_WIDTH_M.other).toBe(5);
  });

  it('maps road classes correctly and differentiates road vs rail', () => {
    expect(mapRoadClass('motorway')).toEqual({ layer: 'road', roadClass: 'motorway' });
    expect(mapRoadClass('trunk')).toEqual({ layer: 'road', roadClass: 'primary' });
    expect(mapRoadClass('primary')).toEqual({ layer: 'road', roadClass: 'primary' });
    expect(mapRoadClass('secondary')).toEqual({ layer: 'road', roadClass: 'secondary' });
    expect(mapRoadClass('tertiary')).toEqual({ layer: 'road', roadClass: 'tertiary' });
    expect(mapRoadClass('unclassified')).toEqual({ layer: 'road', roadClass: 'residential' });
    expect(mapRoadClass('living_street')).toEqual({ layer: 'road', roadClass: 'residential' });
    expect(mapRoadClass('service')).toEqual({ layer: 'road', roadClass: 'service' });
    expect(mapRoadClass('track')).toEqual({ layer: 'road', roadClass: 'path' });
    expect(mapRoadClass('steps')).toEqual({ layer: 'road', roadClass: 'footway' });
    expect(mapRoadClass('pedestrian')).toEqual({ layer: 'road', roadClass: 'footway' });
    expect(mapRoadClass('cycleway')).toEqual({ layer: 'road', roadClass: 'cycleway' });

    // Rail mapping
    expect(mapRoadClass(undefined, undefined, 'rail')).toEqual({
      layer: 'rail',
      roadClass: 'rail',
    });
    expect(mapRoadClass('rail')).toEqual({ layer: 'rail', roadClass: 'rail' });
    expect(mapRoadClass('tram')).toEqual({ layer: 'rail', roadClass: 'tram' });
    expect(mapRoadClass('subway')).toEqual({ layer: 'rail', roadClass: 'subway' });
    expect(mapRoadClass('light_rail')).toEqual({ layer: 'rail', roadClass: 'rail' });
  });

  it('resolves road width from data or falls back to default', () => {
    expect(resolveRoadWidth('primary', 12)).toBe(12);
    expect(resolveRoadWidth('primary', '15.5')).toBe(15.5);
    expect(resolveRoadWidth('primary', null)).toBe(10);
    expect(resolveRoadWidth('residential', undefined)).toBe(6);
    expect(resolveRoadWidth('footway', 0)).toBe(2);
  });
});

describe('Overture Building Adapter', () => {
  it('normalizes valid polygon feature and assigns stable ID', () => {
    const raw: Feature = {
      type: 'Feature',
      id: 'b-12345',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [6.63, 49.75],
            [6.64, 49.75],
            [6.64, 49.76],
            [6.63, 49.76],
            [6.63, 49.75],
          ],
        ],
      },
      properties: {
        id: 'b-12345',
        height: 22,
        class: 'office',
        '@name': 'Porta Nigra Tower',
      },
    };

    const normalized = normalizeOvertureBuildingFeature(raw, 'building');
    expect(normalized).not.toBeNull();
    expect(normalized?.id).toBe('overture-buildings:b-12345');
    expect(normalized?.properties.layer).toBe('building');
    expect(normalized?.properties.height_m).toBe(22);
    expect(normalized?.properties.height_source).toBe('measured');
    expect(normalized?.properties.name).toBe('Porta Nigra Tower');
    expect(normalized?.properties.source).toEqual({
      sourceId: 'overture-buildings',
      originalId: 'b-12345',
    });
  });

  it('filters out underground buildings', () => {
    const raw: Feature = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      },
      properties: {
        id: 'underground-1',
        is_underground: true,
      },
    };

    expect(normalizeOvertureBuildingFeature(raw)).toBeNull();

    const rawStr: Feature = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      },
      properties: {
        id: 'underground-2',
        is_underground: 'true',
      },
    };
    expect(normalizeOvertureBuildingFeature(rawStr)).toBeNull();
  });

  it('filters out non-polygon geometries', () => {
    const rawPoint: Feature = {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [6.63, 49.75],
      },
      properties: { id: 'pt-1' },
    };
    expect(normalizeOvertureBuildingFeature(rawPoint)).toBeNull();
  });

  it('parses name from @name, name, or JSON names string', () => {
    expect(extractOvertureName({ '@name': 'City Hall' })).toBe('City Hall');
    expect(extractOvertureName({ name: 'Market Plaza' })).toBe('Market Plaza');
    expect(extractOvertureName({ names: { primary: 'Cathedral' } })).toBe('Cathedral');
    expect(
      extractOvertureName({ names: JSON.stringify({ primary: 'Basilica of Constantine' }) }),
    ).toBe('Basilica of Constantine');
  });

  it('applies height override when provided', () => {
    const raw: Feature = {
      type: 'Feature',
      id: 'b-999',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      },
      properties: {
        id: 'b-999',
        height: 10,
      },
    };

    const normalized = normalizeOvertureBuildingFeature(raw, 'building', {
      'overture-buildings:b-999': 35,
    });
    expect(normalized?.properties.height_m).toBe(35);
    expect(normalized?.properties.height_source).toBe('measured');
  });

  it('batch normalizes features with normalizeOvertureBuildings', () => {
    const rawList: Feature[] = [
      {
        type: 'Feature',
        id: 'b1',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
              [0, 0],
            ],
          ],
        },
        properties: { id: 'b1', height: 12 },
      },
      {
        type: 'Feature',
        id: 'b2-underground',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
              [0, 0],
            ],
          ],
        },
        properties: { id: 'b2', is_underground: true },
      },
    ];

    const result = normalizeOvertureBuildings(rawList);
    expect(result.length).toBe(1);
    expect(result[0]!.id).toBe('overture-buildings:b1');
  });
});

describe('Overture Transportation Adapter', () => {
  it('normalizes LineString segment and assigns class, width, and source', () => {
    const raw: Feature = {
      type: 'Feature',
      id: 'seg-101',
      geometry: {
        type: 'LineString',
        coordinates: [
          [6.63, 49.75],
          [6.64, 49.75],
        ],
      },
      properties: {
        id: 'seg-101',
        class: 'primary',
        '@name': 'Kaiserstraße',
        road_flags: JSON.stringify(['is_bridge']),
      },
    };

    const normalized = normalizeOvertureSegmentFeature(raw);
    expect(normalized).not.toBeNull();
    expect(normalized?.id).toBe('overture-transportation:seg-101');
    expect(normalized?.properties.layer).toBe('road');
    expect(normalized?.properties.class).toBe('primary');
    expect(normalized?.properties.width_m).toBe(10);
    expect(normalized?.properties.name).toBe('Kaiserstraße');
    expect(normalized?.properties.bridge).toBe(true);
    expect(normalized?.properties.tunnel).toBeUndefined();
  });

  it('skips water ferry routes and non-linear geometries', () => {
    const ferry: Feature = {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      },
      properties: { subtype: 'water' },
    };
    expect(normalizeOvertureSegmentFeature(ferry)).toBeNull();

    const polygon: Feature = {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
            [0, 0],
          ],
        ],
      },
      properties: { class: 'residential' },
    };
    expect(normalizeOvertureSegmentFeature(polygon)).toBeNull();
  });

  it('parses road flags across various formats', () => {
    expect(parseRoadFlags({ bridge: true })).toMatchObject({ bridge: true });
    expect(parseRoadFlags({ road_flags: ['is_bridge', 'is_tunnel'] })).toMatchObject({
      bridge: true,
      tunnel: true,
    });
    expect(parseRoadFlags({ road_flags: JSON.stringify({ is_tunnel: true }) })).toMatchObject({
      tunnel: true,
    });
  });

  it('normalizes rail segments correctly', () => {
    const rawRail: Feature = {
      type: 'Feature',
      id: 'tram-5',
      geometry: {
        type: 'LineString',
        coordinates: [
          [6.63, 49.75],
          [6.64, 49.76],
        ],
      },
      properties: {
        id: 'tram-5',
        class: 'tram',
      },
    };

    const normalized = normalizeOvertureSegmentFeature(rawRail);
    expect(normalized?.properties.layer).toBe('rail');
    expect(normalized?.properties.class).toBe('tram');
    expect(normalized?.properties.width_m).toBe(3.5);
  });

  it('batch normalizes segments and filters non-conforming features', () => {
    const rawList: Feature[] = [
      {
        type: 'Feature',
        id: 's1',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        properties: { id: 's1', class: 'residential' },
      },
      {
        type: 'Feature',
        id: 's2-ferry',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        properties: { id: 's2', subtype: 'water' },
      },
    ];
    const results = normalizeOvertureTransportation(rawList);
    expect(results.length).toBe(1);
    expect(results[0]!.id).toBe('overture-transportation:s1');
  });
});

describe('Overture Base Adapter', () => {
  it('separates water polygons, linear waterways, green areas, and landuse areas', () => {
    const rawWaterPolygon: Feature = {
      type: 'Feature',
      id: 'water-poly-1',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [6.63, 49.75],
            [6.64, 49.75],
            [6.64, 49.76],
            [6.63, 49.76],
            [6.63, 49.75],
          ],
        ],
      },
      properties: { id: 'wp-1', class: 'lake' },
    };

    const rawWaterwayLine: Feature = {
      type: 'Feature',
      id: 'waterway-line-1',
      geometry: {
        type: 'LineString',
        coordinates: [
          [6.63, 49.75],
          [6.64, 49.76],
        ],
      },
      properties: { id: 'wl-1', class: 'stream' },
    };

    const rawParkPolygon: Feature = {
      type: 'Feature',
      id: 'park-1',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [6.63, 49.75],
            [6.64, 49.75],
            [6.64, 49.76],
            [6.63, 49.76],
            [6.63, 49.75],
          ],
        ],
      },
      properties: { id: 'pk-1', class: 'park', '@name': 'Palastgarten' },
    };

    const rawCommercialPolygon: Feature = {
      type: 'Feature',
      id: 'lu-1',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [6.63, 49.75],
            [6.64, 49.75],
            [6.64, 49.76],
            [6.63, 49.76],
            [6.63, 49.75],
          ],
        ],
      },
      properties: { id: 'lu-1', class: 'commercial' },
    };

    const result = normalizeOvertureBaseLayers({
      water: [rawWaterPolygon, rawWaterwayLine],
      land_use: [rawCommercialPolygon],
      land_cover: [rawParkPolygon],
    });

    // 1. Water polygon
    expect(result.water.length).toBe(1);
    expect(result.water[0]!.properties.layer).toBe('water');
    expect(result.water[0]!.properties.class).toBe('lake');
    expect(result.water[0]!.id).toBe('overture-base:wp-1');

    // 2. Waterway linear
    expect(result.waterway.length).toBe(1);
    expect(result.waterway[0]!.properties.layer).toBe('waterway');
    expect(result.waterway[0]!.properties.class).toBe('stream');
    expect(result.waterway[0]!.id).toBe('overture-base:wl-1');

    // 3. Green polygon
    expect(result.green.length).toBe(1);
    expect(result.green[0]!.properties.layer).toBe('green');
    expect(result.green[0]!.properties.class).toBe('park');
    expect(result.green[0]!.properties.name).toBe('Palastgarten');
    expect(result.green[0]!.id).toBe('overture-base:pk-1');

    // 4. Landuse polygon
    expect(result.landuse.length).toBe(1);
    expect(result.landuse[0]!.properties.layer).toBe('landuse');
    expect(result.landuse[0]!.properties.class).toBe('commercial');
    expect(result.landuse[0]!.id).toBe('overture-base:lu-1');
  });
});
