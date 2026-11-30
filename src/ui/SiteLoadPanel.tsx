// src/ui/SiteLoadPanel.tsx
import {
  CheckCircle2,
  CircleDot,
  Loader2,
  AlertCircle,
  DownloadCloud,
  XCircle,
  Eye,
  EyeOff,
  Building2,
  RotateCcw,
  Globe,
  FileUp,
} from 'lucide-preact';
import { useRef, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../i18n/index';
import {
  SATELLITE_PROVIDERS,
  satelliteProvider,
  satelliteVisible,
  setSatelliteProvider,
  toggleSatelliteImagery,
  type SatelliteProviderId,
} from '../map/satellite-layers';
import {
  abortSiteLoad,
  clearSiteContext,
  heightSourceStats,
  importUserParcelsIntoSite,
  isLoadingSite,
  layerVisibility,
  loadError,
  loadSiteForBoundary,
  loadSteps,
  parcelLoadStatus,
  siteModel,
  toggleLayerVisibility,
} from '../data/site-loader';
import type { LayerId } from '../model/types';
import { siteAreaInfo, siteBoundary } from '../state/project';

interface LayerToggleConfig {
  id: LayerId;
  labelKey: TranslationKey;
  swatchColor: string;
  getCount: (layers: Record<LayerId, GeoJSON.Feature[]>) => number;
}

const CONTEXT_LAYER_ITEMS: LayerToggleConfig[] = [
  {
    id: 'building',
    labelKey: 'layerBuildings',
    swatchColor: '#d6d1c7',
    getCount: (l) => l.building.length,
  },
  {
    id: 'road',
    labelKey: 'layerRoads',
    swatchColor: '#d4d4ce',
    getCount: (l) => l.road.length,
  },
  {
    id: 'rail',
    labelKey: 'layerRailways',
    swatchColor: '#71717a',
    getCount: (l) => l.rail.length,
  },
  {
    id: 'water',
    labelKey: 'layerWater',
    swatchColor: '#b8d8eb',
    getCount: (l) => l.water.length + l.waterway.length,
  },
  {
    id: 'green',
    labelKey: 'layerGreen',
    swatchColor: '#cde0c9',
    getCount: (l) => l.green.length,
  },
  {
    id: 'landuse',
    labelKey: 'layerLanduse',
    swatchColor: '#ebe7df',
    getCount: (l) => l.landuse.length,
  },
  {
    id: 'parcel',
    labelKey: 'layerParcels',
    swatchColor: '#9a3412',
    getCount: (l) => l.parcel.length,
  },
];

export function SiteLoadPanel() {
  const parcelFileInputRef = useRef<HTMLInputElement | null>(null);
  const [parcelImportNotice, setParcelImportNotice] = useState<string | null>(
    null,
  );
  const boundary = siteBoundary.value;
  const areaInfo = siteAreaInfo.value;
  const loading = isLoadingSite.value;
  const steps = loadSteps.value;
  const errorMsg = loadError.value;
  const model = siteModel.value;
  const visibility = layerVisibility.value;
  const stats = heightSourceStats.value;

  const canLoad = boundary !== null && !areaInfo.exceedsMaxLimit && !loading;

  const handleLoadClick = () => {
    if (!boundary || areaInfo.exceedsMaxLimit) return;
    void loadSiteForBoundary(boundary);
  };

  return (
    <div class="site-load-panel" data-testid="site-load-panel">
      {/* 1. Primary Load / Reset / Cancel CTA */}
      <div style={{ marginBottom: '10px' }}>
        {!loading ? (
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              data-testid="load-site-btn"
              disabled={!canLoad}
              onClick={handleLoadClick}
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '10px 12px',
                borderRadius: '6px',
                border: 'none',
                background: canLoad ? 'var(--accent)' : 'var(--bg-muted)',
                color: canLoad ? '#ffffff' : 'var(--text-muted)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: canLoad ? 'pointer' : 'not-allowed',
                transition: 'background 0.15s ease',
              }}
            >
              <DownloadCloud size={16} />
              <span>{model ? t('siteLoadReload') : t('siteLoadLoad')}</span>
            </button>
            {(model || steps.length > 0 || errorMsg) && (
              <button
                type="button"
                data-testid="reset-site-context-btn"
                onClick={() => clearSiteContext()}
                title={t('siteLoadResetTitle')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                  padding: '10px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <RotateCcw size={14} />
                <span>{t('commonReset')}</span>
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', gap: '8px' }}>
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 12px',
                borderRadius: '6px',
                background: 'var(--accent-subtle)',
                color: 'var(--accent)',
                border: '1px solid var(--accent)',
                fontSize: '0.8rem',
                fontWeight: 600,
              }}
            >
              <Loader2 size={15} class="spin-icon" />
              <span>{t('siteLoadLoading')}</span>
            </div>
            <button
              type="button"
              data-testid="cancel-load-btn"
              onClick={() => abortSiteLoad()}
              title={t('siteLoadCancelTitle')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '9px 10px',
                borderRadius: '6px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '0.78rem',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <XCircle size={14} />
              <span>{t('commonCancel')}</span>
            </button>
          </div>
        )}
      </div>

      {/* 1b. High-Res Aerial & Satellite Imagery Overlay Toggle + Provider Selector */}
      <div
        style={{
          marginBottom: '14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <button
          type="button"
          data-testid="toggle-satellite-btn"
          aria-pressed={satelliteVisible.value}
          onClick={() => toggleSatelliteImagery()}
          title={t('siteLoadSatelliteTitle')}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '7px 10px',
            borderRadius: '6px',
            border: satelliteVisible.value
              ? '1px solid var(--accent)'
              : '1px solid var(--border-subtle)',
            background: satelliteVisible.value
              ? 'var(--accent-subtle)'
              : 'var(--bg-surface)',
            color: satelliteVisible.value
              ? 'var(--accent)'
              : 'var(--text-primary)',
            fontSize: '0.76rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <Globe size={14} />
            <span>
              {SATELLITE_PROVIDERS[satelliteProvider.value]?.label ??
                t('siteLoadSatelliteFallback')}
            </span>
          </span>
          <span
            class="mono"
            style={{
              fontSize: '0.67rem',
              padding: '1px 6px',
              borderRadius: '999px',
              background: satelliteVisible.value
                ? 'var(--accent)'
                : 'var(--bg-muted)',
              color: satelliteVisible.value ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            {satelliteVisible.value ? t('commonOnUpper') : t('commonOffUpper')}
          </span>
        </button>

        {satelliteVisible.value && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px',
              padding: '5px 8px',
              borderRadius: '5px',
              background: 'var(--bg-muted)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.71rem',
            }}
          >
            <label
              htmlFor="satellite-provider-select"
              style={{ color: 'var(--text-secondary)', fontWeight: 600 }}
            >
              {t('siteLoadSourceLabel')}
            </label>
            <select
              id="satellite-provider-select"
              data-testid="satellite-provider-select"
              value={satelliteProvider.value}
              onChange={(e) =>
                setSatelliteProvider(
                  (e.currentTarget as HTMLSelectElement)
                    .value as SatelliteProviderId,
                )
              }
              style={{
                flex: 1,
                padding: '3px 6px',
                borderRadius: '4px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '0.71rem',
                fontWeight: 500,
              }}
            >
              {Object.values(SATELLITE_PROVIDERS).map((spec) => (
                <option key={spec.id} value={spec.id}>
                  {spec.label} ({spec.resolutionLabel})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Error Notice */}
      {errorMsg && (
        <div
          role="alert"
          data-testid="load-error-alert"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '8px',
            padding: '10px',
            borderRadius: '6px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: '0.76rem',
            lineHeight: 1.4,
            marginBottom: '14px',
          }}
        >
          <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 2. Step-by-Step Progress List */}
      {steps.length > 0 && (
        <div
          data-testid="load-steps-list"
          style={{
            padding: '10px 12px',
            borderRadius: '6px',
            background: 'var(--bg-muted)',
            border: '1px solid var(--border-subtle)',
            marginBottom: '16px',
          }}
        >
          <div
            style={{
              fontSize: '0.7rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--text-secondary)',
              marginBottom: '8px',
            }}
          >
            {t('siteLoadPipelineSteps')}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {steps.map((step) => {
              let icon = (
                <CircleDot
                  size={14}
                  style={{ color: 'var(--text-muted)', flexShrink: 0 }}
                />
              );
              if (step.status === 'loading') {
                icon = (
                  <Loader2
                    size={14}
                    style={{ color: 'var(--accent)', flexShrink: 0 }}
                  />
                );
              } else if (step.status === 'done') {
                icon = (
                  <CheckCircle2
                    size={14}
                    style={{ color: '#16a34a', flexShrink: 0 }}
                  />
                );
              } else if (step.status === 'error') {
                icon = (
                  <AlertCircle
                    size={14}
                    style={{ color: '#dc2626', flexShrink: 0 }}
                  />
                );
              }

              return (
                <div
                  key={step.stepId}
                  data-testid={`load-step-${step.stepId}`}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    fontSize: '0.78rem',
                  }}
                >
                  <div style={{ marginTop: '2px' }}>{icon}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: step.status === 'loading' ? 600 : 500,
                        color: 'var(--text-primary)',
                      }}
                    >
                      {step.label}
                    </div>
                    {step.detail && (
                      <div
                        class="mono"
                        style={{
                          fontSize: '0.7rem',
                          color:
                            step.status === 'error'
                              ? '#dc2626'
                              : 'var(--text-secondary)',
                          marginTop: '1px',
                        }}
                      >
                        {step.detail}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Context Layer Toggles */}
      {model && (
        <div
          data-testid="context-layer-toggles"
          style={{ marginBottom: '16px' }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '8px',
            }}
          >
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--text-secondary)',
              }}
            >
              {t('siteLoadLoadedLayers')}
            </span>
            <span
              class="mono"
              style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}
            >
              {model.origin.utmEpsg}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {CONTEXT_LAYER_ITEMS.map((item) => {
              const isVisible = visibility[item.id];
              const count = item.getCount(model.layers);
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`layer-toggle-${item.id}`}
                  aria-pressed={isVisible}
                  onClick={() => toggleLayerVisibility(item.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 8px',
                    borderRadius: '5px',
                    border: '1px solid var(--border-subtle)',
                    background: isVisible
                      ? 'var(--bg-surface)'
                      : 'var(--bg-muted)',
                    color: isVisible
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)',
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    {isVisible ? (
                      <Eye size={14} style={{ color: 'var(--text-secondary)' }} />
                    ) : (
                      <EyeOff size={14} style={{ color: 'var(--text-muted)' }} />
                    )}
                    <span
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '2px',
                        background: item.swatchColor,
                        border: '1px solid rgba(0,0,0,0.2)',
                        display: 'inline-block',
                      }}
                    />
                    <span style={{ fontWeight: isVisible ? 500 : 400 }}>
                      {t(item.labelKey)}
                    </span>
                  </span>
                  <span
                    class="mono"
                    data-testid={`layer-count-${item.id}`}
                    style={{
                      fontSize: '0.7rem',
                      padding: '1px 6px',
                      borderRadius: '999px',
                      background: 'var(--bg-muted)',
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Import Cadastral Parcels (.geojson / .dxf / Jordan DLS JTM EPSG:28193) */}
          <div style={{ marginTop: '8px' }}>
            <input
              ref={parcelFileInputRef}
              type="file"
              accept=".geojson,.json,.dxf"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = (e.currentTarget as HTMLInputElement).files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  const text =
                    typeof reader.result === 'string' ? reader.result : '';
                  const count = importUserParcelsIntoSite(text, file.name);
                  setParcelImportNotice(
                    count > 0
                      ? t('siteLoadParcelsImported', {
                          count,
                          file: file.name,
                        })
                      : t('siteLoadNoParcelsFound', { file: file.name }),
                  );
                };
                reader.readAsText(file);
                e.currentTarget.value = '';
              }}
            />
            <button
              type="button"
              data-testid="panel-import-parcels-btn"
              onClick={() => parcelFileInputRef.current?.click()}
              title={t('siteLoadImportParcelsTitle')}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '6px 8px',
                borderRadius: '5px',
                border: '1px dashed var(--border-strong)',
                background: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontSize: '0.73rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <FileUp size={13} />
              <span>{t('siteLoadImportParcelsBtn')}</span>
            </button>
            {parcelImportNotice && (
              <div
                class="mono"
                style={{
                  marginTop: '4px',
                  fontSize: '0.68rem',
                  color: 'var(--accent)',
                }}
              >
                {parcelImportNotice}
              </div>
            )}
            {parcelLoadStatus.value && (
              <div
                data-testid="parcel-wfs-status"
                class="mono"
                style={{
                  marginTop: '4px',
                  fontSize: '0.68rem',
                  color: 'var(--text-secondary)',
                }}
              >
                {t(parcelLoadStatus.value.key, parcelLoadStatus.value.params)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Height-Source Mix Summary (Section 5 requirement) */}
      {model && stats.total > 0 && (
        <div
          data-testid="height-source-summary"
          style={{
            padding: '10px 12px',
            borderRadius: '6px',
            background: 'var(--bg-muted)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '0.72rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--text-secondary)',
              marginBottom: '6px',
            }}
          >
            <Building2 size={13} />
            <span>{t('siteLoadHeightMix')}</span>
          </div>

          <div
            data-testid="height-source-summary-text"
            style={{
              fontSize: '0.76rem',
              fontWeight: 500,
              color: 'var(--text-primary)',
              marginBottom: '8px',
              lineHeight: 1.35,
            }}
          >
            {stats.summaryText}
          </div>

          {/* Stacked visual bar */}
          <div
            style={{
              display: 'flex',
              height: '6px',
              borderRadius: '3px',
              overflow: 'hidden',
              background: 'var(--border-subtle)',
              marginBottom: '6px',
            }}
          >
            {stats.measuredPct > 0 && (
              <div
                title={t('siteLoadMeasuredTitle', {
                  pct: stats.measuredPct,
                  count: stats.measuredCount,
                })}
                style={{
                  width: `${stats.measuredPct}%`,
                  background: '#16a34a',
                }}
              />
            )}
            {stats.floorsPct > 0 && (
              <div
                title={t('siteLoadFloorsTitle', {
                  pct: stats.floorsPct,
                  count: stats.floorsCount,
                })}
                style={{
                  width: `${stats.floorsPct}%`,
                  background: '#2563eb',
                }}
              />
            )}
            {stats.estimatedPct > 0 && (
              <div
                title={t('siteLoadEstimatedTitle', {
                  pct: stats.estimatedPct,
                  count: stats.estimatedCount,
                })}
                style={{
                  width: `${stats.estimatedPct}%`,
                  background: '#d97706',
                }}
              />
            )}
          </div>

          <div
            class="mono"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '0.67rem',
              color: 'var(--text-secondary)',
            }}
          >
            <span style={{ color: '#15803d' }}>● {t('siteLoadMeasuredLegend', { pct: stats.measuredPct })}</span>
            <span style={{ color: '#1d4ed8' }}>● {t('siteLoadFloorsLegend', { pct: stats.floorsPct })}</span>
            <span style={{ color: '#b45309' }}>● {t('siteLoadDefaultLegend', { pct: stats.estimatedPct })}</span>
          </div>
        </div>
      )}
    </div>
  );
}
