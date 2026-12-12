// src/map/sketch-layers.ts
// Sketch notes on the 2D map (v0.29.0): arrows, dashed sightlines, freehand lines and zones, each
// in its own colour with a label. While a tool is on, clicks place the corners (double-click,
// Enter or the panel's Finish ends it; Backspace takes a corner back; Esc cancels) and a freehand
// stroke follows the pointer while it is held down. With no tool on, a click picks a sketch; the
// picked one shows a handle on each corner to drag.
import { effect, untracked } from '@preact/signals';
import * as maplibregl from 'maplibre-gl';
import { t } from '../i18n/index';
import {
  arrowHead,
  closedRing,
  hasArrowHead,
  labelAnchor,
  sketchLines,
  type LonLat,
  type SketchKind,
} from '../model/sketch';
import {
  addFreehandSketch,
  cancelSketchDraft,
  colorForNew,
  finishSketchDraft,
  moveSketchPoint,
  removeSketch,
  selectedSketchId,
  sketchDraft,
  sketches,
  sketchesVisible,
  sketchTool,
} from '../state/sketches';
import { drawMode } from '../state/project';
import { isMapStyleReady } from '../style/solar-lighting';

const SRC = 'gm-sketches';
const DRAFT_SRC = 'gm-sketch-draft';
const FILL_LAYER = 'gm-sketch-fill';
const HIT_LAYER = 'gm-sketch-hit';
const LINE_LAYER = 'gm-sketch-line';
const DASH_LAYER = 'gm-sketch-dash';
const DRAFT_FILL = 'gm-sketch-draft-fill';
const DRAFT_LINE = 'gm-sketch-draft-line';
const DRAFT_HEAD = 'gm-sketch-draft-head';
const DRAFT_PTS = 'gm-sketch-draft-pts';
const SKETCH_LAYERS = [FILL_LAYER, HIT_LAYER, LINE_LAYER, DASH_LAYER];
const DRAFT_LAYERS = [DRAFT_FILL, DRAFT_LINE, DRAFT_HEAD, DRAFT_PTS];
/** Corner handles only for sketches with a sensible number of corners. */
const MAX_HANDLES = 60;
/** Pixels a freehand stroke must move before the next point is taken. */
const STROKE_STEP_PX = 3;

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function line(coords: LonLat[], props: Record<string, unknown>): GeoJSON.Feature<GeoJSON.LineString> {
  return { type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } };
}

function sketchData(selected: string | null, visible: boolean): GeoJSON.FeatureCollection {
  if (!visible) return EMPTY;
  const features: GeoJSON.Feature[] = [];
  for (const item of sketches.value) {
    const base = { id: item.id, color: item.color, selected: item.id === selected ? 1 : 0 };
    const { main, head } = sketchLines(item);
    if (item.kind === 'zone') {
      features.push({
        type: 'Feature',
        properties: { ...base, k: 'fill' },
        geometry: { type: 'Polygon', coordinates: [closedRing(item.points)] },
      });
    }
    features.push(line(main, { ...base, k: 'line', dash: item.kind === 'sightline' ? 1 : 0 }));
    if (head) features.push(line(head, { ...base, k: 'head', dash: 0 }));
  }
  return { type: 'FeatureCollection', features };
}

function draftData(kind: SketchKind | 'none', points: readonly LonLat[], pointer: LonLat | null): GeoJSON.FeatureCollection {
  if (kind === 'none' || points.length === 0) return EMPTY;
  const color = colorForNew(kind);
  const path: LonLat[] = pointer ? [...points, pointer] : [...points];
  // Corners are dots for clicked paths; a freehand stroke is just its line.
  const features: GeoJSON.Feature[] =
    kind === 'freehand'
      ? []
      : points.map((p, i) => ({
          type: 'Feature',
          properties: { k: 'pt', color, first: i === 0 ? 1 : 0 },
          geometry: { type: 'Point', coordinates: p },
        }));
  if (path.length >= 2) {
    features.push(
      line(kind === 'zone' && path.length >= 3 ? closedRing(path) : path, { k: 'line', color }),
    );
  }
  if (kind === 'zone' && path.length >= 3) {
    features.push({
      type: 'Feature',
      properties: { k: 'fill', color },
      geometry: { type: 'Polygon', coordinates: [closedRing(path)] },
    });
  }
  if (hasArrowHead(kind) && path.length >= 2) {
    const head = arrowHead(path);
    if (head) features.push(line(head, { k: 'head', color }));
  }
  return { type: 'FeatureCollection', features };
}

