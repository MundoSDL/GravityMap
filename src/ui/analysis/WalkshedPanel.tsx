// src/ui/analysis/WalkshedPanel.tsx
// Walkshed (Phase 10): streets reachable on foot from the middle of the site in 5, 10 and 15
// minutes, computed in the browser from the loaded streets and paths and drawn on the map.
import { signal } from '@preact/signals';
import {
  centroid,
  WALK_FETCH_RADIUS_M,
  WALK_MINUTES,
  WALK_SPEED_MS,
  type WalkshedResult,
} from '../../analysis/walkshed';
import { walkNote } from '../../analysis/tool-notes';
import { walkshedLines } from '../../data/analysis-loader';
import { loadStreetsAround, siteModel } from '../../data/site-loader';
import { localMetersToWgs84 } from '../../geo/projection';
import { WALKSHED_COLORS } from '../../map/analysis-layers';
import { currentLocale, t } from '../../i18n/index';
import { DesignNote } from '../DesignNote';
import { siteLocal } from './site-local';
import { toolsWorker } from './tools-worker';

const result = signal<WalkshedResult | null>(null);
const resultFor = signal<string | null>(null);
const running = signal(false);
const failed = signal(false);
/** True when the wider street fetch failed and only the site's loaded streets were used. */
const loadedOnly = signal(false);

async function run(): Promise<void> {
  const model = siteModel.value;
  const local = siteLocal.value;
  if (!model || !local || running.value) return;
  running.value = true;
  failed.value = false;
  try {
    const [cx, cy] = centroid(local.site);
    const [lon, lat] = localMetersToWgs84(cx, cy, model.origin);
    let r: WalkshedResult | null;
    try {
      const streets = await loadStreetsAround(lon, lat, WALK_FETCH_RADIUS_M);
      r = await toolsWorker().computeWalkshedFromFeatures(local.site, streets, model.origin);
      loadedOnly.value = false;
    } catch (err) {
      console.warn('Wider street fetch failed; using the loaded streets', err);
      r = await toolsWorker().computeWalkshed(
        local.site,
        local.roads.map((x) => ({ line: x.line, class: x.class })),
      );
      loadedOnly.value = true;
    }
    if (siteModel.value?.id !== model.id) return;
    result.value = r;
    resultFor.value = model.id;
    walkshedLines.value = r
      ? {
          type: 'FeatureCollection',
          features: r.segments.map((s) => ({
            type: 'Feature',
            properties: { band: s.band },
            geometry: {
              type: 'LineString',
              coordinates: s.line.map(([x, y]) => localMetersToWgs84(x, y, model.origin)),
            },
          })),
        }
      : null;
  } catch (err) {
    console.error('Walkshed failed', err);
    failed.value = true;
  } finally {
    running.value = false;
  }
}

export function WalkshedPanel() {
  const model = siteModel.value;
  if (!model) {
    return (
      <p class="field-hint" data-testid="walk-empty">
        {t('toolNeedsSite')}
      </p>
    );
  }
  const r = resultFor.value === model.id ? result.value : null;
  const shown = !!walkshedLines.value;
  const km = (m: number) =>
    new Intl.NumberFormat(currentLocale.value, {
      style: 'unit',
      unit: 'kilometer',
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(m / 1000);

  return (
    <div data-testid="walk-panel">
      <p class="field-hint">
        {t('walkIntro', {
          speed: (WALK_SPEED_MS * 3.6).toFixed(0),
          km: (WALK_FETCH_RADIUS_M / 1000).toFixed(1),
        })}
      </p>
      <div class="shade-compare-row">
        <button
          type="button"
          class="btn-secondary"
          data-testid="walk-run-btn"
          disabled={running.value}
          onClick={() => void run()}
        >
          {running.value ? t('skyRunning') : r ? t('skyRerun') : t('walkRun')}
        </button>
        {shown && (
          <button
            type="button"
            class="btn-secondary"
            data-testid="walk-hide-btn"
            onClick={() => (walkshedLines.value = null)}
          >
            {t('walkHide')}
          </button>
        )}
      </div>
      {failed.value && (
        <p class="field-hint" role="alert" data-testid="walk-failed">
          {t('walkFailed')}
        </p>
      )}
      {resultFor.value === model.id && !r && <p class="field-hint">{t('walkNoStreets')}</p>}
      {r && (
        <>
          <div class="key-figures" style={{ marginTop: '10px' }}>
            {WALK_MINUTES.map((min, i) => (
              <div class="kv-row" key={min} data-testid={`walk-band-${min}`}>
                <span class="kv-label">
                  <i class="walk-swatch" style={{ background: WALKSHED_COLORS[i] }} />
                  {t('walkWithin', { min })}
                </span>
                <span class="stat-value">
                  {r.cutBand !== null && i >= r.cutBand ? '≥ ' : ''}
                  {km(r.lengthM[i] ?? 0)}
                </span>
              </div>
            ))}
          </div>
          {r.cutBand !== null && (
            <p class="field-hint" data-testid="walk-edge">
              {t(loadedOnly.value ? 'walkEdgeLoaded' : 'walkEdge')}
            </p>
          )}
          <p class="field-hint">{t('walkHint')}</p>
          <DesignNote note={walkNote(r)} testId="walk-design-note" />
        </>
      )}
    </div>
  );
}
