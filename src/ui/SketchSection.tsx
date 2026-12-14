// src/ui/SketchSection.tsx
// "Sketch notes" in the left panel (v0.29.0): pick a tool, draw on the map, then name, colour,
// turn round or delete a sketch. The drawing itself happens in map/sketch-layers.ts.
import { ArrowUpRight, Eye, Hexagon, Pencil, Trash2, ArrowLeftRight, type LucideIcon } from 'lucide-preact';
import { t, type TranslationKey } from '../i18n/index';
import {
  hasArrowHead,
  MAX_SKETCH_LABEL,
  MAX_SKETCHES,
  SKETCH_COLORS,
  SKETCH_KINDS,
  type SketchItem,
  type SketchKind,
} from '../model/sketch';
import {
  cancelSketchDraft,
  chooseSketchColor,
  clearSketches,
  finishSketchDraft,
  removeSketch,
  reverseSketch,
  selectedSketchId,
  sketchColor,
  sketchColorChosen,
  sketchDraft,
  sketches,
  sketchesVisible,
  sketchTool,
  updateSketch,
} from '../state/sketches';
import { pickSketchTool } from './sketch-actions';

const TOOL_TEXT: Record<SketchKind, { label: TranslationKey; desc: TranslationKey; name: TranslationKey; icon: LucideIcon }> = {
  access: { label: 'sketchToolAccess', desc: 'sketchDescAccess', name: 'sketchNameAccess', icon: ArrowUpRight },
  sightline: { label: 'sketchToolSightline', desc: 'sketchDescSightline', name: 'sketchNameSightline', icon: Eye },
  freehand: { label: 'sketchToolFreehand', desc: 'sketchDescFreehand', name: 'sketchNameFreehand', icon: Pencil },
  zone: { label: 'sketchToolZone', desc: 'sketchDescZone', name: 'sketchNameZone', icon: Hexagon },
};

/** "Access arrow 2": the sketch's label, or its kind and its number among sketches of that kind. */
function sketchName(item: SketchItem, list: readonly SketchItem[]): string {
  if (item.label.trim()) return item.label.trim();
  const n = list.filter((s) => s.kind === item.kind).findIndex((s) => s.id === item.id) + 1;
  return t(TOOL_TEXT[item.kind].name, { n });
}

export function SketchSection() {
  const list = sketches.value;
  const tool = sketchTool.value;
  const selectedId = selectedSketchId.value;
  const selected = list.find((s) => s.id === selectedId) ?? null;
  const draft = sketchDraft.value;
  const activeColor = selected ? selected.color : sketchColorChosen.value ? sketchColor.value : null;

  const minDraft = tool === 'zone' ? 3 : 2;

  return (
    <div class="sketch-section" data-testid="sketch-section">
      <p class="field-hint">{t('sketchHint')}</p>
      <div role="group" aria-label={t('sketchToolsAria')} class="segmented basemap-grid">
        {SKETCH_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            data-testid={`sketch-tool-${kind}`}
            aria-pressed={tool === kind}
            title={t(TOOL_TEXT[kind].desc)}
            disabled={list.length >= MAX_SKETCHES}
            onClick={() => pickSketchTool(kind)}
          >
            {t(TOOL_TEXT[kind].label)}
          </button>
        ))}
      </div>
      {list.length >= MAX_SKETCHES && <p class="field-hint">{t('sketchLimit', { max: MAX_SKETCHES })}</p>}

      {tool !== 'none' && (
        <div class="sketch-drawing" data-testid="sketch-drawing" role="status">
          <span class="field-hint">{tool === 'freehand' ? t('sketchHelpFreehand') : t('sketchHelpPath')}</span>
          <div class="field-inline">
            {tool !== 'freehand' && (
              <button
                type="button"
                class="btn-secondary"
                data-testid="sketch-finish"
                disabled={draft.length < minDraft}
                onClick={() => finishSketchDraft()}
              >
                {t('sketchFinish')}
              </button>
            )}
            <button
              type="button"
              class="btn-secondary"
              data-testid="sketch-cancel"
              onClick={() => {
                cancelSketchDraft();
                pickSketchTool(tool);
              }}
            >
              {draft.length > 0 ? t('sketchCancel') : t('sketchDone')}
            </button>
          </div>
        </div>
      )}

      <div class="sketch-colors" role="group" aria-label={t('sketchColor')}>
        {SKETCH_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            class="sketch-swatch"
            style={{ background: c }}
            data-testid={`sketch-color-${c.slice(1)}`}
            aria-pressed={activeColor === c}
            aria-label={t('sketchUseColor', { color: c })}
            title={c}
            onClick={() => chooseSketchColor(c)}
          />
        ))}
      </div>

      {selected && (
        <div class="sketch-editor" data-testid="sketch-editor">
          <label class="field-row">
            <span class="field-row-label">{t('sketchLabelField')}</span>
            <input
              class="field-input"
              type="text"
              maxLength={MAX_SKETCH_LABEL}
              value={selected.label}
              placeholder={t('sketchLabelPlaceholder')}
              data-testid="sketch-label-input"
              onInput={(e) => updateSketch(selected.id, { label: e.currentTarget.value })}
            />
          </label>
          <div class="field-inline">
            {hasArrowHead(selected.kind) && (
              <button
                type="button"
                class="btn-secondary"
                data-testid="sketch-reverse"
                onClick={() => reverseSketch(selected.id)}
              >
                <ArrowLeftRight size={13} /> <span>{t('sketchReverse')}</span>
              </button>
            )}
            <button
              type="button"
              class="btn-secondary"
              data-testid="sketch-delete"
              onClick={() => removeSketch(selected.id)}
            >
              <Trash2 size={13} /> <span>{t('sketchDelete')}</span>
            </button>
          </div>
        </div>
      )}

      {list.length > 0 && (
        <ul class="sketch-list" aria-label={t('sketchListAria')} data-testid="sketch-list">
          {list.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                class={s.id === selectedId ? 'sketch-row on' : 'sketch-row'}
                data-testid={`sketch-row-${s.id}`}
                aria-pressed={s.id === selectedId}
                onClick={() => {
                  if (tool !== 'none') pickSketchTool(tool);
                  selectedSketchId.value = s.id === selectedId ? null : s.id;
                }}
              >
                <i class="sketch-dot" style={{ background: s.color }} />
                <span class="sketch-row-name">{sketchName(s, list)}</span>
                <span class="sketch-row-kind">{t(TOOL_TEXT[s.kind].label)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div class="sketch-foot">
        <label class="check-row">
          <input
            type="checkbox"
            data-testid="sketch-visible"
            checked={sketchesVisible.value}
            onChange={(e) => (sketchesVisible.value = e.currentTarget.checked)}
          />
          <span>{t('sketchShow')}</span>
        </label>
        {list.length > 0 && (
          <button
            type="button"
            class="btn-secondary"
            data-testid="sketch-clear"
            onClick={() => {
              if (window.confirm(t('sketchClearConfirm', { n: list.length }))) clearSketches();
            }}
          >
            {t('sketchClear')}
          </button>
        )}
      </div>
    </div>
  );
}
