// src/ui/BuildingEdits.tsx
// The "Site changes" card (v0.21.0): the prompt while a new footprint is being drawn, and the lists
// of demolished and new buildings with a button to put each back or take it away.
import { Building2, Trash2, Undo2, X } from 'lucide-preact';
import { removeNewBuilding, restoreBuilding, selectedBuildingId } from '../data/site-loader';
import { t } from '../i18n/index';
import {
  buildingDraw,
  buildingDrawError,
  demolishedBuildings,
  hasBuildingEdits,
  newBuildings,
} from '../state/building-edits';
import { USE_LABEL } from './BuildingInspector';
import { cancelBuildingDraw } from './building-edits-actions';

const smallButton = {
  display: 'flex',
  alignItems: 'center',
  gap: '4px',
  flexShrink: 0,
  padding: '3px 8px',
  borderRadius: '4px',
  border: '1px solid var(--border-strong)',
  background: 'var(--bg-surface)',
  color: 'var(--text-primary)',
  fontSize: '11px',
  cursor: 'pointer',
} as const;

const heading = {
  fontSize: '11px',
  fontWeight: 500,
  color: 'var(--text-secondary)',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  margin: '8px 0 4px',
} as const;

export function BuildingEditsCard() {
  const drawing = buildingDraw.value;
  const demolished = demolishedBuildings.value;
  const added = newBuildings.value;
  if (!drawing && !hasBuildingEdits.value) return null;
  const error = buildingDrawError.value;

  return (
    <div
      class="building-edits-card"
      data-testid="building-edits-card"
      style={{
        padding: '12px',
        borderRadius: '6px',
        background: 'var(--bg-muted)',
        border: '1px solid var(--border-subtle)',
        marginBottom: '16px',
        fontSize: '12px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          fontWeight: 500,
          fontSize: '11px',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          color: 'var(--text-secondary)',
        }}
      >
        <Building2 size={14} />
        <span>{t('editsTitle')}</span>
      </div>

      {drawing && (
        <div data-testid="building-draw-prompt" style={{ marginTop: '8px' }}>
          <div style={{ fontWeight: 500, marginBottom: '4px' }}>{t('editsDrawing')}</div>
          <div style={{ color: 'var(--text-secondary)', marginBottom: '8px' }}>
            {t('editsDrawHint')}
          </div>
          {error && (
            <div
              role="alert"
              data-testid="building-draw-error"
              style={{ color: 'var(--danger, #b42318)', marginBottom: '8px' }}
            >
              {t(error)}
            </div>
          )}
          <button
            type="button"
            data-testid="building-draw-cancel"
            onClick={cancelBuildingDraw}
            style={smallButton}
          >
            <X size={12} />
            <span>{t('editsDrawCancel')}</span>
          </button>
        </div>
      )}

      {demolished.length > 0 && (
        <div data-testid="demolished-list">
          <div style={heading}>{t('editsDemolished', { n: demolished.length })}</div>
          {demolished.map((d) => (
            <div
              key={d.id}
              data-testid="demolished-row"
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '3px 0' }}
            >
              <span
                title={d.id}
                style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {d.name ?? t(USE_LABEL[d.use ?? 'unknown'])}
                {d.height_m > 0 ? ` · ${d.height_m.toFixed(1)} m` : ''}
              </span>
              <button
                type="button"
                data-testid="restore-building-btn"
                onClick={() => restoreBuilding(d.id)}
                style={smallButton}
              >
                <Undo2 size={12} />
                <span>{t('editsRestore')}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {added.length > 0 && (
        <div data-testid="new-buildings-list">
          <div style={heading}>{t('editsNew', { n: added.length })}</div>
          {added.map((b) => (
            <div
              key={b.id}
              data-testid="new-building-row"
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '3px 0' }}
            >
              <button
                type="button"
                data-testid="select-new-building-btn"
                onClick={() => {
                  selectedBuildingId.value = b.id;
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: 0,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: '12px',
                  textAlign: 'start',
                  cursor: 'pointer',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {b.name ?? t(USE_LABEL[b.use])} · {b.height_m.toFixed(1)} m
              </button>
              <button
                type="button"
                data-testid="remove-new-building-row-btn"
                onClick={() => removeNewBuilding(b.id)}
                style={smallButton}
              >
                <Trash2 size={12} />
                <span>{t('editsRemove')}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {hasBuildingEdits.value && (
        <div style={{ marginTop: '8px', color: 'var(--text-secondary)', fontSize: '11px' }}>
          {t('editsNote')}
        </div>
      )}
    </div>
  );
}
