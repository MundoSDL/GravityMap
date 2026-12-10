// src/map/building-draw-layers.ts
// Drawing the footprint of a new building on the 2D map (v0.21.0). While a request is set
// (`buildingDraw`), each click adds a corner and the outline follows the pointer. A double-click,
// Enter, or a click on the first corner finishes; Backspace takes the last corner back; Esc cancels.
import { effect, untracked } from '@preact/signals';
import * as maplibregl from 'maplibre-gl';
import { finishBuildingDraw } from '../data/site-loader';
import { t } from '../i18n/index';
import { buildingDraw, buildingDrawError, type LonLat } from '../state/building-edits';
import { isMapStyleReady } from '../style/solar-lighting';

const SRC = 'gm-building-draft';
const FILL_LAYER = 'gm-building-draft-fill';
const LINE_LAYER = 'gm-building-draft-line';
const POINT_LAYER = 'gm-building-draft-points';
const CLAY = '#c9572e';
/** Pixels from the first corner within which a click closes the outline. */
const CLOSE_RADIUS_PX = 12;

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/** The outline so far, closed back to the first corner, plus its corners as points. */
function draftData(points: readonly LonLat[], pointer: LonLat | null): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = points.map((p, i) => ({
    type: 'Feature',
    properties: { kind: 'corner', first: i === 0 ? 1 : 0 },
    geometry: { type: 'Point', coordinates: p },
  }));
  const path = pointer ? [...points, pointer] : [...points];
  if (path.length >= 2) {
    features.push({
      type: 'Feature',
      properties: { kind: 'line' },
      geometry: {
        type: 'LineString',
        coordinates: path.length >= 3 ? [...path, path[0]!] : path,
      },
    });
  }
  if (path.length >= 3) {
    features.push({
      type: 'Feature',
      properties: { kind: 'fill' },
      geometry: { type: 'Polygon', coordinates: [[...path, path[0]!]] },
    });
  }
  return { type: 'FeatureCollection', features };
}

function ensureLayers(map: maplibregl.Map): boolean {
  if (!isMapStyleReady(map)) return false;
  if (!map.getSource(SRC)) map.addSource(SRC, { type: 'geojson', data: EMPTY });
  if (!map.getLayer(FILL_LAYER)) {
    map.addLayer({
      id: FILL_LAYER,
      type: 'fill',
      source: SRC,
      filter: ['==', ['get', 'kind'], 'fill'],
      paint: { 'fill-color': CLAY, 'fill-opacity': 0.22 },
    });
  }
  if (!map.getLayer(LINE_LAYER)) {
    map.addLayer({
      id: LINE_LAYER,
      type: 'line',
      source: SRC,
      filter: ['==', ['get', 'kind'], 'line'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': CLAY, 'line-width': 2, 'line-dasharray': [2, 1.5] },
    });
  }
  if (!map.getLayer(POINT_LAYER)) {
    map.addLayer({
      id: POINT_LAYER,
      type: 'circle',
      source: SRC,
      filter: ['==', ['get', 'kind'], 'corner'],
      paint: {
        'circle-radius': ['case', ['==', ['get', 'first'], 1], 6, 4],
        'circle-color': '#ffffff',
        'circle-stroke-color': CLAY,
        'circle-stroke-width': 2,
      },
    });
  }
  return true;
}

function raise(map: maplibregl.Map): void {
  for (const id of [FILL_LAYER, LINE_LAYER, POINT_LAYER]) {
    if (map.getLayer(id)) map.moveLayer(id);
  }
}

export function attachBuildingDraw(map: maplibregl.Map): () => void {
  let points: LonLat[] = [];

  const paint = (pointer: LonLat | null) => {
    if (!ensureLayers(map)) {
      map.once('idle', onStyleLoad);
      return;
    }
    (map.getSource(SRC) as maplibregl.GeoJSONSource | undefined)?.setData(
      buildingDraw.peek() ? draftData(points, pointer) : EMPTY,
    );
    raise(map);
  };

  const onStyleLoad = () => paint(null);
  map.on('style.load', onStyleLoad);

  const finish = () => {
    if (points.length === 0) return;
    if (finishBuildingDraw(points)) {
      points = [];
    }
    // A footprint that was refused stays on the map so the user can take a corner back and try again.
    paint(null);
  };

  const onClick = (e: maplibregl.MapMouseEvent) => {
    if (!buildingDraw.peek()) return;
    buildingDrawError.value = null;
    const first = points[0];
    if (first && points.length >= 3) {
      const a = map.project(first);
      if (Math.hypot(a.x - e.point.x, a.y - e.point.y) <= CLOSE_RADIUS_PX) {
        finish();
        return;
      }
    }
    points.push([e.lngLat.lng, e.lngLat.lat]);
    paint(null);
  };

  const onDblClick = (e: maplibregl.MapMouseEvent) => {
    if (!buildingDraw.peek()) return;
    e.preventDefault();
    finish();
  };

  const onMove = (e: maplibregl.MapMouseEvent) => {
    if (!buildingDraw.peek() || points.length === 0) return;
    paint([e.lngLat.lng, e.lngLat.lat]);
  };

  const onKey = (e: KeyboardEvent) => {
    if (!buildingDraw.peek()) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape') {
      buildingDraw.value = null;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      finish();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      points.pop();
      buildingDrawError.value = null;
      paint(null);
    }
  };

  map.on('click', onClick);
  map.on('dblclick', onDblClick);
  map.on('mousemove', onMove);
  window.addEventListener('keydown', onKey);

  const disposeDrawing = effect(() => {
    const drawing = buildingDraw.value !== null;
    const canvas = map.getCanvas();
    canvas.style.cursor = drawing ? 'crosshair' : '';
    canvas.title = drawing ? t('editsDrawHint') : '';
    if (drawing) {
      map.doubleClickZoom.disable();
    } else {
      map.doubleClickZoom.enable();
      points = [];
      untracked(() => paint(null));
    }
  });

  return () => {
    disposeDrawing();
    map.off('style.load', onStyleLoad);
    map.off('click', onClick);
    map.off('dblclick', onDblClick);
    map.off('mousemove', onMove);
    window.removeEventListener('keydown', onKey);
    for (const id of [POINT_LAYER, LINE_LAYER, FILL_LAYER]) {
      if (map.getLayer(id)) map.removeLayer(id);
    }
    if (map.getSource(SRC)) map.removeSource(SRC);
  };
}
