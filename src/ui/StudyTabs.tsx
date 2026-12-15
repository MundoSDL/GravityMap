// src/ui/StudyTabs.tsx
// The right panel of the three-column workspace (Phase 9): eight study tabs in a fixed order.
// Built tools stay mounted when their tab is hidden, so their map overlays and state survive a
// tab switch. Tabs whose tools are not built yet say what is coming.
import type { ComponentChildren, ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../i18n/index';
import { siteBoundary, siteAreaInfo } from '../state/project';
import { siteModel, heightSourceStats } from '../data/site-loader';
import { countMappedBuildings } from '../model/placed-model';
import { formatJtmCoords, isLocationInJordan } from '../geo/jordan';
import { BuildingEditsCard } from './BuildingEdits';
import { BuildingInspectorCard } from './BuildingInspector';
import { StylePanel } from './StylePanel';
import { DiagramPresets } from './DiagramPresets';
import { TerrainPanel } from './TerrainPanel';
import { SunStudyPanel } from './SunStudyPanel';
import { WindRosePanel } from './WindRosePanel';
import { openExportDialog } from './export-dialog-state';
import { LazyPanel } from './LazyPanel';
import { SavedViewsPanel, ViewsPanel } from './ViewsPanel';
import { ExplodePanel } from './ExplodePanel';
import { SectionPanel } from './SectionPanel';
import { followExplodeTab } from './explode-tab';
import {
  openToolRequest,
  PLANNED_TABS,
  STUDY_TABS,
  studyTab,
  type StudyTabId,
} from './workspace-state';

const loadMetricsPanel = () => import('./analysis/MetricsPanel').then((m) => m.MetricsPanel);
const loadFacadePanel = () =>
  import('./analysis/FacadeRadiationPanel').then((m) => m.FacadeRadiationPanel);
const loadSkyViewPanel = () => import('./analysis/SkyViewPanel').then((m) => m.SkyViewPanel);
const loadNoisePanel = () => import('./analysis/NoisePanel').then((m) => m.NoisePanel);
const loadThermalPanel = () =>
  import('./analysis/ThermalComfortPanel').then((m) => m.ThermalComfortPanel);
const loadClimatePanel = () => import('./analysis/ClimatePanel').then((m) => m.ClimatePanel);
const loadWalkshedPanel = () => import('./analysis/WalkshedPanel').then((m) => m.WalkshedPanel);
const loadShadePanel = () =>
  import('./analysis/ShadeComparePanel').then((m) => m.ShadeComparePanel);
const loadFabricatePanel = () => import('./FabricatePanel').then((m) => m.FabricatePanel);

/** A Phase 10 tool: closed at first; its code loads the first time it is opened. */
function ToolSection({
  id,
  title,
  load,
}: {
  id: string;
  title: TranslationKey;
  load: () => Promise<ComponentType>;
}) {
  const [opened, setOpened] = useState(false);
  const ref = useRef<HTMLDetailsElement>(null);
  const request = openToolRequest.value;
  useEffect(() => {
    if (request?.id !== id || !ref.current) return;
    ref.current.open = true;
    setOpened(true);
    ref.current.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [request?.n]);
  return (
    <details
      ref={ref}
      class="panel-section tool-section"
      data-testid={`tool-${id}`}
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open) setOpened(true);
      }}
    >
      <summary class="section-title">{t(title)}</summary>
      <LazyPanel active={opened} load={load} testId={`tool-${id}-panel`} />
    </details>
  );
}

const TAB_LABEL: Record<StudyTabId, TranslationKey> = {
  diagrams: 'tabDiagrams',
  analysis: 'tabAnalysis',
  metrics: 'tabMetrics',
  section: 'tabSection',
  explode: 'tabExplode',
  views: 'tabViews',
  fabricate: 'tabFabricate',
  report: 'tabReport',
};

const PLANNED_TEXT: Partial<Record<StudyTabId, TranslationKey>> = {};

function Row({ label, children }: { label: TranslationKey; children: ComponentChildren }) {
  return (
    <div class="kv-row">
      <span class="kv-label">{t(label)}</span>
      {children}
    </div>
  );
}

