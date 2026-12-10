// src/ui/ExportDialog.tsx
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
import { countMappedBuildings } from '../model/placed-model';
import { t, type TranslationKey } from '../i18n/index';
import { satelliteProvider, satelliteVisible } from '../map/satellite-layers';
import { terrainResult } from '../data/terrain-loader';
import { loadWindRoseForLocation } from '../analysis/wind';
import { exportSiteToDxfBlob } from '../export/dxf';
import {
  DEFAULT_EXPORT_3D_OPTIONS,
  type Export3DOptions,
  type ExportFormat3D,
  type ModelPrintScale3D,
  type TerrainMode3D,
  DEFAULT_TERRAIN_STEP_M,
  TERRAIN_STEP_OPTIONS_M,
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
import { explodeActive } from '../state/explode';
import { projectName } from '../state/project';
import { activeStylePreset } from '../style/state';
import type {
  PaperOrientation,
  PaperSizeId,
  PrintScaleRatio,
  StyledLayerId,
} from '../style/types';

import { closeExportDialog, isExportDialogOpen } from './export-dialog-state';
import { currentExportOverlays } from './export-overlays';
import { tileOverlaySources } from './export-tiles';

export { closeExportDialog, isExportDialogOpen, openExportDialog } from './export-dialog-state';

export type ExportCategoryMode = '2d' | '3d';

const LAYER_CHECKBOXES: ReadonlyArray<{
  id: StyledLayerId;
  label: TranslationKey;
  category: 'core' | 'analysis' | 'auxiliary';
}> = [
  { id: 'building', label: 'exLayerBuildings', category: 'core' },
  { id: 'road', label: 'exLayerRoads', category: 'core' },
  { id: 'rail', label: 'exLayerRail', category: 'core' },
  { id: 'water', label: 'exLayerWater', category: 'core' },
  { id: 'green', label: 'exLayerGreen', category: 'core' },
  { id: 'landuse', label: 'exLayerLanduse', category: 'core' },
  { id: 'contour', label: 'exLayerContours', category: 'analysis' },
  { id: 'slope', label: 'exLayerSlope', category: 'analysis' },
  { id: 'shadow', label: 'exLayerShadows', category: 'analysis' },
  { id: 'sunhours', label: 'exLayerSunHours', category: 'analysis' },
  { id: 'building_part', label: 'exLayerParts', category: 'auxiliary' },
  { id: 'waterway', label: 'exLayerWaterways', category: 'auxiliary' },
  { id: 'parcel', label: 'exLayerParcels', category: 'auxiliary' },
  { id: 'tree', label: 'exLayerTrees', category: 'auxiliary' },
];

const FORMAT_2D_TABS: ReadonlyArray<{
  id: ExportFormat2D;
  label: string;
  badge: string;
  hint: TranslationKey;
}> = [
  { id: 'svg', label: 'SVG', badge: '.svg', hint: 'exHintSvg' },
  { id: 'pdf', label: 'PDF', badge: '.pdf', hint: 'exHintPdf' },
  { id: 'png', label: 'PNG', badge: '.png', hint: 'exHintPng' },
  { id: 'dxf', label: 'DXF', badge: '.dxf', hint: 'exHintDxf' },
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
const TERRAIN_MODE_BUTTONS: ReadonlyArray<{ mode: TerrainMode3D; testId: string; labelKey: TranslationKey }> = [
  { mode: 'smooth', testId: 'export-3d-elevation-terrain', labelKey: 'exOnTerrain' },
  { mode: 'stepped', testId: 'export-3d-elevation-stepped', labelKey: 'exTerrainStepped' },
  { mode: 'flat', testId: 'export-3d-elevation-flat', labelKey: 'exFlat' },
];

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
  const [terrainMode, setTerrainMode] = useState<TerrainMode3D>('smooth');
  const [terrainStep_m, setTerrainStep_m] = useState<number>(DEFAULT_TERRAIN_STEP_M);
  const flattenTerrain = terrainMode === 'flat';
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

  // Extra analysis layers (Shadows, Sun-Hours Heatmap, Terrain Slopes) and the map overlays that
  // are on. The dialog stays mounted once loaded, so this is read again each time it opens.
  const extras: ExportExtraLayers = useMemo(
    () =>
      isOpen
        ? {
            shadows: sunAnalysisResult.value?.shadows,
            sunHoursBands: sunHoursBands.value,
            slopePolygons: terrainResult.value?.slopePolygons,
            overlays: currentExportOverlays(),
          }
        : {},
    [isOpen, model],
  );

  // Map-tile context (v0.9.0) and places (v0.10.0) in the drawing bring their credits along.
  const exportModel = useMemo(() => {
    if (!model) return model;
    const extra = tileOverlaySources(extras.overlays ?? []).filter(
      (id) => !model.sourcesUsed.includes(id),
    );
    if (extra.length === 0) return model;
    return { ...model, sourcesUsed: [...model.sourcesUsed, ...extra] };
  }, [model, extras]);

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
      terrainMode,
      terrainStep_m,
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
      terrainMode,
      terrainStep_m,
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
      return serializeSiteToSvgString(exportModel!, stylePreset, exportOptions2D, extras);
    } catch (err) {
      console.warn('Failed to serialize SVG for preview:', err);
      return null;
    }
  }, [model, exportModel, mode, stylePreset, exportOptions2D, extras]);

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
          blob = exportSiteToSvgBlob(exportModel!, stylePreset, exportOptions2D, extras);
        } else if (format2d === 'pdf') {
          blob = await exportSiteToPdfBlob(exportModel!, stylePreset, exportOptions2D, extras);
        } else if (format2d === 'png') {
          blob = await exportSiteToPngBlob(exportModel!, stylePreset, exportOptions2D, extras);
        } else {
          blob = exportSiteToDxfBlob(exportModel!, stylePreset, exportOptions2D, extras);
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
        err instanceof Error ? err.message : t('exFailed'),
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
      const { exportSiteReportPdfBlob } = await import('../export/report-pdf');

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
        err instanceof Error ? err.message : t('exReportFailed'),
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
  const buildingCount =
    countMappedBuildings(model?.layers.building ?? []) + (model?.userModels?.length ?? 0);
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
                  fontSize: '18px',
                  fontWeight: 500,
                  letterSpacing: '-0.01em',
                  lineHeight: 1.2,
                }}
              >
                {t('exTitle')}
              </h2>
              <p
                style={{
                  fontSize: '12px',
                  color: 'var(--text-secondary, #525252)',
                  marginTop: '2px',
                }}
              >
                {t('exSubtitle')}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span
              style={{
                fontFamily: 'var(--font-mono, monospace)',
                fontSize: '12px',
                background: 'var(--bg-muted, #f6f6f4)',
                border: '1px solid var(--border-subtle, #e0e0dc)',
                padding: '3px 8px',
                borderRadius: '4px',
                color: 'var(--text-secondary, #525252)',
              }}
            >
              {is3D
                ? `${format3d.toUpperCase()} · ${clipMode === 'buffer' ? t('exClipContextShort') : t('exClipBoundaryShort')} · ${model?.origin.utmEpsg ?? 'UTM'}`
                : `${paperDims.scaleLabel} (${t(orientation === 'landscape' ? 'exLandscape' : 'exPortrait')})`}
            </span>
            <button
              type="button"
              data-testid="export-dialog-close"
              aria-label={t('exClose')}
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
                  background: !is3D ? 'var(--bg-surface)' : 'transparent',
                  color: !is3D ? 'var(--accent, #1d4ed8)' : 'var(--text-secondary, #525252)',
                  fontWeight: !is3D ? 500 : 500,
                  fontSize: '12px',
                  cursor: 'pointer',
                  boxShadow: !is3D ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
                  transition: 'all 0.12s ease',
                }}
              >
                <FileCode size={15} />
                <span>{t('ex2DTab')}</span>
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
                  background: is3D ? 'var(--bg-surface)' : 'transparent',
                  color: is3D ? 'var(--accent, #1d4ed8)' : 'var(--text-secondary, #525252)',
                  fontWeight: is3D ? 500 : 500,
                  fontSize: '12px',
                  cursor: 'pointer',
                  boxShadow: is3D ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
                  transition: 'all 0.12s ease',
                }}
              >
                <Boxes size={15} />
                <span>{t('ex3DTab')}</span>
              </button>
            </div>

            {/* Format Selection Tabs (Always Renders Both 2D & 3D for Testing and UX) */}
            <section>
              <label
                style={{
                  fontSize: '11px',
                  fontWeight: 500,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--text-secondary, #525252)',
                  display: 'block',
                  marginBottom: '8px',
                }}
              >
                {t('exStepFormat')}
              </label>

              {/* 2D Vector Formats Row */}
              <div style={{ marginBottom: '10px' }}>
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 500,
                    color: !is3D ? 'var(--accent, #1d4ed8)' : 'var(--text-muted, #767676)',
                    marginBottom: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <FileCode size={12} />
                  <span>{t('ex2DFormats')}</span>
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
                        <span style={{ fontWeight: 500, fontSize: '13px' }}>
                          {tab.label}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            color: isSelected
                              ? 'var(--accent, #1d4ed8)'
                              : 'var(--text-muted, #767676)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            width: '100%',
                          }}
                        >
                          {t(tab.hint)}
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
                    fontSize: '11px',
                    fontWeight: 500,
                    color: is3D ? 'var(--accent, #1d4ed8)' : 'var(--text-muted, #767676)',
                    marginBottom: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Boxes size={12} />
                  <span>{t('ex3DFormats')}</span>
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
                        <span style={{ fontWeight: 500, fontSize: '13px' }}>
                          {tab.label}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            color: isSelected
                              ? 'var(--accent, #1d4ed8)'
                              : 'var(--text-muted, #767676)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            width: '100%',
                          }}
                        >
                          {tab.id === 'stl' ? t('ex3DPrintBadge') : tab.badge}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Imagery is on screen only: Esri's terms forbid redistributing its tiles, and no export draws imagery. */}
              {satelliteVisible.value && (
                <div
                  data-testid="export-satellite-note"
                  style={{
                    marginTop: '8px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    background: 'var(--warn-bg)',
                    border: '1px solid var(--warn)',
                    fontSize: '12px',
                    color: 'var(--warn-text)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    lineHeight: 1.4,
                  }}
                >
                  <Info size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>
                    {t(
                      satelliteProvider.value === 'esri-world'
                        ? 'exSatelliteNoteEsri'
                        : 'exSatelliteNote',
                    )}
                  </span>
                </div>
              )}

              {/* SketchUp 2017 Compatibility Note per §6.11 */}
              {is3D && format3d === 'skp' && (
                <div
                  style={{
                    marginTop: '8px',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    background: 'var(--warn-bg)',
                    border: '1px solid var(--warn)',
                    fontSize: '12px',
                    color: 'var(--warn-text)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    lineHeight: 1.4,
                  }}
                >
                  <Info size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>{t('exSkpNote')}</span>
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
                  fontSize: '12px',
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
                  <strong>{t('exRevitLabel')}</strong> {t('exRevitText')}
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
                      fontSize: '11px',
                      fontWeight: 500,
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      color: 'var(--text-secondary, #525252)',
                      display: 'block',
                      marginBottom: '8px',
                    }}
                  >
                    {t('exStepPaper')}
                  </label>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {/* Paper Size Buttons */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '12px',
                          color: 'var(--text-secondary, #525252)',
                          width: '80px',
                        }}
                      >
                        {t('exSize')}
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
                              fontWeight: paperSize === sz ? 500 : 500,
                              fontSize: '12px',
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
                          fontSize: '12px',
                          color: 'var(--text-secondary, #525252)',
                          width: '80px',
                        }}
                      >
                        {t('exOrientation')}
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
                            { id: 'landscape', label: t('exLandscape') },
                            { id: 'portrait', label: t('exPortrait') },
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
                              fontWeight: orientation === ort.id ? 500 : 500,
                              fontSize: '12px',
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
                          fontSize: '12px',
                          color: 'var(--text-secondary, #525252)',
                          width: '80px',
                        }}
                      >
                        {t('exScale')}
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
                          fontSize: '12px',
                          fontFamily: 'var(--font-mono, monospace)',
                        }}
                      >
                        <option value={0}>{t('exFitPaper', { scale: paperDims.scaleLabel })}</option>
                        <option value={500}>1:500</option>
                        <option value={1000}>1:1000</option>
                        <option value={2000}>1:2000</option>
                        <option value={5000}>1:5000</option>
                      </select>
                    </div>

                    {/* Computed Effective Scale Readout */}
                    <div
                      style={{
                        fontSize: '12px',
                        fontFamily: 'var(--font-mono, monospace)',
                        color: 'var(--accent, #1d4ed8)',
                        background: 'var(--accent-subtle, #eff6ff)',
                        padding: '5px 8px',
                        borderRadius: '4px',
                        border: '1px solid var(--accent, #1d4ed8)',
                        borderOpacity: 0.3,
                      }}
                    >
                      {t('exEffectiveScale')} <strong>{paperDims.scaleLabel}</strong> ({paperDims.width_mm} × {paperDims.height_mm} mm)
                    </div>

                    {/* Clip Mode (Boundary vs +100m Context Buffer) */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '12px',
                          color: 'var(--text-secondary, #525252)',
                          width: '80px',
                        }}
                      >
                        {t('exClip')}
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
                            { id: 'buffer', label: t('exClipContext') },
                            { id: 'boundary', label: t('exClipBoundary') },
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
                              fontWeight: clipMode === m.id ? 500 : 500,
                              fontSize: '11px',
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
                            fontSize: '12px',
                            color: 'var(--text-secondary, #525252)',
                            width: '80px',
                          }}
                        >
                          {t('exDpi')}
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
                              { id: 150, label: t('exDpi150') },
                              { id: 300, label: t('exDpi300') },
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
                                fontWeight: dpi === d.id ? 500 : 500,
                                fontSize: '11px',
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
                          fontSize: '12px',
                          color: 'var(--text-secondary, #525252)',
                          width: '80px',
                        }}
                      >
                        {t('exAttribution')}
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
                          fontSize: '12px',
                        }}
                      >
                        <option value="bottom-right">{t('exCornerBR')}</option>
                        <option value="bottom-left">{t('exCornerBL')}</option>
                        <option value="top-right">{t('exCornerTR')}</option>
                        <option value="top-left">{t('exCornerTL')}</option>
                      </select>
                    </div>
                  </div>
                </section>

                {/* Sheet Elements Toggles (Frame, Title Block, Scale Bar, North Arrow) */}
                <section>
                  <label
                    style={{
                      fontSize: '11px',
                      fontWeight: 500,
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      color: 'var(--text-secondary, #525252)',
                      display: 'block',
                      marginBottom: '8px',
                    }}
                  >
                    {t('exStepElements')}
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
                        label: t('exFrame'),
                        val: includeFrameAndTitleBlock,
                        set: setIncludeFrameAndTitleBlock,
                      },
                      {
                        id: 'scalebar',
                        label: t('exScaleBar'),
                        val: includeScaleBar,
                        set: setIncludeScaleBar,
                      },
                      {
                        id: 'north',
                        label: t('exNorthArrow'),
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
                          fontSize: '11px',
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
                        fontSize: '11px',
                        fontWeight: 500,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        color: 'var(--text-secondary, #525252)',
                      }}
                    >
                      {t('exStepLayers')}
                    </label>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={handleSelectAllLayers}
                        style={{
                          background: 'none',
                          border: 'none',
                          fontSize: '11px',
                          color: 'var(--accent, #1d4ed8)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        {t('exAll')}
                      </button>
                      <span style={{ color: 'var(--border-strong, #c6c6c0)' }}>·</span>
                      <button
                        type="button"
                        onClick={handleDeselectAllLayers}
                        style={{
                          background: 'none',
                          border: 'none',
                          fontSize: '11px',
                          color: 'var(--text-muted, #767676)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        {t('exNone')}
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
                            fontSize: '12px',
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
                            {t(layer.label)}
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
                      fontSize: '11px',
                      fontWeight: 500,
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      color: 'var(--text-secondary, #525252)',
                      display: 'block',
                      marginBottom: '8px',
                    }}
                  >
                    {t('exStep3D')}
                  </label>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {/* Clip Mode (Boundary vs Buffer) */}
                    <div>
                      <div
                        style={{
                          fontSize: '12px',
                          color: 'var(--text-secondary, #525252)',
                          marginBottom: '4px',
                          fontWeight: 500,
                        }}
                      >
                        {t('exClipExtent')}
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
                            fontWeight: clipMode === 'buffer' ? 500 : 500,
                            fontSize: '12px',
                            cursor: 'pointer',
                          }}
                        >
                          {t('exClipContext')}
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
                            fontWeight: clipMode === 'boundary' ? 500 : 500,
                            fontSize: '12px',
                            cursor: 'pointer',
                          }}
                        >
                          {t('exClipBoundary')}
                        </button>
                      </div>
                    </div>

                    {/* Elevation Mode (3D Topography vs Flat Ground) */}
                    <div>
                      <div
                        style={{
                          fontSize: '12px',
                          color: 'var(--text-secondary, #525252)',
                          marginBottom: '4px',
                          fontWeight: 500,
                        }}
                      >
                        {t('exElevation')}
                      </div>
                      <div
                        role="radiogroup"
                        aria-label={t('exElevation')}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr 1fr 1fr',
                          gap: '6px',
                        }}
                      >
                        {TERRAIN_MODE_BUTTONS.map(({ mode, testId, labelKey }) => {
                          const on = terrainMode === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              data-testid={testId}
                              onClick={() => setTerrainMode(mode)}
                              style={{
                                padding: '8px 6px',
                                borderRadius: '4px',
                                border: on
                                  ? '1.5px solid var(--accent, #1d4ed8)'
                                  : '1px solid var(--border-subtle, #e0e0dc)',
                                background: on
                                  ? 'var(--accent-subtle, #eff6ff)'
                                  : 'var(--bg-surface, #ffffff)',
                                color: on ? 'var(--accent, #1d4ed8)' : 'var(--text-primary, #161616)',
                                fontWeight: 500,
                                fontSize: '12px',
                                cursor: 'pointer',
                              }}
                            >
                              {t(labelKey)}
                            </button>
                          );
                        })}
                      </div>
                      {terrainMode === 'stepped' && (
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            marginTop: '8px',
                            fontSize: '12px',
                          }}
                        >
                          <span>{t('exTerrainStep')}</span>
                          <select
                            data-testid="export-3d-terrain-step"
                            class="field-select"
                            value={String(terrainStep_m)}
                            onChange={(e) => setTerrainStep_m(Number(e.currentTarget.value))}
                          >
                            {TERRAIN_STEP_OPTIONS_M.map((m) => (
                              <option key={m} value={String(m)} dir="ltr">
                                {m} m
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>

                    {/* Included 3D Geometry Checkboxes */}
                    <div>
                      <div
                        style={{
                          fontSize: '12px',
                          color: 'var(--text-secondary, #525252)',
                          marginBottom: '6px',
                          fontWeight: 500,
                        }}
                      >
                        {t('exIncluded')}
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
                            fontSize: '12px',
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
                            <strong>{t('exGeoBuildings')}</strong> {t('exGeoBuildingsText')}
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
                            fontSize: '12px',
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
                            <strong>{t('exGeoTerrain')}</strong> {t('exGeoTerrainText')}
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
                            fontSize: '12px',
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
                            <strong>{t('exGeoRoads')}</strong> {t('exGeoRoadsText')}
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
                          fontSize: '11px',
                          fontWeight: 500,
                          color: 'var(--accent, #1d4ed8)',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                        }}
                      >
                        {t('exStlOptions')}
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
                        fontSize: '12px',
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
                        <strong>{t('exBasePlate')}</strong> {t('exBasePlateText')}
                      </div>
                    </label>

                    {/* Base-Plate Thickness */}
                    {watertightBasePlate && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          style={{
                            fontSize: '12px',
                            color: 'var(--text-secondary, #525252)',
                            width: '130px',
                          }}
                        >
                          {t('exPlinth')}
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
                                    ? 'var(--bg-surface)'
                                    : 'var(--bg-muted)',
                                color:
                                  basePlateThickness_m === th
                                    ? 'var(--accent, #1d4ed8)'
                                    : 'var(--text-primary, #161616)',
                                fontWeight: basePlateThickness_m === th ? 500 : 500,
                                fontSize: '12px',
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
                          fontSize: '12px',
                          color: 'var(--text-secondary, #525252)',
                          width: '130px',
                        }}
                      >
                        {t('exPrintScale')}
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
                          background: 'var(--bg-surface)',
                          color: 'var(--text-primary, #161616)',
                          fontSize: '12px',
                          fontFamily: 'var(--font-mono, monospace)',
                        }}
                      >
                        <option value={1}>{t('exPrint1')}</option>
                        <option value={200}>{t('exPrintN', { n: 200 })}</option>
                        <option value={500}>{t('exPrintN', { n: 500 })}</option>
                        <option value={1000}>{t('exPrintN', { n: 1000 })}</option>
                        <option value={2000}>{t('exPrintN', { n: 2000 })}</option>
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
              background: 'var(--bg-canvas)',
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
                background: 'var(--bg-muted)',
                borderBottom: '1px solid var(--line)',
                color: 'var(--fg)',
                fontSize: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontWeight: 500 }}>
                  {!is3D ? t('exPreview') : t('exSpec3D')}
                </span>
                <span style={{ color: 'var(--muted)' }}>
                  {!is3D
                    ? `${stylePreset.name} · ${paperDims.scaleLabel}`
                    : `${format3d.toUpperCase()} · ${clipMode === 'buffer' ? t('exClipContextShort') : t('exClipBoundaryShort')}`}
                </span>
              </div>
              <span
                style={{
                  fontFamily: 'var(--font-mono, monospace)',
                  fontSize: '11px',
                  color: 'var(--muted)',
                }}
              >
                {!is3D
                  ? `${paperDims.width_mm} × ${paperDims.height_mm} mm`
                  : `${model?.origin.utmEpsg ?? 'WGS84 UTM'} (${t('exMetres')})`}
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
                    color: 'var(--muted)',
                    textAlign: 'center',
                    maxWidth: '360px',
                    fontSize: '13px',
                    lineHeight: 1.5,
                  }}
                >
                  <Box size={32} style={{ margin: '0 auto 12px auto', opacity: 0.5 }} />
                  <p>
                    {t('exNoModel')}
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
                  <div style={{ color: 'var(--muted)', fontSize: '11px' }}>
                    {t('exRenderingPreview')}
                  </div>
                )
              ) : (
                /* 3D Export Specification & Spatial Summary Card */
                <div
                  data-testid="export-3d-summary-card"
                  style={{
                    width: '100%',
                    maxWidth: '680px',
                    background: 'var(--bg-muted)',
                    border: '1px solid var(--line)',
                    borderRadius: '10px',
                    padding: '24px',
                    color: 'var(--fg)',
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
                      borderBottom: '1px solid var(--line)',
                      paddingBottom: '14px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Boxes size={20} style={{ color: 'var(--mark-text)' }} />
                        <h3
                          style={{
                            fontSize: '16px',
                            fontWeight: 500,
                            letterSpacing: '-0.01em',
                            margin: 0,
                          }}
                        >
                          {format3d === '3dm' && t('exTitle3dm')}
                          {format3d === 'skp' && t('exTitleSkp')}
                          {format3d === 'obj' && t('exTitleObj')}
                          {format3d === 'stl' && t('exTitleStl')}
                          {format3d === 'glb' && 'glTF 2.0 Binary Model (.glb)'}
                        </h3>
                      </div>
                      <p
                        style={{
                          fontSize: '11px',
                          color: 'var(--muted)',
                          marginTop: '4px',
                          marginBottom: 0,
                          lineHeight: 1.4,
                        }}
                      >
                        {format3d === '3dm' &&
                          t('exDesc3dm')}
                        {format3d === 'skp' &&
                          t('exSkpNote')}
                        {format3d === 'obj' &&
                          t('exDescObj')}
                        {format3d === 'stl' &&
                          t('exDescStl')}
                        {format3d === 'glb' &&
                          t('exDescGlb')}
                      </p>
                    </div>

                    <span
                      style={{
                        fontFamily: 'var(--font-mono, monospace)',
                        fontSize: '12px',
                        fontWeight: 500,
                        padding: '4px 8px',
                        borderRadius: '4px',
                        background: 'var(--bg-muted)',
                        color: 'var(--mark-text)',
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
                        background: 'var(--bg-canvas)',
                        padding: '12px',
                        borderRadius: '6px',
                        border: '1px solid var(--line)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '11px',
                          color: 'var(--muted)',
                          textTransform: 'uppercase',
                          fontWeight: 500,
                        }}
                      >
                        {t('exSpecBuildings')}
                      </div>
                      <div
                        style={{
                          fontSize: '18px',
                          fontWeight: 500,
                          color: 'var(--fg)',
                          marginTop: '2px',
                        }}
                      >
                        {includeBuildings ? buildingCount + buildingPartCount : 0}{' '}
                        <span style={{ fontSize: '11px', fontWeight: 400, color: 'var(--muted)' }}>
                          {t('exVolumes')}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '4px' }}>
                        {t('exSpecBuildingsSub', { b: buildingCount, p: buildingPartCount })} · {terrainMode === 'flat' ? t('exFlatShort') : terrainMode === 'stepped' ? t('exSteppedShort', { m: terrainStep_m }) : t('exOnTerrainShort')}
                      </div>
                    </div>

                    {/* Topography Metric */}
                    <div
                      style={{
                        background: 'var(--bg-canvas)',
                        padding: '12px',
                        borderRadius: '6px',
                        border: '1px solid var(--line)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '11px',
                          color: 'var(--muted)',
                          textTransform: 'uppercase',
                          fontWeight: 500,
                        }}
                      >
                        {t('exSpecTerrain')}
                      </div>
                      <div
                        style={{
                          fontSize: '18px',
                          fontWeight: 500,
                          color: 'var(--fg)',
                          marginTop: '2px',
                        }}
                      >
                        {model.terrain
                          ? `${Math.round(model.terrain.minElevation_m)}m .. ${Math.round(model.terrain.maxElevation_m)}m`
                          : t('exFlatGround')}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '4px' }}>
                        {model.terrain
                          ? t('exGrid', { cell: model.terrain.cellSize_m, w: model.terrain.width, h: model.terrain.height })
                          : t('exNoDem')}
                      </div>
                    </div>

                    {/* Infrastructure Metric */}
                    <div
                      style={{
                        background: 'var(--bg-canvas)',
                        padding: '12px',
                        borderRadius: '6px',
                        border: '1px solid var(--line)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '11px',
                          color: 'var(--muted)',
                          textTransform: 'uppercase',
                          fontWeight: 500,
                        }}
                      >
                        {t('exSpecRoads')}
                      </div>
                      <div
                        style={{
                          fontSize: '18px',
                          fontWeight: 500,
                          color: 'var(--fg)',
                          marginTop: '2px',
                        }}
                      >
                        {includeRoadsAndContours ? roadCount + contourCount : 0}{' '}
                        <span style={{ fontSize: '11px', fontWeight: 400, color: 'var(--muted)' }}>
                          {t('exLines')}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '4px' }}>
                        {t('exSpecRoadsSub', { r: roadCount, c: contourCount, w: waterCount, g: greenCount })}
                      </div>
                    </div>

                    {/* Coordinate Reference System Metric */}
                    <div
                      style={{
                        background: 'var(--bg-canvas)',
                        padding: '12px',
                        borderRadius: '6px',
                        border: '1px solid var(--line)',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '11px',
                          color: 'var(--muted)',
                          textTransform: 'uppercase',
                          fontWeight: 500,
                        }}
                      >
                        {t('exCrs')}
                      </div>
                      <div
                        style={{
                          fontSize: '16px',
                          fontWeight: 500,
                          color: 'var(--mark-text)',
                          marginTop: '2px',
                          fontFamily: 'var(--font-mono, monospace)',
                        }}
                      >
                        {model.origin.utmEpsg}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--muted)', marginTop: '4px' }}>
                        {inJordan ? (
                          <span style={{ color: 'var(--mark-text)' }}>
                            {t('exJordanGrid')} <strong>EPSG:28193 (JTM)</strong> ({jtmFormatted})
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
                      background: 'var(--bg-muted)',
                      border: '1px solid var(--line)',
                      borderRadius: '6px',
                      padding: '10px 14px',
                      fontSize: '12px',
                      lineHeight: 1.45,
                      color: 'var(--mark-text)',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                    }}
                  >
                    <Info size={16} style={{ color: 'var(--mark-text)', flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <strong>{t('exRevitLabel')}</strong> {t('exRevitText')}
                    </div>
                  </div>

                  {/* 3D Print Scale Callout (STL only) */}
                  {format3d === 'stl' && (
                    <div
                      style={{
                        background: 'var(--ok-bg)',
                        border: '1px solid var(--ok)',
                        borderRadius: '6px',
                        padding: '10px 14px',
                        fontSize: '12px',
                        lineHeight: 1.45,
                        color: 'var(--ok-text)',
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '10px',
                      }}
                    >
                      <Printer size={16} style={{ color: 'var(--ok-text)', flexShrink: 0, marginTop: '2px' }} />
                      <div>
                        <strong>{t('exPrintReady')}</strong>{' '}
                        {t('exPrintUnits', { units: stlScaleRatio === 1 ? t('exPrint1') : t('exPrintN', { n: stlScaleRatio }) })}{' '}
                        {watertightBasePlate ? t('exPlinthClosed', { m: basePlateThickness_m }) : t('exPlinthOpen')}
                      </div>
                    </div>
                  )}

                  {/* Sources Attribution */}
                  <div
                    style={{
                      fontSize: '11px',
                      color: 'var(--muted)',
                      lineHeight: 1.4,
                      borderTop: '1px solid var(--line)',
                      paddingTop: '10px',
                    }}
                  >
                    <strong>{t('exDataSources')}</strong> {model.sourcesUsed.join(', ')} · {t('exProjected')}
                  </div>
                </div>
              )}
            </div>

            {/* Error Banner */}
            {exportError && (
              <div
                style={{
                  padding: '8px 16px',
                  background: 'var(--danger)',
                  color: 'var(--accent-contrast)',
                  fontSize: '12px',
                }}
              >
                {t('exError', { msg: exportError })}
              </div>
            )}

            {/* Download Action Footer */}
            <footer
              style={{
                padding: '16px 20px',
                background: 'var(--bg-muted)',
                borderTop: '1px solid var(--line)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ color: 'var(--muted)', fontSize: '11px' }}>
                {!is3D ? (
                  <>
                    {t('exFooterFormat')}{' '}
                    <strong style={{ color: 'var(--fg)', textTransform: 'uppercase' }}>
                      {format2d}
                    </strong>{' '}
                    · {t('exFooterPaper')}{' '}
                    <strong style={{ color: 'var(--fg)' }}>
                      {paperSize} ({t(orientation === 'landscape' ? 'exLandscape' : 'exPortrait')})
                    </strong>{' '}
                    · {t('exFooterScale')} <strong style={{ color: 'var(--fg)' }}>{paperDims.scaleLabel}</strong>
                  </>
                ) : (
                  <>
                    {t('exFooterFormat')}{' '}
                    <strong style={{ color: 'var(--fg)', textTransform: 'uppercase' }}>
                      {format3d === 'obj' ? 'OBJ (.ZIP)' : format3d}
                    </strong>{' '}
                    · {t('exFooterClip')}{' '}
                    <strong style={{ color: 'var(--fg)' }}>
                      {clipMode === 'buffer' ? t('exClipContextShort') : t('exClipBoundaryShort')}
                    </strong>{' '}
                    · CRS: <strong style={{ color: 'var(--fg)' }}>{model?.origin.utmEpsg ?? 'UTM'}</strong>
                    {inJordan && (
                      <>
                        {' '}
                        · JTM:{' '}
                        <strong style={{ color: 'var(--mark-text)' }}>EPSG:28193</strong>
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
                    border: '1px solid var(--line)',
                    background: 'transparent',
                    color: 'var(--fg)',
                    fontSize: '12px',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  {t('exCancel')}
                </button>

                <button
                  type="button"
                  data-testid="export-report-pdf-button"
                  disabled={!model || isExportingReport || isExporting}
                  onClick={handleDownloadReportPdf}
                  title={t('exReportTitle')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '6px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    border: '1px solid var(--line)',
                    background: 'var(--bg-muted)',
                    color: 'var(--mark-text)',
                    fontSize: '12px',
                    fontWeight: 500,
                    cursor:
                      !model || isExportingReport || isExporting
                        ? 'not-allowed'
                        : 'pointer',
                  }}
                >
                  {isExportingReport ? (
                    <>
                      <Loader2 size={15} className="animate-spin" />
                      <span>{t('exReportBusy')}</span>
                    </>
                  ) : (
                    <>
                      <Printer size={15} />
                      <span>{t('exReportBtn')}</span>
                    </>
                  )}
                </button>

                {mode === '3d' && explodeActive.value && (
                  <span class="field-hint" data-testid="export-3d-exploded-note">
                    {t('explodeExportNote')}
                  </span>
                )}
                <button
                  type="button"
                  data-testid="export-download-button"
                  disabled={!model || isExporting || (mode === '3d' && explodeActive.value)}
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
                      !model || isExporting || (mode === '3d' && explodeActive.value)
                        ? '#475569'
                        : 'var(--accent, #1d4ed8)',
                    color: 'var(--accent-contrast)',
                    fontSize: '12px',
                    fontWeight: 500,
                    cursor: !model || isExporting ? 'not-allowed' : 'pointer',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.25)',
                    transition: 'background 0.12s ease',
                  }}
                >
                  {isExporting ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>
                        {t('exGenerating', { f: (!is3D ? format2d : format3d).toUpperCase() })}
                      </span>
                    </>
                  ) : (
                    <>
                      <Download size={16} />
                      <span>
                        {!is3D
                          ? t('exDownload', { what: `${format2d.toUpperCase()} (${paperSize})` })
                          : t('exDownload', { what: `${format3d.toUpperCase()}${format3d === 'obj' ? ' (.zip)' : ` (.${format3d})`}` })}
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
