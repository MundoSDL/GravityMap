// src/app/App.tsx
import { useEffect, useState } from 'preact/hooks';
import type { ComponentType } from 'preact';
import type { GeocodingResult } from '../data/geocoder';
import { formatJtmCoords, isLocationInJordan } from '../geo/jordan';
import {
  projectName,
  siteBoundary,
  siteAreaInfo,
  flyToLocation,
  hydrateProjectFromStorage,
} from '../state/project';
import {
  siteModel,
  heightSourceStats,
  clearSiteContext,
  importUserParcelsIntoSite,
} from '../data/site-loader';
import { t } from '../i18n/index';
import { resetStyleToDefault } from '../style/state';
import { SearchBar } from '../ui/SearchBar';
import { DrawToolbar } from '../ui/DrawToolbar';
import { SiteLoadPanel } from '../ui/SiteLoadPanel';
import { BuildingInspectorCard } from '../ui/BuildingInspector';
import { TerrainPanel } from '../ui/TerrainPanel';
import { SunStudyPanel } from '../ui/SunStudyPanel';
import { WindRosePanel } from '../ui/WindRosePanel';
import { StylePanel } from '../ui/StylePanel';
import {
  closeExportDialog,
  installExportDialogShortcut,
  isExportDialogOpen,
  openExportDialog,
} from '../ui/export-dialog-state';
import {
  LanguageSwitcher,
  ProjectAndHelpModals,
  openAboutModal,
  openProjectModal,
} from '../ui/ProjectAndHelpModals';
import { StatusBar } from '../ui/StatusBar';
import { AppNoticeBanner, showAppNotice } from '../ui/app-notice';
import { MapView } from '../map/MapView';
import { installTourOffer, tourMode } from '../ui/tour/tour-state';

