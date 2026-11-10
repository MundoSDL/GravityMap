// src/ui/ExportDialog.tsx
import { signal } from '@preact/signals';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import {
  Box,
  Download,
  FileCode,
  Info,
  Loader2,
  X,
} from 'lucide-preact';
import { sunAnalysisResult, sunHoursBands } from '../data/analysis-loader';
import { siteModel } from '../data/site-loader';
import { terrainResult } from '../data/terrain-loader';
import { exportSiteToDxfBlob } from '../export/dxf';
import { exportSiteToPdfBlob } from '../export/pdf';
import { exportSiteToPngBlob } from '../export/png';
import {
  computeSiteLocalBounds,
  exportSiteToSvgBlob,
  serializeSiteToSvgString,
} from '../export/svg';
import {
  DEFAULT_EXPORT_2D_OPTIONS,
  getPaperDimensionsMm,
  type AttributionCorner,
  type Export2DOptions,
  type ExportClipMode,
  type ExportExtraLayers,
  type ExportFormat2D,
} from '../export/types';
import { projectName } from '../state/project';
import { activeStylePreset } from '../style/state';
import type {
  PaperOrientation,
  PaperSizeId,
  PrintScaleRatio,
  StyledLayerId,
} from '../style/types';

export const isExportDialogOpen = signal<boolean>(false);

export function openExportDialog(): void {
  isExportDialogOpen.value = true;
}

export function closeExportDialog(): void {
  isExportDialogOpen.value = false;
}

const LAYER_CHECKBOXES: ReadonlyArray<{
  id: StyledLayerId;
  label: string;
  category: 'core' | 'analysis' | 'auxiliary';
}> = [
  { id: 'building', label: 'Buildings (Footprints)', category: 'core' },
  { id: 'road', label: 'Roads & Streets', category: 'core' },
  { id: 'rail', label: 'Railways', category: 'core' },
  { id: 'water', label: 'Water Bodies', category: 'core' },
  { id: 'green', label: 'Green Spaces & Parks', category: 'core' },
  { id: 'landuse', label: 'Land Use', category: 'core' },
  { id: 'contour', label: 'Elevation Contours', category: 'analysis' },
  { id: 'slope', label: 'Slope Classes', category: 'analysis' },
  { id: 'shadow', label: 'Cast Shadows', category: 'analysis' },
  { id: 'sunhours', label: 'Sun-Hours Heatmap', category: 'analysis' },
  { id: 'building_part', label: 'Building Parts / Overhangs', category: 'auxiliary' },
  { id: 'waterway', label: 'Waterways & Streams', category: 'auxiliary' },
  { id: 'parcel', label: 'Cadastral Parcels', category: 'auxiliary' },
  { id: 'tree', label: 'Trees', category: 'auxiliary' },
];

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/**
 * 2D Architectural Export Modal Dialog:
 * - Formats: SVG, PDF, PNG (150/300 DPI), DXF (AutoCAD R12 meters).
 * - Paper size (A4..A1) and scale (Fit to Paper, 1:500, 1:1000, 1:2000, 1:5000).
 * - Clip mode (Drawn Boundary vs +100m Context Buffer).
 * - Layer inclusion checkboxes.
 * - Live Vector SVG preview thumbnail.
 * - Keyboard shortcut: `Ctrl/Cmd + E` to open, `Escape` to close.
 */
