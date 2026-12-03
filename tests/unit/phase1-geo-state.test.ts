import { beforeEach, describe, expect, it } from 'vitest';
import {
  calculateAreaHa,
  calculateAreaM2,
  createMetricRectanglePolygon,
  formatArea,
  getPolygonBBox,
  getPolygonCentroid,
  MAX_SITE_AREA_M2,
} from '../../src/geo/area';
import {
  basemapStyle,
  clearBoundary,
  drawMode,
  flyToLocation,
  flyToTarget,
  hydrateProjectFromStorage,
  mapViewport,
  persistProjectState,
  projectId,
  projectName,
  setBasemapStyle,
  setBoundary,
  setDrawMode,
  setViewport,
  siteAreaInfo,
  siteAreaM2,
  siteBoundary,
} from '../../src/state/project';
import { clearActiveProject, loadActiveProject } from '../../src/storage/projects';

describe('Phase 1 — Geometry & Area Calculations (src/geo/area.ts)', () => {
  it('returns 0 m² when boundary feature is null', () => {
    expect(calculateAreaM2(null)).toBe(0);
    expect(calculateAreaHa(0)).toBe(0);
  });

  it('computes 10,000 m² (±0.1% and ±1%) for a 100 × 100 m rectangle at Trier Hauptmarkt', () => {
    const trierLon = 6.6414;
    const trierLat = 49.7567;
    const rect = createMetricRectanglePolygon(trierLon, trierLat, 100, 100);

    const areaM2 = calculateAreaM2(rect);
    const relativeError = Math.abs(areaM2 - 10000) / 10000;

    // Phase 1 acceptance criterion: 10,000 m² ± 1% (and within ±0.1%)
    expect(relativeError).toBeLessThan(0.001);
    expect(areaM2).toBeGreaterThanOrEqual(9900);
    expect(areaM2).toBeLessThanOrEqual(10100);

    const centroidPt = getPolygonCentroid(rect);
    expect(centroidPt.lon).toBeCloseTo(trierLon, 5);
    expect(centroidPt.lat).toBeCloseTo(trierLat, 5);

    const bounds = getPolygonBBox(rect);
    expect(bounds[0]).toBeLessThan(trierLon);
    expect(bounds[2]).toBeGreaterThan(trierLon);
    expect(bounds[1]).toBeLessThan(trierLat);
    expect(bounds[3]).toBeGreaterThan(trierLat);
  });

  it('formats area in m² and ha with locale-independent separators and max limit flag', () => {
    const formatted10k = formatArea(10000);
    expect(formatted10k.m2Formatted).toBe('10,000 m²');
    expect(formatted10k.haFormatted).toBe('1.00 ha');
    expect(formatted10k.primaryLabel).toBe('10,000 m² (1.00 ha)');
    expect(formatted10k.exceedsMaxLimit).toBe(false);

    const formattedAtLimit = formatArea(MAX_SITE_AREA_M2);
    expect(formattedAtLimit.m2Formatted).toBe('9,000,000 m²');
    expect(formattedAtLimit.haFormatted).toBe('900.00 ha');
    expect(formattedAtLimit.exceedsMaxLimit).toBe(false);

    const formattedOverLimit = formatArea(MAX_SITE_AREA_M2 + 1);
    expect(formattedOverLimit.exceedsMaxLimit).toBe(true);
  });
});

