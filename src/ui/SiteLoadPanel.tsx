// src/ui/SiteLoadPanel.tsx
import {
  CheckCircle2,
  CircleDot,
  Loader2,
  AlertCircle,
  DownloadCloud,
  XCircle,
  Building2,
  RotateCcw,
  FileUp,
} from 'lucide-preact';
import { useRef, useState } from 'preact/hooks';
import { t } from '../i18n/index';
import {
  SATELLITE_PROVIDERS,
  satelliteProvider,
  satelliteVisible,
  setSatelliteProvider,
  type SatelliteProviderId,
} from '../map/satellite-layers';
import {
  abortSiteLoad,
  clearSiteContext,
  heightSourceStats,
  importUserParcelsIntoSite,
  isLoadingSite,
  loadError,
  loadSiteForBoundary,
  loadSteps,
  parcelLoadStatus,
  siteModel,
} from '../data/site-loader';
import { siteAreaInfo, siteBoundary } from '../state/project';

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
              class="btn-primary site-load-btn"
              disabled={!canLoad}
              onClick={handleLoadClick}
            >
              <DownloadCloud size={16} />
              <span>{model ? t('siteLoadReload') : t('siteLoadLoad')}</span>
            </button>
            {(model || steps.length > 0 || errorMsg) && (
              <button
                type="button"
                data-testid="reset-site-context-btn"
                class="btn-secondary site-load-btn"
                onClick={() => clearSiteContext()}
                title={t('siteLoadResetTitle')}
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
                background: 'var(--field)',
                color: 'var(--fg)',
                border: '1px solid var(--line)',
                fontSize: '12px',
                fontWeight: 500,
              }}
            >
              <Loader2 size={15} class="spin-icon" />
              <span>{t('siteLoadLoading')}</span>
            </div>
            <button
              type="button"
              data-testid="cancel-load-btn"
              class="btn-secondary site-load-btn"
              onClick={() => abortSiteLoad()}
              title={t('siteLoadCancelTitle')}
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
              fontSize: '11px',
            }}
          >
            <label
              htmlFor="satellite-provider-select"
              style={{
                color: 'var(--text-secondary)',
                fontWeight: 500,
                flexShrink: 0,
              }}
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
              title={
                SATELLITE_PROVIDERS[satelliteProvider.value].label
              }
              style={{
                flex: 1,
                minWidth: 0,
                maxWidth: '100%',
                textOverflow: 'ellipsis',
                padding: '3px 6px',
                borderRadius: '4px',
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontSize: '11px',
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
            background: 'var(--danger-bg)',
            border: '1px solid var(--danger)',
            color: 'var(--danger)',
            fontSize: '12px',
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
              fontSize: '11px',
              fontWeight: 500,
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
                    style={{ color: 'var(--ok-text)', flexShrink: 0 }}
                  />
                );
              } else if (step.status === 'error') {
                icon = (
                  <AlertCircle
                    size={14}
                    style={{ color: 'var(--danger)', flexShrink: 0 }}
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
                    fontSize: '12px',
                  }}
                >
                  <div style={{ marginTop: '2px' }}>{icon}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: step.status === 'loading' ? 500 : 500,
                        color: 'var(--text-primary)',
                      }}
                    >
                      {step.label}
                    </div>
                    {step.detail && (
                      <div
                        class="mono"
                        style={{
                          fontSize: '11px',
                          color:
                            step.status === 'error'
                              ? 'var(--danger)'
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
          {/* Import Cadastral Parcels (.geojson / .dxf / Jordan DLS JTM EPSG:28193) */}
          <div>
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
                fontSize: '11px',
                fontWeight: 500,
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
                  fontSize: '11px',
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
                  fontSize: '11px',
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
              fontSize: '11px',
              fontWeight: 500,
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
              fontSize: '12px',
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
                  background: 'var(--ok)',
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
                  background: 'var(--fg)',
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
                  background: 'var(--warn)',
                }}
              />
            )}
          </div>

          <div
            class="mono"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '11px',
              color: 'var(--text-secondary)',
            }}
          >
            <span style={{ color: 'var(--ok-text)' }}>● {t('siteLoadMeasuredLegend', { pct: stats.measuredPct })}</span>
            <span style={{ color: 'var(--mark-text)' }}>● {t('siteLoadFloorsLegend', { pct: stats.floorsPct })}</span>
            <span style={{ color: 'var(--warn-text)' }}>● {t('siteLoadDefaultLegend', { pct: stats.estimatedPct })}</span>
          </div>
        </div>
      )}
    </div>
  );
}
