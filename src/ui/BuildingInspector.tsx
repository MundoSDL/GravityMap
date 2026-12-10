// src/ui/BuildingInspector.tsx
import { useEffect, useState } from 'preact/hooks';
import { Building2, Check, PencilRuler, Replace, RotateCcw, Trash2, X } from 'lucide-preact';
import {
  buildingHeightOverrides,
  demolishBuilding,
  hoveredBuilding,
  removeNewBuilding,
  replaceBuilding,
  selectedBuildingFeature,
  selectedBuildingId,
  setBuildingHeightOverride,
} from '../data/site-loader';
import { userModelIdOf } from '../model/placed-model';
import type { BuildingUse, HeightSource } from '../model/types';
import { isUserBuildingId, MAX_NEW_HEIGHT_M } from '../state/building-edits';
import { t, type TranslationKey } from '../i18n/index';
import { startBuildingDraw } from './building-edits-actions';

export const USE_LABEL: Record<BuildingUse, TranslationKey> = {
  residential: 'useResidential',
  commercial: 'useCommercial',
  industrial: 'useIndustrial',
  public: 'usePublic',
  religious: 'useReligious',
  education: 'useEducation',
  transport: 'useTransport',
  agricultural: 'useAgricultural',
  other: 'useOther',
  unknown: 'useUnknown',
};

function formatUseLabel(use?: BuildingUse): string {
  return t(USE_LABEL[use ?? 'unknown'] ?? 'useUnknown');
}

function getHeightSourceBadge(source: HeightSource, isOverridden: boolean): {
  label: string;
  bg: string;
  color: string;
} {
  if (isOverridden) {
    return {
      label: t('hsUserOverride'),
      bg: '#dbeafe',
      color: '#1e40af',
    };
  }
  switch (source) {
    case 'measured':
      return { label: t('hsMeasured'), bg: '#dcfce7', color: '#166534' };
    case 'floors':
      return { label: t('hsFloors'), bg: '#e0f2fe', color: '#075985' };
    case 'class_default':
      return { label: t('hsClassDefault'), bg: '#fef3c7', color: '#92400e' };
    case 'global_default':
    default:
      return { label: t('hsGlobalDefault'), bg: '#f3f4f6', color: '#4b5563' };
  }
}

/**
 * Floating tooltip rendered inside the map viewport when hovering a building footprint.
 */
export function BuildingHoverTooltip() {
  const hovered = hoveredBuilding.value;
  if (!hovered) return null;

  const { props, x, y } = hovered;
  const isOverridden = buildingHeightOverrides.value[props.id] !== undefined;
  const badge = getHeightSourceBadge(props.height_source, isOverridden);
  const title = props.name || formatUseLabel(props.use);

  return (
    <div
      data-testid="building-hover-tooltip"
      style={{
        position: 'absolute',
        left: `${x + 14}px`,
        top: `${y + 14}px`,
        zIndex: 25,
        pointerEvents: 'none',
        minWidth: '175px',
        maxWidth: '240px',
        padding: '8px 10px',
        borderRadius: '6px',
        background: 'rgba(24, 24, 27, 0.94)',
        color: '#f4f4f5',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.22)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        fontSize: '12px',
        lineHeight: 1.4,
      }}
    >
      <div
        style={{
          fontWeight: 500,
          color: '#ffffff',
          marginBottom: '4px',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {title}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          marginBottom: '3px',
        }}
      >
        <span style={{ color: '#a1a1aa' }}>{t('inspHeight')}</span>
        <span
          class="mono"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            fontWeight: 500,
            color: '#ffffff',
          }}
        >
          <span>{props.height_m.toFixed(1)} m</span>
          <span
            style={{
              fontSize: '11px',
              padding: '1px 5px',
              borderRadius: '3px',
              background: badge.bg,
              color: badge.color,
              fontWeight: 500,
            }}
          >
            {badge.label}
          </span>
        </span>
      </div>

      {props.floors !== undefined && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginBottom: '2px',
          }}
        >
          <span style={{ color: '#a1a1aa' }}>{t('inspFloors')}</span>
          <span class="mono">{props.floors}</span>
        </div>
      )}

      {props.name && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginBottom: '2px',
          }}
        >
          <span style={{ color: '#a1a1aa' }}>{t('inspUse')}</span>
          <span>{formatUseLabel(props.use)}</span>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: '4px',
          paddingTop: '4px',
          borderTop: '1px solid rgba(255, 255, 255, 0.1)',
          fontSize: '11px',
          color: '#a1a1aa',
        }}
      >
        <span>{t('inspSource')}</span>
        <span class="mono">
          {props.source?.sourceId === 'user-model'
            ? t('modelSourceYours')
            : isUserBuildingId(props.id)
              ? t('inspSourceUser')
              : 'Overture / OSM'}
        </span>
      </div>
    </div>
  );
}

