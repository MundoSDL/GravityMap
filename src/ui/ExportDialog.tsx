// src/ui/ExportDialog.tsx
import { signal } from '@preact/signals';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import {
  Box,
  Boxes,
  Download,
  FileCode,
  Info,
  Loader2,
  Printer,
  X,
} from 'lucide-preact';
import {
  sunAnalysisResult,
  sunDateIso,
  sunHoursBands,
  sunHoursResult,
  windRoseResult,
} from '../data/analysis-loader';
import { siteModel } from '../data/site-loader';
import { terrainResult } from '../data/terrain-loader';
import { exportSiteToDxfBlob } from '../export/dxf';
import {
  DEFAULT_EXPORT_3D_OPTIONS,
  type Export3DOptions,
  type ExportFormat3D,
  type ModelPrintScale3D,
} from '../export/export-3d-types';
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
import { formatJtmCoords, isLocationInJordan } from '../geo/jordan';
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

export type ExportCategoryMode = '2d' | '3d';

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

const FORMAT_2D_TABS: ReadonlyArray<{
  id: ExportFormat2D;
  label: string;
  badge: string;
  hint: string;
}> = [
  { id: 'svg', label: 'SVG', badge: '.svg', hint: 'Illustrator / Inkscape' },
  { id: 'pdf', label: 'PDF', badge: '.pdf', hint: 'Vector Sheet (Print)' },
  { id: 'png', label: 'PNG', badge: '.png', hint: 'Raster (150/300 DPI)' },
  { id: 'dxf', label: 'DXF', badge: '.dxf', hint: 'AutoCAD R12 (m)' },
];

