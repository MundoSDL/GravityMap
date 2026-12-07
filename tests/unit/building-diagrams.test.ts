import { describe, expect, it, beforeEach } from 'vitest';
import {
  BUILDING_DIAGRAMS,
  buildingDiagramClass,
  buildingDiagramColor,
  buildingDiagramColorExpr,
  countBuildingDiagram,
  DIAGRAM_CLASSES,
  NO_DATA_COLOR,
} from '../../src/analysis/building-diagrams';
import { buildingDiagram, toggleBuildingDiagram } from '../../src/state/building-diagram';
import { overlayVisible, toggleOverlay } from '../../src/data/overlay-loader';
import { diagramClassLabel } from '../../src/ui/BuildingDiagramLegend';
import { mapZOrder, normalizeLayerOrder, DEFAULT_LAYER_ORDER } from '../../src/state/layers';
import { DE } from '../../src/i18n/de';
import { siteModel } from '../../src/data/site-loader';
import { currentExportOverlays } from '../../src/ui/export-overlays';
import type { SiteModel } from '../../src/model/types';
import { AR } from '../../src/i18n/ar';

const measured = (height_m: number) => ({ height_m, height_source: 'measured' as const });

describe('building diagram classes', () => {
  it('bands measured heights and leaves guessed ones as no data', () => {
    expect(buildingDiagramClass('height', measured(4))?.key).toBe('0');
    expect(buildingDiagramClass('height', measured(6))?.key).toBe('6');
    expect(buildingDiagramClass('height', measured(12.5))?.key).toBe('10');
    expect(buildingDiagramClass('height', measured(80))?.key).toBe('40');
    expect(buildingDiagramClass('height', { height_m: 9, height_source: 'class_default' })).toBeNull();
    expect(buildingDiagramClass('height', { height_m: 9, height_source: 'global_default' })).toBeNull();
    expect(buildingDiagramColor('height', { height_m: 9, height_source: 'global_default' })).toBe(NO_DATA_COLOR);
  });

  it('counts floors only when the data gives them', () => {
    expect(buildingDiagramClass('floors', { floors: 1, height_source: 'floors' })?.key).toBe('1');
    expect(buildingDiagramClass('floors', { floors: 5, height_source: 'floors' })?.key).toBe('4');
    expect(buildingDiagramClass('floors', { floors: 3.5, height_source: 'measured' })?.key).toBe('3');
    expect(buildingDiagramClass('floors', { floors: 14, height_source: 'floors' })?.key).toBe('9');
    // A regional default (Jordan) sets floors on a guessed height: not data.
    expect(buildingDiagramClass('floors', { floors: 4, height_source: 'class_default' })).toBeNull();
    expect(buildingDiagramClass('floors', { height_source: 'measured' })).toBeNull();
  });

  it('sorts use and age', () => {
    expect(buildingDiagramClass('use', { use: 'residential' })?.key).toBe('residential');
    expect(buildingDiagramClass('use', { use: 'unknown' })).toBeNull();
    expect(buildingDiagramClass('age', { year_built: 1890 })?.key).toBe('0');
    expect(buildingDiagramClass('age', { year_built: 1919 })?.key).toBe('1919');
    expect(buildingDiagramClass('age', { year_built: 2020 })?.key).toBe('2011');
    expect(buildingDiagramClass('age', {})).toBeNull();
  });

  it('counts buildings per class', () => {
    const c = countBuildingDiagram('height', [
      { properties: measured(3) },
      { properties: measured(20) },
      { properties: measured(21) },
      { properties: { height_m: 9, height_source: 'global_default' } },
      { properties: null },
    ]);
    expect(c.total).toBe(5);
    expect(c.noData).toBe(2);
    expect(c.byClass.find((b) => b.cls.key === '15')?.count).toBe(2);
    expect(c.byClass.reduce((n, b) => n + b.count, 0)).toBe(3);
  });

  it('builds map expressions with the same classes', () => {
    for (const d of BUILDING_DIAGRAMS) {
      const json = JSON.stringify(buildingDiagramColorExpr(d));
      for (const cls of DIAGRAM_CLASSES[d]) expect(json).toContain(cls.color);
      expect(json).toContain(NO_DATA_COLOR);
    }
  });

  it('labels bands for the key', () => {
    const [first, second] = DIAGRAM_CLASSES.height;
    expect(diagramClassLabel('height', first!)).toBe('under 6 m');
    expect(diagramClassLabel('height', second!)).toBe('6–10 m');
    expect(diagramClassLabel('height', DIAGRAM_CLASSES.height.at(-1)!)).toBe('40 m and over');
    expect(diagramClassLabel('floors', DIAGRAM_CLASSES.floors[0]!)).toBe('1');
    expect(diagramClassLabel('floors', DIAGRAM_CLASSES.floors[3]!)).toBe('4–5');
    expect(diagramClassLabel('age', DIAGRAM_CLASSES.age[0]!)).toBe('before 1919');
    expect(diagramClassLabel('age', DIAGRAM_CLASSES.age[1]!)).toBe('1919–1945');
    expect(diagramClassLabel('use', DIAGRAM_CLASSES.use[0]!)).toBe('Residential');
  });
});

