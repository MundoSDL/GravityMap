// src/map/maplibre-worker.ts
import * as maplibregl from 'maplibre-gl';
// MapLibre v6 loads its Web Worker as a separate ES module resolved next to the main
// bundle file. Vite inlines the main module into our chunk, so that sibling file is
// never emitted; `?url` makes Vite copy it as a hashed asset under the Pages subpath.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

let configured = false;

/** Points MapLibre at the bundled worker module. Call before creating the first map. */
export function ensureMapLibreWorkerUrl(): void {
  if (configured) return;
  maplibregl.setWorkerUrl(new URL(workerUrl, document.baseURI).href);
  configured = true;
}
