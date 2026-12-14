// src/app/App.tsx
import { useEffect, useState } from 'preact/hooks';
import type { ComponentType } from 'preact';
import type { GeocodingResult } from '../data/geocoder';
import { projectName, flyToLocation, hydrateProjectFromStorage } from '../state/project';
import { importUserParcelsIntoSite } from '../data/site-loader';
import { startRoofColorSync } from '../data/roof-color-loader';
import { t } from '../i18n/index';
import { version as appVersion } from '../../package.json';
import { downloadCurrentProjectFile } from '../storage/project-file';
import { SearchBar } from '../ui/SearchBar';
import { DrawToolbar } from '../ui/DrawToolbar';
import { SiteLoadPanel } from '../ui/SiteLoadPanel';
import { StudyTabs } from '../ui/StudyTabs';
import { TopMenus } from '../ui/TopMenus';
import { DateTimePanel } from '../ui/DateTimePanel';
import { LayerList } from '../ui/LayerList';
import { ModelsSection } from '../ui/ModelsSection';
import { SketchSection } from '../ui/SketchSection';
import { HistoryToast, UndoRedoButtons } from '../ui/UndoRedo';
import { installHistoryShortcuts } from '../ui/history-actions';
import { startHistory } from '../state/history-domains';
import { installWelcomeGoto } from '../ui/sketch-actions';
import { startPlacedModelSync } from '../state/placed-models';
import { applyTheme, setTheme, theme } from '../ui/theme-state';
import {
  closeExportDialog,
  installExportDialogShortcut,
  isExportDialogOpen,
  openExportDialog,
} from '../ui/export-dialog-state';
import { LanguageSwitcher, ProjectAndHelpModals } from '../ui/ProjectAndHelpModals';
import { StatusBar } from '../ui/StatusBar';
import { SectionDrawer } from '../ui/SectionPanel';
import { AppNoticeBanner, showAppNotice } from '../ui/app-notice';
import { MapView } from '../map/MapView';
import { installTourOffer, tourMode } from '../ui/tour/tour-state';
import {
  inputsHidden,
  viewMode as viewModeSignal,
  type ViewMode,
} from '../ui/workspace-state';

