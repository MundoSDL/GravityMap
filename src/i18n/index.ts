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
  exportBtn: 'Export 2D & 3D',
  openWelcomeBtn: 'Welcome screen',
  startTourBtn: 'Take the tour',
  menuProject: 'Project',
  menuStyle: 'Style',
  menuSources: 'Sources',
  menuHelp: 'Help',
  menuProjectFile: 'Project file…',
  menuResetAll: 'Reset site and style',
  menuDiagramStyle: 'Diagram style',
  menuResetStyle: 'Reset style',
  menuDataSources: 'Data sources and licences',
  menuWhatWeStore: 'What we store',
  menuWelcome: 'Welcome screen',
  menuAbout: 'About GravityMap',
  themeLabel: 'Theme',
  themeDark: 'Dark',
  themeLight: 'Light',
  viewModeLabel: 'View',
  saveBtn: 'Save',
  saveTitle: 'Download the project file (.opensite.json)',
  sectionFindPlace: 'Find a place',
  sectionSite: 'Site',
  sectionDateTime: 'Date · Time',
  dateTimeHint: 'Drives shadows, sun path, sun hours and the 3D view.',
  playDay: 'Play the day',
  pauseDay: 'Pause',
  layersHint: 'Every layer the map can draw, site and analysis. Drag to reorder: the top layer is drawn on top. Type a name to rename a layer.',
  layerMoveLabel: 'Move {name} with the up and down arrow keys',
  layerColorLabel: 'Colour of {name}',
  layerNameLabel: 'Name of the {name} layer',
  layerShowLabel: 'Show or hide {name}',
  sectionDiagramPresets: 'Diagram presets',
  presetsHint:
    'A preset is a saved set of layers plus their style. Save your own from the current map.',
  presetNameLabel: 'Preset name',
  presetSaveBtn: 'Save as preset',
  presetDefaultName: 'My preset {n}',
  presetDeleteConfirm: 'Delete the preset “{name}”?',
  presetsEmpty: 'No saved presets yet.',
  sectionMapStyle: 'Map style',
  useResidential: 'Residential',
  useCommercial: 'Commercial',
  useIndustrial: 'Industrial',
  usePublic: 'Public',
  useReligious: 'Religious',
  useEducation: 'Education',
  useTransport: 'Transport',
  useAgricultural: 'Agricultural',
  useOther: 'Other',
  useUnknown: 'Use not given',
  hsUserOverride: 'your height',
  hsMeasured: 'measured',
  hsFloors: 'from floors',
  hsClassDefault: 'class default',
  hsGlobalDefault: '9 m default',
  inspHeight: 'Height',
  inspFloors: 'Floors',
  inspUse: 'Use',
  inspName: 'Name',
  inspSource: 'Source',
  inspSelected: 'Selected building',
  inspDeselect: 'Deselect building',
  inspOverrideLabel: 'Your building height (m)',
  inspApply: 'Apply',
  inspResetDefault: 'Back to data height',
  modeNavigate: 'Navigate',
  statusMode: 'Mode: {mode}',
  statusSiteDefined: 'Site defined',
  statusDrawSite: 'Draw a site boundary',
  statusScaleLabel: 'Map scale {scale}',
  statusCoordsLabel: 'Cursor coordinates',
  searchPlaceholder: 'Search a city, address or landmark',
  searchLabel: 'Search for a place',
  searchClear: 'Clear search',
  searchSuggestions: 'Places found',
  phaseNight: 'Night',
  phaseTwilight: 'Twilight',
  phaseGolden: 'Golden hour',
  phaseMorning: 'Morning / afternoon',
  phaseMidday: 'Midday',
  solarLightTitle: 'Sunlight colour: {kelvin} K ({phase}), from the sun height and direction',
  resetNorth: 'Reset north',
  resetNorthTitle: 'Turn the map back to north (now {bearing}°)',
  scaleBarTitle: 'Scale bar: 0 to {scale}',
  gesturePan: 'Pan',
  gestureZoom: 'Zoom',
  gestureTilt: 'Tilt',
  gestureRotate: 'Rotate',
  gestureOrbit: 'Orbit',
  gestureOrbitShift: 'Orbit',
  mapRegionLabel: 'Site map',
  nav3DTitle: '3D navigation',
  nav2DTitle: '2D navigation',
  navOrbit: 'Orbit',
  navTilt: 'Tilt',
  navRotate: 'Rotate',
  navZoom: 'Zoom',
  navPan: 'Pan',
  nav3DHint: '(Switch to 3D to tilt, orbit and rotate)',
  facadeHeading: '3D facade:',
  facadeLimestone: 'Limestone (textured)',
  facadeLimestoneShort: 'Limestone',
  facadeModern: 'Glass and concrete',
  facadeModernShort: 'Glass',
  facadeClay: 'Clay / white massing',
  facadeClayShort: 'Clay',
  facadeWireframe: 'Wireframe',
  resetCameraTitle: 'Reset the 3D camera',
  resetCamera: 'Reset camera',
  png2xTitle: 'Save a PNG at 2× resolution',
  png4xTitle: 'Save a PNG at 4× resolution',
  pngRendering: 'Rendering {n}×…',
  hudSiteBuildings: 'Site buildings:',
  hudContext: 'Context (+100 m):',
  hudRelief: 'Terrain relief ΔZ:',
  hud3DControls:
    'Left-drag: orbit · Right-drag: pan · Scroll: zoom · Click a building: inspect or set height',
  threeEmptyTitle: 'No 3D site model yet',
  threeEmptyText:
    'Draw a site on the 2D map and load its context to build the 3D terrain, buildings and sun shadows.',
  viewportLabel: 'Map and 3D view',
  loading3D: 'Loading the 3D view…',
  kbRectangle: 'Draw a rectangle site',
  kbCircle: 'Draw a circle site',
  kbPolygon: 'Draw a polygon site',
  kbSelect: 'Select and edit the site corners',
  kb2D: 'Switch to the 2D map',
  kb3D: 'Switch to the 3D view',
  kbNorth: 'Reset north and tilt',
  kbExport: 'Open the export dialog',
  kbEscape: 'Cancel drawing or close a dialog',
  kbDelete: 'Clear the site boundary',
  noticeProjectLoaded: 'Opened project "{name}" ({style}).',
  noticeProjectFailed: 'Could not open the project file.',
  noticeParcelsImported: 'Added the parcels from "{file}".',
  noticeFileRead: 'Read "{file}" ({bytes} bytes).',
  noticeParcelsFailed: 'Could not read the parcels file.',
  noticeCacheCleared: 'Cleared {n} saved map and climate entries.',
  closeProjectDialog: 'Close the project dialog',
  closeAboutDialog: 'Close the About dialog',
  projectTitleLabel: 'Project name',
  projectFileHeading: 'Project file (.opensite.json)',
  projectFileText:
    'Saves your site boundary, building heights you set, the style, colours, layer list and sun and wind settings. It does not include the map data itself.',
  parcelsHeading: 'Add land parcels (GeoJSON or DXF)',
  parcelsText:
    'Add parcel outlines from a GeoJSON or AutoCAD DXF file. WGS84 (EPSG:4326) and Jordan JTM (EPSG:28193) coordinates are detected automatically.',
  thDataset: 'Dataset',
  thLicense: 'Licence',
  thCommercial: 'Commercial use',
  thAttribution: 'Required credit',
  commercialYes: 'Yes',
  commercialNo: 'Not commercial',
  keyboardShortcuts: 'Keyboard shortcuts',
  kbdScroll: 'Scroll',
  kbdDoubleClick: 'Double-click',
  cacheItems: '{n} items ({size})',
  exLayerBuildings: 'Buildings (footprints)',
  exLayerRoads: 'Roads and streets',
  exLayerRail: 'Railways',
  exLayerWater: 'Water',
  exLayerGreen: 'Green spaces and parks',
  exLayerLanduse: 'Land use',
  exLayerContours: 'Contour lines',
  exLayerSlope: 'Slope classes',
  exLayerShadows: 'Cast shadows',
  exLayerSunHours: 'Sun hours',
  exLayerParts: 'Building parts / overhangs',
  exLayerWaterways: 'Waterways and streams',
  exLayerParcels: 'Land parcels',
  exLayerTrees: 'Trees',
  exHintSvg: 'Illustrator / Inkscape',
  exHintPdf: 'Vector sheet for print',
  exHintPng: 'Image (150 / 300 DPI)',
  exHintDxf: 'AutoCAD R12 (m)',
  exTitle: 'Export the site',
  exSubtitle:
    '2D drawings (SVG, PDF, PNG, DXF) · 3D models and print files (3DM, SKP, OBJ, STL, GLB)',
  exClipContextShort: '+100 m context',
  exClipBoundaryShort: 'Site only',
  exClose: 'Close the export dialog',
  ex2DTab: '2D drawings',
  ex3DTab: '3D model and print',
  exStepFormat: '1. Format',
  ex2DFormats: '2D formats:',
  ex3DFormats: '3D formats:',
  exSkpNote: 'Saves in SketchUp 2017 format (.skp), which opens in SketchUp 2017–2026 and Rhino.',
  exRevitLabel: 'Revit:',
  exRevitText: 'import the DXF for 2D linework, or link the 3DM or SKP into a mass or site family.',
  exStepPaper: '2. Paper and scale',
  exSize: 'Size:',
  exOrientation: 'Orientation:',
  exLandscape: 'Landscape',
  exPortrait: 'Portrait',
  exScale: 'Scale:',
  exClip: 'Area:',
  exClipContext: 'Site + 100 m context',
  exClipBoundary: 'Drawn site only',
  exDpi: 'DPI:',
  exDpi150: '150 DPI (fast)',
  exDpi300: '300 DPI (print)',
  exAttribution: 'Credits:',
  exCornerBR: 'Bottom right (standard)',
  exCornerBL: 'Bottom left',
  exCornerTR: 'Top right',
  exCornerTL: 'Top left',
  exStepElements: '3. Sheet elements',
  exFrame: 'Frame and title',
  exScaleBar: 'Scale bar',
  exNorthArrow: 'North arrow',
  exStepLayers: '4. Layers',
  exAll: 'All',
  exNone: 'None',
  exStep3D: '2. 3D model options',
  exClipExtent: 'Area:',
  exElevation: 'Ground:',
  exOnTerrain: 'On the terrain (3D)',
  exFlat: 'Flat ground (Z = 0)',
  exIncluded: 'Include:',
  exGeoBuildings: 'Buildings and parts:',
  exGeoBuildingsText: 'extruded solids',
  exGeoTerrain: 'Terrain mesh:',
  exGeoTerrainText: 'triangulated ground surface',
  exGeoRoads: 'Roads and contours:',
  exGeoRoadsText: '3D lines and road ribbons on the ground',
  exStlOptions: '3D print options (STL)',
  exBasePlate: 'Closed base plate:',
  exBasePlateText:
    'closes the bottom and sides into a solid plinth, ready for slicers (PrusaSlicer, Cura, Bambu Studio).',
  exPlinth: 'Plinth thickness:',
  exPrintScale: 'Print scale:',
  exPrint1: '1:1 (metres, unscaled)',
  exPrintN: '1:{n} (millimetres)',
  exPreview: 'Preview:',
  exSpec3D: '3D export:',
  exMetres: 'metres',
  exNoModel: 'No site loaded yet. Draw a site on the map and load its context, then export.',
  exRenderingPreview: 'Drawing the preview…',
  exTitle3dm: 'Rhino 3D (.3dm)',
  exTitleSkp: 'SketchUp (.skp)',
  exTitleObj: 'Wavefront OBJ + MTL (.zip)',
  exTitleStl: 'STL for 3D printing (.stl)',
  exDesc3dm: 'Rhino 7/8 file in local metres, with layers, solid building meshes and 3D contours.',
  exDescObj: 'OBJ grouped by layer, with materials (.mtl) and colours, in one .zip.',
  exDescStl: 'Solid binary STL with a base plinth for slicers (PrusaSlicer, Bambu Studio, Cura).',
  exDescGlb: 'Compact binary file for Blender, Unreal Engine 5, Unity, Twinmotion and D5 Render.',
  exSpecBuildings: 'Buildings',
  exVolumes: 'solids',
  exSpecBuildingsSub: '{b} footprints · {p} parts',
  exFlatShort: 'flat (Z = 0)',
  exOnTerrainShort: 'on terrain',
  exSpecTerrain: 'Terrain',
  exFlatGround: 'Flat ground',
  exGrid: '{cell} m grid ({w} × {h})',
  exNoDem: 'No elevation data',
  exSpecRoads: 'Roads and contours',
  exLines: 'lines',
  exSpecRoadsSub: '{r} road segments · {c} contours · {w} water · {g} green',
  exCrs: 'Coordinate system',
  exJordanGrid: 'Jordan national grid:',
  exPrintReady: 'Ready to print:',
  exPrintUnits: 'units {units}.',
  exPlinthClosed: 'Closed plinth, {m} m thick.',
  exPlinthOpen: 'Open surface, no plinth.',
  exDataSources: 'Data sources:',
  exProjected: 'projected from WGS84 to local UTM metres (proj4).',
  exError: 'Error: {msg}',
  exFooterFormat: 'Format:',
  exFooterPaper: 'Paper:',
  exFooterScale: 'Scale:',
  exFooterClip: 'Area:',
  exCancel: 'Cancel',
  exReportTitle: 'Make a 7-page A4 site analysis report (PDF)',
  exReportBusy: 'Making the report…',
  exReportBtn: 'Site report (PDF)',
  exGenerating: 'Making {f}…',
  exDownload: 'Download {what}',
  exFailed: 'The export failed.',
  exReportFailed: 'The site report could not be made.',
  exFitPaper: 'Fit to paper ({scale})',
  exEffectiveScale: 'Sheet scale:',
  ex3DPrintBadge: '3D print',
  mapSunLine: 'Sun {bearing}° · {altitude}° high',
  mapSunDown: 'Sun below the horizon',
  mapImageryLabel: 'Map imagery',
  mapPlan: 'Plan',
  mapSatellite: 'Satellite',
  drawToolSelectShort: 'Edit',
  statusHeightsLabel: 'heights:',
  toolLoading: 'Loading the tool…',
  toolLoadFailed: 'This tool could not be loaded. Check your connection and reload the page.',
  sectionDensity: 'Density',
  metricsEmpty: 'Draw a site and load its context to see density figures.',
  metricBuildings: 'Buildings on site',
  metricFootprint: 'Footprint',
  metricGfa: 'Floor area (est.)',
  metricFar: 'Floor area ratio',
  metricMeanHeight: 'Mean height',
  metricMaxHeight: 'Tallest',
  metricRoadLength: 'Roads and paths',
  metricCoverage: 'Site coverage',
  metricOpenShare: 'Open ground',
  metricGfaHint: 'Counts only the parts of buildings inside the site. Floor area uses the floor count, or the height divided by 3 m.',
  noteMetricsEmpty: 'There are no buildings on the site yet, so the neighbours set the scale. Match their heights at the edges.',
  noteMetricsOpen: 'Most of the site is open ground ({open} %). There is room to add buildings while keeping a connected open space.',
  noteMetricsBalanced: 'Building and open ground are in balance ({open} % open). Keep new buildings from cutting the open spaces apart.',
  noteMetricsDense: 'The site is densely built ({open} % open). Look for outdoor space on roofs and in courtyards rather than on the ground.',
  noteWindPrevailing: 'Wind comes mostly from the {from}. Shelter entrances and seating on the {lee} side, and open the {from} face for cross-ventilation.',
  noteWindCalm: 'The air is still for {calm} % of hours. Plan for cross-ventilation and shade rather than wind shelter.',
  toolNeedsSite: 'Draw a site and load its context first.',
  sectionFacadeRadiation: 'Facade sunlight',
  sectionSkyView: 'Sky view',
  facadeIntro: 'Direct sun on walls by the way they face, on {date}. Change the date in Date · Time.',
  facadeChartLabel: 'Facade sunlight rose, kWh/m² a day by wall direction: {summary}',
  facadeBest: 'Sunniest direction',
  facadeMean: 'Mean on site walls',
  facadeWallArea: 'Wall area on site',
  facadeTotal: 'Sun on all walls',
  facadeHint: 'Clear sky, direct sun only, for one day. Walls built against a neighbour count only where they rise above it; shade cast by buildings across the street is not counted.',
  noteFacade: '{best} walls get the most direct sun on this day ({kwh} kWh/m²). Shade them where rooms could overheat, and use {worst} walls for rooms that need even, glare-free light.',
  skyIntro: 'How much sky open ground on the site sees, from 0 (none) to 1 (open horizon), from the loaded buildings.',
  skyRun: 'Compute sky view',
  skyRerun: 'Compute again',
  skyRunning: 'Computing…',
  skyFailed: 'The sky view could not be computed. Try again.',
  skyNoGround: 'There is no open ground inside the site to measure.',
  skyMean: 'Mean sky view factor',
  skyRange: 'Range',
  skyBandEnclosed: 'Enclosed (below 0.4)',
  skyBandPartly: 'Partly open (0.4–0.7)',
  skyBandOpen: 'Open (above 0.7)',
  skyHint: '{points} points on open ground, 72 directions each, buildings within 150 m. Trees are not counted.',
  noteSkyEnclosed: 'Open ground on the site is enclosed (mean {mean}). Daylight at street level is limited: keep ground floors for uses that need little light, and use light-coloured walls.',
  noteSkyPartly: 'Open ground is partly enclosed (mean {mean}). Streets keep some daylight and cool well at night; avoid raising heights where views to the sky are already low.',
  noteSkyOpen: 'Open ground sees most of the sky (mean {mean}). Daylight is good but spaces are exposed: plan shade and wind shelter for places to sit.',
  sectionShadeCompare: 'Shade through the day',
  shadeIntro: 'Open ground on the site in building shade, hour by hour on the chosen day. The current hour is highlighted.',
  shadeCompareOn: 'Compare with another time',
  shadeCompareWith: 'Compare with',
  shadeCompareOff: 'Stop comparing',
  shadeTimeA: 'Shadows at {time}',
  shadeTimeB: 'Shadows at {time} (dashed)',
  shadeOnlyA: 'In shade only at the first time',
  shadeOnlyB: 'In shade only at the second time',
  shadeBoth: 'In shade at both times',
  shadeNeither: 'In sun at both times',
  shadeHourly: 'Open ground in shade, by hour',
  shadeBarLabel: '{time}: {share} % in shade',
  shadeRunning: 'Computing…',
  shadeFailed: 'The shade could not be computed. Reopen the section to try again.',
  shadeHint: '{points} points on open ground, flat ground, whole hours while the sun is up.',
  noteShade: 'Open ground is sunniest at {sunny} ({sunnyShare} % in sun) and shadiest at {shady} ({shadyShare} % in shade). Put places to sit in winter sun where it lasts, and summer shade where it falls at midday.',
  sectionNoise: 'Traffic noise',
  sectionWalkshed: 'Walkshed',
  noiseIntro: 'A first estimate of road traffic noise on open ground, from the class of each loaded road. Daytime levels, no traffic counts.',
  noiseFailed: 'The noise estimate could not be computed. Reopen the section to try again.',
  noiseMean: 'Mean on open ground',
  noiseRange: 'Range',
  noiseLoudest: 'Loudest source',
  noiseBandQuiet: 'Quiet, below {quiet} dB(A)',
  noiseBandModerate: 'Moderate, {quiet}–{loud} dB(A)',
  noiseBandLoud: 'Loud, {loud} dB(A) and above',
  noiseHint: '{points} points on open ground. Each road falls off by 3 dB per doubling of distance; buildings, barriers and rail are not counted.',
  roadClass_motorway: 'Motorway',
  roadClass_primary: 'Primary road',
  roadClass_secondary: 'Secondary road',
  roadClass_tertiary: 'Tertiary road',
  roadClass_residential: 'Residential street',
  roadClass_service: 'Service road',
  roadClass_tram: 'Tram',
  roadClass_other: 'Other road',
  noteNoiseLoud: '{loud} % of open ground is loud. Put bedrooms and quiet rooms on the side away from the road, and use buildings or walls to screen gardens.',
  noteNoiseModerate: '{share} % of open ground is above {quiet} dB(A). Keep places to sit and play on the quieter side of the site.',
  noteNoiseQuiet: 'Most open ground is quiet. Road noise need not shape the layout here.',
  walkIntro: 'Streets and paths you can walk along from the middle of the site in 5, 10 and 15 minutes at {speed} km/h. Streets within {km} km are fetched and worked out in the browser.',
  walkRun: 'Show walkshed',
  walkHide: 'Hide from map',
  walkFailed: 'The walkshed could not be computed. Try again.',
  walkNoStreets: 'No walkable streets are loaded around the site.',
  walkWithin: 'Streets within {min} min',
  walkEdge: 'Some walks reach the edge of the fetched streets, so figures marked ≥ are at least that.',
  walkHint: 'Motorways and rail are not walkable. Streets join where the data shares a junction; crossings, slopes and opening hours are not counted.',
  noteWalk: 'Within 5 minutes there are {km5} km of streets and within 10 minutes {km10} km. Put the main entrance towards the busiest of them.',
  noteWalkAccess: 'The middle of the site is {m} m from the nearest street or path. A new path into the site would shorten every walk.',
  walkEdgeLoaded: 'The wider streets could not be fetched, so only streets within 100 m of the site were used. Walks that reach further are cut short; figures marked ≥ are at least that.',
  noteWalkCut: 'Even a 5-minute walk runs past the streets that could be loaded. Try again when online to see the full walkshed.',
  sectionCameraPresets: 'Camera',
  sectionSavedViews: 'Saved views',
  viewPresetFree: 'Free orbit',
  viewPresetAxo: 'Axonometric',
  viewPresetOnePoint: 'One-point',
  viewPresetTwoPoint: 'Two-point',
  viewPresetFreeHint: 'Perspective from the south-east. Drag to orbit, scroll to zoom.',
  viewPresetAxoHint: 'Parallel projection from the south-east at the isometric angle: no vanishing points, so lengths along each axis compare.',
  viewPresetOnePointHint: 'Level view looking north: east–west lines stay horizontal, north–south lines meet in the middle.',
  viewPresetTwoPointHint: 'Level view from the south-east corner: verticals stay vertical, both street directions recede to the horizon.',
  savedViewNameLabel: 'View name',
  savedViewSaveBtn: 'Save view',
  savedViewDefaultName: 'View {n}',
  savedViewsCount: '{n} of {max} saved. Saved with the project.',
  savedViewsFull: 'All {n} places are used. Delete a view to save another.',
  savedViewsOpen3d: 'Open the 3D view to save the camera as it is.',
  savedViewsEmpty: 'No saved views yet.',
  savedViewDeleteAria: 'Delete view {name}',
  layerRelief: 'Relief shading',
  layerSlope: 'Slope',
  layerContours: 'Contours',
  layerSunHours: 'Sunlight hours',
  layerShadow: 'Cast shadows',
  layerShadowCompare: 'Shadows at second time',
  layerFacadeSun: 'Facade sunlight',
  layerSkyView: 'Sky view factor',
  layerNoise: 'Traffic noise',
  layerWalkshed: 'Walking catchment',
  layerWind: 'Prevailing wind',
  layerSunPath: 'Sun path',
  layerAboutBuildings: 'Figure-ground: built mass against open space, the grain and scale of the surroundings.',
  layerAboutRoads: 'Access and movement: how people and vehicles reach the site.',
  layerAboutRailways: 'Railway lines: barriers, noise sources and transit links.',
  layerAboutParcels: 'Plot boundaries and ownership lines from the land register.',
  layerAboutWater: 'Water bodies and waterways (blue network).',
  layerAboutGreen: 'Parks, gardens and planted ground (green network).',
  layerAboutLanduse: 'What the land around the site is used for.',
  layerAboutRelief: 'Topography as light and shade from the north-west.',
  layerAboutSlope: 'Slope classes: where the ground is easy, steep or too steep to build on.',
  layerAboutContours: 'Lines of equal height above sea level.',
  layerAboutSunHours: 'Hours of direct sun on the ground over the Date · Time day.',
  layerAboutShadow: 'Shadows cast by the buildings at the Date · Time moment.',
  layerAboutShadowCompare: 'Shadows at the second time set in the Shade tool, as a dashed outline.',
  layerAboutFacadeSun: 'Clear-sky direct sun on each outer wall over the day: warm walls get the most.',
  layerAboutSkyView: 'How much sky each spot of open ground sees: dark is enclosed, light is open.',
  layerAboutNoise: 'Estimated daytime road noise on open ground, from road class.',
  layerAboutWalkshed: 'Streets within a 5, 10 and 15 minute walk of the site.',
  layerAboutWind: 'Wind rose at the site: petals point to where the wind comes from; the prevailing one is clay.',
  layerAboutSunPath: 'The sun across the sky over the Date · Time day.',
  layerWorking: 'working…',
  layerSetUpLabel: 'Set up {name} in its Analysis tool',
  layerFailed: "couldn't work out",
  layerRetryLabel: 'Work out {name} again',
  layerLegendNoise: '45 → 75+ dB(A), daytime',
  layerLegendSkyView: 'enclosed 0.2 → 1 open sky',
  layerLegendFacadeSun: '0 → 5+ kWh/m² a day',
  layerLegendSunHours: '0 → 8+ hours of sun',
  layerLegendSlope: 'flat · gentle · moderate · steep',
  layerLegendWalkshed: '5 · 10 · 15 min walk',
  layerLegendWind: 'clay petal: prevailing wind',
  sectionLayers: 'Layers',
  studyTabsLabel: 'Study tabs',
  tabDiagrams: 'Diagrams',
  tabAnalysis: 'Analysis',
  tabMetrics: 'Metrics',
  tabSection: 'Section',
  tabExplode: 'Explode',
  tabViews: 'Views',
  tabFabricate: 'Fabricate',
  tabReport: 'Report',
  plannedSection: 'Site sections and isometric sections through the terrain and buildings.',
  plannedExplode: 'Exploded layers, and diagrams stacked into one axonometric.',
  plannedFabricate: 'Laser-cut sheets with numbered parts, as SVG and DXF.',
  plannedNote: 'Coming in a later version.',
  reportTabBody:
    'The site report is a PDF with the site plan, key figures, terrain, sun and wind studies.',
  reportOpenBtn: 'Create the report…',
  statusCounts: '{buildings} buildings · {roads} roads',
  aboutFreeOpenSource: 'GravityMap is free and open source under the MIT License.',
  languageLabel: 'Language',

  // Left panel sections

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
  clearMyDataBtn: 'Clear my data',
  clearMyDataConfirm:
    'Delete your project, presets, settings and map caches from this browser? Export your project first if you want to keep it. This cannot be undone.',
  legalPrivacy: 'Privacy',
  legalStorage: 'What we store',
  legalTerms: 'Terms',
  legalSectionTitle: 'Privacy & terms',
  legalSectionBody:
    'Your projects and settings are saved only in this browser. GravityMap sets no cookies and tracks nothing.',
  copyDebugInfoBtn: 'Copy Debug Info',
  debugCopiedMsg: 'Debug diagnostics JSON copied to clipboard.',
  copiedShort: 'Copied!',
  brandVersion: 'v{version}',
  metricBoxTitle: 'Exact size',
  metricBoxWidth: 'Width (m)',
  metricBoxHeight: 'Depth (m)',
  metricBoxPlace: 'Place at map centre',
  metricBoxPlaceTitle:
    'Replace the site boundary with this shape, {width} × {height} m, centred on the map view',
  metricBoxArea: 'Area {area} · up to 900 ha',
  metricBoxTooLarge: 'Max site area is 9 km² (900 ha)',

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
  layerBuildings: 'Buildings (figure-ground)',
  layerRoads: 'Streets & access',
  layerRailways: 'Railways',
  layerWater: 'Water',
  layerGreen: 'Green space',
  layerLanduse: 'Land use',
  layerParcels: 'Plot boundaries',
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
  styleCustomPresetsHeading: 'Style as a file (JSON)',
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
  sunShadowsAhead: "Working out the day's shadows ahead: {percent}% ready. Times that are ready show at once.",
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

  // Geocoder place types (prefix for same-named results)
  placeKindCountry: 'Country',
  placeKindState: 'Region',
  placeKindCounty: 'County',
  placeKindCity: 'City',
  placeKindDistrict: 'District',
  placeKindLocality: 'Locality',
  placeKindStreet: 'Street',
  placeKindHouse: 'Address',

  // Status bar
  overtureReleaseLabel: 'Overture {release}',
  overtureReleaseTitle: 'Overture Maps data release used for buildings, roads and land use',

  // Lazy-loaded chunks that fail after a redeploy
  chunkLoadFailedExport: "Couldn't load the export dialog. Reload the page to update GravityMap.",
  chunkLoadFailedLocale: "Couldn't load that language. Reload the page to update GravityMap.",
  chunkLoadFailed3d: "Couldn't load the 3D view. Reload the page to update GravityMap.",
  dismissNotice: 'Dismiss',
  reloadPageBtn: 'Reload',

  // Official parcel WFS status
  parcelStatusJordan:
    'Jordan DLS cadastral parcels: import local GeoJSON or DXF (WGS84 / JTM EPSG:28193) parcel boundaries.',
  parcelStatusUnsupportedRegion:
    'Official WFS parcels are configured for Rhineland-Palatinate (DE) & Luxembourg. Import GeoJSON/DXF parcels for this site.',
  parcelStatusCached: 'Loaded {count} official parcels from cache.',
  parcelStatusHttpError:
    'Official {region} parcel WFS returned HTTP {status}. You can import a GeoJSON or DXF parcel file.',
  parcelStatusLoaded: 'Loaded {count} official cadastral parcels ({source}).',
  parcelStatusEmpty:
    'No official parcels returned for this bounding box. You can import a GeoJSON or DXF parcel file.',
  parcelStatusUnreachable:
    'Official parcel WFS unreachable or blocked by CORS. Configure the CORS proxy or import a local GeoJSON/DXF parcel file.',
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
 *
 * Resolves to `false` only when the dictionary chunk failed to load (e.g. a tab
 * left open across a redeploy requests a chunk hash that no longer exists), so
 * the caller can tell the user to reload. The current language is kept then.
 */
