import { area } from '@turf/area';
import { describe, expect, it } from 'vitest';
import {
  computeBuildingShadowPolygon,
  computeSiteShadows,
  computeSunHoursGrid,
} from '../../src/analysis/sun-shadows';
import {
  SOLAR_DATE_PRESETS,
  computeSolarPosition,
  computeSunPathDiagramData,
  generateSunPathMapFeatures,
  getLocalSolarNoonMinutes,
  localTimeToUtcDate,
  resolveSiteTimezone,
} from '../../src/analysis/sun';
import {
  computeUtmOrigin,
  localMetersToWgs84,
  wgs84ToLocalMeters,
} from '../../src/geo/projection';
import type { BuildingProps } from '../../src/model/types';
import {
  computeShadowsDirect,
  computeSunHoursDirect,
} from '../../src/workers/analysis.worker';

const TRIER_LAT = 49.7567;
const TRIER_LON = 6.6414;

function createSquareSiteBoundary(
  centerLon: number,
  centerLat: number,
  halfSideMeters: number,
): {
  boundary: GeoJSON.Feature<GeoJSON.Polygon>;
  origin: ReturnType<typeof computeUtmOrigin>;
} {
  const approxDeltaLon = halfSideMeters / (111320 * Math.cos((centerLat * Math.PI) / 180));
  const approxDeltaLat = halfSideMeters / 110540;

  const seedBoundary: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [centerLon - approxDeltaLon, centerLat - approxDeltaLat],
          [centerLon + approxDeltaLon, centerLat - approxDeltaLat],
          [centerLon + approxDeltaLon, centerLat + approxDeltaLat],
          [centerLon - approxDeltaLon, centerLat + approxDeltaLat],
          [centerLon - approxDeltaLon, centerLat - approxDeltaLat],
        ],
      ],
    },
  };

  const origin = computeUtmOrigin(seedBoundary);

  const ringWgs: GeoJSON.Position[] = [
    localMetersToWgs84(-halfSideMeters, -halfSideMeters, origin),
    localMetersToWgs84(halfSideMeters, -halfSideMeters, origin),
    localMetersToWgs84(halfSideMeters, halfSideMeters, origin),
    localMetersToWgs84(-halfSideMeters, halfSideMeters, origin),
    localMetersToWgs84(-halfSideMeters, -halfSideMeters, origin),
  ];

  const boundary: GeoJSON.Feature<GeoJSON.Polygon> = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [ringWgs],
    },
  };

  return { boundary, origin };
}

function createLocalBuildingFeature(
  id: string,
  localRingMeters: Array<[number, number]>,
  origin: ReturnType<typeof computeUtmOrigin>,
  height_m: number,
  min_height_m: number = 0,
): GeoJSON.Feature<GeoJSON.Polygon, BuildingProps> {
  const coords = localRingMeters.map(([x, y]) => localMetersToWgs84(x, y, origin));
  const first = coords[0]!;
  const last = coords[coords.length - 1]!;
  if (first[0] !== last[0] || first[1] !== last[1]) {
    coords.push([first[0]!, first[1]!]);
  }

  return {
    type: 'Feature',
    id,
    properties: {
      layer: 'building',
      id,
      height_m,
      height_source: 'measured',
      min_height_m,
      source: { sourceId: 'overture-buildings', originalId: id },
    },
    geometry: {
      type: 'Polygon',
      coordinates: [coords],
    },
  };
}

