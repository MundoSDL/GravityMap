// src/i18n/index.ts
import { signal } from '@preact/signals';

export type LocaleId = 'en' | 'de' | 'ar';

export const LOCALE_LABELS: Record<LocaleId, string> = {
  en: 'EN',
  de: 'DE',
  ar: 'عربي',
};

export const TRANSLATIONS = {
  en: {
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
  },
  de: {
    // Top bar
    brandSubtitle: 'v1.0 · Offene Standortanalyse',
    view2D: '2D-Karte',
    view3D: '3D-Modell',
    resetSiteAndStyle: '↺ Standort & Stil zurücksetzen',
    exportBtn: 'Export 2D & 3D',
    projectBtn: 'Projekt',
    helpAboutBtn: 'Info & Lizenzen',
    languageLabel: 'Sprache',

    // Left panel sections
    section1SiteBoundary: '1. Baugrundstück / Grenze',
    section2ContextLayers: '2. Kontext-Ebenen',
    section3StyleAndAtmosphere: '3. Diagrammstil & Sonnenatmosphäre',

    // Right panel sections
    sectionKeyFigures: 'Kennzahlen',
    sectionTerrain: 'Gelände, Höhenlinien & Neigung',
    sectionSunStudy: 'Sonne, Schatten & Sonnenstunden',
    sectionWindRose: 'ERA5-Windrose',

    // Key figures labels
    siteStatus: 'Standortstatus',
    statusContextLoaded: 'Kontext geladen',
    statusBoundaryDefined: 'Grenze definiert',
    statusAwaitingBoundary: 'Grenze zeichnen',
    siteArea: 'Grundstücksfläche',
    buildingsCount: 'Gebäude (+100m)',
    roadsAndRailCount: 'Straßen- / Bahnsegmente',
    waterAndGreenCount: 'Wasser- / Grünflächen',
    metricOrigin: 'Metrischer Ursprung',
    jordanCadastral: 'Jordanisches Kataster',

    // Project & Help modal strings
    projectMenuTitle: 'Projektdatei, Flurstücke & Cache',
    exportProjectJson: '.opensite.json Projekt exportieren',
    importProjectJson: '.opensite.json Projekt importieren',
    importParcelsFile: 'Kataster-Flurstücke importieren (.geojson / .dxf)',
    aboutModalTitle: 'Über GravityMap — Offene Standortanalyse für Architekten',
    howItWorksTitle: 'So funktioniert GravityMap (3 Schritte)',
    step1Title: '1. Ort suchen & Grundstücksgrenze zeichnen',
    step1Desc:
      'Suchen Sie einen Ort weltweit und zeichnen Sie einen Kreis, ein Rechteck oder ein Polygon bis zu 9 km².',
    step2Title: '2. 2D/3D-Kontext & Umweltanalyse laden',
    step2Desc:
      'Laden Sie Overture-Gebäude, Straßen, amtliche ALKIS/PCN-Flurstücke, Höhenlinien, Sonnenverlauf/Schattenwurf und ERA5-Windrosen.',
    step3Title: '3. Gestalten & Exportieren nach CAD, Rhino, SketchUp & PDF',
    step3Desc:
      'Wählen Sie Architektur-Stile und exportieren Sie maßstabsgetreue SVG, PDF, DXF, Rhino 3DM, SketchUp SKP, STL, OBJ, GLB oder einen 7-seitigen Standortbericht.',
    dataSourcesAndLicenses: 'Datenquellen & Offene Lizenzen',
    cacheAndDiagnostics: 'Lokaler Cache & Diagnose',
    clearCacheBtn: 'Kachel- & Klima-Cache leeren',
    copyDebugInfoBtn: 'Diagnosedaten kopieren',
    debugCopiedMsg: 'Diagnosedaten (JSON) in die Zwischenablage kopiert.',
  },
  ar: {
    // Top bar
    brandSubtitle: 'v1.0 · تحليل المواقع المعمارية',
    view2D: 'خريطة 2D',
    view3D: 'نموذج 3D',
    resetSiteAndStyle: '↺ إعادة ضبط الموقع والنمط',
    exportBtn: 'تصدير 2D و 3D',
    projectBtn: 'المشروع',
    helpAboutBtn: 'حول البرنامج والتراخيص',
    languageLabel: 'اللغة',

    // Left panel sections
    section1SiteBoundary: '1. حدود الموقع (قطعة الأرض)',
    section2ContextLayers: '2. طبقات السياق العمراني',
    section3StyleAndAtmosphere: '3. نمط المخطط والإضاءة الشمسية',

    // Right panel sections
    sectionKeyFigures: 'المؤشرات والأرقام الرئيسية',
    sectionTerrain: 'التضاريس وخطوط الكنتور والميول',
    sectionSunStudy: 'دراسة الشمس والظلال وساعات الإشراق',
    sectionWindRose: 'وردة الرياح المناخية (ERA5)',

    // Key figures labels
    siteStatus: 'حالة الموقع',
    statusContextLoaded: 'تم تحميل السياق',
    statusBoundaryDefined: 'تم رسم الحدود',
    statusAwaitingBoundary: 'بانتظار رسم الحدود',
    siteArea: 'مساحة الموقع',
    buildingsCount: 'المباني (+100م)',
    roadsAndRailCount: 'الطرق والسكك الحديدية',
    waterAndGreenCount: 'المسطحات المائية والخضراء',
    metricOrigin: 'نقطة الأصل المترية (UTM)',
    jordanCadastral: 'إحداثيات الأراضي الأردنية (JTM)',

    // Project & Help modal strings
    projectMenuTitle: 'ملف المشروع، قطع الأراضي والتخزين المؤقت',
    exportProjectJson: 'تصدير ملف المشروع (.opensite.json)',
    importProjectJson: 'استيراد ملف المشروع (.opensite.json)',
    importParcelsFile: 'استيراد مخطط أراضي (.geojson / .dxf — يدعم JTM EPSG:28193)',
    aboutModalTitle: 'حول GravityMap — أداة مفتوحة المصدر لتحليل المواقع المعمارية',
    howItWorksTitle: 'كيف يعمل البرنامج (3 خطوات)',
    step1Title: '1. ابحث عن الموقع وارسم حدود قطعة الأرض',
    step1Desc:
      'ابحث عن أي موقع في الأردن أو العالم وارسم دائرة أو مستطيلاً مترياً أو مضلعاً بمساحة تصل إلى 9 كم².',
    step2Title: '2. حمّل السياق العمراني والتحليل البيئي 2D/3D',
    step2Desc:
      'استخرج المباني والطرق وقطع الأراضي وخطوط الكنتور وحركة الشمس والظلال ووردة الرياح.',
    step3Title: '3. نسّق المخطط وصدّره إلى AutoCAD و Rhino و SketchUp و PDF',
    step3Desc:
      'طبّق أنماط الإظهار المعماري وصدّر ملفات SVG و PDF و DXF و Rhino 3DM و SketchUp SKP و STL أو تقرير موقع من 7 صفحات.',
    dataSourcesAndLicenses: 'مصادر البيانات والتراخيص المفتوحة',
    cacheAndDiagnostics: 'التخزين المؤقت والتشخيص',
    clearCacheBtn: 'مسح ذاكرة التخزين المؤقت',
    copyDebugInfoBtn: 'نسخ معلومات التشخيص',
    debugCopiedMsg: 'تم نسخ بيانات التشخيص إلى الحافظة.',
  },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS.en;

export const currentLocale = signal<LocaleId>('en');

/**
 * Sets the active UI language (`'en' | 'de' | 'ar'`).
 */
export function setLocale(locale: LocaleId): void {
  if (locale !== 'en' && locale !== 'de' && locale !== 'ar') {
    return;
  }
  currentLocale.value = locale;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = locale;
  }
}

/**
 * Translates a key into the currently active locale (`currentLocale.value`),
 * falling back to English if missing.
 */
export function t(key: TranslationKey): string {
  const locale = currentLocale.value;
  const dict = TRANSLATIONS[locale] ?? TRANSLATIONS.en;
  return dict[key] ?? TRANSLATIONS.en[key];
}
