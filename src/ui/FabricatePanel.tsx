// src/ui/FabricatePanel.tsx
// Fabricate tab (v0.22.0): laser-cut sheets of the site. Settings for the model, the material and
// the parts, then "Make the sheets" plans and nests the parts; the sheets show here and download as
// SVG or DXF with a parts list. The planning code (src/export/fabricate*.ts) loads with this panel,
// the first time the tab is opened.
import { createPortal } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Scissors, X } from 'lucide-preact';
import { siteModel } from '../data/site-loader';
import { t, type TranslationKey } from '../i18n/index';
import {
  FAB_RELIEFS,
  FAB_SCALES,
  FAB_SHEETS,
  FAB_THICKNESSES_MM,
  MAX_BUILDING_LAYERS,
  MAX_GROUND_PLATES,
  fabInputFromSiteModel,
  modelSizeMm,
  planFabrication,
  siteExtents,
  type FabExtent,
  type FabOptions,
  type FabSheetId,
} from '../export/fabricate';
import {
  FAB_COLORS,
  FAB_DASH,
  partsCsv,
  sheetToSvg,
  sheetsToBlob,
} from '../export/fabricate-files';
import { projectName } from '../state/project';
import {
  fabIsStale,
  fabOptions,
  fabOverlayOpen,
  fabResult,
  fabSheetIndex,
  setFabOption,
  type FabResult,
} from '../state/fabricate';

function safeName(s: string): string {
  return (
    (s || 'site')
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'site'
  );
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Check({
  id,
  label,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: TranslationKey;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label class="check-row">
      <input
        type="checkbox"
        data-testid={`fab-${id}`}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      <span>{t(label)}</span>
    </label>
  );
}

function SelectRow<V extends string | number>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: TranslationKey;
  value: V;
  options: ReadonlyArray<{ value: V; text: string }>;
  onChange: (v: V) => void;
}) {
  return (
    <label class="fab-row" for={`gm-fab-${id}`}>
      <span class="field-row-label">{t(label)}</span>
      <select
        id={`gm-fab-${id}`}
        class="field-select"
        data-testid={`fab-${id}`}
        value={String(value)}
        onChange={(e) => {
          const raw = e.currentTarget.value;
          const found = options.find((o) => String(o.value) === raw);
          if (found) onChange(found.value);
        }}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)} dir="ltr">
            {o.text}
          </option>
        ))}
      </select>
    </label>
  );
}

function LineKey({ kind }: { kind: 'cut' | 'score' | 'engrave' }) {
  const label: Record<typeof kind, TranslationKey> = {
    cut: 'fabLineCut',
    score: 'fabLineScore',
    engrave: 'fabLineEngrave',
  };
  const dash = kind === 'cut' ? undefined : `${FAB_DASH[kind][0] * 2} ${FAB_DASH[kind][1] * 2}`;
  return (
    <li class="fab-line-key">
      <svg width="34" height="8" viewBox="0 0 34 8" aria-hidden="true">
        <line
          x1="1"
          y1="4"
          x2="33"
          y2="4"
          stroke={FAB_COLORS[kind]}
          stroke-width="1.5"
          stroke-dasharray={dash}
        />
      </svg>
      <span>{t(label[kind])}</span>
    </li>
  );
}

function Downloads({ result }: { result: FabResult }) {
  const base = `${safeName(projectName.value)}-fabricate`;
  const save = (format: 'svg' | 'dxf') => {
    const out = sheetsToBlob(result.plan, format, base, result.title, result.attribution);
    download(out.blob, out.filename);
  };
  const saveList = () =>
    download(
      new Blob([partsCsv(result.plan)], { type: 'text/csv;charset=utf-8' }),
      `${base}-parts.csv`,
    );
  return (
    <>
      <div class="field-inline fab-downloads">
        <button
          type="button"
          class="btn-secondary"
          data-testid="fab-download-svg"
          onClick={() => save('svg')}
        >
          {t('fabDownloadSvg')}
        </button>
        <button
          type="button"
          class="btn-secondary"
          data-testid="fab-download-dxf"
          onClick={() => save('dxf')}
        >
          {t('fabDownloadDxf')}
        </button>
        <button
          type="button"
          class="btn-secondary"
          data-testid="fab-download-list"
          onClick={saveList}
        >
          {t('fabDownloadList')}
        </button>
      </div>
      {result.plan.sheets.length > 1 && <p class="field-hint">{t('fabZipNote')}</p>}
      <p class="field-hint">{t('fabKerfNote')}</p>
    </>
  );
}

