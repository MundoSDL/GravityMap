// src/ui/StylePanel.tsx
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  Download,
  Grid,
  Layers,
  Palette,
  Plus,
  RotateCcw,
  Ruler,
  Sun,
  Trash2,
  Upload,
} from 'lucide-preact';
import { solarPosition, sunAnalysisResult } from '../data/analysis-loader';
import { t, type TranslationKey } from '../i18n/index';
import { BUILT_IN_PALETTES } from '../style/palettes';
import { BUILT_IN_PRESETS } from '../style/presets';
import { computeSolarAtmosphere } from '../style/solar-lighting';
import {
  activePaletteId,
  activeStylePreset,
  applyColorPalette,
  customPresets,
  deleteCustomPreset,
  diagramMode,
  exportStylePresetJson,
  hydrateCustomPresets,
  importStylePresetJson,
  mmToScreenPx,
  previewScaleRatio,
  resetStyleToDefault,
  saveCurrentAsCustomPreset,
  selectBuiltInPreset,
  setBuildingHatchPattern,
  setPreviewScaleRatio,
  solarAtmosphereEnabled,
  toggleDiagramMode,
  toggleSolarAtmosphere,
} from '../style/state';
import {
  PRINT_SCALE_RATIOS,
  type HatchPatternId,
  type PaletteCategory,
  type PrintScaleRatio,
} from '../style/types';

const HATCH_OPTIONS: Array<{ id: HatchPatternId; labelKey: TranslationKey }> = [
  { id: 'none', labelKey: 'hatchSolid' },
  { id: 'diagonal', labelKey: 'hatchDiagonal' },
  { id: 'cross', labelKey: 'hatchCross' },
  { id: 'dots', labelKey: 'hatchDots' },
];

const CATEGORY_FILTERS: Array<{
  id: PaletteCategory | 'all';
  labelKey: TranslationKey;
}> = [
  { id: 'all', labelKey: 'paletteFilterAll' },
  { id: 'architectural', labelKey: 'paletteFilterArch' },
  { id: 'material', labelKey: 'paletteFilterMaterial' },
  { id: 'editorial', labelKey: 'paletteFilterEditorial' },
  { id: 'nature', labelKey: 'paletteFilterNature' },
  { id: 'dark', labelKey: 'paletteFilterDark' },
];

