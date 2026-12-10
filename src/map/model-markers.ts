// src/map/model-markers.ts
// A round handle on the 2D map for each model placed on the site (v0.20.0): drag it to move the
// model, click it to open the model's controls.
import { effect } from '@preact/signals';
import * as maplibregl from 'maplibre-gl';
import { currentLocale, t } from '../i18n/index';
import { placedModels, selectedModelId, updatePlacedModel } from '../state/placed-models';

export function attachModelMarkers(map: maplibregl.Map): () => void {
  const markers = new Map<string, { marker: maplibregl.Marker; el: HTMLButtonElement }>();

  const dispose = effect(() => {
    const list = placedModels.value;
    const selected = selectedModelId.value;
    void currentLocale.value;
    const ids = new Set(list.map((m) => m.id));
    for (const [id, entry] of markers) {
      if (ids.has(id)) continue;
      entry.marker.remove();
      markers.delete(id);
    }
    for (const meta of list) {
      let entry = markers.get(meta.id);
      if (!entry) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'gm-model-handle';
        el.dataset.testid = `model-handle-${meta.id}`;
        el.setAttribute('data-testid', `model-handle-${meta.id}`);
        el.textContent = '3D';
        const marker = new maplibregl.Marker({ element: el, draggable: true })
          .setLngLat([meta.lon, meta.lat])
          .addTo(map);
        const id = meta.id;
        marker.on('dragend', () => {
          const ll = marker.getLngLat();
          updatePlacedModel(id, { lon: ll.lng, lat: ll.lat });
          selectedModelId.value = id;
        });
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          selectedModelId.value = id;
        });
        entry = { marker, el };
        markers.set(meta.id, entry);
      } else {
        const ll = entry.marker.getLngLat();
        if (ll.lng !== meta.lon || ll.lat !== meta.lat)
          entry.marker.setLngLat([meta.lon, meta.lat]);
      }
      const label = t('modelHandleLabel', { name: meta.name });
      entry.el.title = label;
      entry.el.setAttribute('aria-label', label);
      entry.el.classList.toggle('on', meta.id === selected);
    }
  });

  return () => {
    dispose();
    for (const { marker } of markers.values()) marker.remove();
    markers.clear();
  };
}
