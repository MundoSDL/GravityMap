// src/ui/DrawToolbar.tsx
import {
  Circle,
  Square,
  Pentagon,
  MousePointer,
  Trash2,
  Map as MapIcon,
  AlertTriangle,
  type LucideIcon,
} from 'lucide-preact';
import { BASEMAP_OPTIONS } from '../map/basemaps';
import type { DrawModeId } from '../storage/projects';
import {
  drawMode,
  basemapStyle,
  siteBoundary,
  siteAreaM2,
  siteAreaInfo,
  setDrawMode,
  setBasemapStyle,
  clearBoundary,
} from '../state/project';

interface DrawToolItem {
  id: DrawModeId;
  label: string;
  shortcut: string;
  icon: LucideIcon;
  description: string;
}

const DRAW_TOOLS: DrawToolItem[] = [
  {
    id: 'circle',
    label: 'Circle',
    shortcut: 'C',
    icon: Circle,
    description: 'Draw circular site boundary from center outward (C)',
  },
  {
    id: 'rectangle',
    label: 'Rectangle',
    shortcut: 'R',
    icon: Square,
    description: 'Draw rectangular site boundary (R)',
  },
  {
    id: 'polygon',
    label: 'Polygon',
    shortcut: 'P',
    icon: Pentagon,
    description: 'Draw custom multi-vertex polygon boundary (P)',
  },
  {
    id: 'select',
    label: 'Select / Edit',
    shortcut: 'S',
    icon: MousePointer,
    description: 'Select boundary to drag or edit vertices (S)',
  },
];

export function DrawToolbar() {
  const currentMode = drawMode.value;
  const currentBasemap = basemapStyle.value;
  const hasBoundary = siteBoundary.value !== null && siteAreaM2.value > 0;
  const areaInfo = siteAreaInfo.value;

  const handleModeClick = (mode: DrawModeId) => {
    if (currentMode === mode) {
      setDrawMode('static');
    } else {
      setDrawMode(mode);
    }
  };

  return (
    <div class="draw-toolbar" data-testid="draw-toolbar">
      {/* 1. Drawing Mode Buttons */}
      <div style={{ marginBottom: '16px' }}>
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
              fontSize: '0.75rem',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            Boundary Tools
          </span>
          <span
            class="mono"
            style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}
          >
            {hasBoundary
              ? currentMode === 'select'
                ? 'Click outside or Esc to lock'
                : 'Dbl-click boundary to edit'
              : 'Esc to cancel'}
          </span>
        </div>

        <div
          role="group"
          aria-label="Site Boundary Drawing Tools"
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '6px',
          }}
        >
          {DRAW_TOOLS.map((tool) => {
            const Icon = tool.icon;
            const isActive = currentMode === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                class={`draw-tool-btn ${isActive ? 'active' : ''}`}
                data-testid={`draw-tool-${tool.id}`}
                aria-pressed={isActive}
                title={tool.description}
                onClick={() => handleModeClick(tool.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  border: isActive
                    ? '1px solid var(--accent)'
                    : '1px solid var(--border-subtle)',
                  background: isActive
                    ? 'var(--accent-subtle)'
                    : 'var(--bg-surface)',
                  color: isActive ? 'var(--accent)' : 'var(--text-primary)',
                  fontSize: '0.8rem',
                  fontWeight: isActive ? 600 : 500,
                  cursor: 'pointer',
                  transition: 'all 0.12s ease',
                }}
              >
                <span
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Icon size={15} strokeWidth={2} />
                  <span>{tool.label}</span>
                </span>
                <kbd
                  class="mono"
                  style={{
                    fontSize: '0.68rem',
                    padding: '1px 4px',
                    borderRadius: '3px',
                    background: isActive
                      ? 'var(--bg-surface)'
                      : 'var(--bg-muted)',
                    color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  {tool.shortcut}
                </kbd>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Live Area Readout Card */}
      <div
        class="area-readout-card"
        data-testid="area-readout-card"
        style={{
          padding: '12px',
          borderRadius: '6px',
          background: 'var(--bg-muted)',
          border: areaInfo.exceedsMaxLimit
            ? '1px solid #dc2626'
            : '1px solid var(--border-subtle)',
          marginBottom: '16px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '4px',
          }}
        >
          <span
            style={{
              fontSize: '0.72rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--text-secondary)',
            }}
          >
            Site Area
          </span>
          {hasBoundary && (
            <span
              class="mono"
              data-testid="site-area-ha"
              style={{
                fontSize: '0.75rem',
                fontWeight: 600,
                color: 'var(--accent)',
              }}
            >
              {areaInfo.haFormatted}
            </span>
          )}
        </div>

        {hasBoundary ? (
          <div>
            <div
              class="mono"
              data-testid="site-area-m2"
              style={{
                fontSize: '1.05rem',
                fontWeight: 600,
                color: 'var(--text-primary)',
                marginBottom: areaInfo.exceedsMaxLimit ? '8px' : '10px',
              }}
            >
              {areaInfo.m2Formatted}
            </div>

            {areaInfo.exceedsMaxLimit && (
              <div
                role="alert"
                data-testid="area-limit-warning"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '6px',
                  padding: '8px',
                  borderRadius: '4px',
                  background: '#fef2f2',
                  color: '#b91c1c',
                  fontSize: '0.75rem',
                  lineHeight: 1.4,
                  marginBottom: '10px',
                  border: '1px solid #fecaca',
                }}
              >
                <AlertTriangle
                  size={15}
                  style={{ flexShrink: 0, marginTop: '1px' }}
                />
                <span>
                  Site exceeds maximum 9 km² limit (9,000,000 m²). Please draw a
                  smaller boundary before loading context data.
                </span>
              </div>
            )}

            <button
              type="button"
              data-testid="clear-boundary-btn"
              onClick={() => clearBoundary()}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '6px 10px',
                borderRadius: '4px',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontSize: '0.76rem',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <Trash2 size={13} />
              <span>Clear Boundary (Del)</span>
            </button>
          </div>
        ) : (
          <div
            data-testid="no-boundary-message"
            style={{
              fontSize: '0.8rem',
              color: 'var(--text-muted)',
              padding: '4px 0',
            }}
          >
            No site boundary drawn
          </div>
        )}
      </div>

      {/* 3. Basemap Style Switcher */}
      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            marginBottom: '8px',
          }}
        >
          <MapIcon size={14} style={{ color: 'var(--text-secondary)' }} />
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
            }}
          >
            Basemap Style
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="Basemap Style"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '6px',
          }}
        >
          {BASEMAP_OPTIONS.map((option) => {
            const isSelected = currentBasemap === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                data-testid={`basemap-${option.id}`}
                title={option.description}
                onClick={() => setBasemapStyle(option.id)}
                style={{
                  gridColumn: option.id === 'none' ? '1 / -1' : undefined,
                  padding: '6px 8px',
                  borderRadius: '5px',
                  border: isSelected
                    ? '1px solid var(--accent)'
                    : '1px solid var(--border-subtle)',
                  background: isSelected
                    ? 'var(--accent-subtle)'
                    : 'var(--bg-surface)',
                  color: isSelected ? 'var(--accent)' : 'var(--text-primary)',
                  fontSize: '0.76rem',
                  fontWeight: isSelected ? 600 : 500,
                  textAlign: 'center',
                  cursor: 'pointer',
                  transition: 'all 0.12s ease',
                }}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
