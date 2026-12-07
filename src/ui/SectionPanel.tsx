// src/ui/SectionPanel.tsx
// Section tab (v0.14.0), after the redesign: the section lines (A, B…) with their kind and length,
// the ground relief, drawing a new line, and the isometric cut in 3D. The chosen line's section is
// drawn under the map (SectionDrawer), with SVG and PNG downloads.
import { siteModel } from '../data/site-loader';
import { t, type TranslationKey } from '../i18n/index';
import type { SectionProfile } from '../analysis/section-profile';
import { renderSectionSvg } from '../analysis/section-svg';
import { projectName } from '../state/project';
import { requestPreset } from '../state/views';
import {
  crossingPair,
  flipSectionLine,
  isoCutOn,
  isoCutQuarter,
  MAX_SECTION_LINES,
  removeSectionLine,
  SECTION_DEPTH_M,
  SECTION_RELIEF_OPTIONS,
  sectionDrawing,
  sectionLines,
  sectionRelief,
  selectedSectionId,
  type SectionLine,
} from '../state/sections';
import { sectionProfiles, toggleSectionDrawing } from './section-tab';
import { theme } from './theme-state';
import { studyTab, viewMode } from './workspace-state';

const KIND_LABEL: Record<SectionLine['kind'], TranslationKey> = {
  long: 'sectionKindLong',
  cross: 'sectionKindCross',
};

function metres(n: number): string {
  return `${Math.round(n)} m`;
}

export function sectionTitle(line: SectionLine, profile: SectionProfile | undefined): string {
  const name = t(KIND_LABEL[line.kind]);
  const len = profile ? ` · ${metres(profile.length)}` : '';
  return `${name} ${line.tag}–${line.tag}′${len}`;
}

export function sectionSvgFor(line: SectionLine, profile: SectionProfile, dark: boolean) {
  return renderSectionSvg(profile, {
    relief: sectionRelief.value,
    dark,
    depth: SECTION_DEPTH_M,
    text: {
      title: sectionTitle(line, profile),
      startTag: line.tag,
      endTag: `${line.tag}′`,
      site: t('sectionSiteLabel'),
      relief: `${t('sectionRelief')} × ${sectionRelief.value}`,
      metres: 'm',
      flatNote: t('sectionFlatNote'),
    },
  });
}

function LineRow({ line }: { line: SectionLine }) {
  const profile = sectionProfiles.value.get(line.id);
  const on = selectedSectionId.value === line.id;
  return (
    <div class={on ? 'gm-sl on' : 'gm-sl'} data-testid={`section-line-${line.tag}`}>
      <button
        type="button"
        class="gm-sl-pick"
        aria-pressed={on}
        onClick={() => (selectedSectionId.value = on ? null : line.id)}
      >
        <span class="gm-tag">{line.tag}</span>
        <span class="gm-sl-name">{t(KIND_LABEL[line.kind])}</span>
        <span class="mono gm-sl-len" dir="ltr">
          {profile ? metres(profile.length) : '—'}
        </span>
      </button>
      <button
        type="button"
        class="btn-icon"
        data-testid={`section-flip-${line.tag}`}
        title={t('sectionFlip')}
        aria-label={`${t('sectionFlip')} ${line.tag}`}
        onClick={() => flipSectionLine(line.id)}
      >
        ⇅
      </button>
      <button
        type="button"
        class="btn-icon"
        data-testid={`section-remove-${line.tag}`}
        aria-label={`${t('sectionRemove')} ${line.tag}`}
        title={t('sectionRemove')}
        onClick={() => removeSectionLine(line.id)}
      >
        ×
      </button>
    </div>
  );
}

function IsoCut() {
  const pair = crossingPair(sectionLines.value);
  const on = isoCutOn.value && pair !== null;
  return (
    <>
      <div class="field-inline">
        <button
          type="button"
          class={on ? 'btn-secondary on' : 'btn-secondary'}
          data-testid="section-iso-cut"
          aria-pressed={on}
          disabled={!pair || !siteModel.value}
          onClick={() => {
            if (on) {
              isoCutOn.value = false;
              return;
            }
            isoCutQuarter.value = null;
            isoCutOn.value = true;
            viewMode.value = '3d';
            requestPreset('axonometric');
          }}
        >
          {t('sectionIsoCut')}
        </button>
        {on && (
          <button
            type="button"
            class="btn-secondary"
            data-testid="section-iso-turn"
            onClick={() => {
              const q = isoCutQuarter.value ?? [1, 1];
              // Turn a quarter: (+,+) → (+,-) → (-,-) → (-,+).
              isoCutQuarter.value =
                q[0] === 1 && q[1] === 1 ? [1, -1] : q[0] === 1 ? [-1, -1] : q[1] === -1 ? [-1, 1] : [1, 1];
            }}
          >
            {t('sectionIsoTurn')}
          </button>
        )}
      </div>
      <p class="field-hint" data-testid="section-iso-hint">
        {pair
          ? t('sectionIsoHintPair').replace('{a}', pair[0].tag).replace('{b}', pair[1].tag)
          : t('sectionIsoHintNeed')}
      </p>
    </>
  );
}

