// src/i18n/index.ts
import { signal } from '@preact/signals';

export type LocaleId = 'en' | 'de' | 'ar';

export const LOCALE_LABELS: Record<LocaleId, string> = {
  en: 'EN',
  de: 'DE',
  ar: 'عربي',
};

const EN = {
  // Top bar
  brandSubtitle: 'v1.0 · Open Site Analysis',
  view2D: '2D Map',
  view3D: '3D Model',
  resetSiteAndStyle: '↺ Reset Site & Style',
  exportBtn: 'Export 2D & 3D',
  projectBtn: 'Project',
  helpAboutBtn: 'About & Licenses',
  languageLabel: 'Language',

  // Left panel sections
  section1SiteBoundary: '1. Site Boundary',
  section2ContextLayers: '2. Context Layers',
  section3StyleAndAtmosphere: '3. Diagram Style & Solar Atmosphere',

  // Right panel sections
  sectionKeyFigures: 'Key Figures',
  sectionTerrain: 'Terrain, Contours & Slope',
  sectionSunStudy: 'Sun, Shadows & Solar Hours',
  sectionWindRose: 'ERA5 Wind Rose',

  // Key figures labels
  siteStatus: 'Site Status',
  statusContextLoaded: 'Context Loaded',
  statusBoundaryDefined: 'Boundary Defined',
  statusAwaitingBoundary: 'Awaiting Boundary',
  siteArea: 'Site Area',
  buildingsCount: 'Buildings (+100m)',
  roadsAndRailCount: 'Road / Rail Segments',
  waterAndGreenCount: 'Water / Green Areas',
  metricOrigin: 'Metric Origin',
  jordanCadastral: 'Jordan Cadastral',

  // Project & Help modal strings
  projectMenuTitle: 'Project File, Parcels & Cache',
  exportProjectJson: 'Export .opensite.json Project',
  importProjectJson: 'Import .opensite.json Project',
  importParcelsFile: 'Import Cadastral Parcels (.geojson / .dxf)',
  aboutModalTitle: 'About GravityMap — Open Architectural Site Analysis',
  howItWorksTitle: 'How GravityMap Works (3 Steps)',
  step1Title: '1. Search & Draw Site Boundary',
  step1Desc:
    'Search any location worldwide or in Jordan, then draw a circle, metric rectangle, or custom polygon up to 9 km².',
  step2Title: '2. Load 2D/3D Context & Environmental Analysis',
  step2Desc:
    'Fetch Overture buildings, roads, official cadastre parcels, AWS Terrarium contours, solar cast shadows, and ERA5 wind roses.',
  step3Title: '3. Style & Export to CAD, Rhino, SketchUp & PDF',
  step3Desc:
    'Apply architectural diagram presets and export true-to-scale SVG, PDF, DXF, Rhino 3DM, SketchUp SKP, STL, OBJ, GLB, or a 7-page Site Report.',
  dataSourcesAndLicenses: 'Data Sources & Open Licenses',
  cacheAndDiagnostics: 'Local Cache & Diagnostics',
  clearCacheBtn: 'Clear Tile & Climate Cache',
  copyDebugInfoBtn: 'Copy Debug Info',
  debugCopiedMsg: 'Debug diagnostics JSON copied to clipboard.',
  copiedShort: 'Copied!',
  brandVersion: 'v1.0',
  resetShort: '↺ Reset',
  metricBoxTitle: 'Exact Metric Box',
  metricBoxWidth: 'Width (m)',
  metricBoxHeight: 'Height (m)',
  metricBoxPlace: 'Place at Center',
  metricBoxPlaceTitle: 'Replace the site boundary with a {width} × {height} m rectangle centred on the current map view',
  metricBoxTooLarge: 'Max site area is 9 km²',

  // Common panel controls
  commonOn: 'On',
  commonOff: 'Off',
  commonOnUpper: 'ON',
  commonOffUpper: 'OFF',
  commonComputing: 'Computing...',
  commonReset: 'Reset',
  commonCancel: 'Cancel',
  commonSave: 'Save',

  // Draw toolbar
  drawBoundaryTools: 'Boundary Tools',
  drawHintLock: 'Click outside or Esc to lock',
  drawHintDblClick: 'Dbl-click boundary to edit',
  drawHintEscCancel: 'Esc to cancel',
  drawToolsAriaLabel: 'Site Boundary Drawing Tools',
  drawToolCircle: 'Circle',
  drawToolCircleDesc: 'Draw circular site boundary from center outward (C)',
  drawToolRectangle: 'Rectangle',
  drawToolRectangleDesc: 'Draw rectangular site boundary (R)',
  drawToolPolygon: 'Polygon',
  drawToolPolygonDesc: 'Draw custom multi-vertex polygon boundary (P)',
  drawToolSelect: 'Select / Edit',
  drawToolSelectDesc: 'Select boundary to drag or edit vertices (S)',
  drawAreaLimitWarning:
    'Site exceeds maximum 9 km² limit (9,000,000 m²). Please draw a smaller boundary before loading context data.',
  drawClearBoundary: 'Clear Boundary (Del)',
  drawNoBoundary: 'No site boundary drawn',
  drawBasemapStyle: 'Basemap Style',
  basemapPositronDesc: 'Flat 2D gray architectural cartography — Google Maps style 2D navigation',
  basemapBrightDesc:
    'Flat 2D high-contrast daylight reference map — Google Maps style 2D navigation',
  basemapDarkDesc: 'Flat 2D dark theme canvas — Google Maps style 2D navigation',
  basemapLibertyDesc:
    '3D buildings & topography — unlocks 3D CAD camera shortcuts (Orbit, Tilt, Rotate, Zoom)',
  basemapNoneLabel: 'None / Diagram (2D)',
  basemapNoneDesc: 'Blank 2D architectural paper background for pure diagrams',

  // Site load panel
  siteLoadLoad: 'Load Site Context',
  siteLoadReload: 'Reload Site Context',
  siteLoadResetTitle: 'Reset loaded site context, layers, and building height overrides',
  siteLoadLoading: 'Loading context...',
  siteLoadCancelTitle: 'Cancel site loading',
  siteLoadSatelliteTitle:
    'Toggle zero-cost High-Res Maxar/Esri Aerial (0.3m) or EOX Sentinel-2 satellite imagery underneath site analysis layers',
  siteLoadSatelliteFallback: 'High-Res Satellite Imagery',
  siteLoadSourceLabel: 'Source:',
  siteLoadPipelineSteps: 'Pipeline Steps (+100 m Buffer)',
  siteLoadLoadedLayers: 'Loaded Layers',
  layerBuildings: 'Buildings',
  layerRoads: 'Roads',
  layerRailways: 'Railways',
  layerWater: 'Water & Waterways',
  layerGreen: 'Green Areas',
  layerLanduse: 'Land Use',
  layerParcels: 'Cadastral Parcels',
  siteLoadParcelsImported: 'Imported {count} cadastral parcel(s) from {file}',
  siteLoadNoParcelsFound: 'No closed parcel polygons found in {file}',
  siteLoadImportParcelsTitle:
    'Import DLS Jordan (JTM EPSG:28193) or WGS84 cadastral parcels from .geojson or .dxf',
  siteLoadImportParcelsBtn: 'Import Parcels (.geojson / .dxf / Jordan JTM)',
  siteLoadHeightMix: 'Building Height Mix',
  siteLoadMeasuredTitle: 'Measured: {pct}% ({count})',
  siteLoadFloorsTitle: 'From floors: {pct}% ({count})',
  siteLoadEstimatedTitle: 'Estimated default: {pct}% ({count})',
  siteLoadMeasuredLegend: '{pct}% measured',
  siteLoadFloorsLegend: '{pct}% floors',
  siteLoadDefaultLegend: '{pct}% default',

  // Style panel
  stylePresetLabel: 'Preset:',
  styleResetTitle:
    'Reset style preset, palette, hatches, and Diagram Mode back to Soft Context defaults',
  styleResetBtn: 'Reset Style',
  styleDiagramMode: 'Diagram Mode (No Basemap)',
  styleDiagramModeHint: 'Pure architectural background & site vectors',
  styleSolarColorTemp: 'Solar Color Temp',
  styleSolarAuto: 'AUTO',
  stylePresetsHeading: 'Style Presets (6)',
  stylePalettesHeading: 'Color Palettes ({count})',
  paletteFilterAll: 'All (24)',
  paletteFilterArch: 'Arch',
  paletteFilterMaterial: 'Material',
  paletteFilterEditorial: 'Editorial',
  paletteFilterNature: 'Nature',
  paletteFilterDark: 'Dark',
  styleHatchHeading: 'Building Hatch Pattern',
  hatchSolid: 'Solid',
  hatchDiagonal: 'Diagonal',
  hatchCross: 'Cross',
  hatchDots: 'Dots',
  styleLineWeightScale: 'Line-Weight Scale',
  styleCustomPresetsHeading: 'Custom Presets & JSON',
  styleCustomPresetPlaceholder: 'Custom preset name...',
  styleDeletePresetAria: 'Delete {name}',
  styleExportJson: 'Export JSON',
  styleImportJson: 'Import JSON',
  styleInvalidJson: 'Invalid style JSON file',

  // Terrain panel
  terrainHeading: 'Terrain & Topography',
  terrainLayerToggles: 'Layer Toggles',
  terrainHillshade: 'AWS Terrarium Hillshade',
  terrainHillshadeHint: 'Subtle shading · Global coverage',
  terrainShowHillshade: 'Show Hillshade',
  terrainHideHillshade: 'Hide Hillshade',
  terrainContours: 'Elevation Contours',
  terrainContourLines: '{count} lines',
  terrainIndexContours: '{count} labeled index contours ({interval} m)',
  terrainIntervalValue: 'Interval: {interval} m',
  terrainShowContours: 'Show Contours',
  terrainHideContours: 'Hide Contours',
  terrainSlope: 'Slope Classification',
  terrainSlopeHint: 'Horn (1981) 4-class overlay',
  terrainShowSlope: 'Show Slope Overlay',
  terrainHideSlope: 'Hide Slope Overlay',
  terrainSlopeFlat: 'Flat',
  terrainSlopeGentle: 'Gentle',
  terrainSlopeModerate: 'Moderate',
  terrainSlopeSteep: 'Steep',
  terrainContourInterval: 'Contour Interval',
  terrainIntervalAria: 'Contour Interval Selector',
  terrainIndexHint: 'Index contours bolded & labeled every 5th line ({interval} m).',
  terrainStats: 'Terrain Statistics',
  terrainCell: 'Cell: {size}m',
  terrainMinElevation: 'Min Elevation',
  terrainMaxElevation: 'Max Elevation',
  terrainMeanElevation: 'Mean Elevation',
  terrainRelief: 'Relief (ΔZ)',
  terrainMeanSlope: 'Mean Slope',
  terrainSlopeDistribution: 'Slope Distribution:',
  terrainAnalyzing: 'Analyzing DEM elevation grid, contours & slope...',
  terrainQueued: 'Terrain analysis queued or loading...',
  terrainEmptyBefore: 'Draw a site boundary and click',
  terrainEmptyLoadSite: 'Load Site',
  terrainEmptyAfter: ' to generate elevation contours, slope analysis, and 3D relief metrics.',

  // Sun study panel
  sunHeading: 'Sun & Shadow Study',
  sunDateSeason: 'Date & Season',
  sunDateMar20: 'Mar 20',
  sunDateJun21: 'Jun 21',
  sunDateSep22: 'Sep 22',
  sunDateDec21: 'Dec 21',
  sunSpringEquinox: 'Spring Equinox',
  sunSummerSolstice: 'Summer Solstice',
  sunAutumnEquinox: 'Autumn Equinox',
  sunWinterSolstice: 'Winter Solstice',
  sunTimeOfDay: 'Time of Day',
  sunSolarNoon: 'Solar Noon',
  sunSolarNoonTitle: 'Jump to local solar noon',
  sunAltitude: 'Solar Altitude',
  sunBearing: 'Compass Bearing',
  sunTimezone: 'Timezone (IANA)',
  sunShadow10m: '10m Bldg Shadow',
  sunBelowHorizon: 'Below horizon',
  sunBelowHorizonDiagram: 'Sun Below Horizon',
  sunMapOverlays: 'Map Overlays',
  sunCastShadows: 'Building Cast Shadows',
  sunHoursHeatmap: 'Daily Sun-Hours Heatmap',
  sunComputingGrid: 'Computing 2m Grid...',
  sunRecalcGrid: 'Recalculate Sun-Hours Grid',
  sunComputeGrid: 'Compute Sun-Hours Grid',
  sunPathOnMap: 'On-Map Stereographic Sun Path',
  sunPathHeading: 'Stereographic Sun Path',
  sunPathDiagramAria: 'Stereographic Sun Path Diagram',
  sunDownloadSvgTitle: 'Download Sun Path SVG',
  sunEmptyDiagram: 'Load a site to view the stereographic sun path diagram.',
  sunLegendEquinox: 'Equinox',
  sunLegendActiveDate: 'Active Date',
  sunComputingShadows: 'Computing Shadows...',
  sunRefreshShadows: 'Refresh Shadows',

  // Wind rose panel
  windHeading: 'Wind Rose Analysis',
  windLoadingEra5: 'Loading ERA5...',
  windSeasonFilter: 'Season Filter',
  windYear: 'Year: {year}',
  windSeasonAnnual: 'Annual',
  windSeasonAnnualDesc: 'All 12 months',
  windSeasonDjfDesc: 'Winter (Dec, Jan, Feb)',
  windSeasonMamDesc: 'Spring (Mar, Apr, May)',
  windSeasonJjaDesc: 'Summer (Jun, Jul, Aug)',
  windSeasonSonDesc: 'Autumn (Sep, Oct, Nov)',
  windPrevailing: 'Prevailing Wind',
  windCalmHours: 'Calm Hours (<0.5 m/s)',
  windFetching: 'Fetching ERA5 wind data...',
  windEmpty: 'Load a site to view the wind rose.',
  windSpeedClasses: 'Wind Speed Classes (m/s)',
  windShowMiniOnMap: 'Show Mini Wind Rose on Map',
  windRefreshing: 'Refreshing...',
  windRefresh: 'Refresh ERA5 Wind Data',
  windDisclaimer:
    'Model data (ERA5 reanalysis via Open-Meteo), ~25 km resolution — not a substitute for local measurements.',
  windRoseAria: 'Wind Rose Polar Diagram for {season}',
  windCalm: 'Calm',
  windCalmShort: 'Calm:',
  windPrevailingShort: 'Prev:',
  windOverlayTitle: 'Wind ({season})',
  windHideOverlay: 'Hide Wind Rose on Map',
} as const;

