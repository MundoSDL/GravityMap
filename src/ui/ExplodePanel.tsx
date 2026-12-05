// src/ui/ExplodePanel.tsx
// Explode tab (Phase 11), after the redesign: a mode switch (explode the layers of one map, or
// stack several diagrams), the plates with drag to reorder, gap, relief and numbering, the
// diagrams to stack, and saved views with pictures. ThreeView draws the stack.
import { useState } from 'preact/hooks';
import { siteModel } from '../data/site-loader';
import { t, type TranslationKey } from '../i18n/index';
import {
  addStackDiagram,
  explodeGap,
  explodeMode,
  gapMax,
  GAP_MIN_M,
  GAP_STEP_M,
  hiddenPlates,
  movePlate,
  moveTo,
  plateLabels,
  plateOrder,
  RELIEF_OPTIONS,
  reliefFactor,
  removeStackDiagram,
  STACK_DIAGRAMS,
  stackDiagrams,
  togglePlate,
  type PlateId,
  type StackDiagramId,
} from '../state/explode';
import { sunAnalysisResult, sunHoursBands, sunTimeMinutes, windSeason } from '../data/analysis-loader';
import {
  cameraReadable,
  deleteSavedView,
  MAX_SAVED_VIEWS,
  requestSavedView,
  saveCurrentView,
  savedViews,
  viewsPngExporter,
} from '../state/views';
import { siteSideM } from './explode-tab';
import { viewMode } from './workspace-state';

export const PLATE_LABEL: Record<PlateId, TranslationKey> = {
  sun: 'plateSunHours',
  buildings: 'plateBuildings',
  ground: 'plateRoadsGreen',
  terrain: 'plateTerrain',
};

const PLATE_HINT: Record<PlateId, TranslationKey> = {
  sun: 'plateHintAnalysis',
  buildings: 'plateHintExtruded',
  ground: 'plateHintFlat',
  terrain: 'plateHintRelief',
};

const SEASON_LABEL: Record<string, TranslationKey> = {
  annual: 'seasonAnnual',
  DJF: 'seasonDjf',
  MAM: 'seasonMam',
  JJA: 'seasonJja',
  SON: 'seasonSon',
};

function clock(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(Math.round(minutes % 60)).padStart(2, '0');
  return `${h}:${m}`;
}

/** A diagram's name as the panel and the labels show it ("Shadows · 14:00"). */
export function diagramName(id: StackDiagramId): string {
  switch (id) {
    case 'heights':
      return t('diagHeights');
    case 'shadows':
      return t('plateShadowsAt', { time: clock(sunTimeMinutes.value) });
    case 'sunhours':
      return t('plateSunHours');
    case 'wind':
    default:
      return t('diagWindSeason', { season: t(SEASON_LABEL[windSeason.value] ?? 'seasonAnnual') });
  }
}

/** Whether a diagram has its data yet; a hint on where to get it when not. */
function diagramReady(id: StackDiagramId): TranslationKey | null {
  if (id === 'shadows' && !sunAnalysisResult.value) return 'subShadowsNone';
  if (id === 'sunhours' && sunHoursBands.value.length === 0) return 'subSunNone';
  return null;
}

const DRAG_PLATE = 'application/x-gm-plate';
const DRAG_DIAGRAM = 'application/x-gm-diagram';

function Grip({
  label,
  onMove,
}: {
  label: string;
  onMove?: (step: -1 | 1) => void;
}) {
  return (
    <span
      class="gm-grip"
      role={onMove ? 'button' : undefined}
      tabIndex={onMove ? 0 : undefined}
      aria-label={onMove ? label : undefined}
      title={label}
      aria-hidden={onMove ? undefined : true}
      onKeyDown={(e) => {
        if (!onMove) return;
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          onMove(-1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          onMove(1);
        }
      }}
    >
      ⋮⋮
    </span>
  );
}

function ModeSection() {
  const mode = explodeMode.value;
  return (
    <section class="panel-section">
      <h2 class="section-title">{t('explodeModeTitle')}</h2>
      <div role="group" aria-label={t('explodeModeTitle')} class="segmented explode-mode">
        {(['layers', 'stack'] as const).map((id) => (
          <button
            key={id}
            type="button"
            data-testid={`explode-mode-${id}`}
            aria-pressed={mode === id}
            onClick={() => (explodeMode.value = id)}
          >
            {t(id === 'layers' ? 'explodeModeLayers' : 'explodeModeStack')}
          </button>
        ))}
      </div>
      <p class="field-hint">{t('explodeModeHint')}</p>
      {!siteModel.value && (
        <p class="field-hint" data-testid="explode-needs-site">
          {t('explodeNeedsSite')}
        </p>
      )}
    </section>
  );
}