const FORMAT_3D_TABS: ReadonlyArray<{
  id: ExportFormat3D;
  label: string;
  badge: string;
  hint: string;
  subhint: string;
}> = [
  {
    id: '3dm',
    label: '3DM',
    badge: 'Rhino 3D',
    hint: 'Rhino 7/8 (Meters)',
    subhint: 'Native layers, meshes & 3D contours',
  },
  {
    id: 'skp',
    label: 'SKP',
    badge: 'SketchUp',
    hint: 'SketchUp 2017–2026',
    subhint: 'Tagged layers & architectural faces',
  },
  {
    id: 'obj',
    label: 'OBJ',
    badge: 'Wavefront',
    hint: 'OBJ + MTL (.zip)',
    subhint: 'Grouped layers & material library',
  },
  {
    id: 'stl',
    label: 'STL',
    badge: '3D Print',
    hint: 'Binary Solid STL',
    subhint: 'Watertight manifold base plinth',
  },
  {
    id: 'glb',
    label: 'GLB',
    badge: 'glTF 2.0',
    hint: 'glTF 2.0 Binary',
    subhint: 'Blender, Unreal, Unity, D5 Render',
  },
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
 * Architectural Export Modal Dialog:
 * - 2D Vector & CAD formats: SVG, PDF, PNG (150/300 DPI), DXF (AutoCAD R12 meters).
 * - 3D Mesh & CAD formats: 3DM (Rhino), SKP (SketchUp), OBJ+MTL (.zip), STL (3D Print), GLB (glTF).
 * - Clip mode (Drawn Boundary vs +100m Context Buffer).
 * - 3D topography elevation mode, layer toggles, and watertight 3D printing plinth controls.
 * - Live Vector SVG preview for 2D; Live spatial summary card with UTM/JTM coords & Revit notes for 3D.
 * - Keyboard shortcut: `Ctrl/Cmd + E` to open, `Escape` to close.
 */
export function ExportDialog() {
  const isOpen = isExportDialogOpen.value;

  // Mode & format state
  const [mode, setMode] = useState<ExportCategoryMode>('2d');
  const [format2d, setFormat2d] = useState<ExportFormat2D>(DEFAULT_EXPORT_2D_OPTIONS.format);
  const [format3d, setFormat3d] = useState<ExportFormat3D>(DEFAULT_EXPORT_3D_OPTIONS.format);

  // 2D Sheet Options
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

  // 3D Model Options
  const [flattenTerrain, setFlattenTerrain] = useState<boolean>(
    DEFAULT_EXPORT_3D_OPTIONS.flattenTerrain,
  );
  const [includeBuildings, setIncludeBuildings] = useState<boolean>(
    DEFAULT_EXPORT_3D_OPTIONS.includeBuildings,
  );
  const [includeTerrain, setIncludeTerrain] = useState<boolean>(
    DEFAULT_EXPORT_3D_OPTIONS.includeTerrain,
  );
  const [includeRoadsAndContours, setIncludeRoadsAndContours] = useState<boolean>(
    DEFAULT_EXPORT_3D_OPTIONS.includeRoadsAndContours,
  );
  const [watertightBasePlate, setWatertightBasePlate] = useState<boolean>(
    DEFAULT_EXPORT_3D_OPTIONS.watertightBasePlate,
  );
  const [basePlateThickness_m, setBasePlateThickness_m] = useState<number>(
    DEFAULT_EXPORT_3D_OPTIONS.basePlateThickness_m,
  );
  const [stlScaleRatio, setStlScaleRatio] = useState<ModelPrintScale3D>(
    DEFAULT_EXPORT_3D_OPTIONS.stlScaleRatio,
  );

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

  // Jordan national grid detection
  const inJordan = useMemo(() => {
    if (!model) return false;
    return isLocationInJordan(model.origin.lat, model.origin.lon);
  }, [model]);

  const jtmFormatted = useMemo(() => {
    if (!model || !inJordan) return null;
    return formatJtmCoords(model.origin.lon, model.origin.lat);
  }, [model, inJordan]);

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

  // Construct 2D options
  const exportOptions2D: Export2DOptions = useMemo(
    () => ({
      format: format2d,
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
      format2d,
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

  // Construct 3D options
  const export3DOptions: Export3DOptions = useMemo(
    () => ({
      format: format3d,
      clipMode,
      flattenTerrain,
      includeTerrain,
      includeBuildings,
      includeRoadsAndContours,
      watertightBasePlate,
      basePlateThickness_m,
      stlScaleRatio,
      projectTitle: currentProjectName,
    }),
    [
      format3d,
      clipMode,
      flattenTerrain,
      includeTerrain,
      includeBuildings,
      includeRoadsAndContours,
      watertightBasePlate,
      basePlateThickness_m,
      stlScaleRatio,
      currentProjectName,
    ],
  );

  // Generate live Vector SVG string for the 2D preview thumbnail
  const previewSvg = useMemo(() => {
    if (!model || mode !== '2d') return null;
    try {
      return serializeSiteToSvgString(model, stylePreset, exportOptions2D, extras);
    } catch (err) {
      console.warn('Failed to serialize SVG for preview:', err);
      return null;
    }
  }, [model, mode, stylePreset, exportOptions2D, extras]);

  // Render the preview through a blob: <img> so the SVG markup is never parsed into the
  // live DOM (images run no scripts and load no external resources).
  const [previewSvgUrl, setPreviewSvgUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!previewSvg) {
      setPreviewSvgUrl(null);
      return;
    }
    const url = URL.createObjectURL(
      new Blob([previewSvg], { type: 'image/svg+xml' }),
    );
    setPreviewSvgUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [previewSvg]);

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

  // Selection handlers that also switch mode
  const handleSelect2DFormat = useCallback((fmt: ExportFormat2D) => {
    setFormat2d(fmt);
    setMode('2d');
  }, []);

  const handleSelect3DFormat = useCallback((fmt: ExportFormat3D) => {
    setFormat3d(fmt);
    setMode('3d');
  }, []);

  const handleDownload = async () => {
    if (!model) return;
    setIsExporting(true);
    setExportError(null);

    const sanitized =
      currentProjectName
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'site-model';

    try {
      if (mode === '2d') {
        let blob: Blob;
        if (format2d === 'svg') {
          blob = exportSiteToSvgBlob(model, stylePreset, exportOptions2D, extras);
        } else if (format2d === 'pdf') {
          blob = await exportSiteToPdfBlob(model, stylePreset, exportOptions2D, extras);
        } else if (format2d === 'png') {
          blob = await exportSiteToPngBlob(model, stylePreset, exportOptions2D, extras);
        } else {
          blob = exportSiteToDxfBlob(model, stylePreset, exportOptions2D, extras);
        }
        const filename = `${sanitized}-${format2d}.${format2d}`;
        downloadBlob(blob, filename);
      } else {
        let blob: Blob;
        if (format3d === '3dm') {
          const { exportSiteTo3dmBlob } = await import('../export/rhino3dm');
          blob = await exportSiteTo3dmBlob(model, export3DOptions);
        } else if (format3d === 'skp') {
          const { exportSiteToSkpBlob } = await import('../export/skp');
          blob = await exportSiteToSkpBlob(model, export3DOptions);
        } else if (format3d === 'obj') {
          const { exportSiteToObjZipBlob } = await import('../export/obj');
          blob = await exportSiteToObjZipBlob(model, export3DOptions);
        } else if (format3d === 'stl') {
          const { exportSiteToStlBlob } = await import('../export/stl');
          blob = await exportSiteToStlBlob(model, export3DOptions);
        } else {
          const { exportSiteToGlbBlob } = await import('../export/glb');
          blob = await exportSiteToGlbBlob(model, export3DOptions);
        }
        const ext = format3d === 'obj' ? 'zip' : format3d;
        const filename = `${sanitized}.${ext}`;
        downloadBlob(blob, filename);
      }
    } catch (err) {
      console.error('Export failed:', err);
      setExportError(
        err instanceof Error ? err.message : 'Export generation failed',
      );
    } finally {
      setIsExporting(false);
    }
  };

  const [isExportingReport, setIsExportingReport] = useState<boolean>(false);

  const handleDownloadReportPdf = async () => {
    if (!model || isExportingReport) return;
    setIsExportingReport(true);
    setExportError(null);
    try {
      const [{ exportSiteReportPdfBlob }, { loadWindRoseForLocation }] =
        await Promise.all([
          import('../export/report-pdf'),
          import('../analysis/wind'),
        ]);

      const seasonalWindRoses: Partial<
        Record<'DJF' | 'MAM' | 'JJA' | 'SON', NonNullable<typeof windRoseResult.value>>
      > = {};
      try {
        const seasons = ['DJF', 'MAM', 'JJA', 'SON'] as const;
        const results = await Promise.all(
          seasons.map((s) =>
            loadWindRoseForLocation(model.origin.lat, model.origin.lon, s),
          ),
        );
        for (let i = 0; i < seasons.length; i += 1) {
          const sKey = seasons[i]!;
          const r = results[i];
          if (r?.windRose) {
            seasonalWindRoses[sKey] = r.windRose;
          }
        }
      } catch {
        // Optional fallback if offline and not cached
      }

      const blob = await exportSiteReportPdfBlob({
        model,
        projectTitle: currentProjectName,
        terrain: terrainResult.value,
        sunAnalysis: sunAnalysisResult.value,
        sunHoursGrid: sunHoursResult.value,
        windRose: windRoseResult.value,
        seasonalWindRoses,
        analysisDateISO: sunDateIso.value,
      });
      const sanitized =
        currentProjectName
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'site-model';
      downloadBlob(blob, `${sanitized}-site-report.pdf`);
    } catch (err) {
      console.error('Site report PDF generation failed:', err);
      setExportError(
        err instanceof Error ? err.message : 'Site report generation failed',
      );
    } finally {
      setIsExportingReport(false);
    }
  };

  if (!isOpen) {
    return null;
  }

  const is3D = mode === '3d';

  // Metrics for 3D summary card
  const buildingCount = model?.layers.building?.length ?? 0;
  const buildingPartCount = model?.layers.building_part?.length ?? 0;
  const roadCount = (model?.layers.road?.length ?? 0) + (model?.layers.rail?.length ?? 0);
  const contourCount = model?.layers.contour?.length ?? 0;
  const waterCount = (model?.layers.water?.length ?? 0) + (model?.layers.waterway?.length ?? 0);
  const greenCount = model?.layers.green?.length ?? 0;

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
            {is3D ? (
              <Boxes size={22} style={{ color: 'var(--accent, #1d4ed8)' }} />
            ) : (
              <FileCode size={22} style={{ color: 'var(--accent, #1d4ed8)' }} />
            )}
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
                Export Architectural Site
              </h2>
              <p
                style={{
                  fontSize: '0.78rem',
                  color: 'var(--text-secondary, #525252)',
                  marginTop: '2px',
                }}
              >
                2D CAD linework &amp; vector sheets (SVG, PDF, PNG, DXF) · 3D BIM &amp; printing models (3DM, SKP, OBJ, STL, GLB)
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
              {is3D
                ? `${format3d.toUpperCase()} · ${clipMode === 'buffer' ? '+100m Context' : 'Boundary'} · ${model?.origin.utmEpsg ?? 'UTM'}`
                : `${paperDims.scaleLabel} (${orientation})`}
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

        {/* Modal Body: Left Controls (Scrollable) | Right Live View / Summary */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '470px 1fr',
            flex: 1,
            overflow: 'hidden',
          }}
        >
          {/* Left Column: Formats & Config */}
          <div
            style={{
              padding: '20px',
              overflowY: 'auto',
              borderRight: '1px solid var(--border-subtle, #e0e0dc)',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
            }}
          >
            {/* Top Mode Selector Tabs */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '6px',
                padding: '4px',
                background: 'var(--bg-muted, #f6f6f4)',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle, #e0e0dc)',
              }}
            >
              <button
                type="button"
                data-testid="export-mode-2d"
                onClick={() => setMode('2d')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  background: !is3D ? '#ffffff' : 'transparent',
                  color: !is3D ? 'var(--accent, #1d4ed8)' : 'var(--text-secondary, #525252)',
                  fontWeight: !is3D ? 700 : 500,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  boxShadow: !is3D ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
                  transition: 'all 0.12s ease',
                }}
              >
                <FileCode size={15} />
                <span>2D Vector &amp; CAD Sheets</span>
              </button>
              <button
                type="button"
                data-testid="export-mode-3d"
                onClick={() => setMode('3d')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  background: is3D ? '#ffffff' : 'transparent',
                  color: is3D ? 'var(--accent, #1d4ed8)' : 'var(--text-secondary, #525252)',
                  fontWeight: is3D ? 700 : 500,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  boxShadow: is3D ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
                  transition: 'all 0.12s ease',
                }}
              >
                <Boxes size={15} />
                <span>3D Model, BIM &amp; Print</span>
              </button>
            </div>

            {/* Format Selection Tabs (Always Renders Both 2D & 3D for Testing and UX) */}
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

              {/* 2D Vector Formats Row */}
              <div style={{ marginBottom: '10px' }}>
                <div
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    color: !is3D ? 'var(--accent, #1d4ed8)' : 'var(--text-muted, #767676)',
                    marginBottom: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <FileCode size={12} />
                  <span>2D Vector &amp; CAD Formats:</span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: '6px',
                  }}
                >
                  {FORMAT_2D_TABS.map((tab) => {
                    const isSelected = !is3D && format2d === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        data-testid={`export-format-${tab.id}`}
                        onClick={() => handleSelect2DFormat(tab.id)}
                        style={{
                          padding: '8px 4px',
                          minWidth: 0,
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
                        <span style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                          {tab.label}
                        </span>
                        <span
                          style={{
                            fontSize: '0.64rem',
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
              </div>

              {/* 3D Mesh & BIM Formats Row */}
              <div>
                <div
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    color: is3D ? 'var(--accent, #1d4ed8)' : 'var(--text-muted, #767676)',
                    marginBottom: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Boxes size={12} />
                  <span>3D Mesh, CAD, BIM &amp; Print Formats:</span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(5, 1fr)',
                    gap: '5px',
                  }}
                >
                  {FORMAT_3D_TABS.map((tab) => {
                    const isSelected = is3D && format3d === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        data-testid={`export-format-${tab.id}`}
                        onClick={() => handleSelect3DFormat(tab.id)}
                        style={{
                          padding: '8px 4px',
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
                        <span style={{ fontWeight: 700, fontSize: '0.85rem' }}>
                          {tab.label}
                        </span>
                        <span
                          style={{
                            fontSize: '0.62rem',
                            color: isSelected
                              ? 'var(--accent, #1d4ed8)'
                              : 'var(--text-muted, #767676)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            width: '100%',
                          }}
                        >
                          {tab.badge}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* SketchUp 2017 Compatibility Note per §6.11 */}
              {is3D && format3d === 'skp' && (
                <div
                  style={{
                    marginTop: '8px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    background: '#fef3c7',
                    border: '1px solid #fde68a',
                    fontSize: '0.74rem',
                    color: '#92400e',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    lineHeight: 1.4,
                  }}
                >
                  <Info size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>
                    Writes legacy SketchUp 2017 format (.skp), which opens directly in SketchUp 2017–2026 and Rhino.
                  </span>
                </div>
              )}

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
                  <strong>Autodesk Revit note:</strong> import DXF for 2D linework, or link/import 3DM or SKP into a Mass/Site family.
                </span>
              </div>
            </section>

            {/* Mode-Specific Settings: 2D vs 3D */}
            {!is3D ? (
              <>
                {/* 2D: Paper Size, Orientation, and Print Scale Controls */}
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
                    {format2d === 'png' && (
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
                      maxHeight: '200px',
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
              </>
            ) : (
              /* 3D Model, CAD, BIM & 3D Print Controls */
              <>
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
                    2. 3D Model Options
                  </label>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {/* Clip Mode (Boundary vs Buffer) */}
                    <div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          color: 'var(--text-secondary, #525252)',
                          marginBottom: '4px',
                          fontWeight: 500,
                        }}
                      >
                        Clip Extent:
                      </div>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr 1fr',
                          gap: '6px',
                        }}
                      >
                        <button
                          type="button"
                          data-testid="export-3d-clip-buffer"
                          onClick={() => setClipMode('buffer')}
                          style={{
                            padding: '8px 6px',
                            borderRadius: '4px',
                            border:
                              clipMode === 'buffer'
                                ? '1.5px solid var(--accent, #1d4ed8)'
                                : '1px solid var(--border-subtle, #e0e0dc)',
                            background:
                              clipMode === 'buffer'
                                ? 'var(--accent-subtle, #eff6ff)'
                                : 'var(--bg-surface, #ffffff)',
                            color:
                              clipMode === 'buffer'
                                ? 'var(--accent, #1d4ed8)'
                                : 'var(--text-primary, #161616)',
                            fontWeight: clipMode === 'buffer' ? 700 : 500,
                            fontSize: '0.76rem',
                            cursor: 'pointer',
                          }}
                        >
                          +100m Context Buffer
                        </button>
                        <button
                          type="button"
                          data-testid="export-3d-clip-boundary"
                          onClick={() => setClipMode('boundary')}
                          style={{
                            padding: '8px 6px',
                            borderRadius: '4px',
                            border:
                              clipMode === 'boundary'
                                ? '1.5px solid var(--accent, #1d4ed8)'
                                : '1px solid var(--border-subtle, #e0e0dc)',
                            background:
                              clipMode === 'boundary'
                                ? 'var(--accent-subtle, #eff6ff)'
                                : 'var(--bg-surface, #ffffff)',
                            color:
                              clipMode === 'boundary'
                                ? 'var(--accent, #1d4ed8)'
                                : 'var(--text-primary, #161616)',
                            fontWeight: clipMode === 'boundary' ? 700 : 500,
                            fontSize: '0.76rem',
                            cursor: 'pointer',
                          }}
                        >
                          Drawn Site Boundary
                        </button>
                      </div>
                    </div>

                    {/* Elevation Mode (3D Topography vs Flat Ground) */}
                    <div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          color: 'var(--text-secondary, #525252)',
                          marginBottom: '4px',
                          fontWeight: 500,
                        }}
                      >
                        Elevation &amp; Topography:
                      </div>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr 1fr',
                          gap: '6px',
                        }}
                      >
                        <button
                          type="button"
                          data-testid="export-3d-elevation-terrain"
                          onClick={() => setFlattenTerrain(false)}
                          style={{
                            padding: '8px 6px',
                            borderRadius: '4px',
                            border: !flattenTerrain
                              ? '1.5px solid var(--accent, #1d4ed8)'
                              : '1px solid var(--border-subtle, #e0e0dc)',
                            background: !flattenTerrain
                              ? 'var(--accent-subtle, #eff6ff)'
                              : 'var(--bg-surface, #ffffff)',
                            color: !flattenTerrain
                              ? 'var(--accent, #1d4ed8)'
                              : 'var(--text-primary, #161616)',
                            fontWeight: !flattenTerrain ? 700 : 500,
                            fontSize: '0.76rem',
                            cursor: 'pointer',
                          }}
                        >
                          3D Topography (Sit on Terrain)
                        </button>
                        <button
                          type="button"
                          data-testid="export-3d-elevation-flat"
                          onClick={() => setFlattenTerrain(true)}
                          style={{
                            padding: '8px 6px',
                            borderRadius: '4px',
                            border: flattenTerrain
                              ? '1.5px solid var(--accent, #1d4ed8)'
                              : '1px solid var(--border-subtle, #e0e0dc)',
                            background: flattenTerrain
                              ? 'var(--accent-subtle, #eff6ff)'
                              : 'var(--bg-surface, #ffffff)',
                            color: flattenTerrain
                              ? 'var(--accent, #1d4ed8)'
                              : 'var(--text-primary, #161616)',
                            fontWeight: flattenTerrain ? 700 : 500,
                            fontSize: '0.76rem',
                            cursor: 'pointer',
                          }}
                        >
                          Flat Ground (Z = 0)
                        </button>
                      </div>
                    </div>

                    {/* Included 3D Geometry Checkboxes */}
                    <div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          color: 'var(--text-secondary, #525252)',
                          marginBottom: '6px',
                          fontWeight: 500,
                        }}
                      >
                        Included 3D Geometry:
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <label
                          data-testid="export-3d-geom-buildings"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '6px 8px',
                            borderRadius: '4px',
                            border: '1px solid var(--border-subtle, #e0e0dc)',
                            background: includeBuildings
                              ? 'var(--accent-subtle, #eff6ff)'
                              : 'var(--bg-surface, #ffffff)',
                            fontSize: '0.76rem',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={includeBuildings}
                            onChange={(e) =>
                              setIncludeBuildings((e.target as HTMLInputElement).checked)
                            }
                            style={{ cursor: 'pointer' }}
                          />
                          <span>
                            <strong>Buildings &amp; Parts:</strong> Extruded 3D solid volumes
                          </span>
                        </label>

                        <label
                          data-testid="export-3d-geom-terrain"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '6px 8px',
                            borderRadius: '4px',
                            border: '1px solid var(--border-subtle, #e0e0dc)',
                            background: includeTerrain
                              ? 'var(--accent-subtle, #eff6ff)'
                              : 'var(--bg-surface, #ffffff)',
                            fontSize: '0.76rem',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={includeTerrain}
                            onChange={(e) =>
                              setIncludeTerrain((e.target as HTMLInputElement).checked)
                            }
                            style={{ cursor: 'pointer' }}
                          />
                          <span>
                            <strong>Terrain Mesh:</strong> 3D elevation triangulated surface
                          </span>
                        </label>

                        <label
                          data-testid="export-3d-geom-roads-contours"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '6px 8px',
                            borderRadius: '4px',
                            border: '1px solid var(--border-subtle, #e0e0dc)',
                            background: includeRoadsAndContours
                              ? 'var(--accent-subtle, #eff6ff)'
                              : 'var(--bg-surface, #ffffff)',
                            fontSize: '0.76rem',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={includeRoadsAndContours}
                            onChange={(e) =>
                              setIncludeRoadsAndContours(
                                (e.target as HTMLInputElement).checked,
                              )
                            }
                            style={{ cursor: 'pointer' }}
                          />
                          <span>
                            <strong>Roads &amp; Contours:</strong> 3D polylines &amp; draped road ribbons
                          </span>
                        </label>
                      </div>
                    </div>
                  </div>
                </section>

                {/* 3D Printing Options (Only when format3d is 'stl') */}
                {format3d === 'stl' && (
                  <section
                    style={{
                      padding: '12px',
                      borderRadius: '8px',
                      background: 'var(--accent-subtle, #eff6ff)',
                      border: '1px solid var(--accent, #1d4ed8)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Printer size={16} style={{ color: 'var(--accent, #1d4ed8)' }} />
                      <span
                        style={{
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          color: 'var(--accent, #1d4ed8)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                        }}
                      >
                        3D Printing Solid Options (STL)
                      </span>
                    </div>

                    {/* Watertight Base-Plate Toggle */}
                    <label
                      data-testid="export-stl-watertight"
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '8px',
                        cursor: 'pointer',
                        fontSize: '0.76rem',
                        lineHeight: 1.4,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={watertightBasePlate}
                        onChange={(e) =>
                          setWatertightBasePlate((e.target as HTMLInputElement).checked)
                        }
                        style={{ marginTop: '2px', cursor: 'pointer' }}
                      />
                      <div>
                        <strong>Watertight Solid Base-Plate:</strong> Closes the bottom and side walls into a manifold 2-solid plinth ready for slicers (PrusaSlicer, Cura, Bambu Studio).
                      </div>
                    </label>

                    {/* Base-Plate Thickness */}
                    {watertightBasePlate && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          style={{
                            fontSize: '0.74rem',
                            color: 'var(--text-secondary, #525252)',
                            width: '130px',
                          }}
                        >
                          Plinth Thickness:
                        </span>
                        <div style={{ display: 'flex', gap: '4px', flex: 1 }}>
                          {([2, 4, 8] as const).map((th) => (
                            <button
                              key={th}
                              type="button"
                              data-testid={`export-stl-thickness-${th}`}
                              onClick={() => setBasePlateThickness_m(th)}
                              style={{
                                flex: 1,
                                padding: '5px 0',
                                borderRadius: '4px',
                                border:
                                  basePlateThickness_m === th
                                    ? '1.5px solid var(--accent, #1d4ed8)'
                                    : '1px solid var(--border-subtle, #e0e0dc)',
                                background:
                                  basePlateThickness_m === th
                                    ? '#ffffff'
                                    : 'rgba(255, 255, 255, 0.6)',
                                color:
                                  basePlateThickness_m === th
                                    ? 'var(--accent, #1d4ed8)'
                                    : 'var(--text-primary, #161616)',
                                fontWeight: basePlateThickness_m === th ? 700 : 500,
                                fontSize: '0.74rem',
                                cursor: 'pointer',
                              }}
                            >
                              {th}m Plinth
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 3D Print Scale */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '0.74rem',
                          color: 'var(--text-secondary, #525252)',
                          width: '130px',
                        }}
                      >
                        3D Print Scale:
                      </span>
                      <select
                        data-testid="export-stl-scale-select"
                        value={stlScaleRatio}
                        onChange={(e) =>
                          setStlScaleRatio(
                            Number((e.target as HTMLSelectElement).value) as ModelPrintScale3D,
                          )
                        }
                        style={{
                          flex: 1,
                          padding: '6px 8px',
                          borderRadius: '4px',
                          border: '1px solid var(--border-subtle, #e0e0dc)',
                          background: '#ffffff',
                          color: 'var(--text-primary, #161616)',
                          fontSize: '0.78rem',
                          fontFamily: 'var(--font-mono, monospace)',
                        }}
                      >
                        <option value={1}>1:1 (Meters, CAD unscaled)</option>
                        <option value={200}>1:200 (mm, Physical Scale)</option>
                        <option value={500}>1:500 (mm, Model Print)</option>
                        <option value={1000}>1:1000 (mm, Tabletop Site)</option>
                        <option value={2000}>1:2000 (mm, Urban Model)</option>
                      </select>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>

          {/* Right Column: Live Vector Preview (2D) OR 3D Export Summary Card (3D) */}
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
                <span style={{ fontWeight: 600 }}>
                  {!is3D ? 'Live Vector Preview:' : '3D CAD & BIM Export Specification:'}
                </span>
                <span style={{ color: '#94a3b8' }}>
                  {!is3D
                    ? `${stylePreset.name} Preset · ${paperDims.scaleLabel}`
                    : `${format3d.toUpperCase()} · ${clipMode === 'buffer' ? '+100m Context' : 'Boundary'}`}
                </span>
              </div>
              <span
                style={{
                  fontFamily: 'var(--font-mono, monospace)',
                  fontSize: '0.72rem',
                  color: '#64748b',
                }}
              >
                {!is3D
                  ? `${paperDims.width_mm} × ${paperDims.height_mm} mm`
                  : `${model?.origin.utmEpsg ?? 'WGS84 UTM'} (Meters)`}
              </span>
            </div>

            {/* Viewport: 2D Live SVG Sheet OR 3D Summary Card */}
            <div
              className="export-dialog-preview-wrapper"
              data-testid="export-preview-viewport"
              style={{
                flex: 1,
                padding: '24px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'auto',
                position: 'relative',
              }}
            >
              <style>{`
                .export-dialog-preview-wrapper [data-testid="export-svg-preview-frame"] > img {
                  width: 100%;
                  height: 100%;
                  display: block;
                  border-radius: 2px;
                  object-fit: contain;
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
              ) : !is3D ? (
                /* 2D Vector SVG Preview Frame */
                previewSvgUrl ? (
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
                  >
                    <img
                      src={previewSvgUrl}
                      alt="Export preview"
                      draggable={false}
                    />
                  </div>
                ) : (
                  <div style={{ color: '#94a3b8', fontSize: '0.82rem' }}>
                    Rendering live preview...
                  </div>
                )
              ) : (
                /* 3D Export Specification & Spatial Summary Card */
                <div
                  data-testid="export-3d-summary-card"
                  style={{
                    width: '100%',
                    maxWidth: '680px',
                    background: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: '10px',
                    padding: '24px',
                    color: '#f8fafc',
                    boxShadow: '0 16px 48px rgba(0, 0, 0, 0.4)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '16px',
                  }}
                >
                  {/* Summary Card Header */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      borderBottom: '1px solid #334155',
                      paddingBottom: '14px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Boxes size={20} style={{ color: '#60a5fa' }} />
                        <h3
                          style={{
                            fontSize: '1.05rem',
                            fontWeight: 700,
                            letterSpacing: '-0.01em',
                            margin: 0,
                          }}
                        >
                          {format3d === '3dm' && 'Rhino 3D (.3dm) Native Document'}
                          {format3d === 'skp' && 'Trimble SketchUp (.skp) Archive'}
                          {format3d === 'obj' && 'Wavefront OBJ + MTL (.zip)'}
                          {format3d === 'stl' && 'Stereolithography 3D Printing (.stl)'}
                          {format3d === 'glb' && 'glTF 2.0 Binary Model (.glb)'}
                        </h3>
                      </div>
                      <p
                        style={{
                          fontSize: '0.78rem',
                          color: '#94a3b8',
                          marginTop: '4px',
                          marginBottom: 0,
                          lineHeight: 1.4,
                        }}
                      >
                        {format3d === '3dm' &&
                          'Rhino 7/8 native file in local meters. Preserves layer hierarchy, solid building meshes, and 3D elevation contours.'}
                        {format3d === 'skp' &&
                          'Writes legacy SketchUp 2017 format (.skp), which opens directly in SketchUp 2017–2026 and Rhino.'}
                        {format3d === 'obj' &&
                          'Grouped Wavefront OBJ with materials (.mtl) and architectural daytime colors, packaged as a single .zip.'}
                        {format3d === 'stl' &&
                          'Watertight solid binary STL for 3D slicing software (PrusaSlicer, Bambu Studio, Cura) with base plinth.'}
                        {format3d === 'glb' &&
                          'Compact binary transmission format for Blender, Unreal Engine 5, Unity, Twinmotion, and D5 Render.'}
                      </p>
                    </div>

                    <span
                      style={{
                        fontFamily: 'var(--font-mono, monospace)',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        padding: '4px 8px',
                        borderRadius: '4px',
                        background: '#334155',
                        color: '#60a5fa',
                      }}
                    >
                      {format3d.toUpperCase()}
                    </span>
                  </div>

                  {/* 3D Geometry Metrics Grid */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, 1fr)',
                      gap: '12px',
                    }}
                  >
                    {/* Buildings Metric */}
                    <div
                      style={{
                        background: '#0f172a',
                        padding: '12px',
                        borderRadius: '6px',
                        border: '1px solid #334155',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '0.7rem',
                          color: '#94a3b8',
                          textTransform: 'uppercase',
                          fontWeight: 600,
                        }}
                      >
                        Buildings &amp; Extrusions
                      </div>
                      <div
                        style={{
                          fontSize: '1.2rem',
                          fontWeight: 700,
                          color: '#f8fafc',
                          marginTop: '2px',
                        }}
                      >
                        {includeBuildings ? buildingCount + buildingPartCount : 0}{' '}
                        <span style={{ fontSize: '0.75rem', fontWeight: 400, color: '#94a3b8' }}>
                          volumes
                        </span>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>
                        {buildingCount} footprints · {buildingPartCount} parts · {flattenTerrain ? 'Z=0 Flat' : 'Sit on terrain'}
                      </div>
                    </div>

                    {/* Topography Metric */}
                    <div
                      style={{
                        background: '#0f172a',
                        padding: '12px',
                        borderRadius: '6px',
                        border: '1px solid #334155',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '0.7rem',
                          color: '#94a3b8',
                          textTransform: 'uppercase',
                          fontWeight: 600,
                        }}
                      >
                        Terrain &amp; Elevation
                      </div>
                      <div
                        style={{
                          fontSize: '1.2rem',
                          fontWeight: 700,
                          color: '#f8fafc',
                          marginTop: '2px',
                        }}
                      >
                        {model.terrain
                          ? `${Math.round(model.terrain.minElevation_m)}m .. ${Math.round(model.terrain.maxElevation_m)}m`
                          : 'Flat Ground'}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>
                        {model.terrain
                          ? `${model.terrain.cellSize_m}m cell grid (${model.terrain.width} × ${model.terrain.height})`
                          : 'No DEM Loaded'}
                      </div>
                    </div>

                    {/* Infrastructure Metric */}
                    <div
                      style={{
                        background: '#0f172a',
                        padding: '12px',
                        borderRadius: '6px',
                        border: '1px solid #334155',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '0.7rem',
                          color: '#94a3b8',
                          textTransform: 'uppercase',
                          fontWeight: 600,
                        }}
                      >
                        Roads &amp; Contours
                      </div>
                      <div
                        style={{
                          fontSize: '1.2rem',
                          fontWeight: 700,
                          color: '#f8fafc',
                          marginTop: '2px',
                        }}
                      >
                        {includeRoadsAndContours ? roadCount + contourCount : 0}{' '}
                        <span style={{ fontSize: '0.75rem', fontWeight: 400, color: '#94a3b8' }}>
                          linework curves
                        </span>
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>
                        {roadCount} road segments · {contourCount} contours · {waterCount} water · {greenCount} green
                      </div>
                    </div>

                    {/* Coordinate Reference System Metric */}
                    <div
                      style={{
                        background: '#0f172a',
                        padding: '12px',
                        borderRadius: '6px',
                        border: '1px solid #334155',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '0.7rem',
                          color: '#94a3b8',
                          textTransform: 'uppercase',
                          fontWeight: 600,
                        }}
                      >
                        Spatial Reference System
                      </div>
                      <div
                        style={{
                          fontSize: '1.05rem',
                          fontWeight: 700,
                          color: '#60a5fa',
                          marginTop: '2px',
                          fontFamily: 'var(--font-mono, monospace)',
                        }}
                      >
                        {model.origin.utmEpsg}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: '4px' }}>
                        {inJordan ? (
                          <span style={{ color: '#38bdf8' }}>
                            Jordan National Grid: <strong>EPSG:28193 (JTM)</strong> ({jtmFormatted})
                          </span>
                        ) : (
                          `UTM ${Math.round(model.origin.easting).toLocaleString()}E, ${Math.round(model.origin.northing).toLocaleString()}N`
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Autodesk Revit Note per §6.11 */}
                  <div
                    style={{
                      background: 'rgba(59, 130, 246, 0.1)',
                      border: '1px solid rgba(59, 130, 246, 0.3)',
                      borderRadius: '6px',
                      padding: '10px 14px',
                      fontSize: '0.78rem',
                      lineHeight: 1.45,
                      color: '#bfdbfe',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                    }}
                  >
                    <Info size={16} style={{ color: '#60a5fa', flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <strong>For Autodesk Revit:</strong> import DXF for 2D linework, or link/import 3DM or SKP into a Mass/Site family.
                    </div>
                  </div>

                  {/* 3D Print Scale Callout (STL only) */}
                  {format3d === 'stl' && (
                    <div
                      style={{
                        background: 'rgba(34, 197, 94, 0.1)',
                        border: '1px solid rgba(34, 197, 94, 0.3)',
                        borderRadius: '6px',
                        padding: '10px 14px',
                        fontSize: '0.78rem',
                        lineHeight: 1.45,
                        color: '#bbf7d0',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '10px',
                      }}
                    >
                      <Printer size={16} style={{ color: '#4ade80', flexShrink: 0, marginTop: '2px' }} />
                      <div>
                        <strong>3D Print Ready:</strong> Output units set to {stlScaleRatio === 1 ? '1:1 Meters (CAD)' : `1:${stlScaleRatio} millimeters`}. Plinth is {watertightBasePlate ? `closed 2-manifold (${basePlateThickness_m}m thick)` : 'open top-surface'}.
                      </div>
                    </div>
                  )}

                  {/* Sources Attribution */}
                  <div
                    style={{
                      fontSize: '0.7rem',
                      color: '#64748b',
                      lineHeight: 1.4,
                      borderTop: '1px solid #334155',
                      paddingTop: '10px',
                    }}
                  >
                    <strong>Data Sources:</strong> {model.sourcesUsed.join(', ')} · Projected via proj4 WGS84 to local UTM meters.
                  </div>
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
                {!is3D ? (
                  <>
                    Format:{' '}
                    <strong style={{ color: '#f8fafc', textTransform: 'uppercase' }}>
                      {format2d}
                    </strong>{' '}
                    · Paper:{' '}
                    <strong style={{ color: '#f8fafc' }}>
                      {paperSize} ({orientation})
                    </strong>{' '}
                    · Scale: <strong style={{ color: '#f8fafc' }}>{paperDims.scaleLabel}</strong>
                  </>
                ) : (
                  <>
                    Format:{' '}
                    <strong style={{ color: '#f8fafc', textTransform: 'uppercase' }}>
                      {format3d === 'obj' ? 'OBJ (.ZIP)' : format3d}
                    </strong>{' '}
                    · Clip:{' '}
                    <strong style={{ color: '#f8fafc' }}>
                      {clipMode === 'buffer' ? '+100m Context' : 'Boundary'}
                    </strong>{' '}
                    · CRS: <strong style={{ color: '#f8fafc' }}>{model?.origin.utmEpsg ?? 'UTM'}</strong>
                    {inJordan && (
                      <>
                        {' '}
                        · JTM:{' '}
                        <strong style={{ color: '#38bdf8' }}>EPSG:28193</strong>
                      </>
                    )}
                  </>
                )}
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
                  data-testid="export-report-pdf-button"
                  disabled={!model || isExportingReport || isExporting}
                  onClick={handleDownloadReportPdf}
                  title="Generate 7-page A4 Landscape Architectural Site Analysis Report PDF (§6.12)"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '6px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    border: '1px solid #38bdf8',
                    background: 'rgba(56, 189, 248, 0.14)',
                    color: '#e0f2fe',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor:
                      !model || isExportingReport || isExporting
                        ? 'not-allowed'
                        : 'pointer',
                  }}
                >
                  {isExportingReport ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>Building 7-Page Report...</span>
                    </>
                  ) : (
                    <>
                      <Printer size={15} />
                      <span>7-Page Site Report (PDF)</span>
                    </>
                  )}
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
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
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
                      <span>
                        Generating {(!is3D ? format2d : format3d).toUpperCase()}...
                      </span>
                    </>
                  ) : (
                    <>
                      <Download size={16} />
                      <span>
                        {!is3D
                          ? `Download ${format2d.toUpperCase()} (${paperSize})`
                          : `Download ${format3d.toUpperCase()}${format3d === 'obj' ? ' (.zip)' : ` (.${format3d})`}`}
                      </span>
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