export function SectionPanel() {
  const lines = sectionLines.value;
  const loaded = siteModel.value !== null;
  const drawing = sectionDrawing.value;
  const full = lines.length >= MAX_SECTION_LINES;
  return (
    <div class="section-panel" data-testid="section-panel">
      <section class="panel-section">
        <h2 class="section-title">
          {t('sectionLinesTitle')}{' '}
          <span class="section-count">
            · {lines.length}/{MAX_SECTION_LINES}
          </span>
        </h2>
        <p class="field-hint">{t('sectionIntro')}</p>
        {lines.length === 0 ? (
          <p class="field-hint section-empty" data-testid="section-empty">
            {loaded ? t('sectionEmpty') : t('sectionNeedSite')}
          </p>
        ) : (
          <div class="section-list">
            {lines.map((l) => (
              <LineRow key={l.id} line={l} />
            ))}
          </div>
        )}
        <label class="field-row" for="gm-section-relief">
          <span class="field-row-label">{t('sectionRelief')}</span>
          <select
            id="gm-section-relief"
            class="field-select"
            data-testid="section-relief"
            value={String(sectionRelief.value)}
            onChange={(e) => (sectionRelief.value = Number(e.currentTarget.value))}
          >
            {SECTION_RELIEF_OPTIONS.map((r) => (
              <option key={r} value={String(r)} dir="ltr">
                × {r}
              </option>
            ))}
          </select>
        </label>
        <div class="field-inline">
          <button
            type="button"
            class={drawing ? 'btn-secondary on' : 'btn-secondary'}
            data-testid="section-draw"
            aria-pressed={drawing}
            disabled={!loaded || (full && !drawing)}
            onClick={toggleSectionDrawing}
          >
            {drawing ? t('sectionDrawCancel') : t('sectionDraw')}
          </button>
        </div>
        {drawing && (
          <p class="field-hint section-drawing-hint" data-testid="section-drawing-hint">
            {t('sectionDrawHint')}
          </p>
        )}
        {full && !drawing && <p class="field-hint">{t('sectionFull')}</p>}
      </section>
      <section class="panel-section">
        <h2 class="section-title">{t('sectionIsoTitle')}</h2>
        <p class="field-hint">{t('sectionIsoIntro')}</p>
        <IsoCut />
      </section>
    </div>
  );
}

function safeName(s: string): string {
  return (s || 'site').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'site';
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

async function svgToPng(svg: string, width: number, height: number, scale: number): Promise<Blob | null> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('svg'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The chosen line's section, drawn across the bottom of the map while the Section tab is open. */
export function SectionDrawer() {
  if (studyTab.value !== 'section') return null;
  const lines = sectionLines.value;
  const line = lines.find((l) => l.id === selectedSectionId.value);
  const profile = line ? sectionProfiles.value.get(line.id) : undefined;
  if (!line || !profile) return null;
  const dark = theme.value === 'dark';
  const { svg } = sectionSvgFor(line, profile, dark);
  const base = `${safeName(projectName.value)}-section-${line.tag}`;

  const saveSvg = () => {
    const out = sectionSvgFor(line, profile, false);
    download(new Blob([out.svg], { type: 'image/svg+xml' }), `${base}.svg`);
  };
  const savePng = async () => {
    const out = sectionSvgFor(line, profile, false);
    const png = await svgToPng(out.svg, out.width, out.height, 2);
    if (png) download(png, `${base}.png`);
  };

  return (
    <div class="section-drawer" data-testid="section-drawer" role="region" aria-label={sectionTitle(line, profile)}>
      <div class="section-drawer-head">
        <div class="section-drawer-tabs" role="tablist">
          {lines.map((l) => (
            <button
              key={l.id}
              type="button"
              role="tab"
              aria-selected={l.id === line.id}
              class={l.id === line.id ? 'on' : ''}
              onClick={() => (selectedSectionId.value = l.id)}
            >
              {l.tag}–{l.tag}′
            </button>
          ))}
        </div>
        <span class="section-drawer-title">{sectionTitle(line, profile)}</span>
        <button type="button" class="btn-secondary btn-small" data-testid="section-save-svg" onClick={saveSvg}>
          SVG
        </button>
        <button type="button" class="btn-secondary btn-small" data-testid="section-save-png" onClick={() => void savePng()}>
          PNG
        </button>
        <button
          type="button"
          class="btn-icon"
          aria-label={t('sectionHide')}
          title={t('sectionHide')}
          onClick={() => (selectedSectionId.value = null)}
        >
          ×
        </button>
      </div>
      {/* Built by renderSectionSvg from numbers and escaped text only. */}
      <div class="section-drawer-body" dangerouslySetInnerHTML={{ __html: svg }} />
      {!profile.hasTerrain && <p class="field-hint section-drawer-note">{t('sectionNoTerrain')}</p>}
    </div>
  );
}
