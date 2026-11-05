// src/ui/TerrainPanel.tsx
import { Mountain, Layers, Sliders, Eye, EyeOff, Loader2, AlertCircle } from 'lucide-preact';
import {
  contourInterval,
  contoursVisible,
  hillshadeVisible,
  isLoadingTerrain,
  setContourInterval,
  slopeOverlayVisible,
  terrainError,
  terrainResult,
  toggleContours,
  toggleHillshade,
  toggleSlopeOverlay,
  type ContourIntervalM,
} from '../data/terrain-loader';
import { siteModel } from '../data/site-loader';

const CONTOUR_INTERVAL_OPTIONS: ContourIntervalM[] = [0.5, 1, 2, 5, 10];

const SLOPE_CLASSES = [
  { id: 'flat', label: '0–5° Flat', color: '#dcfce7', textColor: '#166534' },
  { id: 'gentle', label: '5–15° Gentle', color: '#fef08a', textColor: '#854d0e' },
  { id: 'moderate', label: '15–30° Moderate', color: '#fdba74', textColor: '#9a3412' },
  { id: 'steep', label: '>30° Steep', color: '#f87171', textColor: '#991b1b' },
] as const;

export function TerrainPanel() {
  const isHillshadeOn = hillshadeVisible.value;
  const isContoursOn = contoursVisible.value;
  const isSlopeOn = slopeOverlayVisible.value;
  const currentInterval = contourInterval.value;
  const loading = isLoadingTerrain.value;
  const errorMsg = terrainError.value;
  const result = terrainResult.value;
  const model = siteModel.value;

  const countContours = result?.contours.length ?? 0;
  const countIndexContours = result?.contours.filter((c) => c.properties.isIndex).length ?? 0;

  const handleIntervalChange = (val: ContourIntervalM) => {
    if (loading || val === currentInterval) return;
    void setContourInterval(val);
  };

  return (
    <div
      class="terrain-panel"
      data-testid="terrain-panel"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
    >
      {/* 1. Header with Status */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Mountain size={18} style={{ color: 'var(--accent)' }} />
          <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>Terrain & Topography</span>
        </div>
        {loading && (
          <div
            data-testid="terrain-loading-spinner"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.72rem',
              color: 'var(--accent)',
            }}
          >
            <Loader2 size={13} class="spin" />
            <span>Computing...</span>
          </div>
        )}
      </div>

      {/* Error alert banner */}
      {errorMsg && (
        <div
          data-testid="terrain-error-banner"
          style={{
            padding: '8px 10px',
            borderRadius: '6px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '0.75rem',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '6px',
          }}
        >
          <AlertCircle size={14} style={{ marginTop: '2px', flexShrink: 0 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 2. Terrain Layer Toggles Card */}
      <div
        style={{
          background: 'var(--bg-muted)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '6px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.74rem',
            fontWeight: 600,
            color: 'var(--text-secondary)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          <Layers size={13} />
          <span>Layer Toggles</span>
        </div>

        {/* Toggle 1: Terrarium Hillshade */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>AWS Terrarium Hillshade</span>
            </div>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              Subtle shading · Global coverage
            </span>
          </div>
          <button
            type="button"
            data-testid="toggle-hillshade-btn"
            onClick={toggleHillshade}
            aria-label={isHillshadeOn ? 'Hide Hillshade' : 'Show Hillshade'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 8px',
              borderRadius: '4px',
              border: `1px solid ${isHillshadeOn ? 'var(--accent)' : 'var(--border-subtle)'}`,
              background: isHillshadeOn ? 'var(--accent-subtle)' : 'var(--bg-surface)',
              color: isHillshadeOn ? 'var(--accent)' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '0.75rem',
              fontWeight: 500,
            }}
          >
            {isHillshadeOn ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{isHillshadeOn ? 'On' : 'Off'}</span>
          </button>
        </div>

        {/* Toggle 2: Elevation Contours */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '8px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span
                style={{
                  display: 'inline-block',
                  width: '12px',
                  height: '3px',
                  backgroundColor: '#8c6d46',
                  borderRadius: '1px',
                }}
              />
              <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>Elevation Contours</span>
              {countContours > 0 && (
                <span
                  data-testid="contour-count-badge"
                  class="brand-badge"
                  style={{ fontSize: '0.66rem', padding: '1px 5px' }}
                >
                  {countContours} lines
                </span>
              )}
            </div>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              {countIndexContours > 0
                ? `${countIndexContours} labeled index contours (${currentInterval * 5} m)`
                : `Interval: ${currentInterval} m`}
            </span>
          </div>
          <button
            type="button"
            data-testid="toggle-contours-btn"
            onClick={toggleContours}
            aria-label={isContoursOn ? 'Hide Contours' : 'Show Contours'}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 8px',
              borderRadius: '4px',
              border: `1px solid ${isContoursOn ? 'var(--accent)' : 'var(--border-subtle)'}`,
              background: isContoursOn ? 'var(--accent-subtle)' : 'var(--bg-surface)',
              color: isContoursOn ? 'var(--accent)' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '0.75rem',
              fontWeight: 500,
            }}
          >
            {isContoursOn ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{isContoursOn ? 'On' : 'Off'}</span>
          </button>
        </div>

        {/* Toggle 3: Slope Classes Overlay */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '8px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 500 }}>Slope Classification</span>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                Horn (1981) 4-class overlay
              </span>
            </div>
            <button
              type="button"
              data-testid="toggle-slope-btn"
              onClick={toggleSlopeOverlay}
              aria-label={isSlopeOn ? 'Hide Slope Overlay' : 'Show Slope Overlay'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 8px',
                borderRadius: '4px',
                border: `1px solid ${isSlopeOn ? 'var(--accent)' : 'var(--border-subtle)'}`,
                background: isSlopeOn ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                color: isSlopeOn ? 'var(--accent)' : 'var(--text-secondary)',
                cursor: 'pointer',
                fontSize: '0.75rem',
                fontWeight: 500,
              }}
            >
              {isSlopeOn ? <Eye size={13} /> : <EyeOff size={13} />}
              <span>{isSlopeOn ? 'On' : 'Off'}</span>
            </button>
          </div>

          {/* Color legend swatches */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '4px',
              marginTop: '4px',
            }}
          >
            {SLOPE_CLASSES.map((sc) => (
              <div
                key={sc.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '0.68rem',
                  color: 'var(--text-secondary)',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: '10px',
                    height: '10px',
                    borderRadius: '2px',
                    backgroundColor: sc.color,
                    border: '1px solid rgba(0,0,0,0.1)',
                  }}
                />
                <span>{sc.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. Contour Interval Selector */}
      <div
        style={{
          background: 'var(--bg-muted)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '6px',
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Sliders size={13} style={{ color: 'var(--text-secondary)' }} />
            <span
              style={{
                fontSize: '0.74rem',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Contour Interval
            </span>
          </div>
          <span class="mono" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
            {currentInterval} m
          </span>
        </div>

        {/* Segmented Button Group */}
        <div
          role="group"
          aria-label="Contour Interval Selector"
          style={{
            display: 'flex',
            borderRadius: '6px',
            border: '1px solid var(--border-subtle)',
            overflow: 'hidden',
            background: 'var(--bg-surface)',
          }}
        >
          {CONTOUR_INTERVAL_OPTIONS.map((interval) => {
            const isSelected = currentInterval === interval;
            return (
              <button
                key={interval}
                type="button"
                data-testid={`contour-interval-${interval}`}
                disabled={loading}
                onClick={() => handleIntervalChange(interval)}
                style={{
                  flex: 1,
                  padding: '6px 0',
                  border: 'none',
                  borderRight: interval !== 10 ? '1px solid var(--border-subtle)' : 'none',
                  background: isSelected ? 'var(--accent)' : 'transparent',
                  color: isSelected ? '#ffffff' : 'var(--text-primary)',
                  fontWeight: isSelected ? 600 : 400,
                  fontSize: '0.75rem',
                  fontFamily: 'var(--font-mono)',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  transition: 'background 0.15s ease',
                }}
              >
                {interval}m
              </button>
            );
          })}
        </div>

        <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
          Index contours bolded & labeled every 5th line ({currentInterval * 5} m).
        </div>
      </div>

      {/* 4. Terrain Statistics Card */}
      {result ? (
        <div
          data-testid="terrain-stats-card"
          style={{
            background: 'var(--bg-muted)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '6px',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span
              style={{
                fontSize: '0.74rem',
                fontWeight: 600,
                color: 'var(--text-secondary)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Terrain Statistics
            </span>
            <span class="mono" style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              Cell: {result.terrainGrid.cellSize_m}m
            </span>
          </div>

          {/* Metric Key-Value Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '6px 12px',
              fontSize: '0.78rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Min Elevation</span>
              <span class="mono" style={{ fontWeight: 600 }}>
                {result.terrainGrid.minElevation_m.toFixed(1)} m
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Max Elevation</span>
              <span class="mono" style={{ fontWeight: 600 }}>
                {result.terrainGrid.maxElevation_m.toFixed(1)} m
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Mean Elevation</span>
              <span class="mono" style={{ fontWeight: 600 }}>
                {result.terrainGrid.meanElevation_m.toFixed(1)} m
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Relief (ΔZ)</span>
              <span class="mono" style={{ fontWeight: 600 }}>
                {(result.terrainGrid.maxElevation_m - result.terrainGrid.minElevation_m).toFixed(1)}{' '}
                m
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gridColumn: 'span 2' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Mean Slope</span>
              <span class="mono" style={{ fontWeight: 600 }}>
                {result.terrainGrid.meanSlope_deg.toFixed(1)}°
              </span>
            </div>
          </div>

          {/* Slope Distribution Stacked Bar */}
          <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
              Slope Distribution:
            </span>
            <div
              data-testid="slope-distribution-bar"
              style={{
                display: 'flex',
                height: '10px',
                borderRadius: '4px',
                overflow: 'hidden',
                border: '1px solid rgba(0,0,0,0.1)',
                width: '100%',
              }}
            >
              <div
                title={`Flat 0–5°: ${result.slopeClassDistribution.flatPct.toFixed(1)}%`}
                style={{
                  width: `${result.slopeClassDistribution.flatPct}%`,
                  backgroundColor: '#dcfce7',
                }}
              />
              <div
                title={`Gentle 5–15°: ${result.slopeClassDistribution.gentlePct.toFixed(1)}%`}
                style={{
                  width: `${result.slopeClassDistribution.gentlePct}%`,
                  backgroundColor: '#fef08a',
                }}
              />
              <div
                title={`Moderate 15–30°: ${result.slopeClassDistribution.moderatePct.toFixed(1)}%`}
                style={{
                  width: `${result.slopeClassDistribution.moderatePct}%`,
                  backgroundColor: '#fdba74',
                }}
              />
              <div
                title={`Steep >30°: ${result.slopeClassDistribution.steepPct.toFixed(1)}%`}
                style={{
                  width: `${result.slopeClassDistribution.steepPct}%`,
                  backgroundColor: '#f87171',
                }}
              />
            </div>

            {/* Distribution Legend with Percentages */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: '2px',
                fontSize: '0.66rem',
                color: 'var(--text-secondary)',
                marginTop: '2px',
              }}
            >
              <div style={{ textAlign: 'center' }}>
                <span class="mono" style={{ fontWeight: 600, color: '#166534' }}>
                  {result.slopeClassDistribution.flatPct.toFixed(1)}%
                </span>
                <div>0–5°</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <span class="mono" style={{ fontWeight: 600, color: '#854d0e' }}>
                  {result.slopeClassDistribution.gentlePct.toFixed(1)}%
                </span>
                <div>5–15°</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <span class="mono" style={{ fontWeight: 600, color: '#9a3412' }}>
                  {result.slopeClassDistribution.moderatePct.toFixed(1)}%
                </span>
                <div>15–30°</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <span class="mono" style={{ fontWeight: 600, color: '#991b1b' }}>
                  {result.slopeClassDistribution.steepPct.toFixed(1)}%
                </span>
                <div>&gt;30°</div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          data-testid="terrain-empty-placeholder"
          style={{
            padding: '12px',
            borderRadius: '6px',
            background: 'var(--bg-muted)',
            border: '1px dashed var(--border-strong)',
            fontSize: '0.74rem',
            color: 'var(--text-secondary)',
            lineHeight: 1.45,
            textAlign: 'center',
          }}
        >
          {loading ? (
            <div
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}
            >
              <Loader2 size={18} class="spin" style={{ color: 'var(--accent)' }} />
              <span>Analyzing DEM elevation grid, contours &amp; slope...</span>
            </div>
          ) : model ? (
            <span>Terrain analysis queued or loading...</span>
          ) : (
            <span>
              Draw a site boundary and click <strong>Load Site</strong> to generate elevation
              contours, slope analysis, and 3D relief metrics.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
