// src/map/section-layers.ts
// Section lines on the 2D map (v0.14.0): each line in clay with its letters at the ends and
// short ticks showing which way the section looks. While drawing, two clicks set a new line.
import { effect, untracked } from '@preact/signals';
import * as maplibregl from 'maplibre-gl';
import { t } from '../i18n/index';
import {
  sectionDrawing,
  sectionLines,
  selectedSectionId,
  type LonLat,
  type SectionLine,
} from '../state/sections';
import { isMapStyleReady } from '../style/solar-lighting';
import { finishSectionLine } from '../ui/section-tab';
import { studyTab } from '../ui/workspace-state';

const SRC = 'gm-sections';
const DRAFT_SRC = 'gm-section-draft';
const LINE_LAYER = 'gm-sections-line';
const TICK_LAYER = 'gm-sections-look';
const HIT_LAYER = 'gm-sections-hit';
const DRAFT_LAYER = 'gm-section-draft-line';
const CLAY = '#c9572e';

/** The two short ticks at the ends of a line, pointing the way the section looks. */
function lookTicks(line: SectionLine): GeoJSON.Feature<GeoJSON.LineString>[] {
  const [ax, ay] = line.a;
  const [bx, by] = line.b;
  const kx = Math.cos((((ay + by) / 2) * Math.PI) / 180);
  // Work in a frame where a degree of longitude and latitude are the same length.
  const dx = (bx - ax) * kx;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len === 0) return [];
  const tick = Math.min(len * 0.08, 0.0004);
  // Left of a→b is (-dy, dx).
  const nx = ((-dy / len) * tick * line.look) / kx;
  const ny = (dx / len) * tick * line.look;
  return [line.a, line.b].map((p) => ({
    type: 'Feature',
    properties: { id: line.id },
    geometry: { type: 'LineString', coordinates: [p, [p[0] + nx, p[1] + ny]] },
  }));
}

function linesData(lines: readonly SectionLine[], selected: string | null): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const l of lines) {
    features.push({
      type: 'Feature',
      properties: { id: l.id, selected: l.id === selected ? 1 : 0, kind: 'line' },
      geometry: { type: 'LineString', coordinates: [l.a, l.b] },
    });
    for (const tk of lookTicks(l)) {
      tk.properties = { ...tk.properties, selected: l.id === selected ? 1 : 0, kind: 'tick' };
      features.push(tk);
    }
  }
  return { type: 'FeatureCollection', features };
}

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function ensureLayers(map: maplibregl.Map): boolean {
  if (!isMapStyleReady(map)) return false;
  if (!map.getSource(SRC)) map.addSource(SRC, { type: 'geojson', data: EMPTY });
  if (!map.getSource(DRAFT_SRC)) map.addSource(DRAFT_SRC, { type: 'geojson', data: EMPTY });
  if (!map.getLayer(HIT_LAYER)) {
    map.addLayer({
      id: HIT_LAYER,
      type: 'line',
      source: SRC,
      filter: ['==', ['get', 'kind'], 'line'],
      paint: { 'line-color': CLAY, 'line-width': 14, 'line-opacity': 0 },
    });
  }
  if (!map.getLayer(LINE_LAYER)) {
    map.addLayer({
      id: LINE_LAYER,
      type: 'line',
      source: SRC,
      filter: ['==', ['get', 'kind'], 'line'],
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': CLAY,
        'line-width': ['case', ['==', ['get', 'selected'], 1], 3, 1.8],
        'line-opacity': ['case', ['==', ['get', 'selected'], 1], 1, 0.75],
      },
    });
  }
  if (!map.getLayer(TICK_LAYER)) {
    map.addLayer({
      id: TICK_LAYER,
      type: 'line',
      source: SRC,
      filter: ['==', ['get', 'kind'], 'tick'],
      layout: { 'line-cap': 'butt' },
      paint: { 'line-color': CLAY, 'line-width': ['case', ['==', ['get', 'selected'], 1], 4, 3] },
    });
  }
  if (!map.getLayer(DRAFT_LAYER)) {
    map.addLayer({
      id: DRAFT_LAYER,
      type: 'line',
      source: DRAFT_SRC,
      paint: { 'line-color': CLAY, 'line-width': 2, 'line-dasharray': [2, 1.5] },
    });
  }
  return true;
}

function setData(map: maplibregl.Map, id: string, data: GeoJSON.FeatureCollection): void {
  const src = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  src?.setData(data);
}

function setVisible(map: maplibregl.Map, visible: boolean): void {
  for (const id of [HIT_LAYER, LINE_LAYER, TICK_LAYER, DRAFT_LAYER]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  }
}