function PlatesSection() {
  const order = plateOrder.value;
  const hidden = hiddenPlates.value;
  const gap = explodeGap.value;
  const max = Math.max(gapMax(siteSideM()), gap);
  const [dragOver, setDragOver] = useState<number | null>(null);

  return (
    <section class="panel-section">
      <h2 class="section-title">
        {t('explodePlatesTitle')} <span class="section-count">· {t('explodeTopToBottom')}</span>
      </h2>
      <ul class="plate-list" data-testid="plate-list">
        {order.map((id, i) => {
          const name = t(PLATE_LABEL[id]);
          return (
            <li
              key={id}
              class={dragOver === i ? 'gm-lr drag-over' : 'gm-lr'}
              data-testid={`plate-${id}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer?.setData(DRAG_PLATE, id);
                if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (!e.dataTransfer?.types.includes(DRAG_PLATE)) return;
                e.preventDefault();
                setDragOver(i);
              }}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => {
                const from = e.dataTransfer?.getData(DRAG_PLATE) as PlateId | undefined;
                setDragOver(null);
                if (!from) return;
                e.preventDefault();
                const fromIndex = order.indexOf(from);
                plateOrder.value = moveTo(order, from, fromIndex < i ? i + 1 : i);
              }}
            >
              <Grip
                label={t('explodeDragPlate', { name })}
                onMove={(step) => (plateOrder.value = movePlate(order, id, step))}
              />
              <label class="check-row">
                <input
                  type="checkbox"
                  data-testid={`plate-show-${id}`}
                  checked={!hidden.has(id)}
                  onChange={() => togglePlate(id)}
                />
                <span>{name}</span>
              </label>
              <span class="field-hint gm-lr-hint">{t(PLATE_HINT[id])}</span>
            </li>
          );
        })}
      </ul>

      <label class="field-row" for="gm-explode-gap">
        <span class="field-row-label">{t('explodeGap')}</span>
        <input
          id="gm-explode-gap"
          class="field-range"
          type="range"
          data-testid="explode-gap"
          min={GAP_MIN_M}
          max={max}
          step={GAP_STEP_M}
          value={gap}
          aria-valuetext={`${gap} m`}
          onInput={(e) => (explodeGap.value = Number(e.currentTarget.value))}
        />
        <span class="mono field-row-value" dir="ltr" data-testid="explode-gap-value">
          {gap} m
        </span>
      </label>
      <label class="field-row" for="gm-explode-relief">
        <span class="field-row-label">{t('explodeRelief')}</span>
        <select
          id="gm-explode-relief"
          class="field-select"
          data-testid="explode-relief"
          value={String(reliefFactor.value)}
          onChange={(e) => (reliefFactor.value = Number(e.currentTarget.value))}
        >
          {RELIEF_OPTIONS.map((r) => (
            <option key={r} value={String(r)} dir="ltr">
              × {r}
            </option>
          ))}
        </select>
      </label>
      <label class="check-row">
        <input
          type="checkbox"
          data-testid="explode-labels"
          checked={plateLabels.value}
          onChange={(e) => (plateLabels.value = e.currentTarget.checked)}
        />
        <span>{t('explodeNumberPlates')}</span>
      </label>
    </section>
  );
}

function StackSection() {
  const stack = stackDiagrams.value;
  const available = STACK_DIAGRAMS.filter((d) => !stack.includes(d));
  const [over, setOver] = useState(false);

  const add = (id: StackDiagramId, index?: number) => {
    addStackDiagram(id, index);
    explodeMode.value = 'stack';
  };

  return (
    <section class="panel-section">
      <h2 class="section-title">{t('sectionStackDiagrams')}</h2>
      <ul
        class={over ? 'stack-drop drag-over' : 'stack-drop'}
        data-testid="stack-drop"
        aria-label={t('stackDropHint')}
        onDragOver={(e) => {
          if (!e.dataTransfer?.types.includes(DRAG_DIAGRAM)) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          setOver(false);
          const id = e.dataTransfer?.getData(DRAG_DIAGRAM) as StackDiagramId | undefined;
          if (!id) return;
          e.preventDefault();
          // Dropped on an item: in its place; on the empty part of the box: at the bottom.
          const li = (e.target as HTMLElement).closest('li[data-index]');
          const index = li ? Number(li.getAttribute('data-index')) : undefined;
          add(id, index);
        }}
      >
        {stack.length === 0 && <li class="field-hint stack-drop-hint">{t('stackDropHint')}</li>}
        {stack.map((id, i) => {
          const name = diagramName(id);
          const missing = diagramReady(id);
          return (
            <li
              key={id}
              class="gm-lr"
              data-index={i}
              data-testid={`stack-item-${id}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer?.setData(DRAG_DIAGRAM, id);
                if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
              }}
            >
              <Grip
                label={t('explodeDragPlate', { name })}
                onMove={(step) => (stackDiagrams.value = movePlate(stack, id, step))}
              />
              <span class="stack-name">
                {name}
                {missing && <span class="field-hint stack-missing"> · {t(missing)}</span>}
              </span>
              <button
                type="button"
                class="btn-icon stack-remove"
                data-testid={`stack-remove-${id}`}
                aria-label={t('stackRemove', { name })}
                title={t('stackRemove', { name })}
                onClick={() => removeStackDiagram(id)}
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>
      {available.map((id) => {
        const name = diagramName(id);
        return (
          <div
            key={id}
            class="gm-lr"
            data-testid={`stack-option-${id}`}
            draggable
            onDragStart={(e) => {
              e.dataTransfer?.setData(DRAG_DIAGRAM, id);
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
            }}
          >
            <Grip label={t('stackDragHint', { name })} />
            <span>{name}</span>
            <button
              type="button"
              class="btn-secondary btn-small"
              data-testid={`stack-add-${id}`}
              aria-label={t('stackAddAria', { name })}
              onClick={() => add(id)}
            >
              {t('stackAdd')}
            </button>
          </div>
        );
      })}
    </section>
  );
}

function ViewsSection() {
  const views = savedViews.value;
  const readable = cameraReadable.value && viewMode.value === '3d';
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const empty = Math.max(0, MAX_SAVED_VIEWS - views.length);

  const save = () => {
    saveCurrentView(t('savedViewDefaultName', { n: views.length + 1 }));
  };
  const exportAll = async () => {
    const run = viewsPngExporter.current;
    if (!run || views.length === 0) return;
    setBusy(true);
    setNote(null);
    try {
      const n = await run(views);
      setNote(t('exportViewsDone', { n }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="panel-section">
      <h2 class="section-title">
        {t('sectionViews')}{' '}
        <span class="section-count">
          · {t('viewsCountOf', { n: views.length, max: MAX_SAVED_VIEWS })}
        </span>
      </h2>
      <div class="view-grid" data-testid="explode-views">
        {views.map((v, i) => {
          const label = v.name || t('savedViewDefaultName', { n: i + 1 });
          return (
            <div key={v.id} class="view-cell">
              <button
                type="button"
                class="gm-view"
                data-testid={`explode-view-${i}`}
                title={label}
                onClick={() => {
                  viewMode.value = '3d';
                  requestSavedView(v);
                }}
              >
                {v.thumb ? (
                  <img class="gm-thumb" src={v.thumb} alt="" />
                ) : (
                  <span class="gm-thumb" aria-hidden="true" />
                )}
                <span class="gm-view-name">{label}</span>
              </button>
              <button
                type="button"
                class="gm-view-delete"
                data-testid={`explode-view-delete-${i}`}
                aria-label={t('savedViewDeleteAria', { name: label })}
                title={t('savedViewDeleteAria', { name: label })}
                onClick={() => deleteSavedView(v.id)}
              >
                ×
              </button>
            </div>
          );
        })}
        {Array.from({ length: empty }, (_, i) => (
          <button
            key={`empty-${i}`}
            type="button"
            class="gm-empty"
            data-testid={i === 0 ? 'explode-view-save' : undefined}
            aria-label={t('viewSaveAria')}
            title={readable ? t('viewSaveAria') : t('savedViewsOpen3d')}
            disabled={!readable}
            onClick={save}
          >
            + {t('viewSaveSlot')}
          </button>
        ))}
      </div>
      <button
        type="button"
        class="btn-secondary"
        data-testid="export-views-png"
        disabled={views.length === 0 || !readable || busy}
        onClick={() => void exportAll()}
      >
        {busy ? t('exportViewsBusy') : t('exportViewsPng')}
      </button>
      {note && (
        <p class="field-hint" role="status">
          {note}
        </p>
      )}
    </section>
  );
}

export function ExplodePanel() {
  return (
    <div class="explode-panel" data-testid="explode-panel">
      <ModeSection />
      <PlatesSection />
      <StackSection />
      <ViewsSection />
      <p class="field-hint explode-note">{t('explodeExportNote')}</p>
    </div>
  );
}