/**
 * Right-panel inspector card for the currently selected building, allowing height overrides.
 */
export function BuildingInspectorCard() {
  const feature = selectedBuildingFeature.value;
  const overrides = buildingHeightOverrides.value;

  const props = feature?.properties;
  const [heightInput, setHeightInput] = useState<string>(
    props ? String(props.height_m) : '9',
  );

  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceHeight, setReplaceHeight] = useState<string>(
    props ? String(props.height_m) : '9',
  );

  useEffect(() => {
    if (props) {
      setHeightInput(String(props.height_m));
    }
  }, [props?.id, props?.height_m]);

  useEffect(() => {
    setReplaceOpen(false);
    if (props) setReplaceHeight(String(props.height_m));
  }, [props?.id]);

  if (!feature || !props) {
    return null;
  }

  const isOverridden = overrides[props.id] !== undefined;
  const badge = getHeightSourceBadge(props.height_source, isOverridden);
  // A slab of a model the user placed: edited in "Your 3D models", not by height override.
  const modelId = userModelIdOf(feature);

  const handleApply = (e: Event) => {
    e.preventDefault();
    const parsed = Number.parseFloat(heightInput);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1000) {
      setBuildingHeightOverride(props.id, parsed);
    }
  };

  const handleReset = () => {
    setBuildingHeightOverride(props.id, null);
  };

  const isDrawn = isUserBuildingId(props.id);
  // Models the user placed are theirs to manage in their own list, not context to demolish.
  const isPlacedModel = props.source.sourceId === 'user-model';
  const newHeight = Number.parseFloat(replaceHeight);
  const newHeightOk =
    Number.isFinite(newHeight) && newHeight > 0 && newHeight <= MAX_NEW_HEIGHT_M;

  const actionButton = (primary: boolean) => ({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '5px',
    flex: 1,
    padding: '6px 8px',
    borderRadius: '4px',
    border: primary ? 'none' : '1px solid var(--border-strong)',
    background: primary ? 'var(--accent)' : 'var(--bg-surface)',
    color: primary ? '#ffffff' : 'var(--text-primary)',
    fontSize: '12px',
    fontWeight: 500,
    cursor: 'pointer',
  });

  return (
    <div
      class="building-inspector-card"
      data-testid="building-inspector-card"
      style={{
        padding: '12px',
        borderRadius: '6px',
        background: 'var(--bg-muted)',
        border: '1px solid var(--accent)',
        marginBottom: '16px',
        fontSize: '12px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '8px',
        }}
      >
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontWeight: 500,
            color: 'var(--accent)',
            fontSize: '11px',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          <Building2 size={14} />
          <span>{isDrawn ? t('inspSelectedNew') : t('inspSelected')}</span>
        </span>
        <button
          type="button"
          data-testid="close-building-inspector-btn"
          aria-label={t('inspDeselect')}
          onClick={() => {
            selectedBuildingId.value = null;
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '2px',
            border: 'none',
            background: 'transparent',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
          }}
        >
          <X size={14} />
        </button>
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '5px',
          marginBottom: '12px',
        }}
      >
        {props.name && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>{t('inspName')}</span>
            <span style={{ fontWeight: 500 }}>{props.name}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--text-secondary)' }}>{t('inspUse')}</span>
          <span style={{ fontWeight: 500 }}>{formatUseLabel(props.use)}</span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--text-secondary)' }}>{t('inspHeight')}</span>
          <span
            class="mono"
            data-testid="inspector-building-height"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              fontWeight: 500,
            }}
          >
            <span>{props.height_m.toFixed(1)} m</span>
            <span
              data-testid="inspector-height-source-badge"
              style={{
                fontSize: '11px',
                padding: '1px 5px',
                borderRadius: '3px',
                background: badge.bg,
                color: badge.color,
                fontWeight: 500,
              }}
            >
              {badge.label}
            </span>
          </span>
        </div>

        {props.floors !== undefined && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--text-secondary)' }}>{t('inspFloors')}</span>
            <span class="mono">{props.floors}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'var(--text-secondary)' }}>ID</span>
          <span
            class="mono"
            title={props.id}
            style={{
              fontSize: '11px',
              color: 'var(--text-muted)',
              maxWidth: '170px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {props.id}
          </span>
        </div>
      </div>

      {modelId ? (
        <p
          data-testid="inspector-user-model-note"
          style={{
            margin: 0,
            paddingTop: '10px',
            borderTop: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)',
            lineHeight: 1.45,
          }}
        >
          {t('modelInspNote')}
        </p>
      ) : (
      /* Height Override Form */
      <form
        onSubmit={handleApply}
        style={{
          paddingTop: '10px',
          borderTop: '1px solid var(--border-subtle)',
        }}
      >
        <label
          htmlFor="building-height-override-input"
          style={{
            display: 'block',
            fontSize: '11px',
            fontWeight: 500,
            color: 'var(--text-secondary)',
            marginBottom: '6px',
          }}
        >
          {t('inspOverrideLabel')}
        </label>
        <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
          <input
            id="building-height-override-input"
            data-testid="building-height-input"
            type="number"
            step="0.1"
            min="1"
            max="1000"
            value={heightInput}
            onInput={(e) =>
              setHeightInput((e.currentTarget as HTMLInputElement).value)
            }
            class="mono"
            style={{
              flex: 1,
              minWidth: 0,
              padding: '6px 8px',
              borderRadius: '4px',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '12px',
            }}
          />
          <button
            type="submit"
            data-testid="apply-height-override-btn"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '6px 10px',
              borderRadius: '4px',
              border: 'none',
              background: 'var(--accent)',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Check size={13} />
            <span>{t('inspApply')}</span>
          </button>
        </div>

        {isOverridden && (
          <button
            type="button"
            data-testid="reset-height-override-btn"
            onClick={handleReset}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              padding: '5px 8px',
              borderRadius: '4px',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
              fontSize: '11px',
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={12} />
            <span>{t('inspResetDefault')}</span>
          </button>
        )}
      </form>
      )}

      {!isPlacedModel && (
        <div
          data-testid="building-change-actions"
          style={{
            marginTop: '10px',
            paddingTop: '10px',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          {isDrawn ? (
            <button
              type="button"
              data-testid="remove-new-building-btn"
              onClick={() => removeNewBuilding(props.id)}
              style={{ ...actionButton(false), width: '100%' }}
            >
              <Trash2 size={13} />
              <span>{t('inspRemoveNew')}</span>
            </button>
          ) : (
            <>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  data-testid="demolish-building-btn"
                  onClick={() => demolishBuilding(props.id)}
                  style={actionButton(false)}
                >
                  <Trash2 size={13} />
                  <span>{t('inspDemolish')}</span>
                </button>
                <button
                  type="button"
                  data-testid="replace-building-btn"
                  aria-expanded={replaceOpen}
                  onClick={() => setReplaceOpen(!replaceOpen)}
                  style={actionButton(false)}
                >
                  <Replace size={13} />
                  <span>{t('inspReplace')}</span>
                </button>
              </div>
              {replaceOpen && (
                <div data-testid="replace-form" style={{ marginTop: '10px' }}>
                  <label
                    htmlFor="replace-height-input"
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      fontWeight: 500,
                      color: 'var(--text-secondary)',
                      marginBottom: '6px',
                    }}
                  >
                    {t('replaceHeightLabel')}
                  </label>
                  <input
                    id="replace-height-input"
                    data-testid="replace-height-input"
                    type="number"
                    step="0.1"
                    min="1"
                    max={MAX_NEW_HEIGHT_M}
                    value={replaceHeight}
                    onInput={(e) => setReplaceHeight((e.currentTarget as HTMLInputElement).value)}
                    class="mono"
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '6px 8px',
                      marginBottom: '6px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '12px',
                    }}
                  />
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      data-testid="replace-draw-btn"
                      disabled={!newHeightOk}
                      onClick={() =>
                        startBuildingDraw({
                          replaces: props.id,
                          height_m: newHeight,
                          use: props.use ?? 'unknown',
                          ...(props.name ? { name: props.name } : {}),
                        })
                      }
                      style={actionButton(true)}
                    >
                      <PencilRuler size={13} />
                      <span>{t('replaceDraw')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="replace-same-btn"
                      disabled={!newHeightOk}
                      onClick={() =>
                        replaceBuilding({ replaces: props.id, height_m: newHeight, ring: null })
                      }
                      style={actionButton(false)}
                    >
                      <span>{t('replaceSame')}</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