/** Keeps the lines above the site layers. */
function raise(map: maplibregl.Map): void {
  for (const id of [HIT_LAYER, LINE_LAYER, TICK_LAYER, DRAFT_LAYER]) {
    if (map.getLayer(id)) map.moveLayer(id);
  }
}

function tagMarker(text: string, selected: boolean, onPick: () => void): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = selected ? 'section-tag on' : 'section-tag';
  el.textContent = text;
  el.dataset.testid = `section-tag-${text}`;
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onPick();
  });
  return el;
}

export function attachSectionLayers(map: maplibregl.Map): () => void {
  let markers: maplibregl.Marker[] = [];
  let draftStart: LonLat | null = null;

  const clearMarkers = () => {
    for (const m of markers) m.remove();
    markers = [];
  };

  const sync = () => {
    const lines = sectionLines.value;
    const selected = selectedSectionId.value;
    const shown = studyTab.value === 'section';
    void sectionDrawing.value;
    clearMarkers();
    if (!ensureLayers(map)) {
      map.once('idle', onStyleLoad);
      return;
    }
    setData(map, SRC, linesData(lines, selected));
    setVisible(map, shown);
    raise(map);
    if (!shown) return;
    for (const l of lines) {
      const pick = () => {
        selectedSectionId.value = l.id;
      };
      const on = l.id === selected;
      markers.push(
        new maplibregl.Marker({ element: tagMarker(l.tag, on, pick), anchor: 'center' }).setLngLat(l.a).addTo(map),
        new maplibregl.Marker({ element: tagMarker(`${l.tag}′`, on, pick), anchor: 'center' })
          .setLngLat(l.b)
          .addTo(map),
      );
    }
  };

  const onStyleLoad = () => untracked(sync);
  const disposeSync = effect(sync);
  map.on('style.load', onStyleLoad);

  // Drawing: first click sets A, the line follows the pointer, the second click sets A′.
  const resetDraft = () => {
    draftStart = null;
    if (map.getSource(DRAFT_SRC)) setData(map, DRAFT_SRC, EMPTY);
  };

  const onClick = (e: maplibregl.MapMouseEvent) => {
    if (!sectionDrawing.peek()) return;
    const p: LonLat = [e.lngLat.lng, e.lngLat.lat];
    if (!draftStart) {
      draftStart = p;
      return;
    }
    const start = draftStart;
    if (finishSectionLine(start, p)) resetDraft();
  };

  const onMove = (e: maplibregl.MapMouseEvent) => {
    if (!sectionDrawing.peek() || !draftStart) return;
    setData(map, DRAFT_SRC, {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: [draftStart, [e.lngLat.lng, e.lngLat.lat]] },
        },
      ],
    });
  };

  const onLineClick = (e: maplibregl.MapLayerMouseEvent) => {
    if (sectionDrawing.peek()) return;
    const id = e.features?.[0]?.properties?.id;
    if (typeof id === 'string') selectedSectionId.value = id;
  };
  const onLineEnter = () => {
    if (!sectionDrawing.peek()) map.getCanvas().style.cursor = 'pointer';
  };
  const onLineLeave = () => {
    if (!sectionDrawing.peek()) map.getCanvas().style.cursor = '';
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && sectionDrawing.peek()) sectionDrawing.value = false;
  };

  map.on('click', onClick);
  map.on('mousemove', onMove);
  map.on('click', HIT_LAYER, onLineClick);
  map.on('mouseenter', HIT_LAYER, onLineEnter);
  map.on('mouseleave', HIT_LAYER, onLineLeave);
  window.addEventListener('keydown', onKey);

  const disposeDrawing = effect(() => {
    const drawing = sectionDrawing.value;
    const canvas = map.getCanvas();
    canvas.style.cursor = drawing ? 'crosshair' : '';
    canvas.title = drawing ? t('sectionDrawHint') : '';
    if (drawing) map.doubleClickZoom.disable();
    else {
      map.doubleClickZoom.enable();
      resetDraft();
    }
  });

  return () => {
    disposeSync();
    disposeDrawing();
    clearMarkers();
    map.off('style.load', onStyleLoad);
    map.off('click', onClick);
    map.off('mousemove', onMove);
    map.off('click', HIT_LAYER, onLineClick);
    map.off('mouseenter', HIT_LAYER, onLineEnter);
    map.off('mouseleave', HIT_LAYER, onLineLeave);
    window.removeEventListener('keydown', onKey);
  };
}