describe('Phase 1 — Project State & Storage Persistence (src/state/project.ts & src/storage/projects.ts)', () => {
  beforeEach(async () => {
    await clearActiveProject();
    projectId.value = 'default-project';
    projectName.value = 'Untitled Site';
    siteBoundary.value = null;
    drawMode.value = 'static';
    basemapStyle.value = 'positron';
    mapViewport.value = { lon: 6.6414, lat: 49.7567, zoom: 15.5 };
    flyToTarget.value = null;
  });

  it('round-trips boundary, basemap style, and viewport through storage accurately', async () => {
    const trierRect = createMetricRectanglePolygon(6.6414, 49.7567, 100, 100);

    projectId.value = 'trier-hauptmarkt-site';
    projectName.value = 'Trier Hauptmarkt';
    setBoundary(trierRect);
    setBasemapStyle('dark');
    setViewport(6.642, 49.757, 16.2);

    expect(siteAreaM2.value).toBeCloseTo(10000, 0);
    expect(siteAreaInfo.value.m2Formatted).toBe('10,000 m²');
    expect(siteAreaInfo.value.haFormatted).toBe('1.00 ha');

    await persistProjectState();

    // Reset live signals to simulate page reload
    projectId.value = 'reset-id';
    projectName.value = 'Reset Name';
    siteBoundary.value = null;
    basemapStyle.value = 'positron';
    mapViewport.value = { lon: 0, lat: 0, zoom: 2 };

    expect(siteBoundary.value).toBeNull();
    expect(siteAreaM2.value).toBe(0);

    // Hydrate from storage
    const hydrated = await hydrateProjectFromStorage();
    expect(hydrated).not.toBeNull();
    expect(projectId.value).toBe('trier-hauptmarkt-site');
    expect(projectName.value).toBe('Trier Hauptmarkt');
    expect(basemapStyle.value).toBe('dark');
    expect(mapViewport.value).toEqual({ lon: 6.642, lat: 49.757, zoom: 16.2 });
    expect(siteBoundary.value).toEqual(trierRect);
    expect(siteAreaM2.value).toBeCloseTo(10000, 0);
  });

  it('supports clearing boundary, switching draw mode, and flying to a searched location', async () => {
    const rect = createMetricRectanglePolygon(6.6414, 49.7567, 200, 150);
    setBoundary(rect);
    expect(siteAreaM2.value).toBeCloseTo(30000, 0);

    setDrawMode('polygon');
    expect(drawMode.value).toBe('polygon');

    flyToLocation(6.1319, 49.6116, [6.12, 49.6, 6.14, 49.62], 'Luxembourg Ville');
    expect(projectName.value).toBe('Luxembourg Ville');
    expect(flyToTarget.value).not.toBeNull();
    expect(flyToTarget.value?.lon).toBeCloseTo(6.1319, 4);
    expect(flyToTarget.value?.lat).toBeCloseTo(49.6116, 4);
    expect(flyToTarget.value?.bbox).toEqual([6.12, 49.6, 6.14, 49.62]);

    clearBoundary();
    expect(siteBoundary.value).toBeNull();
    expect(siteAreaM2.value).toBe(0);

    const saved = await loadActiveProject();
    expect(saved?.boundary).toBeNull();
  });
});

describe('exact site shapes (Phase 9)', () => {
  it('builds a circle and an ellipse whose geodesic area matches pi/4 · width · depth', async () => {
    const { calculateAreaM2, createMetricEllipsePolygon, exactShapeAreaM2 } = await import(
      '../../src/geo/area'
    );
    for (const [w, d] of [
      [200, 200],
      [400, 150],
    ] as const) {
      const shape = createMetricEllipsePolygon(6.6413, 49.7567, w, d);
      const expected = exactShapeAreaM2('circle', w, d);
      expect(Math.abs(calculateAreaM2(shape) - expected) / expected).toBeLessThan(0.002);
    }
  });

  it('gives the area of the entered shape, and zero for empty fields', async () => {
    const { exactShapeAreaM2 } = await import('../../src/geo/area');
    expect(exactShapeAreaM2('rectangle', 300, 200)).toBe(60_000);
    expect(exactShapeAreaM2('circle', 100, 100)).toBeCloseTo(7853.98, 1);
    expect(exactShapeAreaM2('rectangle', 0, 200)).toBe(0);
    expect(exactShapeAreaM2('circle', Number.NaN, 200)).toBe(0);
  });
});
