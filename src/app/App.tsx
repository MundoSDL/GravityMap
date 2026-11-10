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
import { siteModel, heightSourceStats } from '../data/site-loader';
import { SearchBar } from '../ui/SearchBar';
import { DrawToolbar } from '../ui/DrawToolbar';
import { SiteLoadPanel } from '../ui/SiteLoadPanel';
import { BuildingInspectorCard } from '../ui/BuildingInspector';
import { TerrainPanel } from '../ui/TerrainPanel';
import { SunStudyPanel } from '../ui/SunStudyPanel';
import { WindRosePanel } from '../ui/WindRosePanel';
import { StylePanel } from '../ui/StylePanel';
import { ExportDialog, openExportDialog } from '../ui/ExportDialog';
import { StatusBar } from '../ui/StatusBar';
import { MapView } from '../map/MapView';

export function App() {
  useEffect(() => {
    void hydrateProjectFromStorage();
  }, []);

  const handleSelectSearchResult = (result: GeocodingResult) => {
    flyToLocation(result.lon, result.lat, result.bbox, result.name);
  };

  const model = siteModel.value;
  const stats = heightSourceStats.value;

  return (
    <div class="app-shell">
      <header class="top-bar" role="banner">
        <div class="brand">
          <span>GravityMap</span>
          <span class="brand-badge">v0.1 · Phase 5</span>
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

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            data-testid="open-export-dialog-btn"
            onClick={openExportDialog}
            title="Export 2D CAD / Vector Diagram (Ctrl/Cmd + E)"
            style={{
              padding: '6px 12px',
              borderRadius: '6px',
              border: '1px solid var(--accent)',
              background: 'var(--accent)',
              color: '#ffffff',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span>Export 2D (SVG · PDF · PNG · DXF)</span>
          </button>
          <div class="mono" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            Overture: {OVERTURE_LATEST_RELEASE}
          </div>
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
            <SiteLoadPanel />
          </div>

          <div
            style={{
              marginTop: '20px',
              paddingTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <h2 class="section-title">3. Diagram Style & Solar Atmosphere</h2>
            <StylePanel />
          </div>
        </aside>

        <section class="canvas-viewport" aria-label="Map and 3D Viewport">
          <MapView />
        </section>

        <aside class="panel-right" aria-label="Environmental Analysis and Key Figures">
          <BuildingInspectorCard />

          <h2 class="section-title">Key Figures</h2>
          <div
            style={{
              padding: '12px',
              borderRadius: '6px',
              background: 'var(--bg-muted)',
              border: '1px solid var(--border-subtle)',
              marginBottom: '16px',
              fontSize: '0.8rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Site Status</span>
              <span style={{ fontWeight: 600 }}>
                {model
                  ? 'Context Loaded'
                  : siteBoundary.value
                    ? 'Boundary Defined'
                    : 'Awaiting Boundary'}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Site Area</span>
              <span class="mono" style={{ fontWeight: 600 }}>
                {siteBoundary.value ? siteAreaInfo.value.primaryLabel : '0 m²'}
              </span>
            </div>
            {model && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Buildings (+100m)</span>
                  <span class="mono" style={{ fontWeight: 600 }}>
                    {model.layers.building.length}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Road / Rail Segments</span>
                  <span class="mono" style={{ fontWeight: 600 }}>
                    {model.layers.road.length + model.layers.rail.length}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Water / Green Areas</span>
                  <span class="mono" style={{ fontWeight: 600 }}>
                    {model.layers.water.length +
                      model.layers.waterway.length +
                      model.layers.green.length}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Metric Origin</span>
                  <span class="mono" style={{ fontSize: '0.72rem', fontWeight: 500 }}>
                    {model.origin.utmEpsg} ({model.origin.easting}E, {model.origin.northing}N)
                  </span>
                </div>
                {stats.total > 0 && (
                  <div
                    style={{
                      paddingTop: '6px',
                      marginTop: '2px',
                      borderTop: '1px solid var(--border-subtle)',
                      fontSize: '0.74rem',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Height Mix: <strong>{stats.summaryText}</strong>
                  </div>
                )}
              </>
            )}
          </div>

          <h2 class="section-title">Terrain, Contours & Slope</h2>
          <TerrainPanel />

          <div
            style={{
              marginTop: '20px',
              paddingTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <h2 class="section-title">Sun, Shadows & Solar Hours</h2>
            <SunStudyPanel />
          </div>

          <div
            style={{
              marginTop: '20px',
              paddingTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <h2 class="section-title">ERA5 Wind Rose</h2>
            <WindRosePanel />
          </div>
        </aside>
      </main>

      <StatusBar />
      <ExportDialog />
    </div>
  );
}