export function App() {
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [ThreeViewComponent, setThreeViewComponent] = useState<ComponentType | null>(null);
  const [ExportDialogComponent, setExportDialogComponent] = useState<ComponentType | null>(null);
  const exportDialogOpen = isExportDialogOpen.value;

  useEffect(() => {
    void hydrateProjectFromStorage();
  }, []);

  useEffect(() => installExportDialogShortcut(), []);

  // The first-run tour is offered after the welcome screen and lazy-loaded when first needed.
  const tourActive = tourMode.value !== 'off';
  const [TourComponent, setTourComponent] = useState<ComponentType | null>(null);
  useEffect(() => installTourOffer(), []);
  useEffect(() => {
    if (tourActive && !TourComponent) {
      import('../ui/tour/Tour')
        .then((mod) => setTourComponent(() => mod.Tour))
        .catch((err: unknown) => {
          console.error('Failed to load the tour', err);
          tourMode.value = 'off';
        });
    }
  }, [tourActive, TourComponent]);

  // The export dialog (and the 2D/3D exporters it pulls in) is lazy-loaded on first open.
  useEffect(() => {
    if (exportDialogOpen && !ExportDialogComponent) {
      import('../ui/ExportDialog')
        .then((mod) => {
          setExportDialogComponent(() => mod.ExportDialog);
        })
        .catch((err: unknown) => {
          console.error('Failed to load the export dialog', err);
          closeExportDialog();
          showAppNotice('chunkLoadFailedExport');
        });
    }
  }, [exportDialogOpen, ExportDialogComponent]);

  useEffect(() => {
    if (viewMode === '3d' && !ThreeViewComponent) {
      import('../three/ThreeView')
        .then((mod) => {
          setThreeViewComponent(() => mod.ThreeView);
        })
        .catch((err: unknown) => {
          console.error('Failed to load the 3D view', err);
          setViewMode('2d');
          showAppNotice('chunkLoadFailed3d');
        });
    }
  }, [viewMode, ThreeViewComponent]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '2') {
        e.preventDefault();
        setViewMode('2d');
      } else if (e.key === '3') {
        e.preventDefault();
        setViewMode('3d');
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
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
          <span class="brand-badge" title={t('brandSubtitle')}>
            {t('brandVersion')}
          </span>
          <span
            data-testid="project-name"
            title={projectName.value}
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: '180px',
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

        <div class="top-bar-actions">
          {/* 2D Map / 3D Model View Switcher */}
          <div
            role="group"
            aria-label="Viewport Mode Switcher"
            style={{
              display: 'inline-flex',
              padding: '2px',
              borderRadius: '7px',
              background: 'var(--bg-muted)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <button
              type="button"
              data-testid="view-mode-2d-btn"
              aria-pressed={viewMode === '2d'}
              onClick={() => setViewMode('2d')}
              title="2D Map & Diagram Viewport (Shortcut: 2)"
              style={{
                padding: '4px 10px',
                borderRadius: '5px',
                border: 'none',
                background: viewMode === '2d' ? 'var(--accent)' : 'transparent',
                color: viewMode === '2d' ? '#ffffff' : 'var(--text-secondary)',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {t('view2D')}
            </button>
            <button
              type="button"
              data-testid="view-mode-3d-btn"
              aria-pressed={viewMode === '3d'}
              onClick={() => setViewMode('3d')}
              title="Interactive Three.js 3D Architectural Massing & Facade Viewport (Shortcut: 3)"
              style={{
                padding: '4px 10px',
                borderRadius: '5px',
                border: 'none',
                background: viewMode === '3d' ? 'var(--accent)' : 'transparent',
                color: viewMode === '3d' ? '#ffffff' : 'var(--text-secondary)',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {t('view3D')}
            </button>
          </div>

          <button
            type="button"
            data-testid="reset-site-and-style-btn"
            onClick={() => {
              clearSiteContext();
              resetStyleToDefault();
            }}
            title={t('resetSiteAndStyle')}
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.76rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <span>{t('resetShort')}</span>
          </button>

          <button
            type="button"
            data-testid="open-project-modal-btn"
            onClick={openProjectModal}
            title="Project File (.opensite.json), Cadastral Parcels & Local Cache"
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.76rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <span>{t('projectBtn')}</span>
          </button>

          <button
            type="button"
            data-testid="open-export-dialog-btn"
            onClick={openExportDialog}
            title="Export 2D CAD / Vector Diagram, 3D Models & 7-Page Site Report PDF (Ctrl/Cmd + E)"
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
            <span>{t('exportBtn')}</span>
          </button>

          <LanguageSwitcher />

          <button
            type="button"
            data-testid="open-about-modal-btn"
            onClick={openAboutModal}
            title={t('helpAboutBtn')}
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '50%',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.8rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ?
          </button>
        </div>
      </header>

      <main class="workspace-grid">
        <aside class="panel-left" aria-label="Site and Layer Controls">
          <h2 class="section-title">{t('section1SiteBoundary')}</h2>
          <DrawToolbar />

          <div
            style={{
              marginTop: '20px',
              paddingTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <h2 class="section-title">{t('section2ContextLayers')}</h2>
            <SiteLoadPanel />
          </div>

          <div
            style={{
              marginTop: '20px',
              paddingTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <h2 class="section-title">{t('section3StyleAndAtmosphere')}</h2>
            <StylePanel />
          </div>
        </aside>

        <section class="canvas-viewport" aria-label="Map and 3D Viewport">
          <div
            style={{
              width: '100%',
              height: '100%',
              display: viewMode === '2d' ? 'block' : 'none',
            }}
          >
            <MapView />
          </div>
          {viewMode === '3d' && (
            <div style={{ width: '100%', height: '100%' }}>
              {ThreeViewComponent ? (
                <ThreeViewComponent />
              ) : (
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: '#f5f4f0',
                    color: 'var(--text-secondary)',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                  }}
                >
                  Loading 3D Architectural Viewport...
                </div>
              )}
            </div>
          )}
        </section>

        <aside class="panel-right" aria-label="Environmental Analysis and Key Figures">
          <BuildingInspectorCard />

          <h2 class="section-title">{t('sectionKeyFigures')}</h2>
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
              <span style={{ color: 'var(--text-secondary)' }}>{t('siteStatus')}</span>
              <span style={{ fontWeight: 600 }}>
                {model
                  ? t('statusContextLoaded')
                  : siteBoundary.value
                    ? t('statusBoundaryDefined')
                    : t('statusAwaitingBoundary')}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>{t('siteArea')}</span>
              <span class="mono" style={{ fontWeight: 600 }}>
                {siteBoundary.value ? siteAreaInfo.value.primaryLabel : '0 m²'}
              </span>
            </div>
            {model && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>{t('buildingsCount')}</span>
                  <span class="mono" style={{ fontWeight: 600 }}>
                    {model.layers.building.length}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>{t('roadsAndRailCount')}</span>
                  <span class="mono" style={{ fontWeight: 600 }}>
                    {model.layers.road.length + model.layers.rail.length}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>{t('waterAndGreenCount')}</span>
                  <span class="mono" style={{ fontWeight: 600 }}>
                    {model.layers.water.length +
                      model.layers.waterway.length +
                      model.layers.green.length}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>{t('metricOrigin')}</span>
                  <span class="mono" style={{ fontSize: '0.72rem', fontWeight: 500 }}>
                    {model.origin.utmEpsg} ({model.origin.easting}E, {model.origin.northing}N)
                  </span>
                </div>
                {isLocationInJordan(model.origin.lat, model.origin.lon) && (
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>{t('jordanCadastral')}</span>
                    <span
                      class="mono"
                      data-testid="key-figures-jtm"
                      style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--accent)' }}
                    >
                      EPSG:28193 ({formatJtmCoords(model.origin.lon, model.origin.lat)})
                    </span>
                  </div>
                )}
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

          <h2 class="section-title">{t('sectionTerrain')}</h2>
          <TerrainPanel />

          <div
            style={{
              marginTop: '20px',
              paddingTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <h2 class="section-title">{t('sectionSunStudy')}</h2>
            <SunStudyPanel />
          </div>

          <div
            style={{
              marginTop: '20px',
              paddingTop: '16px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <h2 class="section-title">{t('sectionWindRose')}</h2>
            <WindRosePanel />
          </div>
        </aside>
      </main>

      <StatusBar />
      <AppNoticeBanner />
      {ExportDialogComponent && <ExportDialogComponent />}
      {tourActive && TourComponent && <TourComponent />}
      <ProjectAndHelpModals
        onImportParcelsContent={(content, filename) => {
          importUserParcelsIntoSite(content, filename);
        }}
      />
    </div>
  );
}
