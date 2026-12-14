// @vitest-environment jsdom
// What Undo and Redo cover (v1.1.0): the site outline, sketch notes, section lines, building
// changes, saved 3D views and placed models, in Amman and in Trier.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildingHeightOverrides,
  clearSiteContext,
  demolishBuilding,
  replaceBuilding,
  selectedBuildingId,
  setBuildingHeightOverride,
  siteModel,
} from '../../src/data/site-loader';
import { createMetricRectanglePolygon } from '../../src/geo/area';
import { computeUtmOrigin, localMetersToWgs84 } from '../../src/geo/projection';
import type { BuildingProps, SiteModel } from '../../src/model/types';
import { demolishedBuildings, newBuildings, type LonLat } from '../../src/state/building-edits';
import {
  checkpoint,
  redoDepth,
  redoHistory,
  resetHistory,
  resetHistoryForTests,
  undoDepth,
  undoHistory,
  withoutHistory,
} from '../../src/state/history';
import { registerHistoryDomains } from '../../src/state/history-domains';
import {
  addModelFromFile,
  placedModels,
  removePlacedModel,
  resetPlacedModelsForTests,
  selectedModelId,
  updatePlacedModel,
} from '../../src/state/placed-models';
import { clearBoundary, drawMode, setBoundary, siteBoundary } from '../../src/state/project';
import {
  addSectionLine,
  clearSections,
  isoCutOn,
  sectionLines,
  selectedSectionId,
} from '../../src/state/sections';
import {
  addSketch,
  clearSketches,
  moveSketchPoint,
  removeSketch,
  selectedSketchId,
  setSketchTool,
  sketchDraft,
  sketches,
  updateSketch,
} from '../../src/state/sketches';
import { deleteSavedView, savedViews, type SavedView } from '../../src/state/views';
import {
  canUndo,
  historyKeyAction,
  historyToast,
  installHistoryShortcuts,
  undo,
} from '../../src/ui/history-actions';

interface Place {
  name: string;
  lon: number;
  lat: number;
}
const PLACES: Place[] = [
  { name: 'Amman', lon: 35.9225, lat: 31.9517 },
  { name: 'Trier', lon: 6.6371, lat: 49.7499 },
];

function siteAt(place: Place): { model: SiteModel; boundary: GeoJSON.Feature<GeoJSON.Polygon> } {
  const boundary = createMetricRectanglePolygon(place.lon, place.lat, 200, 200);
  const origin = computeUtmOrigin(boundary);
  const ring = (x0: number, y0: number, x1: number, y1: number): LonLat[] =>
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ].map(([x, y]) => localMetersToWgs84(x!, y!, origin) as LonLat);
  const bldg = (id: string, r: LonLat[], h: number): GeoJSON.Feature => ({
    type: 'Feature',
    properties: {
      layer: 'building',
      id,
      height_m: h,
      height_source: 'measured',
      min_height_m: 0,
      source: { sourceId: 'overture-buildings', originalId: id },
    } satisfies Partial<BuildingProps>,
    geometry: { type: 'Polygon', coordinates: [[...r, r[0]!]] },
  });
  const empty = (): GeoJSON.Feature[] => [];
  const model = {
    id: 'site-1',
    createdAt: '',
    boundary,
    contextBuffer_m: 100,
    origin,
    layers: {
      building: [bldg('a', ring(-30, -30, -10, -10), 12), bldg('b', ring(10, 10, 30, 30), 20)],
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
  } as unknown as SiteModel;
  return { model, boundary };
}

const buildingIds = (): string[] =>
  (siteModel.value?.layers.building ?? []).map((f) => (f.properties as BuildingProps).id).sort();

function resetEverything(): void {
  resetHistoryForTests();
  resetPlacedModelsForTests();
  clearSiteContext();
  clearSketches();
  clearSections();
  drawMode.value = 'static';
  setBoundary(null);
  savedViews.value = [];
  selectedSketchId.value = null;
  registerHistoryDomains();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  resetEverything();
});

afterEach(() => {
  vi.useRealTimers();
  resetHistoryForTests();
});