export function StylePanel() {
  const preset = activeStylePreset.value;
  const currentPaletteId = activePaletteId.value;
  const isDiagram = diagramMode.value;
  const solarEnabled = solarAtmosphereEnabled.value;
  const scaleRatio = previewScaleRatio.value;
  const savedPresets = customPresets.value;

  const [paletteFilter, setPaletteFilter] = useState<PaletteCategory | 'all'>(
    'all',
  );
  const [customNameInput, setCustomNameInput] = useState<string>('');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void hydrateCustomPresets();
  }, []);

  const currentSolarPos = solarPosition.value;
  const currentSunAnalysis = sunAnalysisResult.value;
  const altitude_deg =
    currentSolarPos?.altitude_deg ?? currentSunAnalysis?.altitude_deg ?? 48;
  const bearing_deg =
    currentSolarPos?.bearing_deg ?? currentSunAnalysis?.bearing_deg ?? 180;
  const atm = computeSolarAtmosphere(altitude_deg, bearing_deg);

  const activeHatch: HatchPatternId = preset.layers.building.hatch ?? 'none';
  const buildingStrokeMm = preset.layers.building.strokeWidth_mm ?? 0.32;
  const buildingStrokePx = mmToScreenPx(buildingStrokeMm, scaleRatio);

  const filteredPalettes =
    paletteFilter === 'all'
      ? BUILT_IN_PALETTES
      : BUILT_IN_PALETTES.filter((p) => p.category === paletteFilter);

  const handleSaveCustomPreset = async () => {
    const label =
      customNameInput.trim() || `${preset.name} (${savedPresets.length + 1})`;
    await saveCurrentAsCustomPreset(label);
    setCustomNameInput('');
  };

  const handleExportJson = () => {
    const json = exportStylePresetJson(preset);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${preset.id || 'gravitymap-style'}.style.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      importStylePresetJson(text);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : t('styleInvalidJson'),
      );
    } finally {
      input.value = '';
    }
  };

  return (
    <div
      class="style-panel"
      data-testid="style-panel"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
    >
      {/* Active Style Summary + Reset Style Button */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '7px 10px',
          borderRadius: '6px',
          background: 'var(--bg-muted)',
          border: '1px solid var(--border-subtle)',
          fontSize: '0.75rem',
        }}
      >
        <span>
          {t('stylePresetLabel')} <strong>{preset.name}</strong>
        </span>
        <button
          type="button"
          data-testid="reset-style-preset-btn"
          onClick={() => resetStyleToDefault()}
          title={t('styleResetTitle')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '4px 8px',
            borderRadius: '5px',
            border: '1px solid var(--border-strong)',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            fontSize: '0.72rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <RotateCcw size={12} />
          <span>{t('styleResetBtn')}</span>
        </button>
      </div>

      {/* 1. Diagram Mode & Dynamic Solar Color Temperature Toggles */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          padding: '10px',
          borderRadius: '6px',
          background: 'var(--bg-muted)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Layers size={14} style={{ color: 'var(--text-secondary)' }} />
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                {t('styleDiagramMode')}
              </div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
                {t('styleDiagramModeHint')}
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="toggle-diagram-mode"
            aria-pressed={isDiagram}
            onClick={() => toggleDiagramMode()}
            style={{
              padding: '4px 10px',
              borderRadius: '999px',
              border: '1px solid var(--border-strong)',
              background: isDiagram ? 'var(--accent)' : 'var(--bg-surface)',
              color: isDiagram ? '#ffffff' : 'var(--text-primary)',
              fontSize: '0.72rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isDiagram ? t('commonOnUpper') : t('commonOffUpper')}
          </button>
        </div>

        <div
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Sun
              size={14}
              style={{
                color: solarEnabled ? '#d97706' : 'var(--text-secondary)',
              }}
            />
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                {t('styleSolarColorTemp')}
              </div>
              <div
                class="mono"
                data-testid="solar-kelvin-badge"
                style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}
              >
                {atm.kelvin}K · {atm.phaseLabel}
              </div>
            </div>
          </div>
          <button
            type="button"
            data-testid="toggle-solar-atmosphere"
            aria-pressed={solarEnabled}
            onClick={() => toggleSolarAtmosphere()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '999px',
              border: '1px solid var(--border-strong)',
              background: solarEnabled ? 'var(--accent)' : 'var(--bg-surface)',
              color: solarEnabled ? '#ffffff' : 'var(--text-primary)',
              fontSize: '0.72rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: atm.lightColorHex,
                border: '1px solid rgba(0,0,0,0.25)',
                display: 'inline-block',
              }}
            />
            <span>
              {solarEnabled ? t('styleSolarAuto') : t('commonOffUpper')}
            </span>
          </button>
        </div>
      </div>

      {/* 2. 6 Built-In Architectural Style Presets */}
      <div>
        <div
          style={{
            fontSize: '0.72rem',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            color: 'var(--text-secondary)',
            marginBottom: '6px',
          }}
        >
          {t('stylePresetsHeading')}
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '6px',
          }}
        >
          {BUILT_IN_PRESETS.map((item) => {
            const isSelected = preset.id === item.id;
            const swatches = [
              item.background,
              item.layers.building.fill ?? '#d6d1c7',
              item.layers.road.casingColor ?? '#d4d4ce',
              item.layers.green.fill ?? '#cde0c9',
              item.layers.water.fill ?? '#b8d8eb',
            ];

            return (
              <button
                key={item.id}
                type="button"
                data-testid={`style-preset-${item.id}`}
                aria-pressed={isSelected}
                onClick={() => selectBuiltInPreset(item.id)}
                title={item.description}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                  padding: '7px 8px',
                  borderRadius: '6px',
                  border: isSelected
                    ? '1.5px solid var(--accent)'
                    : '1px solid var(--border-subtle)',
                  background: isSelected
                    ? 'var(--accent-subtle)'
                    : 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    fontSize: '0.76rem',
                    fontWeight: isSelected ? 700 : 600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>{item.name}</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    height: '8px',
                    borderRadius: '3px',
                    overflow: 'hidden',
                    border: '1px solid rgba(0,0,0,0.15)',
                  }}
                >
                  {swatches.map((color, idx) => (
                    <span
                      key={idx}
                      style={{ flex: 1, background: color }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. 24 Curated 5-Color Architectural Palettes */}
      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '6px',
          }}
        >
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '0.72rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--text-secondary)',
            }}
          >
            <Palette size={13} />
            <span>
              {t('stylePalettesHeading', { count: BUILT_IN_PALETTES.length })}
            </span>
          </span>
        </div>

        {/* Category Filter Pills */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '4px',
            marginBottom: '8px',
          }}
        >
          {CATEGORY_FILTERS.map((cat) => {
            const active = paletteFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                data-testid={`palette-filter-${cat.id}`}
                onClick={() => setPaletteFilter(cat.id)}
                style={{
                  padding: '2px 7px',
                  borderRadius: '999px',
                  border: '1px solid var(--border-subtle)',
                  background: active ? 'var(--text-primary)' : 'var(--bg-muted)',
                  color: active ? 'var(--bg-surface)' : 'var(--text-secondary)',
                  fontSize: '0.67rem',
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                }}
              >
                {t(cat.labelKey)}
              </button>
            );
          })}
        </div>

        <div
          data-testid="palette-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '5px',
            maxHeight: '168px',
            overflowY: 'auto',
            paddingRight: '2px',
          }}
        >
          {filteredPalettes.map((pal) => {
            const isSelected = currentPaletteId === pal.id;
            return (
              <button
                key={pal.id}
                type="button"
                data-testid={`palette-${pal.id}`}
                aria-pressed={isSelected}
                onClick={() => applyColorPalette(pal)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  padding: '5px 6px',
                  borderRadius: '5px',
                  border: isSelected
                    ? '1.5px solid var(--accent)'
                    : '1px solid var(--border-subtle)',
                  background: isSelected
                    ? 'var(--accent-subtle)'
                    : 'var(--bg-surface)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span
                  style={{
                    fontSize: '0.69rem',
                    fontWeight: isSelected ? 600 : 500,
                    color: 'var(--text-primary)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {pal.name}
                </span>
                <span
                  style={{
                    display: 'flex',
                    width: '100%',
                    height: '8px',
                    borderRadius: '2px',
                    overflow: 'hidden',
                    border: '1px solid rgba(0,0,0,0.15)',
                  }}
                >
                  {pal.colors.map((hex, i) => (
                    <span key={i} style={{ flex: 1, background: hex }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Building Hatch Pattern & Print Scale Line-Weight Preview */}
      <div
        style={{
          padding: '10px',
          borderRadius: '6px',
          background: 'var(--bg-muted)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontSize: '0.71rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: 'var(--text-secondary)',
              marginBottom: '6px',
            }}
          >
            <Grid size={12} />
            <span>{t('styleHatchHeading')}</span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '4px',
            }}
          >
            {HATCH_OPTIONS.map((opt) => {
              const active = activeHatch === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`hatch-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setBuildingHatchPattern(opt.id)}
                  style={{
                    padding: '5px 4px',
                    borderRadius: '4px',
                    border: active
                      ? '1px solid var(--accent)'
                      : '1px solid var(--border-subtle)',
                    background: active ? 'var(--accent)' : 'var(--bg-surface)',
                    color: active ? '#ffffff' : 'var(--text-primary)',
                    fontSize: '0.71rem',
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {t(opt.labelKey)}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '6px',
            }}
          >
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '0.71rem',
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                color: 'var(--text-secondary)',
              }}
            >
              <Ruler size={12} />
              <span>{t('styleLineWeightScale')}</span>
            </span>
            <span
              class="mono"
              style={{ fontSize: '0.67rem', color: 'var(--text-secondary)' }}
            >
              {buildingStrokeMm}mm → {buildingStrokePx}px
            </span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '4px',
            }}
          >
            {PRINT_SCALE_RATIOS.map((ratio: PrintScaleRatio) => {
              const active = scaleRatio === ratio;
              return (
                <button
                  key={ratio}
                  type="button"
                  data-testid={`scale-ratio-${ratio}`}
                  aria-pressed={active}
                  onClick={() => setPreviewScaleRatio(ratio)}
                  class="mono"
                  style={{
                    padding: '5px 4px',
                    borderRadius: '4px',
                    border: active
                      ? '1px solid var(--accent)'
                      : '1px solid var(--border-subtle)',
                    background: active ? 'var(--accent)' : 'var(--bg-surface)',
                    color: active ? '#ffffff' : 'var(--text-primary)',
                    fontSize: '0.7rem',
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                  }}
                >
                  1:{ratio}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 5. Custom Presets & JSON Import / Export */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div
          style={{
            fontSize: '0.71rem',
            fontWeight: 600,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            color: 'var(--text-secondary)',
          }}
        >
          {t('styleCustomPresetsHeading')}
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            data-testid="custom-preset-name-input"
            placeholder={t('styleCustomPresetPlaceholder')}
            value={customNameInput}
            onInput={(e) =>
              setCustomNameInput((e.currentTarget as HTMLInputElement).value)
            }
            style={{
              flex: 1,
              minWidth: 0,
              padding: '6px 8px',
              borderRadius: '5px',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.75rem',
            }}
          />
          <button
            type="button"
            data-testid="save-custom-preset-btn"
            onClick={() => void handleSaveCustomPreset()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '6px 9px',
              borderRadius: '5px',
              border: '1px solid var(--border-strong)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.74rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Plus size={13} />
            <span>{t('commonSave')}</span>
          </button>
        </div>

        {savedPresets.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {savedPresets.map((cp) => (
              <div
                key={cp.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '5px 8px',
                  borderRadius: '5px',
                  border: '1px solid var(--border-subtle)',
                  background:
                    preset.id === cp.id
                      ? 'var(--accent-subtle)'
                      : 'var(--bg-surface)',
                  fontSize: '0.74rem',
                }}
              >
                <button
                  type="button"
                  onClick={() => selectBuiltInPreset(cp.id)}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--text-primary)',
                    fontWeight: preset.id === cp.id ? 600 : 500,
                    cursor: 'pointer',
                    padding: 0,
                    textAlign: 'left',
                  }}
                >
                  {cp.name}
                </button>
                <button
                  type="button"
                  aria-label={t('styleDeletePresetAria', { name: cp.name })}
                  onClick={() => void deleteCustomPreset(cp.id)}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: '2px',
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            data-testid="export-preset-json-btn"
            onClick={handleExportJson}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              padding: '6px 8px',
              borderRadius: '5px',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.73rem',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Download size={13} />
            <span>{t('styleExportJson')}</span>
          </button>

          <button
            type="button"
            data-testid="import-preset-json-btn"
            onClick={() => fileInputRef.current?.click()}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
              padding: '6px 8px',
              borderRadius: '5px',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.73rem',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Upload size={13} />
            <span>{t('styleImportJson')}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportFile(e)}
          />
        </div>

        {importError && (
          <div
            role="alert"
            style={{ fontSize: '0.71rem', color: '#dc2626' }}
          >
            {importError}
          </div>
        )}
      </div>
    </div>
  );
}
