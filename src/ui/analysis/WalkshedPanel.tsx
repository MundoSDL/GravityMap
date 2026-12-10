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
import { ensurePlaces } from '../../data/places-loader';
import { tileLayerDef, tileLayersOf, type TileLayerId } from '../../map/tile-layers';
import { tileColor, tileNames, tileOrder } from '../../state/tile-layers';
import { tileNameKey } from '../LayerList';
import { loadStreetsAround, siteModel } from '../../data/site-loader';
import { localMetersToWgs84 } from '../../geo/projection';
import { WALKSHED_COLORS } from '../../map/analysis-layers';
import { currentLocale, t, translateIn } from '../../i18n/index';
import { publishReportResult, WALK_RESULT, type WalkPlaceRow } from '../../report/results';
import { DesignNote } from '../DesignNote';
import { siteLocal } from './site-local';
import { toolsWorker } from './tools-worker';

const result = signal<WalkshedResult | null>(null);
const resultFor = signal<string | null>(null);
const running = signal(false);
const failed = signal(false);
/** True when the wider street fetch failed and only the site's loaded streets were used. */
const loadedOnly = signal(false);
/** v0.10.0: facilities and businesses per walk band, by category; null while not counted. */
const placeCounts = signal<Record<string, number[]> | null>(null);
const placeCountState = signal<'idle' | 'counting' | 'done' | 'failed'>('idle');

/** Categories that are counted along the walk: facilities, then businesses. */
const COUNTED: readonly TileLayerId[] = [...tileLayersOf('facilities'), ...tileLayersOf('businesses')];

/** Hands the walkshed and its places to the site report (it reads them when it is made). */
function publishWalk(siteId: string): void {
  const r = result.value;
  if (!r || resultFor.value !== siteId) {
    publishReportResult(WALK_RESULT, siteId, null);
    return;
  }
  const counts = placeCounts.value;
  let places: WalkPlaceRow[] | null = null;
  if (counts && placeCountState.value === 'done') {
    places = [...tileOrder.value.facilities, ...tileOrder.value.businesses]
      .filter((id) => (counts[id]?.at(-1) ?? 0) > 0)
      .map((id) => ({
        id,
        name: tileNames.value[id] ?? translateIn('en', tileNameKey(id)),
        color: tileColor(id),
        counts: counts[id] ?? [],
      }));
  }
  publishReportResult(WALK_RESULT, siteId, { walkshed: r, places, loadedOnly: loadedOnly.value });
}

async function countPlaces(r: WalkshedResult, model: NonNullable<typeof siteModel.value>) {
  placeCounts.value = null;
  placeCountState.value = 'counting';
  try {
    const features = await ensurePlaces();
    if (siteModel.value?.id !== model.id) return;
    if (!features) {
      placeCountState.value = 'failed';
      return;
    }
    const counted = new Set<string>(COUNTED);
    const points = features.flatMap((f) =>
      f.geometry.type === 'Point' && counted.has(f.properties.cat)
        ? [{ lon: f.geometry.coordinates[0]!, lat: f.geometry.coordinates[1]!, cat: f.properties.cat }]
        : [],
    );
    const counts = await toolsWorker().countWalkPlaces(r.segments, points, model.origin);
    if (siteModel.value?.id !== model.id || result.value !== r) return;
    placeCounts.value = counts;
    placeCountState.value = 'done';
    publishWalk(model.id);
  } catch (err) {
    console.error('Counting places along the walk failed', err);
    placeCountState.value = 'failed';
    publishWalk(model.id);
  }
}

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
    placeCounts.value = null;
    publishWalk(model.id);
    if (r) void countPlaces(r, model);
    else placeCountState.value = 'idle';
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

/** The places table: one row per category with any place in reach, a column per band. */
function WalkPlaces({ r }: { r: WalkshedResult }) {
  const state = placeCountState.value;
  const counts = placeCounts.value;
  if (state === 'counting') {
    return (
      <p class="field-hint" role="status" data-testid="walk-places-loading">
        {t('walkPlacesLoading')}
      </p>
    );
  }
  if (state === 'failed') {
    return (
      <p class="field-hint" data-testid="walk-places-failed">
        {t('walkPlacesFailed')}
      </p>
    );
  }
  if (state !== 'done' || !counts) return null;
  // List order, so the table reads like the layer list.
  const order = [...tileOrder.value.facilities, ...tileOrder.value.businesses].filter(
    (id) => (counts[id]?.at(-1) ?? 0) > 0,
  );
  const cut = (i: number) => (r.cutBand !== null && i >= r.cutBand ? '≥ ' : '');
  return (
    <div class="walk-places" data-testid="walk-places">
      <h4 class="walk-places-title">{t('walkPlacesHeading')}</h4>
      {order.length === 0 ? (
        <p class="field-hint">{t('walkPlacesNone')}</p>
      ) : (
        <table class="walk-places-table">
          <thead>
            <tr>
              <th />
              {WALK_MINUTES.map((min) => (
                <th key={min} scope="col">
                  {t('walkPlacesMin', { min })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.map((id) => (
              <tr key={id} data-testid={`walk-places-${id}`}>
                <th scope="row">
                  <i
                    class={`walk-swatch${tileLayerDef(id).parts.some((p) => p.kind === 'point') ? ' walk-swatch-dot' : ''}`}
                    style={{ background: tileColor(id) }}
                  />
                  {tileNames.value[id] ?? t(tileNameKey(id))}
                </th>
                {WALK_MINUTES.map((min, i) => (
                  <td key={min} class="mono">
                    {cut(i)}
                    {counts[id]?.[i] ?? 0}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p class="field-hint">{t('walkPlacesNote')}</p>
    </div>
  );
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
          <WalkPlaces r={r} />
          <p class="field-hint">{t('walkHint')}</p>
          <DesignNote note={walkNote(r)} testId="walk-design-note" />
        </>
      )}
    </div>
  );
}
