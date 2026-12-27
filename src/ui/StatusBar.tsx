// src/ui/StatusBar.tsx
import { getAttributionsForSources } from '../data/sources';
import { useEffect } from 'preact/hooks';
import { signal } from '@preact/signals';
import { OVERTURE_LATEST_RELEASE, listOvertureReleases } from '../data/overture';
import { currentLocale, t, type TranslationKey } from '../i18n';
import { legalUrl } from '../privacy/legal-links';
import { heightSourceStats, siteModel } from '../data/site-loader';
import { countMappedBuildings } from '../model/placed-model';
import { SATELLITE_PROVIDERS, satelliteProvider, satelliteVisible } from '../map/satellite-layers';
import { formatJtmCoords, isLocationInJordan } from '../geo/jordan';
import type { DrawModeId } from '../storage/projects';
import { explodeActive, explodeGap } from '../state/explode';
import { activeViewPreset } from '../state/views';
import { cursorElevation } from '../state/map-terrain';
import { terrainShown } from '../map/map-terrain';
import { drawMode, siteBoundary, siteAreaM2, cursorCoords, basemapStyle } from '../state/project';

const VIEW_LABELS: Record<string, TranslationKey> = {
  free: 'viewPresetFree',
  axonometric: 'viewPresetAxo',
  'one-point': 'viewPresetOnePoint',
  'two-point': 'viewPresetTwoPoint',
};

const MODE_LABELS: Record<DrawModeId, TranslationKey> = {
  static: 'modeNavigate',
  select: 'drawToolSelect',
  polygon: 'drawToolPolygon',
  rectangle: 'drawToolRectangle',
  circle: 'drawToolCircle',
};

function formatCoordinates(coords: { lon: number; lat: number } | null): string {
  if (!coords) return '—';
  const latHemisphere = coords.lat >= 0 ? 'N' : 'S';
  const lonHemisphere = coords.lon >= 0 ? 'E' : 'W';
  const wgs = `${Math.abs(coords.lat).toFixed(4)}° ${latHemisphere}, ${Math.abs(coords.lon).toFixed(4)}° ${lonHemisphere}`;
  if (isLocationInJordan(coords.lat, coords.lon)) {
    return `${wgs} · ${formatJtmCoords(coords.lon, coords.lat)}`;
  }
  return wgs;
}

/** Newest Overture release found in the bucket; starts as the built-in name until the lookup answers. */
const overtureRelease = signal<string>(OVERTURE_LATEST_RELEASE);

export function StatusBar() {
  useEffect(() => {
    void listOvertureReleases().then((releases) => {
      overtureRelease.value = releases[0] ?? OVERTURE_LATEST_RELEASE;
    });
  }, []);

  const modeLabel = t(MODE_LABELS[drawMode.value] ?? 'modeNavigate');
  const hasSite = siteBoundary.value !== null && siteAreaM2.value > 0;
  const heights = heightSourceStats.value;
  const elevation = cursorCoords.value ? cursorElevation.value : null;
  const coordsText =
    formatCoordinates(cursorCoords.value) +
    (elevation !== null ? ` · ${t('statusGroundHeight', { m: Math.round(elevation) })}` : '');

  const baseSources =
    basemapStyle.value === 'none' ? ['photon-osm'] : ['openfreemap', 'photon-osm'];
  if (terrainShown()) baseSources.push('aws-terrarium');
  if (satelliteVisible.value) {
    baseSources.push(SATELLITE_PROVIDERS[satelliteProvider.value]?.sourceId ?? 'esri-world');
  }
  const activeSources = siteModel.value
    ? [...baseSources, ...siteModel.value.sourcesUsed]
    : baseSources;
  const attributions = getAttributionsForSources(activeSources);

  return (
    <footer class="status-bar" role="contentinfo" data-testid="status-bar">
      {/* Left: Active draw mode + site status */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
        <span
          data-testid="status-draw-mode"
          style={{
            fontWeight: 500,
            color: drawMode.value !== 'static' ? 'var(--accent)' : 'var(--text-primary)',
          }}
        >
          {t('statusMode', { mode: modeLabel })}
        </span>
        <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>
          ·
        </span>
        <span data-testid="status-site-state">
          {hasSite ? t('statusSiteDefined') : t('statusDrawSite')}
        </span>
        {explodeActive.value && (
          <>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>
              ·
            </span>
            <span data-testid="status-explode">
              {t('statusExplode', {
                view: t(VIEW_LABELS[activeViewPreset.value] ?? 'viewPresetFree'),
                gap: explodeGap.value,
              })}
            </span>
          </>
        )}
        <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>
          ·
        </span>
        <span
          class="mono"
          data-testid="status-overture-release"
          title={t('overtureReleaseTitle')}
          style={{ whiteSpace: 'nowrap' }}
        >
          {t('overtureReleaseLabel', { release: overtureRelease.value })}
        </span>
        {siteModel.value && (
          <>
            <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>
              ·
            </span>
            <span data-testid="status-counts">
              {t('statusCounts', {
                buildings: countMappedBuildings(siteModel.value.layers.building),
                roads: siteModel.value.layers.road.length,
              })}
            </span>
          </>
        )}
      </div>

      {/* Height sources of the loaded buildings (the map has its own scale bar). */}
      {heights.total > 0 && (
        <div
          data-testid="status-height-mix"
          title={t('siteLoadHeightMix')}
          style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
        >
          {t('statusHeightsLabel')}{' '}
          {[
            t('siteLoadMeasuredLegend', { pct: heights.measuredPct }),
            t('siteLoadFloorsLegend', { pct: heights.floorsPct }),
            t('siteLoadDefaultLegend', { pct: heights.estimatedPct }),
          ].join(' · ')}
        </div>
      )}

      {/* Center-Right: Live cursor coordinates */}
      <div
        class="mono"
        data-testid="status-cursor-coords"
        aria-label={t('statusCoordsLabel')}
        style={{
          minWidth: '155px',
          textAlign: 'right',
          fontSize: '11px',
        }}
      >
        {coordsText}
      </div>

      <a
        href={legalUrl('privacy', currentLocale.value)}
        target="_blank"
        rel="noopener"
        data-testid="status-privacy-link"
        style={{ fontSize: '11px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}
      >
        {t('legalPrivacy')}
      </a>

      {/* Right: Dynamic Attribution */}
      <div
        data-testid="status-attribution"
        style={{
          fontSize: '11px',
          color: 'var(--text-muted)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          maxWidth: '420px',
        }}
        title={attributions.join(' · ')}
      >
        {attributions.join(' · ')}
      </div>
    </footer>
  );
}