describe('building diagram rows', () => {
  beforeEach(() => {
    buildingDiagram.value = null;
  });

  it('shows one diagram at a time', () => {
    toggleOverlay('building-height');
    expect(overlayVisible('building-height')).toBe(true);
    toggleOverlay('building-use');
    expect(overlayVisible('building-use')).toBe(true);
    expect(overlayVisible('building-height')).toBe(false);
    toggleBuildingDiagram('use');
    expect(buildingDiagram.value).toBeNull();
  });

  it('draws diagrams over the buildings and adds them to older saved orders', () => {
    const z = mapZOrder(DEFAULT_LAYER_ORDER);
    expect(z.indexOf('gravitymap-layer-building-use-fill')).toBeGreaterThan(
      z.indexOf('gravitymap-layer-building-fill'),
    );
    const old = DEFAULT_LAYER_ORDER.filter((id) => !id.startsWith('building-'));
    const restored = normalizeLayerOrder(old);
    expect(restored).toEqual([...DEFAULT_LAYER_ORDER]);
  });

  it('has German and Arabic names', () => {
    for (const key of [
      'layerBuildingHeight',
      'layerBuildingFloors',
      'layerBuildingUse',
      'layerBuildingAge',
      'diagramNoData',
      'diagramCoverage',
    ] as const) {
      expect(DE[key], key).toBeTruthy();
      expect(AR[key], key).toBeTruthy();
    }
  });
});

describe('building diagram export', () => {
  it('exports the diagram that is on, one coloured polygon per building', () => {
    const square = (x: number): GeoJSON.Polygon => ({
      type: 'Polygon',
      coordinates: [[[x, 49.75], [x + 0.0001, 49.75], [x + 0.0001, 49.7501], [x, 49.7501], [x, 49.75]]],
    });
    const building = [
      { type: 'Feature', geometry: square(6.64), properties: { id: 'a', use: 'residential' } },
      { type: 'Feature', geometry: square(6.641), properties: { id: 'b', use: 'unknown' } },
    ];
    siteModel.value = {
      id: 's',
      boundary: { type: 'Feature', properties: {}, geometry: square(6.64) },
      contextBuffer_m: 100,
      origin: { lat: 49.75, lon: 6.64 },
      layers: { building },
    } as unknown as SiteModel;
    buildingDiagram.value = 'use';
    const o = currentExportOverlays().find((x) => x.id === 'building-use');
    expect(o?.dxfLayer).toBe('BUILDING_USE');
    expect(o?.features.map((f) => f.properties.color)).toEqual([
      DIAGRAM_CLASSES.use[0]!.color,
      NO_DATA_COLOR,
    ]);
    expect(o?.legend).toContain('Residential');
    buildingDiagram.value = null;
    expect(currentExportOverlays().some((x) => x.id === 'building-use')).toBe(false);
    siteModel.value = null;
  });
});
