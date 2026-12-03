// src/ui/analysis/NoisePanel.tsx
// Traffic-noise estimate from road class (Phase 10), computed in the site-tools worker when the
// section is opened. Loaded on first open.
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { NOISE_LOUD, NOISE_QUIET, type NoiseResult } from '../../analysis/noise';
import { noiseNote, roadClassKey } from '../../analysis/tool-notes';
import { siteModel } from '../../data/site-loader';
import { currentLocale, t, type TranslationKey } from '../../i18n/index';
import { DesignNote } from '../DesignNote';
import { siteLocal } from './site-local';
import { toolsWorker } from './tools-worker';

const result = signal<NoiseResult | null>(null);
const resultFor = signal<string | null>(null);
const failed = signal(false);

function pct(share: number): string {
  return `${Math.round(share * 100)} %`;
}

function Band({ id, label, share }: { id: string; label: TranslationKey; share: number }) {
  return (
    <div class="ratio-row" data-testid={`noise-band-${id}`}>
      <div class="ratio-head">
        <span>{t(label, { quiet: NOISE_QUIET, loud: NOISE_LOUD })}</span>
        <span class="stat-value">{pct(share)}</span>
      </div>
      <div class="ratio-track" role="presentation">
        <span style={{ width: pct(share).replace(' ', '') }} />
      </div>
    </div>
  );
}

export function NoisePanel() {
  const model = siteModel.value;
  const local = siteLocal.value;
  const id = model?.id ?? null;

  useEffect(() => {
    if (!local || !id || resultFor.value === id) return;
    let live = true;
    failed.value = false;
    toolsWorker()
      .computeSiteNoise(
        local.site,
        local.buildings,
        local.roads.map((r) => ({ line: r.line, class: r.class })),
        300,
      )
      .then((r) => {
        if (!live) return;
        result.value = r;
        resultFor.value = id;
      })
      .catch((err: unknown) => {
        console.error('Noise estimate failed', err);
        if (live) failed.value = true;
      });
    return () => {
      live = false;
    };
  }, [id]);

  if (!model) {
    return (
      <p class="field-hint" data-testid="noise-empty">
        {t('toolNeedsSite')}
      </p>
    );
  }
  const r = resultFor.value === model.id ? result.value : null;
  const db = (n: number) =>
    `${new Intl.NumberFormat(currentLocale.value, { maximumFractionDigits: 0 }).format(n)} dB(A)`;

  return (
    <div data-testid="noise-panel">
      <p class="field-hint">{t('noiseIntro')}</p>
      {failed.value && (
        <p class="field-hint" role="alert" data-testid="noise-failed">
          {t('noiseFailed')}
        </p>
      )}
      {!r && !failed.value && <p class="field-hint">{t('shadeRunning')}</p>}
      {r && r.points === 0 && <p class="field-hint">{t('skyNoGround')}</p>}
      {r && r.points > 0 && (
        <>
          <div class="key-figures">
            <div class="kv-row" data-testid="noise-mean">
              <span class="kv-label">{t('noiseMean')}</span>
              <span class="stat-value" dir="ltr">
                {db(r.mean)}
              </span>
            </div>
            <div class="kv-row" data-testid="noise-range">
              <span class="kv-label">{t('noiseRange')}</span>
              <span class="stat-value" dir="ltr">
                {db(r.min)} – {db(r.max)}
              </span>
            </div>
            {r.loudestClass && (
              <div class="kv-row" data-testid="noise-loudest">
                <span class="kv-label">{t('noiseLoudest')}</span>
                <span class="stat-value">{t(roadClassKey(r.loudestClass))}</span>
              </div>
            )}
          </div>
          <Band id="quiet" label="noiseBandQuiet" share={r.bands.quiet} />
          <Band id="moderate" label="noiseBandModerate" share={r.bands.moderate} />
          <Band id="loud" label="noiseBandLoud" share={r.bands.loud} />
          <p class="field-hint">{t('noiseHint', { points: r.points })}</p>
          <DesignNote note={noiseNote(r)} testId="noise-design-note" />
        </>
      )}
    </div>
  );
}