describe('Phase 4 — Solar Position, Shadows & 2m Sun-Hours Grid', () => {
  it('Criterion 1: Summer Solstice (Jun 21) solar noon in Trier has altitude 63.7° ± 0.5° and bearing 180° ± 2°', () => {
    const tz = resolveSiteTimezone(TRIER_LAT, TRIER_LON);
    expect(tz).toBe('Europe/Berlin');

    // Verify CEST (UTC+2) conversion on June 21 at 12:00 local time -> 10:00 UTC
    const noonWall = localTimeToUtcDate(2026, 6, 21, 12, 0, TRIER_LAT, TRIER_LON);
    expect(noonWall.ianaTimezone).toBe('Europe/Berlin');
    expect(noonWall.utcDate.getUTCHours()).toBe(10);
    expect(noonWall.utcDate.getUTCMinutes()).toBe(0);

    const solarNoon = getLocalSolarNoonMinutes(2026, 6, 21, TRIER_LAT, TRIER_LON);
    expect(solarNoon.ianaTimezone).toBe('Europe/Berlin');
    // Trier is at 6.64° E in CEST (30° E meridian), so local solar noon is around 13:35 (~815 min)
    expect(solarNoon.minutesFromMidnight).toBeGreaterThanOrEqual(805);
    expect(solarNoon.minutesFromMidnight).toBeLessThanOrEqual(825);

    const pos = computeSolarPosition(solarNoon.utcDate, TRIER_LAT, TRIER_LON);
    expect(pos.isDaylight).toBe(true);
    expect(Math.abs(pos.altitude_deg - 63.7)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(pos.bearing_deg - 180)).toBeLessThanOrEqual(2.0);
  });

  it('Criterion 2: 10 m tall building at June 21 solar noon in Trier casts a ~4.9 m (±5%) shadow due North (+Y)', () => {
    const { origin } = createSquareSiteBoundary(TRIER_LON, TRIER_LAT, 200);
    const solarNoon = getLocalSolarNoonMinutes(2026, 6, 21, TRIER_LAT, TRIER_LON);
    const pos = computeSolarPosition(solarNoon.utcDate, TRIER_LAT, TRIER_LON);

    // 4.9 m ± 5% -> [4.655, 5.145]
    expect(pos.shadowLengthFor10m_m).toBeGreaterThanOrEqual(4.9 * 0.95);
    expect(pos.shadowLengthFor10m_m).toBeLessThanOrEqual(4.9 * 1.05);

    // Create a 10 m × 10 m square building centered at origin: x in [-5, 5], y in [-5, 5], height = 10 m
    const building = createLocalBuildingFeature(
      'bldg-10m',
      [
        [-5, -5],
        [5, -5],
        [5, 5],
        [-5, 5],
        [-5, -5],
      ],
      origin,
      10,
      0,
    );

    const shadowFeature = computeBuildingShadowPolygon(
      building,
      origin,
      pos.altitude_rad,
      pos.bearing_rad,
    );
    expect(shadowFeature).not.toBeNull();

    // Measure local bounding box of the unioned shadow polygon
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const poly of shadowFeature!.geometry.coordinates) {
      for (const ring of poly) {
        for (const pt of ring) {
          const [lx, ly] = wgs84ToLocalMeters(pt[0]!, pt[1]!, origin);
          if (lx < minX) minX = lx;
          if (ly < minY) minY = ly;
          if (lx > maxX) maxX = lx;
          if (ly > maxY) maxY = ly;
        }
      }
    }

    // Building footprint spans y in [-5, +5]; shadow must extend North (+Y) to +5 + ~4.95 m ≈ +9.95 m
    const northwardExtension_m = maxY - 5;
    expect(northwardExtension_m).toBeGreaterThanOrEqual(4.9 * 0.95);
    expect(northwardExtension_m).toBeLessThanOrEqual(4.9 * 1.05);
    // South edge stays at -5 m, East/West stay near [-5, +5]
    expect(minY).toBeCloseTo(-5, 1);
    expect(Math.abs(minX - -5)).toBeLessThan(0.3);
    expect(Math.abs(maxX - 5)).toBeLessThan(0.3);
  });

  it('Criterion 3: Winter Solstice (Dec 21) at 12:00 local time in Trier has altitude ~16.5°–17.2° and shadow ~3.3× height', () => {
    // Dec 21 is CET (UTC+1), so 12:00 local time = 11:00 UTC
    const winterNoon = localTimeToUtcDate(2026, 12, 21, 12, 0, TRIER_LAT, TRIER_LON);
    expect(winterNoon.ianaTimezone).toBe('Europe/Berlin');
    expect(winterNoon.utcDate.getUTCHours()).toBe(11);
    expect(winterNoon.utcDate.getUTCMinutes()).toBe(0);

    const pos = computeSolarPosition(winterNoon.utcDate, TRIER_LAT, TRIER_LON);
    expect(pos.isDaylight).toBe(true);
    expect(pos.altitude_deg).toBeGreaterThanOrEqual(16.0);
    expect(pos.altitude_deg).toBeLessThanOrEqual(17.5);

    // 10 m building shadow is ~3.3x building height (32 m to 34.5 m)
    expect(pos.shadowLengthFor10m_m).toBeGreaterThanOrEqual(31.5);
    expect(pos.shadowLengthFor10m_m).toBeLessThanOrEqual(35.0);
  });

  it('Criterion 4: Concave L-shaped building, overhang (min_height_m > 0), and night-time (altitude <= 0) handling', () => {
    const { boundary, origin } = createSquareSiteBoundary(TRIER_LON, TRIER_LAT, 150);

    // Concave L-shaped building footprint
    const lShapedBuilding = createLocalBuildingFeature(
      'bldg-concave-l',
      [
        [0, 0],
        [20, 0],
        [20, 8],
        [8, 8],
        [8, 20],
        [0, 20],
        [0, 0],
      ],
      origin,
      15,
      0,
    );

    const solarNoon = getLocalSolarNoonMinutes(2026, 6, 21, TRIER_LAT, TRIER_LON);
    const pos = computeSolarPosition(solarNoon.utcDate, TRIER_LAT, TRIER_LON);

    const shadow = computeBuildingShadowPolygon(
      lShapedBuilding,
      origin,
      pos.altitude_rad,
      pos.bearing_rad,
    );
    expect(shadow).not.toBeNull();
    // Footprint area is 20*8 + 12*8 = 256 m²; shadow union must be strictly larger than footprint area
    const shadowArea = area(shadow!);
    expect(shadowArea).toBeGreaterThan(300);

    // Overhang building (min_height_m = 6 m, height_m = 12 m)
    const overhangBuilding = createLocalBuildingFeature(
      'bldg-overhang',
      [
        [-10, 0],
        [0, 0],
        [0, 10],
        [-10, 10],
        [-10, 0],
      ],
      origin,
      12,
      6,
    );
    const overhangShadow = computeBuildingShadowPolygon(
      overhangBuilding,
      origin,
      pos.altitude_rad,
      pos.bearing_rad,
    );
    expect(overhangShadow).not.toBeNull();

    let minShadowY = Number.POSITIVE_INFINITY;
    for (const poly of overhangShadow!.geometry.coordinates) {
      for (const ring of poly) {
        for (const pt of ring) {
          const [, ly] = wgs84ToLocalMeters(pt[0]!, pt[1]!, origin);
          if (ly < minShadowY) minShadowY = ly;
        }
      }
    }
    // Since min_height_m = 6 m and sun is due South, the base of the shadow is shifted North by 6 / tan(63.7°) ≈ 2.96 m
    expect(minShadowY).toBeGreaterThan(2.5);

    // Night-time (altitude <= 0) returns empty shadows
    const midnight = localTimeToUtcDate(2026, 12, 21, 0, 0, TRIER_LAT, TRIER_LON);
    const nightPos = computeSolarPosition(midnight.utcDate, TRIER_LAT, TRIER_LON);
    expect(nightPos.isDaylight).toBe(false);
    expect(nightPos.altitude_deg).toBeLessThanOrEqual(0);

    const nightShadows = computeSiteShadows(
      [lShapedBuilding, overhangBuilding],
      boundary,
      origin,
      50,
      nightPos.altitude_rad,
      nightPos.bearing_rad,
    );
    expect(nightShadows).toEqual([]);
  });

  it('Criterion 5: 2m Sun-Hours Grid & < 300 ms Shadow Scrubbing Performance for 250 buildings in 1 km²', () => {
    // 1. Test Sun-Hours Grid with a tall 30 m tower at the center of a 120 m × 120 m site
    const { boundary: smallBoundary, origin: smallOrigin } = createSquareSiteBoundary(
      TRIER_LON,
      TRIER_LAT,
      60,
    );

    const tallTower = createLocalBuildingFeature(
      'tall-tower',
      [
        [-10, -10],
        [10, -10],
        [10, 10],
        [-10, 10],
        [-10, -10],
      ],
      smallOrigin,
      30,
      0,
    );

    const sunHours = computeSunHoursGrid(
      [tallTower],
      smallBoundary,
      smallOrigin,
      20,
      2026,
      6,
      21,
      2,
    );

    expect(sunHours.maxPossibleHours).toBeGreaterThan(8);
    expect(sunHours.width).toBeGreaterThan(20);
    expect(sunHours.height).toBeGreaterThan(20);
    expect(sunHours.bandPolygons.length).toBeGreaterThan(0);

    // Cell immediately North of the tower (x = 0, y = +14 m) vs cell far South (x = 0, y = -50 m)
    const [minLon, minLat, maxLon, maxLat] = sunHours.bbox;
    const [minX, minY] = wgs84ToLocalMeters(minLon, minLat, smallOrigin);
    const [maxX, maxY] = wgs84ToLocalMeters(maxLon, maxLat, smallOrigin);

    const colCenter = Math.floor(((0 - minX) / (maxX - minX)) * sunHours.width);
    const rowNorthOfTower = Math.floor(((14 - minY) / (maxY - minY)) * sunHours.height);
    const rowSouthUnshadowed = Math.floor(
      ((-50 - minY) / (maxY - minY)) * sunHours.height,
    );

    const hoursNorth =
      sunHours.values[rowNorthOfTower * sunHours.width + colCenter] ?? 0;
    const hoursSouth =
      sunHours.values[rowSouthUnshadowed * sunHours.width + colCenter] ?? 0;

    expect(hoursSouth).toBeCloseTo(sunHours.maxPossibleHours, 1);
    expect(hoursNorth).toBeLessThan(hoursSouth - 2);

    // 2. Performance benchmark: 250 buildings across a 1 km² (1000 m × 1000 m) site in < 300 ms
    const { boundary: kmBoundary, origin: kmOrigin } = createSquareSiteBoundary(
      TRIER_LON,
      TRIER_LAT,
      500,
    );

    const manyBuildings: Array<GeoJSON.Feature<GeoJSON.Polygon, BuildingProps>> = [];
    for (let i = 0; i < 250; i += 1) {
      const gx = (i % 25) * 36 - 430;
      const gy = Math.floor(i / 25) * 85 - 400;
      const h = 8 + (i % 5) * 3;
      manyBuildings.push(
        createLocalBuildingFeature(
          `bldg-${i}`,
          [
            [gx, gy],
            [gx + 14, gy],
            [gx + 14, gy + 12],
            [gx, gy + 12],
            [gx, gy],
          ],
          kmOrigin,
          h,
          0,
        ),
      );
    }

    const afternoon = localTimeToUtcDate(2026, 6, 21, 15, 0, TRIER_LAT, TRIER_LON);
    const afternoonPos = computeSolarPosition(afternoon.utcDate, TRIER_LAT, TRIER_LON);

    const t0 = performance.now();
    const shadows = computeSiteShadows(
      manyBuildings,
      kmBoundary,
      kmOrigin,
      100,
      afternoonPos.altitude_rad,
      afternoonPos.bearing_rad,
    );
    const elapsedMs = performance.now() - t0;

    expect(shadows.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(300);
  });

  it('Computes stereographic sun-path diagram tracks, map features, and worker direct functions', () => {
    expect(SOLAR_DATE_PRESETS.length).toBe(4);

    const { boundary, origin } = createSquareSiteBoundary(TRIER_LON, TRIER_LAT, 100);
    const diagram = computeSunPathDiagramData(TRIER_LAT, TRIER_LON, 2026, 6, 21, 12 * 60);

    expect(diagram.ianaTimezone).toBe('Europe/Berlin');
    expect(diagram.tracks.summerSolstice.points.length).toBeGreaterThan(50);
    expect(diagram.tracks.equinox.points.length).toBeGreaterThan(40);
    expect(diagram.tracks.winterSolstice.points.length).toBeGreaterThan(25);
    expect(diagram.activePosition).not.toBeNull();

    // Summer solstice peak altitude > Equinox peak altitude > Winter solstice peak altitude
    const maxSummerAlt = Math.max(
      ...diagram.tracks.summerSolstice.points.map((p) => p.altitude_deg),
    );
    const maxEquinoxAlt = Math.max(
      ...diagram.tracks.equinox.points.map((p) => p.altitude_deg),
    );
    const maxWinterAlt = Math.max(
      ...diagram.tracks.winterSolstice.points.map((p) => p.altitude_deg),
    );
    expect(maxSummerAlt).toBeGreaterThan(maxEquinoxAlt);
    expect(maxEquinoxAlt).toBeGreaterThan(maxWinterAlt);

    const mapFeatures = generateSunPathMapFeatures(diagram, origin, 120);
    expect(mapFeatures.lines.features.length).toBeGreaterThan(8);
    expect(mapFeatures.markers.features.length).toBeGreaterThan(5);

    const bldg = createLocalBuildingFeature(
      'worker-bldg',
      [
        [-6, -6],
        [6, -6],
        [6, 6],
        [-6, 6],
        [-6, -6],
      ],
      origin,
      12,
      0,
    );

    const workerShadowRes = computeShadowsDirect({
      jobId: 'test-shadows-1',
      buildings: [bldg],
      boundary,
      origin,
      contextBuffer_m: 50,
      year: 2026,
      month: 6,
      day: 21,
      minutesFromMidnight: 12 * 60,
    });
    expect(workerShadowRes.jobId).toBe('test-shadows-1');
    expect(workerShadowRes.sunAnalysis.shadows.length).toBe(1);

    const workerGridRes = computeSunHoursDirect({
      jobId: 'test-sunhours-1',
      buildings: [bldg],
      boundary,
      origin,
      contextBuffer_m: 20,
      year: 2026,
      month: 6,
      day: 21,
      cellSize_m: 4,
    });
    expect(workerGridRes.jobId).toBe('test-sunhours-1');
    expect(workerGridRes.maxPossibleHours).toBeGreaterThan(8);
  });
});
