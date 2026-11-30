// src/map/rtl-text.ts
import * as maplibregl from 'maplibre-gl';
// Self-hosted (BSD-2-Clause) so Arabic/Hebrew labels shape correctly without a
// third-party CDN. `?url` makes Vite emit it as a hashed asset that resolves
// under the GitHub Pages subpath (`base: './'`).
// The package's "exports" map hides dist/; `@gravitymap/rtl-text-plugin` is an alias
// set in vite.config.ts that resolves the real install location of the dist build.
import rtlTextPluginUrl from '@gravitymap/rtl-text-plugin?url';

/**
 * Registers MapLibre's RTL text plugin once per page so Arabic street and
 * city names on the basemap render connected and right-to-left (QA B1).
 * Lazy: the plugin is only downloaded when a tile actually contains RTL text.
 */
export function ensureRtlTextPlugin(): void {
  if (maplibregl.getRTLTextPluginStatus() !== 'unavailable') {
    return;
  }
  const absoluteUrl = new URL(rtlTextPluginUrl, document.baseURI).href;
  maplibregl.setRTLTextPlugin(absoluteUrl, true).catch((err: unknown) => {
    console.warn(
      '[GravityMap] RTL text plugin failed to load; Arabic labels may render unshaped.',
      err,
    );
  });
}