describe.each(PLACES)('Undo and Redo in $name', (place) => {
  const AT: LonLat = [place.lon, place.lat];
  const TO: LonLat = [place.lon + 0.001, place.lat];
  const FAR: LonLat = [place.lon + 0.001, place.lat + 0.001];
  const UP: LonLat = [place.lon, place.lat + 0.001];

  it('undoes and redoes the site outline, and Delete too', () => {
    const outline = createMetricRectanglePolygon(place.lon, place.lat, 120, 80);
    setBoundary(outline);
    checkpoint();
    expect(siteBoundary.value).toBe(outline);
    clearBoundary();
    checkpoint();
    expect(siteBoundary.value).toBeNull();
    undoHistory();
    expect(siteBoundary.value).toBe(outline);
    undoHistory();
    expect(siteBoundary.value).toBeNull();
    redoHistory();
    expect(siteBoundary.value).toBe(outline);
  });

  it('does not make a step of an outline that comes back unchanged, or of clearing nothing', () => {
    const outline = createMetricRectanglePolygon(place.lon, place.lat, 120, 80);
    setBoundary(outline);
    checkpoint();
    setBoundary(JSON.parse(JSON.stringify(outline)));
    clearSections();
    clearSketches();
    checkpoint();
    expect(undoDepth.value).toBe(1);
  });

  it('records an outline that is being drawn as one step, when the tool is let go', () => {
    const half = createMetricRectanglePolygon(place.lon, place.lat, 30, 20);
    const done = createMetricRectanglePolygon(place.lon, place.lat, 120, 80);
    drawMode.value = 'rectangle';
    setBoundary(half);
    checkpoint();
    setBoundary(done);
    checkpoint();
    expect(undoDepth.value).toBe(0);
    drawMode.value = 'static';
    checkpoint();
    expect(undoDepth.value).toBe(1);
    undoHistory();
    expect(siteBoundary.value).toBeNull();
    redoHistory();
    expect(siteBoundary.value?.geometry.coordinates).toEqual(done.geometry.coordinates);
  });

  it('puts the section lines back with the outline that took them away', () => {
    setBoundary(createMetricRectanglePolygon(place.lon, place.lat, 120, 80));
    addSectionLine(AT, TO);
    checkpoint();
    clearBoundary();
    checkpoint();
    expect(sectionLines.value).toHaveLength(0);
    undoHistory();
    expect(siteBoundary.value).not.toBeNull();
    expect(sectionLines.value).toHaveLength(1);
    undoHistory();
    expect(siteBoundary.value).toBeNull();
    expect(sectionLines.value).toHaveLength(0);
  });

  it('undoes sketch notes: adding, dragging a corner, labelling and deleting', () => {
    const item = addSketch('access', [AT, TO])!;
    checkpoint();
    moveSketchPoint(item.id, 1, FAR);
    moveSketchPoint(item.id, 1, UP);
    checkpoint();
    updateSketch(item.id, { label: 'Main entrance' });
    checkpoint();
    removeSketch(item.id);
    checkpoint();
    expect(sketches.value).toHaveLength(0);

    undoHistory();
    expect(sketches.value[0]!.label).toBe('Main entrance');
    undoHistory();
    expect(sketches.value[0]!.label).toBe('');
    expect(sketches.value[0]!.points[1]).toEqual(UP);
    // The drag was two moves and one step.
    undoHistory();
    expect(sketches.value[0]!.points[1]).toEqual(TO);
    undoHistory();
    expect(sketches.value).toHaveLength(0);
    // Nothing selected is left pointing at a sketch that is gone.
    expect(selectedSketchId.value).toBeNull();
    redoHistory();
    expect(sketches.value).toHaveLength(1);
  });

  it('undoes the whole of "clear all" sketches in one step', () => {
    addSketch('access', [AT, TO]);
    addSketch('zone', [AT, TO, FAR]);
    checkpoint();
    clearSketches();
    checkpoint();
    undoHistory();
    expect(sketches.value).toHaveLength(2);
  });

  it('undoes section lines and switches the isometric cut off with them', () => {
    const first = addSectionLine(AT, TO)!;
    checkpoint();
    addSectionLine(AT, UP);
    checkpoint();
    isoCutOn.value = true;
    expect(sectionLines.value).toHaveLength(2);
    undoHistory();
    expect(sectionLines.value).toHaveLength(1);
    expect(isoCutOn.value).toBe(false);
    expect(selectedSectionId.value).toBe(first.id);
    undoHistory();
    expect(sectionLines.value).toHaveLength(0);
  });

  it('undoes demolishing and replacing a building, and a height change', () => {
    const { model, boundary } = siteAt(place);
    setBoundary(boundary);
    siteModel.value = model;
    checkpoint();
    resetHistory();

    expect(demolishBuilding('a')).toBe(true);
    checkpoint();
    expect(buildingIds()).toEqual(['b']);
    undoHistory();
    expect(buildingIds()).toEqual(['a', 'b']);
    expect(demolishedBuildings.value).toHaveLength(0);
    redoHistory();
    expect(buildingIds()).toEqual(['b']);
    undoHistory();

    const added = replaceBuilding({ replaces: 'b', height_m: 30, ring: null })!;
    checkpoint();
    expect(buildingIds()).toEqual(['a', added]);
    // Demolishing and adding is one step.
    undoHistory();
    expect(buildingIds()).toEqual(['a', 'b']);
    expect(newBuildings.value).toHaveLength(0);
    redoHistory();
    expect(buildingIds()).toEqual(['a', added]);
    undoHistory();

    setBuildingHeightOverride('a', 50);
    checkpoint();
    const height = (id: string): number =>
      (
        siteModel.value!.layers.building.find((f) => (f.properties as BuildingProps).id === id)!
          .properties as BuildingProps
      ).height_m;
    expect(height('a')).toBe(50);
    undoHistory();
    expect(buildingHeightOverrides.value).toEqual({});
    expect(height('a')).toBe(12);
    redoHistory();
    expect(height('a')).toBe(50);
  });

  it('lets go of a selected building that undo takes away', () => {
    const { model, boundary } = siteAt(place);
    setBoundary(boundary);
    siteModel.value = model;
    resetHistory();
    const at = (x: number, y: number): LonLat => localMetersToWgs84(x, y, model.origin) as LonLat;
    const added = replaceBuilding({
      replaces: null,
      height_m: 9,
      ring: [at(40, 40), at(55, 40), at(55, 55), at(40, 55)],
    })!;
    checkpoint();
    expect(added).toBeTruthy();
    expect(selectedBuildingId.value).toBe(added);
    undoHistory();
    expect(selectedBuildingId.value).toBeNull();
    expect(buildingIds()).toEqual(['a', 'b']);
  });

  it('drops building changes when the loaded site is cleared, but keeps the rest', () => {
    const { model, boundary } = siteAt(place);
    setBoundary(boundary);
    siteModel.value = model;
    resetHistory();
    demolishBuilding('a');
    checkpoint();
    addSketch('access', [AT, TO]);
    checkpoint();
    clearSiteContext();
    checkpoint();
    expect(undoDepth.value).toBe(1);
    undoHistory();
    expect(sketches.value).toHaveLength(0);
    expect(demolishedBuildings.value).toHaveLength(0);
    expect(undoHistory()).toBeNull();
  });

  it('undoes saving and deleting a 3D view', () => {
    const view = { id: 'v1', name: 'Corner', preset: 'free', pose: {} } as unknown as SavedView;
    savedViews.value = [view];
    checkpoint();
    deleteSavedView('v1');
    checkpoint();
    expect(savedViews.value).toHaveLength(0);
    undoHistory();
    expect(savedViews.value).toEqual([view]);
    undoHistory();
    expect(savedViews.value).toHaveLength(0);
  });

  it('keeps nothing from a project that was opened or loaded', () => {
    addSketch('access', [AT, TO]);
    checkpoint();
    withoutHistory(() => {
      sketches.value = [];
    });
    resetHistory();
    expect(undoDepth.value).toBe(0);
    expect(redoDepth.value).toBe(0);
    expect(undoHistory()).toBeNull();
    expect(sketches.value).toHaveLength(0);
  });
});