function KeyFigures() {
  const model = siteModel.value;
  const stats = heightSourceStats.value;
  return (
    <div class="key-figures" data-testid="key-figures">
      <Row label="siteStatus">
        <span style={{ fontWeight: 500 }}>
          {model
            ? t('statusContextLoaded')
            : siteBoundary.value
              ? t('statusBoundaryDefined')
              : t('statusAwaitingBoundary')}
        </span>
      </Row>
      <Row label="siteArea">
        <span class="mono" style={{ fontWeight: 500 }}>
          {siteBoundary.value ? siteAreaInfo.value.primaryLabel : '0 m²'}
        </span>
      </Row>
      {model && (
        <>
          <Row label="buildingsCount">
            <span class="mono" style={{ fontWeight: 500 }}>
              {countMappedBuildings(model.layers.building)}
            </span>
          </Row>
          <Row label="roadsAndRailCount">
            <span class="mono" style={{ fontWeight: 500 }}>
              {model.layers.road.length + model.layers.rail.length}
            </span>
          </Row>
          <Row label="waterAndGreenCount">
            <span class="mono" style={{ fontWeight: 500 }}>
              {model.layers.water.length + model.layers.waterway.length + model.layers.green.length}
            </span>
          </Row>
          <Row label="metricOrigin">
            <span class="mono" style={{ fontSize: '11px', fontWeight: 500 }}>
              {model.origin.utmEpsg} ({model.origin.easting}E, {model.origin.northing}N)
            </span>
          </Row>
          {isLocationInJordan(model.origin.lat, model.origin.lon) && (
            <Row label="jordanCadastral">
              <span
                class="mono"
                data-testid="key-figures-jtm"
                style={{ fontSize: '11px', fontWeight: 500, color: 'var(--accent)' }}
              >
                EPSG:28193 ({formatJtmCoords(model.origin.lon, model.origin.lat)})
              </span>
            </Row>
          )}
          {stats.total > 0 && (
            <div class="key-figures-note">
              {t('siteLoadHeightMix')}: <strong>{stats.summaryText}</strong>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Section({ title, children }: { title: TranslationKey; children: ComponentChildren }) {
  return (
    <section class="panel-section">
      <h2 class="section-title">{t(title)}</h2>
      {children}
    </section>
  );
}

function TabPanel({ id, children }: { id: StudyTabId; children: ComponentChildren }) {
  return (
    <div
      role="tabpanel"
      id={`study-panel-${id}`}
      aria-labelledby={`study-tab-${id}`}
      data-testid={`study-panel-${id}`}
      hidden={studyTab.value !== id}
      class="study-panel"
    >
      {children}
    </div>
  );
}

export function StudyTabs() {
  const active = studyTab.value;
  useEffect(() => followExplodeTab(), []);

  const onKey = (e: KeyboardEvent) => {
    const i = STUDY_TABS.indexOf(active);
    let next: number;
    // Logical order: in Arabic the tab row runs right to left, so the arrows swap.
    const rtl = document.documentElement.dir === 'rtl';
    if (e.key === 'ArrowRight') next = i + (rtl ? -1 : 1);
    else if (e.key === 'ArrowLeft') next = i + (rtl ? 1 : -1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = STUDY_TABS.length - 1;
    else return;
    e.preventDefault();
    const tab = STUDY_TABS[(next + STUDY_TABS.length) % STUDY_TABS.length] ?? 'analysis';
    studyTab.value = tab;
    document.getElementById(`study-tab-${tab}`)?.focus();
  };

  return (
    <>
      <BuildingInspectorCard />
      <BuildingEditsCard />
      <div class="study-tabs" role="tablist" aria-label={t('studyTabsLabel')} onKeyDown={onKey}>
        {STUDY_TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`study-tab-${id}`}
            data-testid={`study-tab-${id}`}
            aria-selected={active === id}
            aria-controls={`study-panel-${id}`}
            tabIndex={active === id ? 0 : -1}
            class={PLANNED_TABS.includes(id) ? 'study-tab planned' : 'study-tab'}
            onClick={() => (studyTab.value = id)}
          >
            {t(TAB_LABEL[id])}
          </button>
        ))}
      </div>

      <TabPanel id="diagrams">
        <Section title="sectionDiagramPresets">
          <DiagramPresets />
        </Section>
        <Section title="sectionMapStyle">
          <StylePanel />
        </Section>
      </TabPanel>

      <TabPanel id="analysis">
        <Section title="sectionTerrain">
          <TerrainPanel />
        </Section>
        <Section title="sectionSunStudy">
          <SunStudyPanel />
        </Section>
        <Section title="sectionWindRose">
          <WindRosePanel />
        </Section>
        <ToolSection id="climate" title="sectionClimate" load={loadClimatePanel} />
        <ToolSection id="shade" title="sectionShadeCompare" load={loadShadePanel} />
        <ToolSection id="facade" title="sectionFacadeRadiation" load={loadFacadePanel} />
        <ToolSection id="sky-view" title="sectionSkyView" load={loadSkyViewPanel} />
        <ToolSection id="thermal" title="sectionThermalComfort" load={loadThermalPanel} />
        <ToolSection id="noise" title="sectionNoise" load={loadNoisePanel} />
        <ToolSection id="walkshed" title="sectionWalkshed" load={loadWalkshedPanel} />
      </TabPanel>

      <TabPanel id="metrics">
        <Section title="sectionDensity">
          <LazyPanel active={active === 'metrics'} load={loadMetricsPanel} testId="metrics-panel" />
        </Section>
        <Section title="sectionKeyFigures">
          <KeyFigures />
        </Section>
      </TabPanel>

      <TabPanel id="section">
        <SectionPanel />
      </TabPanel>

      <TabPanel id="explode">
        <ExplodePanel />
      </TabPanel>

      <TabPanel id="views">
        <Section title="sectionCameraPresets">
          <ViewsPanel />
        </Section>
        <Section title="sectionSavedViews">
          <SavedViewsPanel />
        </Section>
      </TabPanel>

      <TabPanel id="fabricate">
        <LazyPanel
          active={active === 'fabricate'}
          load={loadFabricatePanel}
          testId="fabricate-panel"
        />
      </TabPanel>

      {PLANNED_TABS.map((id) => (
        <TabPanel key={id} id={id}>
          <Section title={TAB_LABEL[id]}>
            <p class="planned-text">{t(PLANNED_TEXT[id] ?? 'plannedNote')}</p>
            <p class="planned-note">{t('plannedNote')}</p>
          </Section>
        </TabPanel>
      ))}

      <TabPanel id="report">
        <Section title={TAB_LABEL.report}>
          <p class="planned-text">{t('reportTabBody')}</p>
          <button
            type="button"
            class="btn-primary"
            data-testid="report-open-export-btn"
            onClick={openExportDialog}
          >
            {t('reportOpenBtn')}
          </button>
        </Section>
      </TabPanel>
    </>
  );
}