export async function setLocale(locale: LocaleId): Promise<boolean> {
  if (locale !== 'en' && locale !== 'de' && locale !== 'ar') {
    return true;
  }
  pendingLocale = locale;
  if (!loadedDicts[locale]) {
    try {
      await loadTranslations(locale);
    } catch (err) {
      console.error(`Failed to load the ${locale} translations`, err);
      if (pendingLocale === locale) pendingLocale = null;
      return false;
    }
  }
  if (pendingLocale !== locale) return true;
  pendingLocale = null;
  currentLocale.value = locale;
  applyDocumentLocale(locale);
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage blocked (private mode, tests): the choice just isn't remembered.
  }
  return true;
}

/** `localStorage` key for the chosen language. The welcome screen in `index.html` reads it too. */
export const LOCALE_STORAGE_KEY = 'gm.locale';

/**
 * The language to start in: the saved choice, otherwise the first of the browser's
 * languages that GravityMap has, otherwise English. Same rule as the welcome screen.
 */
export function preferredLocale(): LocaleId {
  let saved: string | null;
  try {
    saved = localStorage.getItem(LOCALE_STORAGE_KEY);
  } catch {
    saved = null;
  }
  const candidates: readonly string[] = saved
    ? [saved]
    : typeof navigator !== 'undefined'
      ? navigator.languages?.length
        ? navigator.languages
        : [navigator.language ?? 'en']
      : ['en'];
  for (const candidate of candidates) {
    const code = String(candidate).slice(0, 2).toLowerCase();
    if (code === 'en' || code === 'de' || code === 'ar') return code;
  }
  return 'en';
}

/**
 * Translates a key into the currently active locale (`currentLocale.value`),
 * falling back to English if missing. Optional `params` replace `{name}`
 * placeholders in the translated string.
 */
export function t(key: TranslationKey, params?: Record<string, string | number>): string {
  return translateIn(currentLocale.value, key, params);
}

/**
 * Like `t()`, but for a fixed locale instead of the active one (falls back to
 * English if that dictionary isn't loaded). Useful for English log/test text.
 */
export function translateIn(
  locale: LocaleId,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict: TranslationDict = loadedDicts[locale] ?? EN;
  const text: string = dict[key] ?? EN[key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}