describe('placed 3D models', () => {
  const obj = (): File =>
    new File(
      [
        [
          'v 0 0 0',
          'v 10 0 0',
          'v 10 10 0',
          'v 0 10 0',
          'v 0 0 8',
          'v 10 0 8',
          'v 10 10 8',
          'v 0 10 8',
          'f 1 3 2',
          'f 1 4 3',
          'f 5 6 7',
          'f 5 7 8',
          'f 1 2 6',
          'f 1 6 5',
          'f 2 3 7',
          'f 2 7 6',
          'f 3 4 8',
          'f 3 8 7',
          'f 4 1 5',
          'f 4 5 8',
        ].join('\n'),
      ],
      'box.obj',
    );

  it('brings back a removed model with its file, and moves it back', async () => {
    const res = await addModelFromFile(obj());
    expect(res.ok).toBe(true);
    const id = (res as { id: string }).id;
    checkpoint();
    expect(placedModels.value).toHaveLength(1);

    updatePlacedModel(id, { lon: 35.93, lat: 31.96 });
    checkpoint();
    removePlacedModel(id);
    checkpoint();
    expect(placedModels.value).toHaveLength(0);

    undoHistory();
    expect(placedModels.value).toHaveLength(1);
    expect(placedModels.value[0]!.lon).toBe(35.93);
    undoHistory();
    expect(placedModels.value[0]!.lon).not.toBe(35.93);
    redoHistory();
    redoHistory();
    expect(placedModels.value).toHaveLength(0);
    expect(selectedModelId.value).toBeNull();

    // Undo can take the model out and back in again.
    undoHistory();
    undoHistory();
    undoHistory();
    expect(placedModels.value).toHaveLength(0);
    redoHistory();
    expect(placedModels.value).toHaveLength(1);
  });
});