export function App() {
  const viewMode = viewModeSignal.value;
  const setViewMode = (mode: ViewMode) => (viewModeSignal.value = mode);
  const [ThreeViewComponent, setThreeViewComponent] = useState<ComponentType | null>(null);
  const [ExportDialogComponent, setExportDialogComponent] = useState<ComponentType | null>(null);
  const exportDialogOpen = isExportDialogOpen.value;

  useEffect(() => {
    startHistory();
    void hydrateProjectFromStorage();
    startPlacedModelSync();
  }, []);
  useEffect(() => installHistoryShortcuts(), []);

  useEffect(() => installExportDialogShortcut(), []);
  useEffect(() => startRoofColorSync(), []);
  useEffect(() => applyTheme(theme.value), []);

  // The first-run tour is offered after the welcome screen and lazy-loaded when first needed.
  const tourActive = tourMode.value !== 'off';
  const [TourComponent, setTourComponent] = useState<ComponentType | null>(null);
  useEffect(() => installTourOffer(), []);
  // "Try it" on the What's new tab takes the visitor to the feature.
  useEffect(() => installWelcomeGoto(), []);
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

  return (
    <div class="app-shell">
      <header class="top-bar" role="banner">
        <div class="brand">
          <svg class="brand-mark" viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="10" cy="10" r="8.5" fill="none" stroke="var(--mark-clay)" stroke-width="1.5" />
            <circle cx="10" cy="10" r="5" fill="none" stroke="var(--mark-apricot)" stroke-width="1.5" />
            <circle cx="10" cy="10" r="1.8" fill="var(--fg)" />
          </svg>
          <span class="brand-name">GravityMap</span>
          <span class="brand-badge" title={t('brandSubtitle')}>
            {t('brandVersion', { version: appVersion })}
          </span>
          <span class="brand-place" data-testid="project-name" title={projectName.value}>
            {projectName.value}
          </span>
        </div>

        <TopMenus />

        <div class="top-bar-actions">
          <div
            role="group"
            aria-label={t('themeLabel')}
            class="segmented"
            data-testid="theme-switch"
          >
            {(['dark', 'light'] as const).map((id) => (
              <button
                key={id}
                type="button"
                data-testid={`theme-${id}-btn`}
                aria-pressed={theme.value === id}
                onClick={() => setTheme(id)}
              >
                {t(id === 'dark' ? 'themeDark' : 'themeLight')}
              </button>
            ))}
          </div>

          <div role="group" aria-label={t('viewModeLabel')} class="segmented">
            <button
              type="button"
              data-testid="view-mode-2d-btn"
              aria-pressed={viewMode === '2d'}
              onClick={() => setViewMode('2d')}
              title={`${t('view2D')} (2)`}
            >
              {t('view2D')}
            </button>
            <button
              type="button"
              data-testid="view-mode-3d-btn"
              aria-pressed={viewMode === '3d'}
              onClick={() => setViewMode('3d')}
              title={`${t('view3D')} (3)`}
            >
              {t('view3D')}
            </button>
          </div>

          <LanguageSwitcher />

          <UndoRedoButtons />

          <button
            type="button"
            class="btn-secondary"
            data-testid="save-project-btn"
            onClick={downloadCurrentProjectFile}
            title={t('saveTitle')}
          >
            {t('saveBtn')}
          </button>

          <button
            type="button"
            class="btn-primary"
            data-testid="open-export-dialog-btn"
            onClick={openExportDialog}
            title={`${t('exportBtn')} (Ctrl/Cmd + E)`}
          >
            {t('exportBtn')}
          </button>
        </div>
      </header>

      <main class={inputsHidden.value ? 'workspace-grid inputs-hidden' : 'workspace-grid'}>
        {inputsHidden.value && (
          <aside class="panel-rail" aria-label={t('sectionSite')} data-testid="inputs-rail">
            <button
              type="button"
              class="btn-secondary rail-open"
              data-testid="show-inputs-btn"
              aria-label={t('showInputs')}
              title={t('showInputs')}
              onClick={() => (inputsHidden.value = false)}
            >
              ›
            </button>
            <span class="rail-note">{t('inputsHiddenNote')}</span>
          </aside>
        )}
        <aside class="panel-left" aria-label={t('sectionSite')} hidden={inputsHidden.value}>
          <section class="panel-section">
            <h2 class="section-title">{t('sectionFindPlace')}</h2>
            <SearchBar onSelectResult={handleSelectSearchResult} />
          </section>
          <section class="panel-section">
            <h2 class="section-title">{t('sectionSite')}</h2>
            <DrawToolbar />
            <SiteLoadPanel />
          </section>
          <section class="panel-section">
            <h2 class="section-title">{t('sectionSketch')}</h2>
            <SketchSection />
          </section>
          <section class="panel-section">
            <h2 class="section-title">{t('sectionDateTime')}</h2>
            <DateTimePanel />
          </section>
          <section class="panel-section">
            <h2 class="section-title">{t('sectionLayers')}</h2>
            <LayerList />
          </section>
          <section class="panel-section">
            <h2 class="section-title">{t('sectionModels')}</h2>
            <ModelsSection />
          </section>
        </aside>

        <section class="canvas-viewport" aria-label={t('viewportLabel')}>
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
                    background: 'var(--bg-canvas)',
                    color: 'var(--muted)',
                  }}
                >
                  {t('loading3D')}
                </div>
              )}
            </div>
          )}
          <SectionDrawer />
        </section>

        <aside class="panel-right" aria-label={t('studyTabsLabel')}>
          <StudyTabs />
        </aside>
      </main>

      <StatusBar />
      <AppNoticeBanner />
      <HistoryToast />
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