function ensureLayers(map: maplibregl.Map): boolean {
  if (!isMapStyleReady(map)) return false;
  if (!map.getSource(SRC)) map.addSource(SRC, { type: 'geojson', data: EMPTY });
  if (!map.getSource(DRAFT_SRC)) map.addSource(DRAFT_SRC, { type: 'geojson', data: EMPTY });
  const isK = (...ks: string[]) => ['in', ['get', 'k'], ['literal', ks]] as maplibregl.ExpressionSpecification;
  if (!map.getLayer(FILL_LAYER)) {
    map.addLayer({
      id: FILL_LAYER,
      type: 'fill',
      source: SRC,
      filter: isK('fill'),
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': ['case', ['==', ['get', 'selected'], 1], 0.34, 0.22],
      },
    });
  }
  if (!map.getLayer(HIT_LAYER)) {
    map.addLayer({
      id: HIT_LAYER,
      type: 'line',
      source: SRC,
      filter: isK('line'),
      paint: { 'line-color': '#000000', 'line-width': 16, 'line-opacity': 0 },
    });
  }
  if (!map.getLayer(LINE_LAYER)) {
    map.addLayer({
      id: LINE_LAYER,
      type: 'line',
      source: SRC,
      filter: ['all', isK('line', 'head'), ['==', ['get', 'dash'], 0]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['case', ['==', ['get', 'selected'], 1], 4.2, 2.8],
      },
    });
  }
  if (!map.getLayer(DASH_LAYER)) {
    map.addLayer({
      id: DASH_LAYER,
      type: 'line',
      source: SRC,
      filter: ['all', isK('line'), ['==', ['get', 'dash'], 1]],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['case', ['==', ['get', 'selected'], 1], 4.2, 2.8],
        'line-dasharray': [2.2, 1.6],
      },
    });
  }
  if (!map.getLayer(DRAFT_FILL)) {
    map.addLayer({
      id: DRAFT_FILL,
      type: 'fill',
      source: DRAFT_SRC,
      filter: isK('fill'),
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 },
    });
  }
  if (!map.getLayer(DRAFT_LINE)) {
    map.addLayer({
      id: DRAFT_LINE,
      type: 'line',
      source: DRAFT_SRC,
      filter: isK('line'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 2.4, 'line-dasharray': [2, 1.5] },
    });
  }
  if (!map.getLayer(DRAFT_HEAD)) {
    map.addLayer({
      id: DRAFT_HEAD,
      type: 'line',
      source: DRAFT_SRC,
      filter: isK('head'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 2.4 },
    });
  }
  if (!map.getLayer(DRAFT_PTS)) {
    map.addLayer({
      id: DRAFT_PTS,
      type: 'circle',
      source: DRAFT_SRC,
      filter: isK('pt'),
      paint: {
        'circle-radius': ['case', ['==', ['get', 'first'], 1], 5.5, 4],
        'circle-color': '#ffffff',
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 2,
      },
    });
  }
  return true;
}

function raise(map: maplibregl.Map): void {
  for (const id of [...SKETCH_LAYERS, ...DRAFT_LAYERS]) {
    if (map.getLayer(id)) map.moveLayer(id);
  }
}

/** The id of the sketch under a screen point, or null. Used so a click on a sketch does not also pick a building. */
export function sketchHitAt(map: maplibregl.Map, point: maplibregl.PointLike): string | null {
  const layers = [FILL_LAYER, HIT_LAYER].filter((id) => map.getLayer(id));
  if (layers.length === 0) return null;
  const id = map.queryRenderedFeatures(point, { layers })[0]?.properties?.id;
  return typeof id === 'string' ? id : null;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  const tag = el?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el?.isContentEditable);
}

