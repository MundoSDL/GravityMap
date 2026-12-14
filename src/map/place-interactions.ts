// src/map/place-interactions.ts
// Clicking a facility, business or utility dot (v0.10.0) shows its name and category.
import * as maplibregl from 'maplibre-gl';
import { t, type TranslationKey } from '../i18n/index';
import { sectionDrawing } from '../state/sections';
import { sketchTool } from '../state/sketches';
import { sketchHitAt } from './sketch-layers';
import { tileNames } from '../state/tile-layers';
import { TILE_LAYERS, isTileLayerId, tileMapLayerIds, type TileLayerId } from './tile-layers';

/** The dot layers of every place category, whether drawn yet or not. */
const POINT_LAYERS = TILE_LAYERS.filter((d) => d.source === 'places').flatMap((d) =>
  d.parts.flatMap((p, i) => (p.kind === 'point' || p.kind === 'line' ? [tileMapLayerIds(d.id)[i]!] : [])),
);

function drawnPointLayers(map: maplibregl.Map): string[] {
  return POINT_LAYERS.filter((id) => {
    if (!map.getLayer(id)) return false;
    return map.getLayoutProperty(id, 'visibility') !== 'none';
  });
}

/** `dental_clinic` → `Dental clinic`. */
export function humanizeKind(kind: unknown): string {
  if (typeof kind !== 'string' || !kind) return '';
  const words = kind.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function categoryName(cat: TileLayerId): string {
  return tileNames.value[cat] ?? t(`tile.${cat}` as TranslationKey);
}

export function attachPlaceInteractions(map: maplibregl.Map): () => void {
  const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true, maxWidth: '240px' });

  const featureAt = (point: maplibregl.Point) => {
    const layers = drawnPointLayers(map);
    if (layers.length === 0) return null;
    return map.queryRenderedFeatures(point, { layers })[0] ?? null;
  };

  const onMove = (e: maplibregl.MapMouseEvent) => {
    const hit = featureAt(e.point);
    if (hit) map.getCanvas().style.cursor = 'pointer';
    else if (map.getCanvas().style.cursor === 'pointer' && drawnPointLayers(map).length > 0) {
      map.getCanvas().style.cursor = '';
    }
  };

  const onClick = (e: maplibregl.MapMouseEvent) => {
    if (sectionDrawing.peek()) return;
    if (sketchTool.peek() !== 'none' || sketchHitAt(map, e.point)) return;
    const hit = featureAt(e.point);
    if (!hit) return;
    const p = (hit.properties ?? {}) as Record<string, unknown>;
    if (!isTileLayerId(p.cat)) return;
    // Built from text nodes, so a name from the data can never be read as markup.
    const box = document.createElement('div');
    box.className = 'place-popup';
    box.dataset.testid = 'place-popup';
    const title = document.createElement('strong');
    title.textContent = typeof p.name === 'string' && p.name ? p.name : categoryName(p.cat);
    const detail = document.createElement('div');
    detail.className = 'place-popup-kind';
    const kind = humanizeKind(p.kind);
    detail.textContent = kind ? `${categoryName(p.cat)} · ${kind}` : categoryName(p.cat);
    box.append(title, detail);
    popup.setLngLat(e.lngLat).setDOMContent(box).addTo(map);
  };

  map.on('mousemove', onMove);
  map.on('click', onClick);
  return () => {
    map.off('mousemove', onMove);
    map.off('click', onClick);
    popup.remove();
  };
}