export type TranslationKey = keyof typeof EN;

/** Every non-English dictionary must define exactly the English key set. */
export type TranslationDict = Record<TranslationKey, string>;



/** English is always loaded; other dictionaries are fetched on first use. */
const loadedDicts: Partial<Record<LocaleId, TranslationDict>> = { en: EN };

/**
 * Loads (once) and returns the dictionary for `locale`.
 */
export async function loadTranslations(locale: LocaleId): Promise<TranslationDict> {
  const cached = loadedDicts[locale];
  if (cached) return cached;
  const dict =
    locale === 'de' ? (await import('./de')).DE : locale === 'ar' ? (await import('./ar')).AR : EN;
  loadedDicts[locale] = dict;
  return dict;
}

/** The English source dictionary (the full key set). */
export const EN_TRANSLATIONS: typeof EN = EN;

export const currentLocale = signal<LocaleId>('en');

/**
 * Applies `lang` and text direction (`rtl` for Arabic) to the document root.
 */
function applyDocumentLocale(locale: LocaleId): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }
}

// Apply the initial locale on startup so lang/dir are always in sync.
applyDocumentLocale(currentLocale.value);

let pendingLocale: LocaleId | null = null;

/**
 * Sets the active UI language (`'en' | 'de' | 'ar'`). Non-English dictionaries
 * are lazy-loaded, so the switch happens once the dictionary is available; the
 * returned promise resolves after the switch. If another `setLocale` call
 * happens in the meantime, the most recent one wins.
 */
export async function setLocale(locale: LocaleId): Promise<void> {
  if (locale !== 'en' && locale !== 'de' && locale !== 'ar') {
    return;
  }
  pendingLocale = locale;
  if (!loadedDicts[locale]) {
    try {
      await loadTranslations(locale);
    } catch (err) {
      console.error(`Failed to load the ${locale} translations`, err);
      if (pendingLocale === locale) pendingLocale = null;
      return;
    }
  }
  if (pendingLocale !== locale) return;
  pendingLocale = null;
  currentLocale.value = locale;
  applyDocumentLocale(locale);
}

/**
 * Translates a key into the currently active locale (`currentLocale.value`),
 * falling back to English if missing. Optional `params` replace `{name}`
 * placeholders in the translated string.
 */
export function t(key: TranslationKey, params?: Record<string, string | number>): string {
  const locale = currentLocale.value;
  const dict: TranslationDict = loadedDicts[locale] ?? EN;
  const text: string = dict[key] ?? EN[key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}
