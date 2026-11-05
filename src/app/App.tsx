// src/app/App.tsx
import { DATA_SOURCES, getAttributionsForSources } from '../data/sources';
import { OVERTURE_LATEST_RELEASE } from '../data/overture';

export function App() {
  const activeAttributions = getAttributionsForSources(['openfreemap']);

  return (
    <div class="app-shell">
      <header class="top-bar" role="banner">
        <div class="brand">
          <span>GravityMap</span>
          <span class="brand-badge">v0.1 · Phase 0</span>
        </div>
        <div class="mono" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
          Overture Release: {OVERTURE_LATEST_RELEASE}
        </div>
      </header>

      <main class="workspace-grid">
        <aside class="panel-left" aria-label="Site and Layer Controls">
          <h2 class="section-title">1. Site Boundary</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '16px' }}>
            Draw a circle, rectangle, or polygon to define your architectural site boundary.
          </p>

          <h2 class="section-title">2. Context Layers</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '16px' }}>
            Buildings, roads, water, green spaces, terrain contours, and official parcels.
          </p>

          <h2 class="section-title">3. Diagram Style</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Architectural figure-ground, mono-line, soft context, height bands, and custom palettes.
          </p>
        </aside>

        <section class="canvas-viewport" aria-label="Map and 3D Viewport">
          <div style={{ textAlign: 'center', maxWidth: '420px', padding: '24px' }}>
            <h1 style={{ fontSize: '1.25rem', marginBottom: '8px', fontWeight: 600 }}>
              GravityMap Workspace Ready
            </h1>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Phase 0 setup complete. Verified {Object.keys(DATA_SOURCES).length} open data sources.
              Ready for Phase 1 (MapLibre 2D basemap, Photon/Nominatim search, and Terra Draw tools).
            </p>
          </div>
        </section>

        <aside class="panel-right" aria-label="Environmental Analysis and Key Figures">
          <h2 class="section-title">Environmental Analysis</h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '16px' }}>
            Solar path, shadow studies, accumulated sun-hours, elevation slope, and ERA5 wind rose.
          </p>
        </aside>
      </main>

      <footer class="status-bar" role="contentinfo">
        <span>Status: Ready</span>
        <span class="mono">0.0000° N, 0.0000° E</span>
        <span>{activeAttributions.join(' · ')}</span>
      </footer>
    </div>
  );
}