/**
 * The sheets in a popout over the workspace, like the export screen: the chosen sheet large on
 * the left stage, the sheet list, line styles and downloads beside it. Esc, a click outside or the
 * close button closes it; the arrow keys step through the sheets.
 */
function SheetsOverlay({ result }: { result: FabResult }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const plan = result.plan;
  const count = plan.sheets.length;
  const index = Math.min(fabSheetIndex.value, Math.max(0, count - 1));
  const shown = plan.sheets[index];
  const close = () => (fabOverlayOpen.value = false);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const i = Math.min(fabSheetIndex.peek(), Math.max(0, count - 1));
      if (e.key === 'Escape') {
        e.preventDefault();
        fabOverlayOpen.value = false;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // Logical order: the arrows swap in right-to-left languages.
        const rtl = document.documentElement.dir === 'rtl';
        const step = (e.key === 'ArrowRight') !== rtl ? 1 : -1;
        fabSheetIndex.value = Math.max(0, Math.min(count - 1, i + step));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count]);

  if (!shown) return null;
  return createPortal(
    <div
      class="fab-overlay-backdrop"
      data-testid="fab-overlay-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        class="fab-overlay"
        data-testid="fab-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fab-overlay-title"
      >
        <header class="fab-overlay-head">
          <Scissors size={22} class="fab-overlay-icon" aria-hidden="true" />
          <div class="fab-overlay-heading">
            <h2 id="fab-overlay-title">{t('fabOverlayTitle')}</h2>
            <p>{t('fabOverlaySubtitle')}</p>
          </div>
          <span class="fab-overlay-chip mono" dir="ltr">
            1:{result.options.scale} · {FAB_SHEETS[result.options.sheet].label}
          </span>
          <button
            type="button"
            class="btn-icon"
            data-testid="fab-overlay-close"
            ref={closeRef}
            aria-label={t('fabClose')}
            title={t('fabClose')}
            onClick={close}
          >
            <X size={20} />
          </button>
        </header>
        <div class="fab-overlay-body">
          <div class="fab-stage">
            {/* Built by sheetToSvg from numbers and escaped text only. */}
            <div
              class="fab-sheet"
              data-testid="fab-preview"
              dangerouslySetInnerHTML={{
                __html: sheetToSvg(shown, plan, result.title, result.attribution),
              }}
            />
            <div class="fab-pager">
              <button
                type="button"
                class="btn-secondary btn-small"
                data-testid="fab-prev"
                aria-label={t('fabPrevSheet')}
                disabled={index === 0}
                onClick={() => (fabSheetIndex.value = index - 1)}
              >
                ‹
              </button>
              <span class="mono" data-testid="fab-sheet-of">
                {t('fabSheetOf', { n: index + 1, total: count })}
              </span>
              <button
                type="button"
                class="btn-secondary btn-small"
                data-testid="fab-next"
                aria-label={t('fabNextSheet')}
                disabled={index >= count - 1}
                onClick={() => (fabSheetIndex.value = index + 1)}
              >
                ›
              </button>
            </div>
          </div>
          <aside class="fab-side">
            <p class="field-hint" data-testid="fab-overlay-summary">
              {t('fabResultSummary', {
                parts: plan.summary.partCount,
                sheets: plan.summary.sheetCount,
                plates: plan.summary.groundPlates,
                pieces: plan.summary.buildingPieces,
              })}
            </p>
            <h3 class="fab-subtitle">{t('fabSheetList')}</h3>
            <ul class="fab-sheet-list" data-testid="fab-sheet-list">
              {plan.sheets.map((s, i) => (
                <li key={s.index}>
                  <button
                    type="button"
                    class={i === index ? 'fab-sheet-item on' : 'fab-sheet-item'}
                    aria-current={i === index ? 'true' : undefined}
                    data-testid={`fab-sheet-item-${s.index}`}
                    onClick={() => (fabSheetIndex.value = i)}
                  >
                    <span>{t('fabSheetNumber', { n: s.index })}</span>
                    <span class="mono">{t('fabSheetParts', { n: s.placed.length })}</span>
                  </button>
                </li>
              ))}
            </ul>
            <h3 class="fab-subtitle">{t('fabLegendTitle')}</h3>
            <ul class="fab-line-keys">
              <LineKey kind="cut" />
              <LineKey kind="score" />
              <LineKey kind="engrave" />
            </ul>
            <Downloads result={result} />
          </aside>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function FabricatePanel() {
  const model = siteModel.value;
  const opts = fabOptions.value;
  const result = fabResult.value;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const hasSite = Boolean(model);
  useEffect(() => {
    if (!hasSite) fabOverlayOpen.value = false;
  }, [hasSite]);

  if (!model) {
    return (
      <section class="panel-section" data-testid="fabricate-panel-body">
        <p class="field-hint">{t('fabIntro')}</p>
        <p class="field-hint" data-testid="fab-needs-site">
          {t('fabNeedsSite')}
        </p>
      </section>
    );
  }

  const extents = siteExtents(model);
  const size = modelSizeMm(extents, opts.extent, opts.scale);
  const sheet = FAB_SHEETS[opts.sheet];
  const hasTerrain = Boolean(model.terrain);
  const stale = fabIsStale(result, opts, model.id);

  const make = async () => {
    setBusy(true);
    setFailed(false);
    // Let the button show its busy state before the work starts.
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    try {
      const title = projectName.value || 'GravityMap';
      const input = fabInputFromSiteModel(model, title);
      const plan = planFabrication(input, opts);
      fabResult.value = {
        plan,
        options: { ...opts },
        siteId: model.id,
        title,
        attribution: input.attribution,
      };
      fabSheetIndex.value = 0;
      fabOverlayOpen.value = true;
    } catch (err) {
      console.error('Fabricate failed', err);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const plan = result?.plan;
  const warn = plan?.warnings;

  return (
    <div class="fabricate-panel" data-testid="fabricate-panel-body">
      <section class="panel-section">
        <p class="field-hint">{t('fabIntro')}</p>
      </section>

      <section class="panel-section">
        <h2 class="section-title">{t('fabModelTitle')}</h2>
        <SelectRow<number>
          id="scale"
          label="fabScale"
          value={opts.scale}
          options={FAB_SCALES.map((s) => ({ value: s, text: `1:${s}` }))}
          onChange={(v) => setFabOption('scale', v as FabOptions['scale'])}
        />
        <SelectRow<FabExtent>
          id="extent"
          label="fabExtent"
          value={opts.extent}
          options={[
            { value: 'context', text: t('fabExtentContext') },
            { value: 'site', text: t('fabExtentSite') },
          ]}
          onChange={(v) => setFabOption('extent', v)}
        />
        <p class="field-hint mono" dir="ltr" data-testid="fab-model-size">
          {t('fabModelSize', { w: Math.round(size.width), h: Math.round(size.height) })}
        </p>
      </section>

      <section class="panel-section">
        <h2 class="section-title">{t('fabMaterialTitle')}</h2>
        <SelectRow<FabSheetId>
          id="sheet"
          label="fabSheetSize"
          value={opts.sheet}
          options={(Object.keys(FAB_SHEETS) as FabSheetId[]).map((id) => ({
            value: id,
            text: `${FAB_SHEETS[id].label}`,
          }))}
          onChange={(v) => setFabOption('sheet', v)}
        />
        <SelectRow<number>
          id="terrain-thickness"
          label="fabTerrainThickness"
          value={opts.terrainThickness_mm}
          options={FAB_THICKNESSES_MM.map((n) => ({ value: n, text: `${n} mm` }))}
          onChange={(v) => setFabOption('terrainThickness_mm', v)}
        />
        <SelectRow<number>
          id="building-thickness"
          label="fabBuildingThickness"
          value={opts.buildingThickness_mm}
          options={FAB_THICKNESSES_MM.map((n) => ({ value: n, text: `${n} mm` }))}
          onChange={(v) => setFabOption('buildingThickness_mm', v)}
        />
        {hasTerrain && (
          <SelectRow<number>
            id="relief"
            label="fabRelief"
            value={opts.relief}
            options={FAB_RELIEFS.map((n) => ({ value: n, text: `× ${n}` }))}
            onChange={(v) => setFabOption('relief', v)}
          />
        )}
        {model.terrain && opts.terrain && (
          <p class="field-hint" data-testid="fab-plate-step">
            {t('fabPlateStep', {
              step:
                Math.round(((opts.terrainThickness_mm * opts.scale) / 1000 / opts.relief) * 100) /
                100,
              relief: opts.relief,
            })}
          </p>
        )}
        <p class="field-hint mono" dir="ltr" data-testid="fab-sheet-size">
          {sheet.width} × {sheet.height} mm
        </p>
      </section>

      <section class="panel-section">
        <h2 class="section-title">{t('fabPartsTitle')}</h2>
        <Check
          id="parts-terrain"
          label="fabPartTerrain"
          checked={opts.terrain}
          disabled={!hasTerrain}
          onChange={(v) => setFabOption('terrain', v)}
        />
        <Check
          id="parts-buildings"
          label="fabPartBuildings"
          checked={opts.buildings}
          onChange={(v) => setFabOption('buildings', v)}
        />
        <Check
          id="parts-guides"
          label="fabPartGuides"
          checked={opts.guides}
          onChange={(v) => setFabOption('guides', v)}
        />
        <Check
          id="parts-numbers"
          label="fabPartNumbers"
          checked={opts.numbers}
          onChange={(v) => setFabOption('numbers', v)}
        />
        <div class="field-inline">
          <button
            type="button"
            class="btn-primary"
            data-testid="fab-make"
            disabled={busy}
            onClick={() => void make()}
          >
            {busy ? t('fabMaking') : t('fabMake')}
          </button>
        </div>
        {failed && (
          <p class="field-hint fab-warn" role="alert" data-testid="fab-failed">
            {t('fabFailed')}
          </p>
        )}
        {stale && !busy && (
          <p class="field-hint" data-testid="fab-stale">
            {t('fabStale')}
          </p>
        )}
      </section>

      {result && plan && warn && (
        <section class="panel-section" data-testid="fab-result">
          <h2 class="section-title">{t('fabResultTitle')}</h2>
          <p class="field-hint" data-testid="fab-summary">
            {t('fabResultSummary', {
              parts: plan.summary.partCount,
              sheets: plan.summary.sheetCount,
              plates: plan.summary.groundPlates,
              pieces: plan.summary.buildingPieces,
            })}
          </p>
          <ul class="fab-warnings" data-testid="fab-warnings">
            {warn.noTerrain && <li>{t('fabWarnNoTerrain')}</li>}
            {warn.flat && <li>{t('fabWarnFlat')}</li>}
            {warn.groundStep_m !== null && (
              <li>{t('fabWarnGroundStep', { max: MAX_GROUND_PLATES, step: warn.groundStep_m })}</li>
            )}
            {warn.oversize > 0 && <li>{t('fabWarnOversize', { n: warn.oversize })}</li>}
            {warn.tiny > 0 && <li>{t('fabWarnTiny', { n: warn.tiny })}</li>}
            {warn.capped > 0 && (
              <li>{t('fabWarnCapped', { max: MAX_BUILDING_LAYERS, n: warn.capped })}</li>
            )}
            {warn.many && <li>{t('fabWarnMany', { n: plan.summary.buildingPieces })}</li>}
          </ul>
          <div class="field-inline">
            <button
              type="button"
              class="btn-primary"
              data-testid="fab-show-sheets"
              onClick={() => (fabOverlayOpen.value = true)}
            >
              {t('fabShowSheets')}
            </button>
          </div>
          <Downloads result={result} />
        </section>
      )}
      {fabOverlayOpen.value && result && <SheetsOverlay result={result} />}
    </div>
  );
}