export function ExportDialog() {
  const isOpen = isExportDialogOpen.value;

  const [format, setFormat] = useState<ExportFormat2D>(DEFAULT_EXPORT_2D_OPTIONS.format);
  const [paperSize, setPaperSize] = useState<PaperSizeId>(DEFAULT_EXPORT_2D_OPTIONS.paperSize);
  const [orientation, setOrientation] = useState<PaperOrientation>(
    DEFAULT_EXPORT_2D_OPTIONS.orientation,
  );
  const [scale, setScale] = useState<PrintScaleRatio | 0>(DEFAULT_EXPORT_2D_OPTIONS.scale);
  const [clipMode, setClipMode] = useState<ExportClipMode>(DEFAULT_EXPORT_2D_OPTIONS.clipMode);
  const [dpi, setDpi] = useState<150 | 300>(DEFAULT_EXPORT_2D_OPTIONS.dpi);
  const [attributionCorner, setAttributionCorner] = useState<AttributionCorner>(
    DEFAULT_EXPORT_2D_OPTIONS.attributionCorner,
  );
  const [includeScaleBar, setIncludeScaleBar] = useState<boolean>(
    DEFAULT_EXPORT_2D_OPTIONS.includeScaleBar,
  );
  const [includeNorthArrow, setIncludeNorthArrow] = useState<boolean>(
    DEFAULT_EXPORT_2D_OPTIONS.includeNorthArrow,
  );
  const [includeFrameAndTitleBlock, setIncludeFrameAndTitleBlock] = useState<boolean>(
    DEFAULT_EXPORT_2D_OPTIONS.includeFrameAndTitleBlock,
  );

  const [enabledLayers, setEnabledLayers] = useState<Record<StyledLayerId, boolean>>({
    building: true,
    building_part: true,
    road: true,
    rail: true,
    water: true,
    waterway: true,
    green: true,
    landuse: true,
    contour: true,
    slope: false,
    shadow: true,
    sunhours: false,
    parcel: true,
    tree: true,
  });

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Global Keyboard Shortcut: Ctrl/Cmd + E toggles modal, Escape closes
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        isExportDialogOpen.value = !isExportDialogOpen.value;
      } else if (e.key === 'Escape' && isExportDialogOpen.value) {
        e.preventDefault();
        closeExportDialog();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const model = siteModel.value;
  const currentProjectName = projectName.value.trim() || 'Untitled Site Plan';
  const stylePreset = activeStylePreset.value;

  // Extra analysis layers (Shadows, Sun-Hours Heatmap, Terrain Slopes)
  const extras: ExportExtraLayers = useMemo(
    () => ({
      shadows: sunAnalysisResult.value?.shadows,
      sunHoursBands: sunHoursBands.value,
      slopePolygons: terrainResult.value?.slopePolygons,
    }),
    [],
  );

  // Compute local site bounds and physical sheet dimensions
  const siteLocalBounds = useMemo(() => {
    if (!model) return null;
    return computeSiteLocalBounds(model);
  }, [model]);

  const siteExtentFactor =
    clipMode === 'buffer' && model ? model.contextBuffer_m * 2 : 0;
  const siteW = siteLocalBounds ? siteLocalBounds.width + siteExtentFactor : 500;
  const siteH = siteLocalBounds ? siteLocalBounds.height + siteExtentFactor : 500;

  const paperDims = useMemo(() => {
    return getPaperDimensionsMm(
      paperSize,
      orientation,
      scale as PrintScaleRatio,
      siteW,
      siteH,
    );
  }, [paperSize, orientation, scale, siteW, siteH]);

  // Construct options for live preview & export
  const exportOptions: Export2DOptions = useMemo(
    () => ({
      format,
      paperSize,
      orientation,
      scale: (scale === 0
        ? paperDims.effectiveScaleRatio
        : scale) as PrintScaleRatio,
      clipMode,
      layers: enabledLayers,
      dpi,
      includeScaleBar,
      includeNorthArrow,
      includeFrameAndTitleBlock,
      attributionCorner,
      projectTitle: currentProjectName,
    }),
    [
      format,
      paperSize,
      orientation,
      scale,
      paperDims.effectiveScaleRatio,
      clipMode,
      enabledLayers,
      dpi,
      includeScaleBar,
      includeNorthArrow,
      includeFrameAndTitleBlock,
      attributionCorner,
      currentProjectName,
    ],
  );

  // Generate live Vector SVG string for the preview thumbnail
  const previewSvg = useMemo(() => {
    if (!model) return null;
    try {
      return serializeSiteToSvgString(model, stylePreset, exportOptions, extras);
    } catch (err) {
      console.warn('Failed to serialize SVG for preview:', err);
      return null;
    }
  }, [model, stylePreset, exportOptions, extras]);

  const toggleLayer = useCallback((layerId: StyledLayerId) => {
    setEnabledLayers((prev) => ({
      ...prev,
      [layerId]: !prev[layerId],
    }));
  }, []);

  const handleSelectAllLayers = useCallback(() => {
    setEnabledLayers((prev) => {
      const next = { ...prev };
      for (const item of LAYER_CHECKBOXES) {
        next[item.id] = true;
      }
      return next;
    });
  }, []);

  const handleDeselectAllLayers = useCallback(() => {
    setEnabledLayers((prev) => {
      const next = { ...prev };
      for (const item of LAYER_CHECKBOXES) {
        next[item.id] = false;
      }
      return next;
    });
  }, []);

  const handleDownload = async () => {
    if (!model) return;
    setIsExporting(true);
    setExportError(null);

    try {
      let blob: Blob;
      if (format === 'svg') {
        blob = exportSiteToSvgBlob(model, stylePreset, exportOptions, extras);
      } else if (format === 'pdf') {
        blob = await exportSiteToPdfBlob(model, stylePreset, exportOptions, extras);
      } else if (format === 'png') {
        blob = await exportSiteToPngBlob(model, stylePreset, exportOptions, extras);
      } else {
        blob = exportSiteToDxfBlob(model, stylePreset, exportOptions, extras);
      }

      const sanitized =
        currentProjectName
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'site-plan';

      const filename = `${sanitized}-${format}.${format}`;
      downloadBlob(blob, filename);
    } catch (err) {
      console.error('Export failed:', err);
      setExportError(
        err instanceof Error ? err.message : 'Export generation failed',
      );
    } finally {
      setIsExporting(false);
    }
  };

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="export-dialog-backdrop"
      data-testid="export-dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeExportDialog();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      }}
    >
      <div
        className="export-dialog-modal"
        data-testid="export-dialog-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-dialog-title"
        style={{
          width: '95vw',
          maxWidth: '1240px',
          height: '90vh',
          maxHeight: '880px',
          background: 'var(--bg-surface, #ffffff)',
          borderRadius: '12px',
          border: '1px solid var(--border-subtle, #e0e0dc)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: 'var(--text-primary, #161616)',
        }}
      >
        {/* Header */}
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-subtle, #e0e0dc)',
            background: 'var(--bg-surface, #ffffff)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <FileCode size={22} style={{ color: 'var(--accent, #1d4ed8)' }} />
            <div>
              <h2
                id="export-dialog-title"
                style={{
                  fontSize: '1.15rem',
                  fontWeight: 600,
                  letterSpacing: '-0.01em',
                  lineHeight: 1.2,
                }}
              >
                Export Architectural Plan
              </h2>
              <p
                style={{
                  fontSize: '0.78rem',
                  color: 'var(--text-secondary, #525252)',
                  marginTop: '2px',
                }}
              >
                2D vector &amp; CAD export with mm line weights, scale bar, north arrow, and title block
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span
              style={{
                fontFamily: 'var(--font-mono, monospace)',
                fontSize: '0.75rem',
                background: 'var(--bg-muted, #f6f6f4)',
                border: '1px solid var(--border-subtle, #e0e0dc)',
                padding: '3px 8px',
                borderRadius: '4px',
                color: 'var(--text-secondary, #525252)',
              }}
            >
              {paperDims.scaleLabel} ({orientation})
            </span>
            <button
              type="button"
              data-testid="export-dialog-close"
              aria-label="Close export dialog"
              onClick={closeExportDialog}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--text-muted, #767676)',
                padding: '4px',
                borderRadius: '6px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={20} />
            </button>
          </div>
        </header>

        {/* Modal Body: Left Controls (Scrollable) | Right Live SVG Preview */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '460px 1fr',
            flex: 1,
            overflow: 'hidden',
          }}
        >
          {/* Left Column: Formats, Paper, Scale, Layers */}
          <div
            style={{
              padding: '20px',
              overflowY: 'auto',
              borderRight: '1px solid var(--border-subtle, #e0e0dc)',
              display: 'flex',
              flexDirection: 'column',
              gap: '20px',
            }}
          >
            {/* Format Selection Tabs */}
            <section>
              <label
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--text-secondary, #525252)',
                  display: 'block',
                  marginBottom: '8px',
                }}
              >
                1. Export Format
              </label>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: '6px',
                }}
              >
                {(
                  [
                    { id: 'svg', label: 'SVG', hint: 'Illustrator / Inkscape' },
                    { id: 'pdf', label: 'PDF', hint: 'Vector Sheet' },
                    { id: 'png', label: 'PNG', hint: 'Raster (150/300)' },
                    { id: 'dxf', label: 'DXF', hint: 'AutoCAD R12' },
                  ] as const
                ).map((tab) => {
                  const isSelected = format === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={`export-format-${tab.id}`}
                      onClick={() => setFormat(tab.id)}
                      style={{
                        padding: '10px 8px',
                        borderRadius: '6px',
                        border: isSelected
                          ? '2px solid var(--accent, #1d4ed8)'
                          : '1px solid var(--border-subtle, #e0e0dc)',
                        background: isSelected
                          ? 'var(--accent-subtle, #eff6ff)'
                          : 'var(--bg-surface, #ffffff)',
                        color: isSelected
                          ? 'var(--accent, #1d4ed8)'
                          : 'var(--text-primary, #161616)',
                        cursor: 'pointer',
                        textAlign: 'center',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '2px',
                        transition: 'all 0.12s ease',
                      }}
                    >
                      <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        {tab.label}
                      </span>
                      <span
                        style={{
                          fontSize: '0.65rem',
                          color: isSelected
                            ? 'var(--accent, #1d4ed8)'
                            : 'var(--text-muted, #767676)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          width: '100%',
                        }}
                      >
                        {tab.hint}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* 3D Formats Preview Badge (Phase 6) */}
              <div
                style={{
                  marginTop: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  flexWrap: 'wrap',
                }}
              >
                <span
                  style={{
                    fontSize: '0.68rem',
                    color: 'var(--text-muted, #767676)',
                    fontWeight: 600,
                  }}
                >
                  3D Formats (Phase 6):
                </span>
                {(['OBJ', 'STL', 'GLB', '3DM', 'SKP'] as const).map((ext) => (
                  <span
                    key={ext}
                    style={{
                      fontFamily: 'var(--font-mono, monospace)',
                      fontSize: '0.65rem',
                      padding: '1px 5px',
                      borderRadius: '3px',
                      background: 'var(--bg-muted, #f6f6f4)',
                      border: '1px solid var(--border-subtle, #e0e0dc)',
                      color: 'var(--text-muted, #767676)',
                    }}
                  >
                    {ext}
                  </span>
                ))}
              </div>

              {/* Revit Workflow Callout Note per §6.11 */}
              <div
                style={{
                  marginTop: '8px',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  background: 'var(--bg-muted, #f6f6f4)',
                  border: '1px solid var(--border-subtle, #e0e0dc)',
                  fontSize: '0.74rem',
                  color: 'var(--text-secondary, #525252)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                  lineHeight: 1.4,
                }}
              >
                <Info
                  size={15}
                  style={{
                    color: 'var(--accent, #1d4ed8)',
                    flexShrink: 0,
                    marginTop: '2px',
                  }}
                />
                <span>
                  <strong>Revit workflow:</strong> import DXF (meters) for 2D site &amp; topography linework, or link 3DM / SKP in Phase 6.
                </span>
              </div>
            </section>

            {/* Paper Size, Orientation, and Print Scale Controls */}
            <section>
              <label
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--text-secondary, #525252)',
                  display: 'block',
                  marginBottom: '8px',
                }}
              >
                2. Paper &amp; Sheet Scale
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* Paper Size Buttons */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary, #525252)',
                      width: '80px',
                    }}
                  >
                    Size:
                  </span>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, 1fr)',
                      gap: '4px',
                      flex: 1,
                    }}
                  >
                    {(['A4', 'A3', 'A2', 'A1'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        data-testid={`export-paper-${sz}`}
                        onClick={() => setPaperSize(sz)}
                        style={{
                          padding: '6px 0',
                          borderRadius: '4px',
                          border:
                            paperSize === sz
                              ? '1.5px solid var(--accent, #1d4ed8)'
                              : '1px solid var(--border-subtle, #e0e0dc)',
                          background:
                            paperSize === sz
                              ? 'var(--accent-subtle, #eff6ff)'
                              : 'var(--bg-surface, #ffffff)',
                          color:
                            paperSize === sz
                              ? 'var(--accent, #1d4ed8)'
                              : 'var(--text-primary, #161616)',
                          fontWeight: paperSize === sz ? 700 : 500,
                          fontSize: '0.78rem',
                          cursor: 'pointer',
                        }}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Orientation Buttons */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary, #525252)',
                      width: '80px',
                    }}
                  >
                    Orientation:
                  </span>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '4px',
                      flex: 1,
                    }}
                  >
                    {(
                      [
                        { id: 'landscape', label: 'Landscape' },
                        { id: 'portrait', label: 'Portrait' },
                      ] as const
                    ).map((ort) => (
                      <button
                        key={ort.id}
                        type="button"
                        data-testid={`export-orientation-${ort.id}`}
                        onClick={() => setOrientation(ort.id)}
                        style={{
                          padding: '6px 0',
                          borderRadius: '4px',
                          border:
                            orientation === ort.id
                              ? '1.5px solid var(--accent, #1d4ed8)'
                              : '1px solid var(--border-subtle, #e0e0dc)',
                          background:
                            orientation === ort.id
                              ? 'var(--accent-subtle, #eff6ff)'
                              : 'var(--bg-surface, #ffffff)',
                          color:
                            orientation === ort.id
                              ? 'var(--accent, #1d4ed8)'
                              : 'var(--text-primary, #161616)',
                          fontWeight: orientation === ort.id ? 700 : 500,
                          fontSize: '0.78rem',
                          cursor: 'pointer',
                        }}
                      >
                        {ort.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Print Scale Selector */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary, #525252)',
                      width: '80px',
                    }}
                  >
                    Scale:
                  </span>
                  <select
                    data-testid="export-scale-select"
                    value={scale}
                    onChange={(e) =>
                      setScale(Number((e.target as HTMLSelectElement).value) as PrintScaleRatio | 0)
                    }
                    style={{
                      flex: 1,
                      padding: '6px 8px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-subtle, #e0e0dc)',
                      background: 'var(--bg-surface, #ffffff)',
                      color: 'var(--text-primary, #161616)',
                      fontSize: '0.8rem',
                      fontFamily: 'var(--font-mono, monospace)',
                    }}
                  >
                    <option value={0}>Fit to Paper ({paperDims.scaleLabel})</option>
                    <option value={500}>1:500</option>
                    <option value={1000}>1:1000</option>
                    <option value={2000}>1:2000</option>
                    <option value={5000}>1:5000</option>
                  </select>
                </div>

                {/* Computed Effective Scale Readout */}
                <div
                  style={{
                    fontSize: '0.74rem',
                    fontFamily: 'var(--font-mono, monospace)',
                    color: 'var(--accent, #1d4ed8)',
                    background: 'var(--accent-subtle, #eff6ff)',
                    padding: '5px 8px',
                    borderRadius: '4px',
                    border: '1px solid var(--accent, #1d4ed8)',
                    borderOpacity: 0.3,
                  }}
                >
                  Effective Sheet Scale: <strong>{paperDims.scaleLabel}</strong> ({paperDims.width_mm} × {paperDims.height_mm} mm)
                </div>

                {/* Clip Mode (Boundary vs +100m Context Buffer) */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary, #525252)',
                      width: '80px',
                    }}
                  >
                    Clip:
                  </span>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '4px',
                      flex: 1,
                    }}
                  >
                    {(
                      [
                        { id: 'buffer', label: '+100m Context Buffer' },
                        { id: 'boundary', label: 'Drawn Site Boundary' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`export-clip-${m.id}`}
                        onClick={() => setClipMode(m.id)}
                        style={{
                          padding: '6px 4px',
                          borderRadius: '4px',
                          border:
                            clipMode === m.id
                              ? '1.5px solid var(--accent, #1d4ed8)'
                              : '1px solid var(--border-subtle, #e0e0dc)',
                          background:
                            clipMode === m.id
                              ? 'var(--accent-subtle, #eff6ff)'
                              : 'var(--bg-surface, #ffffff)',
                          color:
                            clipMode === m.id
                              ? 'var(--accent, #1d4ed8)'
                              : 'var(--text-primary, #161616)',
                          fontWeight: clipMode === m.id ? 700 : 500,
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* DPI Selector (Only for PNG format) */}
                {format === 'png' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        fontSize: '0.78rem',
                        color: 'var(--text-secondary, #525252)',
                        width: '80px',
                      }}
                    >
                      DPI:
                    </span>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: '4px',
                        flex: 1,
                      }}
                    >
                      {(
                        [
                          { id: 150, label: '150 DPI (Fast)' },
                          { id: 300, label: '300 DPI (Print)' },
                        ] as const
                      ).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          data-testid={`export-dpi-${d.id}`}
                          onClick={() => setDpi(d.id)}
                          style={{
                            padding: '6px 4px',
                            borderRadius: '4px',
                            border:
                              dpi === d.id
                                ? '1.5px solid var(--accent, #1d4ed8)'
                                : '1px solid var(--border-subtle, #e0e0dc)',
                            background:
                              dpi === d.id
                                ? 'var(--accent-subtle, #eff6ff)'
                                : 'var(--bg-surface, #ffffff)',
                            color:
                              dpi === d.id
                                ? 'var(--accent, #1d4ed8)'
                                : 'var(--text-primary, #161616)',
                            fontWeight: dpi === d.id ? 700 : 500,
                            fontSize: '0.72rem',
                            cursor: 'pointer',
                          }}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Mandatory Attribution Position per §6.14 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      fontSize: '0.78rem',
                      color: 'var(--text-secondary, #525252)',
                      width: '80px',
                    }}
                  >
                    Attribution:
                  </span>
                  <select
                    data-testid="export-attribution-corner-select"
                    value={attributionCorner}
                    onChange={(e) =>
                      setAttributionCorner(
                        (e.target as HTMLSelectElement).value as AttributionCorner,
                      )
                    }
                    style={{
                      flex: 1,
                      padding: '6px 8px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-subtle, #e0e0dc)',
                      background: 'var(--bg-surface, #ffffff)',
                      color: 'var(--text-primary, #161616)',
                      fontSize: '0.78rem',
                    }}
                  >
                    <option value="bottom-right">Bottom-Right (Standard)</option>
                    <option value="bottom-left">Bottom-Left</option>
                    <option value="top-right">Top-Right</option>
                    <option value="top-left">Top-Left</option>
                  </select>
                </div>
              </div>
            </section>

            {/* Sheet Elements Toggles (Frame, Title Block, Scale Bar, North Arrow) */}
            <section>
              <label
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--text-secondary, #525252)',
                  display: 'block',
                  marginBottom: '8px',
                }}
              >
                3. Sheet Elements
              </label>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '6px',
                }}
              >
                {[
                  {
                    id: 'frame',
                    label: 'Frame & Title',
                    val: includeFrameAndTitleBlock,
                    set: setIncludeFrameAndTitleBlock,
                  },
                  {
                    id: 'scalebar',
                    label: 'Scale Bar',
                    val: includeScaleBar,
                    set: setIncludeScaleBar,
                  },
                  {
                    id: 'north',
                    label: 'North Arrow',
                    val: includeNorthArrow,
                    set: setIncludeNorthArrow,
                  },
                ].map((elem) => (
                  <label
                    key={elem.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '6px 8px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-subtle, #e0e0dc)',
                      background: elem.val
                        ? 'var(--accent-subtle, #eff6ff)'
                        : 'var(--bg-surface, #ffffff)',
                      fontSize: '0.72rem',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      data-testid={`export-element-${elem.id}`}
                      checked={elem.val}
                      onChange={(e) =>
                        elem.set((e.target as HTMLInputElement).checked)
                      }
                      style={{ cursor: 'pointer' }}
                    />
                    <span>{elem.label}</span>
                  </label>
                ))}
              </div>
            </section>

            {/* Layer Inclusion Checkboxes */}
            <section>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '8px',
                }}
              >
                <label
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--text-secondary, #525252)',
                  }}
                >
                  4. Layer Inclusion
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={handleSelectAllLayers}
                    style={{
                      background: 'none',
                      border: 'none',
                      fontSize: '0.7rem',
                      color: 'var(--accent, #1d4ed8)',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    All
                  </button>
                  <span style={{ color: 'var(--border-strong, #c6c6c0)' }}>·</span>
                  <button
                    type="button"
                    onClick={handleDeselectAllLayers}
                    style={{
                      background: 'none',
                      border: 'none',
                      fontSize: '0.7rem',
                      color: 'var(--text-muted, #767676)',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    None
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '6px',
                  maxHeight: '220px',
                  overflowY: 'auto',
                }}
              >
                {LAYER_CHECKBOXES.map((layer) => {
                  const isChecked = Boolean(enabledLayers[layer.id]);
                  return (
                    <label
                      key={layer.id}
                      data-testid={`export-layer-${layer.id}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '4px 6px',
                        borderRadius: '4px',
                        border: '1px solid var(--border-subtle, #e0e0dc)',
                        background: isChecked
                          ? 'var(--bg-muted, #f6f6f4)'
                          : 'var(--bg-surface, #ffffff)',
                        fontSize: '0.73rem',
                        cursor: 'pointer',
                        userSelect: 'none',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleLayer(layer.id)}
                        style={{ cursor: 'pointer' }}
                      />
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          color: isChecked
                            ? 'var(--text-primary, #161616)'
                            : 'var(--text-muted, #767676)',
                        }}
                      >
                        {layer.label}
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right Column: Live Vector SVG Sheet Preview Thumbnail & Download Bar */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              background: '#0f172a',
              overflow: 'hidden',
            }}
          >
            {/* Preview Toolbar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 16px',
                background: '#1e293b',
                borderBottom: '1px solid #334155',
                color: '#f8fafc',
                fontSize: '0.78rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontWeight: 600 }}>Live Vector Preview:</span>
                <span style={{ color: '#94a3b8' }}>
                  {stylePreset.name} Preset · {paperDims.scaleLabel}
                </span>
              </div>
              <span
                style={{
                  fontFamily: 'var(--font-mono, monospace)',
                  fontSize: '0.72rem',
                  color: '#64748b',
                }}
              >
                {paperDims.width_mm} × {paperDims.height_mm} mm
              </span>
            </div>

            {/* Scaled Preview Canvas Viewport */}
            <div
              className="export-dialog-preview-wrapper"
              data-testid="export-preview-viewport"
              style={{
                flex: 1,
                padding: '24px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                position: 'relative',
              }}
            >
              <style>{`
                .export-dialog-preview-wrapper svg {
                  width: 100% !important;
                  height: 100% !important;
                  display: block;
                  border-radius: 2px;
                }
              `}</style>

              {!model ? (
                <div
                  style={{
                    color: '#94a3b8',
                    textAlign: 'center',
                    maxWidth: '360px',
                    fontSize: '0.85rem',
                    lineHeight: 1.5,
                  }}
                >
                  <Box size={32} style={{ margin: '0 auto 12px auto', opacity: 0.5 }} />
                  <p>
                    No site model loaded yet. Draw a site boundary polygon on the map and click <strong>Load Site Data</strong> to export.
                  </p>
                </div>
              ) : previewSvg ? (
                <div
                  data-testid="export-svg-preview-frame"
                  style={{
                    width: orientation === 'landscape' ? '100%' : 'auto',
                    height: orientation === 'portrait' ? '100%' : 'auto',
                    maxWidth: '100%',
                    maxHeight: '100%',
                    aspectRatio: `${paperDims.width_mm} / ${paperDims.height_mm}`,
                    boxShadow: '0 12px 40px rgba(0, 0, 0, 0.55)',
                    borderRadius: '2px',
                    overflow: 'hidden',
                    display: 'flex',
                    background: stylePreset.background,
                  }}
                  dangerouslySetInnerHTML={{ __html: previewSvg }}
                />
              ) : (
                <div style={{ color: '#94a3b8', fontSize: '0.82rem' }}>
                  Rendering live preview...
                </div>
              )}
            </div>

            {/* Error Banner */}
            {exportError && (
              <div
                style={{
                  padding: '8px 16px',
                  background: '#ef4444',
                  color: '#ffffff',
                  fontSize: '0.78rem',
                }}
              >
                Error: {exportError}
              </div>
            )}

            {/* Download Action Footer */}
            <footer
              style={{
                padding: '16px 20px',
                background: '#1e293b',
                borderTop: '1px solid #334155',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ color: '#94a3b8', fontSize: '0.75rem' }}>
                Format:{' '}
                <strong style={{ color: '#f8fafc', textTransform: 'uppercase' }}>
                  {format}
                </strong>{' '}
                · Paper:{' '}
                <strong style={{ color: '#f8fafc' }}>
                  {paperSize} ({orientation})
                </strong>{' '}
                · Scale: <strong style={{ color: '#f8fafc' }}>{paperDims.scaleLabel}</strong>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <button
                  type="button"
                  onClick={closeExportDialog}
                  style={{
                    padding: '8px 16px',
                    borderRadius: '6px',
                    border: '1px solid #475569',
                    background: 'transparent',
                    color: '#e2e8f0',
                    fontSize: '0.82rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>

                <button
                  type="button"
                  data-testid="export-download-button"
                  disabled={!model || isExporting}
                  onClick={handleDownload}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '9px 20px',
                    borderRadius: '6px',
                    border: 'none',
                    background:
                      !model || isExporting ? '#475569' : 'var(--accent, #1d4ed8)',
                    color: '#ffffff',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    cursor: !model || isExporting ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.25)',
                    transition: 'background 0.12s ease',
                  }}
                >
                  {isExporting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>Generating {format.toUpperCase()}...</span>
                    </>
                  ) : (
                    <>
                      <Download size={16} />
                      <span>Download {format.toUpperCase()} ({paperSize})</span>
                    </>
                  )}
                </button>
              </div>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );
}
