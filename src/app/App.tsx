// src/app/App.tsx
import { useEffect } from 'preact/hooks';
import { OVERTURE_LATEST_RELEASE } from '../data/overture';
import type { GeocodingResult } from '../data/geocoder';
import {
  projectName,
  siteBoundary,
  siteAreaInfo,
  flyToLocation,
  hydrateProjectFromStorage,
} from '../state/project';
import { SearchBar } from '../ui/SearchBar';
import { DrawToolbar } from '../ui/DrawToolbar';
import { StatusBar } from '../ui/StatusBar';
import { MapView } from '../map/MapView';

export function App() {
  useEffect(() => {
    void hydrateProjectFromStorage();
  }, []);

  const handleSelectSearchResult = (result: GeocodingResult) => {
    flyToLocation(result.lon, result.lat, result.bbox, result.name);
  };

  return (
    <div class="app-shell">
      <header class="top-bar" role="banner">
        <div class="brand">
          <span>GravityMap</span>
          <span class="brand-badge">v0.1 · Phase 1</span>
          <span
            data-testid="project-name"
            style={{
              fontSize: '0.8rem',
              fontWeight: 500,
              color: 'var(--text-secondary)',
              marginLeft: '6px',
            }}
          >
            {projectName.value}
          </span>
        </div>

        <SearchBar onSelectResult={handleSelectSearchResult} />

        <div class="mono" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
          Overture: {OVERTURE_LATEST_RELEASE}
        </div>
      </header>

      <main class="workspace-grid">
        <aside class="panel-left" aria-label="Site and Layer Controls">
          <h2 class="section-title">1. Site Boundary</h2>
          <DrawToolbar />

          <div
            style={{
              marginTop: '20px',
              paddingTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <h2 class="section-title">2. Context Layers</h2>
            <p
              style={{
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
                marginBottom: '16px',
                lineHeight: 1.45,
              }}
            >
              Buildings, roads, water, green spaces, terrain contours, and official parcels
              (Phase 2).
            </p>

            <h2 class="section-title">3. Diagram Style</h2>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Architectural figure-ground, mono-line, soft context, height bands, and custom
              palettes (Phase 5).
            </p>
          </div>
        </aside>

        <section class="canvas-viewport" aria-label="Map and 3D Viewport">
          <MapView />
        </section>

        <aside class="panel-right" aria-label="Environmental Analysis and Key Figures">
          <h2 class="section-title">Key Figures</h2>
          <div
            style={{
              padding: '12px',
              borderRadius: '6px',
              background: 'var(--bg-muted)',
              border: '1px solid var(--border-subtle)',
              marginBottom: '16px',
              fontSize: '0.8rem',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                marginBottom: '6px',
              }}
            >
              <span style={{ color: 'var(--text-secondary)' }}>Site Status</span>
              <span style={{ fontWeight: 600 }}>
                {siteBoundary.value ? 'Boundary Defined' : 'Awaiting Boundary'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Area</span>
              <span class="mono" style={{ fontWeight: 600 }}>
                {siteBoundary.value ? siteAreaInfo.value.primaryLabel : '0 m²'}
              </span>
            </div>
          </div>

          <h2 class="section-title">Environmental Analysis</h2>
          <p
            style={{
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
              lineHeight: 1.45,
            }}
          >
            Solar path, shadow studies, accumulated sun-hours, elevation slope, and ERA5 wind rose
            (Phases 3–4).
          </p>
        </aside>
      </main>

      <StatusBar />
    </div>
  );
}