export function attachSketchLayers(map: maplibregl.Map): () => void {
  const labels: maplibregl.Marker[] = [];
  const handles: maplibregl.Marker[] = [];
  let pointer: LonLat | null = null;
  let stroke: LonLat[] | null = null;

  const clearMarkers = (list: maplibregl.Marker[]) => {
    for (const m of list) m.remove();
    list.length = 0;
  };

  const setData = (id: string, data: GeoJSON.FeatureCollection) => {
    (map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(data);
  };

  const sync = () => {
    const list = sketches.value;
    const selected = selectedSketchId.value;
    const visible = sketchesVisible.value;
    const tool = sketchTool.value;
    clearMarkers(labels);
    clearMarkers(handles);
    if (!ensureLayers(map)) {
      map.once('idle', onStyleLoad);
      return;
    }
    setData(SRC, sketchData(selected, visible));
    raise(map);
    if (!visible) return;
    for (const item of list) {
      if (!item.label.trim()) continue;
      const el = document.createElement('div');
      el.className = item.id === selected ? 'gm-sketch-label on' : 'gm-sketch-label';
      el.textContent = item.label;
      el.style.borderColor = item.color;
      el.style.color = item.color;
      el.style.pointerEvents = tool === 'none' ? 'auto' : 'none';
      el.dataset.testid = `sketch-label-${item.id}`;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        selectedSketchId.value = item.id;
      });
      labels.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(labelAnchor(item)).addTo(map));
    }
    const item = tool === 'none' ? list.find((s) => s.id === selected) : undefined;
    if (item && item.points.length <= MAX_HANDLES) {
      item.points.forEach((p, i) => {
        const el = document.createElement('div');
        el.className = 'gm-sketch-handle';
        el.title = t('sketchHandleTitle');
        el.style.borderColor = item.color;
        el.dataset.testid = `sketch-handle-${i}`;
        const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(p).addTo(map);
        marker.on('dragend', () => {
          const ll = marker.getLngLat();
          moveSketchPoint(item.id, i, [ll.lng, ll.lat]);
        });
        handles.push(marker);
      });
    }
  };

  const disposeSync = effect(sync);
  function onStyleLoad(): void {
    untracked(() => {
      sync();
      paintDraft();
    });
  }
  map.on('style.load', onStyleLoad);

  const paintDraft = () => {
    if (!isMapStyleReady(map) || !map.getSource(DRAFT_SRC)) return;
    const tool = sketchTool.peek();
    const points = stroke ?? sketchDraft.peek();
    // A freehand stroke is drawn as a line while it is held down.
    const data = stroke
      ? draftData('freehand', stroke.length >= 2 ? stroke : [], null)
      : draftData(tool, points, tool === 'freehand' ? null : pointer);
    setData(DRAFT_SRC, data);
  };
  const disposeDraft = effect(() => {
    void sketchDraft.value;
    void sketchTool.value;
    untracked(paintDraft);
  });

  // --- Placing corners -----------------------------------------------------------------------
  const onClick = (e: maplibregl.MapMouseEvent) => {
    const tool = sketchTool.peek();
    if (tool === 'none') {
      // A click on empty map puts the picked sketch away.
      if (selectedSketchId.peek() && !sketchHitAt(map, e.point)) selectedSketchId.value = null;
      return;
    }
    if (tool === 'freehand') return;
    sketchDraft.value = [...sketchDraft.peek(), [e.lngLat.lng, e.lngLat.lat]];
  };

  const onDblClick = (e: maplibregl.MapMouseEvent) => {
    if (sketchTool.peek() === 'none') return;
    e.preventDefault();
    finishSketchDraft();
  };

  const onMove = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
    const tool = sketchTool.peek();
    if (tool === 'none') return;
    const here: LonLat = [e.lngLat.lng, e.lngLat.lat];
    if (stroke) {
      const last = stroke[stroke.length - 1]!;
      const a = map.project(last);
      if (Math.hypot(a.x - e.point.x, a.y - e.point.y) >= STROKE_STEP_PX) {
        stroke.push(here);
        paintDraft();
      }
      return;
    }
    pointer = here;
    if (tool !== 'freehand' && sketchDraft.peek().length > 0) paintDraft();
  };

  // --- Freehand ------------------------------------------------------------------------------
  const onDown = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
    if (sketchTool.peek() !== 'freehand') return;
    const oe = e.originalEvent as MouseEvent | TouchEvent;
    if ('button' in oe && oe.button !== 0) return;
    if ('touches' in oe && oe.touches.length > 1) {
      stroke = null;
      return;
    }
    stroke = [[e.lngLat.lng, e.lngLat.lat]];
  };
  const onUp = () => {
    if (!stroke) return;
    const done = stroke;
    stroke = null;
    addFreehandSketch(done);
    paintDraft();
  };

  // --- Picking -------------------------------------------------------------------------------
  const onPick = (e: maplibregl.MapLayerMouseEvent) => {
    if (sketchTool.peek() !== 'none') return;
    const id = e.features?.[0]?.properties?.id;
    if (typeof id === 'string') selectedSketchId.value = id;
  };
  const onEnter = () => {
    if (sketchTool.peek() === 'none') map.getCanvas().style.cursor = 'pointer';
  };
  const onLeave = () => {
    if (sketchTool.peek() === 'none') map.getCanvas().style.cursor = '';
  };

  const onKey = (e: KeyboardEvent) => {
    if (isTyping(e.target)) return;
    const tool = sketchTool.peek();
    if (tool === 'none') {
      const id = selectedSketchId.peek();
      if (id && (e.key === 'Delete' || e.key === 'Backspace')) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'BUTTON' || tag === 'A') return;
        e.preventDefault();
        removeSketch(id);
      } else if (id && e.key === 'Escape') {
        selectedSketchId.value = null;
      }
      return;
    }
    if (e.key === 'Escape') {
      if (stroke) stroke = null;
      if (sketchDraft.peek().length > 0) cancelSketchDraft();
      else sketchTool.value = 'none';
      paintDraft();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      finishSketchDraft();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      sketchDraft.value = sketchDraft.peek().slice(0, -1);
    }
  };

  map.on('click', onClick);
  map.on('dblclick', onDblClick);
  map.on('mousemove', onMove);
  map.on('touchmove', onMove);
  map.on('mousedown', onDown);
  map.on('touchstart', onDown);
  map.on('mouseup', onUp);
  map.on('touchend', onUp);
  map.on('click', HIT_LAYER, onPick);
  map.on('click', FILL_LAYER, onPick);
  for (const id of [HIT_LAYER, FILL_LAYER]) {
    map.on('mouseenter', id, onEnter);
    map.on('mouseleave', id, onLeave);
  }
  window.addEventListener('keydown', onKey);

  // The site-outline tools and the sketch tools do not run together.
  const disposeExclusive = effect(() => {
    if (drawMode.value !== 'static' && sketchTool.peek() !== 'none') {
      sketchTool.value = 'none';
      sketchDraft.value = [];
    }
  });

  // The cursor, double-click zoom and (for freehand) map dragging follow the tool.
  const disposeTool = effect(() => {
    const tool = sketchTool.value;
    const canvas = map.getCanvas();
    canvas.style.cursor = tool === 'none' ? '' : 'crosshair';
    if (tool === 'none') {
      map.doubleClickZoom.enable();
      map.dragPan.enable();
      stroke = null;
      pointer = null;
    } else {
      map.doubleClickZoom.disable();
      if (tool === 'freehand') map.dragPan.disable();
      else map.dragPan.enable();
    }
  });

  return () => {
    disposeSync();
    disposeDraft();
    disposeTool();
    disposeExclusive();
    clearMarkers(labels);
    clearMarkers(handles);
    map.off('style.load', onStyleLoad);
    map.off('click', onClick);
    map.off('dblclick', onDblClick);
    map.off('mousemove', onMove);
    map.off('touchmove', onMove);
    map.off('mousedown', onDown);
    map.off('touchstart', onDown);
    map.off('mouseup', onUp);
    map.off('touchend', onUp);
    map.off('click', HIT_LAYER, onPick);
    map.off('click', FILL_LAYER, onPick);
    for (const id of [HIT_LAYER, FILL_LAYER]) {
      map.off('mouseenter', id, onEnter);
      map.off('mouseleave', id, onLeave);
    }
    window.removeEventListener('keydown', onKey);
    map.doubleClickZoom.enable();
    map.dragPan.enable();
    for (const id of [...DRAFT_LAYERS, ...SKETCH_LAYERS]) {
      if (map.getLayer(id)) map.removeLayer(id);
    }
    for (const id of [SRC, DRAFT_SRC]) if (map.getSource(id)) map.removeSource(id);
  };
}