describe('keys', () => {
  const key = (
    k: string,
    mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>>,
  ) =>
    historyKeyAction({
      key: k,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      ...mods,
    });

  it('reads Ctrl/Cmd + Z as undo and with Shift as redo', () => {
    expect(key('z', { ctrlKey: true })).toBe('undo');
    expect(key('z', { metaKey: true })).toBe('undo');
    expect(key('Z', { ctrlKey: true, shiftKey: true })).toBe('redo');
    expect(key('Z', { metaKey: true, shiftKey: true })).toBe('redo');
  });

  it('reads Ctrl + Y as redo, but not Cmd + Y', () => {
    expect(key('y', { ctrlKey: true })).toBe('redo');
    expect(key('y', { metaKey: true })).toBeNull();
  });

  it('leaves plain keys and other shortcuts alone', () => {
    expect(key('z', {})).toBeNull();
    expect(key('z', { ctrlKey: true, altKey: true })).toBeNull();
    expect(key('e', { ctrlKey: true })).toBeNull();
  });
});

describe('the shortcuts in the page', () => {
  let stop: () => void;
  beforeEach(() => {
    stop = installHistoryShortcuts();
  });
  afterEach(() => {
    stop();
    document.body.innerHTML = '';
    setSketchTool('none');
  });

  const press = (target: EventTarget, init: KeyboardEventInit): KeyboardEvent => {
    const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);
    return e;
  };

  it('undoes on Ctrl + Z and redoes on Ctrl + Shift + Z', () => {
    addSketch('access', [
      [35.9225, 31.9517],
      [35.9236, 31.9517],
    ]);
    checkpoint();
    const down = press(document.body, { key: 'z', ctrlKey: true });
    expect(down.defaultPrevented).toBe(true);
    expect(sketches.value).toHaveLength(0);
    press(document.body, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(sketches.value).toHaveLength(1);
    expect(historyToast.value?.kind).toBe('redone');
  });

  it('leaves Ctrl + Z to a text field, and works from a slider', () => {
    addSketch('access', [
      [6.6371, 49.7499],
      [6.6385, 49.7499],
    ]);
    checkpoint();
    const field = document.createElement('input');
    field.type = 'text';
    const slider = document.createElement('input');
    slider.type = 'range';
    document.body.append(field, slider);
    expect(press(field, { key: 'z', ctrlKey: true }).defaultPrevented).toBe(false);
    expect(sketches.value).toHaveLength(1);
    expect(press(slider, { key: 'z', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(sketches.value).toHaveLength(0);
  });

  it('does nothing behind an open dialog', () => {
    addSketch('access', [
      [6.6371, 49.7499],
      [6.6385, 49.7499],
    ]);
    checkpoint();
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    press(document.body, { key: 'z', ctrlKey: true });
    expect(sketches.value).toHaveLength(1);
  });

  it('takes back the last corner of a sketch that is being drawn first', () => {
    addSketch('access', [
      [6.6371, 49.7499],
      [6.6385, 49.7499],
    ]);
    checkpoint();
    setSketchTool('zone');
    sketchDraft.value = [
      [6.6, 49.7],
      [6.61, 49.7],
    ];
    expect(canUndo.value).toBe(true);
    undo();
    expect(sketchDraft.value).toHaveLength(1);
    expect(sketches.value).toHaveLength(1);
    setSketchTool('none');
    undo();
    expect(sketches.value).toHaveLength(0);
    undo();
    expect(historyToast.value?.kind).toBe('nothingToUndo');
  });
});
