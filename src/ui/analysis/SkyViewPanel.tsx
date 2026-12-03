// src/ui/analysis/SkyViewPanel.tsx
// Sky view factor (Phase 10), computed in a worker from the loaded buildings. Loaded when its
// section is first opened; runs when the user asks.
import { signal } from '@preact/signals';
import * as Comlink from 'comlink';
import type { SkyViewResult } from '../../analysis/sky-view';
import { skyViewNote } from '../../analysis/tool-notes';
import { siteModel } from '../../data/site-loader';
import { currentLocale, t, type TranslationKey } from '../../i18n/index';
import type { SkyViewWorkerApi } from '../../workers/sky-view.worker';
import { DesignNote } from '../DesignNote';
import { siteLocal } from './site-local';

const result = signal<SkyViewResult | null>(null);
const resultFor = signal<string | null>(null);
const running = signal(false);
const failed = signal(false);

let remote: Comlink.Remote<SkyViewWorkerApi> | null = null;
function worker(): Comlink.Remote<SkyViewWorkerApi> {
  remote ??= Comlink.wrap<SkyViewWorkerApi>(
    new Worker(new URL('../../workers/sky-view.worker.ts', import.meta.url), { type: 'module' }),
  );
  return remote;
}

async function run(): Promise<void> {
  const s = siteLocal.value;
  const id = siteModel.value?.id ?? null;
  if (!s || running.value) return;
  running.value = true;
  failed.value = false;
  try {
    result.value = await worker().computeSiteSkyView(s.site, s.buildings, {
      rays: 72,
      maxDistanceM: 150,
      maxPoints: 300,
    });
    resultFor.value = id;
  } catch (err) {
    console.error('Sky view failed', err);
    failed.value = true;
  } finally {
    running.value = false;
  }
}

function pct(share: number): string {
  return `${Math.round(share * 100)} %`;
}

function Band({ label, share, id }: { label: TranslationKey; share: number; id: string }) {
  return (
    <div class="ratio-row" data-testid={`sky-band-${id}`}>
      <div class="ratio-head">
        <span>{t(label)}</span>
        <span class="stat-value">{pct(share)}</span>
      </div>
      <div class="ratio-track" role="presentation">
        <span style={{ width: pct(share).replace(' ', '') }} />
      </div>
    </div>
  );
}

export function SkyViewPanel() {
  const model = siteModel.value;
  if (!model) {
    return (
      <p class="field-hint" data-testid="sky-empty">
        {t('toolNeedsSite')}
      </p>
    );
  }
  const r = resultFor.value === model.id ? result.value : null;
  const fmt = (n: number) =>
    new Intl.NumberFormat(currentLocale.value, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  return (
    <div data-testid="sky-panel">
      <p class="field-hint">{t('skyIntro')}</p>
      <button
        type="button"
        class="btn-secondary"
        data-testid="sky-run-btn"
        disabled={running.value}
        onClick={() => void run()}
      >
        {running.value ? t('skyRunning') : r ? t('skyRerun') : t('skyRun')}
      </button>
      {failed.value && (
        <p class="field-hint" role="alert" data-testid="sky-failed">
          {t('skyFailed')}
        </p>
      )}
      {r && r.points.length === 0 && <p class="field-hint">{t('skyNoGround')}</p>}
      {r && r.points.length > 0 && (
        <>
          <div class="key-figures" style={{ marginTop: '10px' }}>
            <div class="kv-row" data-testid="sky-mean">
              <span class="kv-label">{t('skyMean')}</span>
              <span class="stat-value">{fmt(r.mean)}</span>
            </div>
            <div class="kv-row" data-testid="sky-range">
              <span class="kv-label">{t('skyRange')}</span>
              <span class="stat-value">
                {fmt(r.min)} – {fmt(r.max)}
              </span>
            </div>
          </div>
          <Band id="enclosed" label="skyBandEnclosed" share={r.bands.enclosed} />
          <Band id="partly" label="skyBandPartly" share={r.bands.partly} />
          <Band id="open" label="skyBandOpen" share={r.bands.open} />
          <p class="field-hint">{t('skyHint', { points: r.points.length })}</p>
          <DesignNote note={skyViewNote(r)} testId="sky-design-note" />
        </>
      )}
    </div>
  );
}
