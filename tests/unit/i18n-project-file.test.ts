// tests/unit/i18n-project-file.test.ts
import { beforeEach, describe, expect, it } from 'vitest';
import {
  sunDateIso,
  sunTimeMinutes,
  windSeason,
} from '../../src/data/analysis-loader';
import {
  buildingHeightOverrides,
  siteModel,
} from '../../src/data/site-loader';
import { contourInterval } from '../../src/data/terrain-loader';
import { AR } from '../../src/i18n/ar';
import { DE } from '../../src/i18n/de';
import {
  currentLocale,
  EN_TRANSLATIONS,
  LOCALE_LABELS,
  setLocale,
  t,
  type LocaleId,
  type TranslationKey,
} from '../../src/i18n/index';
import type { SiteModel } from '../../src/model/types';
import {
  basemapStyle,
  mapViewport,
  projectName,
  setBasemapStyle,
  setBoundary,
  setViewport,
  siteBoundary,
} from '../../src/state/project';
import {
  buildDebugDiagnosticsReport,
  clearAllCachedTilesAndClimate,
  estimateAppCacheStats,
  exportCurrentProjectAsJsonString,
  serializeCurrentProjectToOpenSiteJson,
  validateAndApplyOpenSiteProjectJson,
} from '../../src/storage/project-file';
import {
  activePaletteId,
  activeStylePreset,
  applyColorPalette,
  diagramMode,
  resetStyleToDefault,
  selectBuiltInPreset,
  toggleDiagramMode,
} from '../../src/style/state';


const TRANSLATIONS = { en: EN_TRANSLATIONS, de: DE, ar: AR } as const;
const SAMPLE_BOUNDARY: GeoJSON.Feature<GeoJSON.Polygon> = {
  type: 'Feature',
  properties: {},
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [35.928, 31.952],
        [35.932, 31.952],
        [35.932, 31.956],
        [35.928, 31.956],
        [35.928, 31.952],
      ],
    ],
  },
};

const SAMPLE_SITE_MODEL: SiteModel = {
  id: 'site-amman-1',
  createdAt: '2026-11-26T08:00:00.000Z',
  boundary: SAMPLE_BOUNDARY,
  contextBuffer_m: 100,
  origin: {
    lon: 35.93,
    lat: 31.954,
    utmEpsg: 'EPSG:32636',
    easting: 776880,
    northing: 3538920,
  },
  layers: {
    building: [
      {
        type: 'Feature',
        properties: {
          layer: 'building',
          id: 'overture-buildings:b-amman-1',
          height_m: 14.5,
          height_source: 'class_default',
          min_height_m: 0,
          source: { sourceId: 'overture-buildings', originalId: 'b-amman-1' },
        },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [35.929, 31.953],
              [35.9295, 31.953],
              [35.9295, 31.9535],
              [35.929, 31.9535],
              [35.929, 31.953],
            ],
          ],
        },
      },
    ],
    building_part: [],
    road: [],
    rail: [],
    water: [],
    waterway: [],
    green: [],
    landuse: [],
    parcel: [],
    contour: [],
    tree: [],
  },
  analysis: {},
  sourcesUsed: ['overture-buildings', 'openfreemap'],
};

describe('Phase 7 — i18n (EN / DE / AR) & .opensite.json Project Storage', () => {
  beforeEach(async () => {
    await setLocale('en');
    projectName.value = 'Untitled Site';
    setBoundary(null);
    setBasemapStyle('positron');
    setViewport(6.6414, 49.7567, 15.5);
    buildingHeightOverrides.value = {};
    siteModel.value = null;
    resetStyleToDefault();
    contourInterval.value = 2;
    sunDateIso.value = '2026-06-21';
    sunTimeMinutes.value = 720;
    windSeason.value = 'annual';
  });

  describe('1. Internationalization (src/i18n/index.ts)', () => {
    it('defines non-empty translation strings for all keys across en, de, and ar', async () => {
      const locales: LocaleId[] = ['en', 'de', 'ar'];
      const enKeys = Object.keys(TRANSLATIONS.en) as TranslationKey[];
      expect(enKeys.length).toBeGreaterThanOrEqual(35);

      for (const loc of locales) {
        expect(LOCALE_LABELS[loc]).toBeTruthy();
        await setLocale(loc);
        expect(currentLocale.value).toBe(loc);

        for (const key of enKeys) {
          const val = t(key);
          expect(typeof val).toBe('string');
          expect(val.trim().length).toBeGreaterThan(0);
        }
      }
    });

    it('reactively updates t(key) when switching between EN, DE, and AR', async () => {
      await setLocale('en');
      expect(t('sectionSite')).toBe('Site');
      expect(t('view2D')).toBe('2D Map');

      await setLocale('de');
      expect(t('sectionSite')).toBe('Standort');
      expect(t('view2D')).toBe('2D-Karte');

      await setLocale('ar');
      expect(t('sectionSite')).toBe('الموقع');
      expect(t('jordanCadastral')).toContain('JTM');
    });

    it('defines every English key with a non-empty value directly in the de and ar dictionaries', () => {
      const enKeys = Object.keys(TRANSLATIONS.en) as TranslationKey[];
      for (const loc of ['de', 'ar'] as const) {
        const dict = TRANSLATIONS[loc];
        expect(Object.keys(dict).sort()).toEqual([...enKeys].sort());
        for (const key of enKeys) {
          expect(typeof dict[key]).toBe('string');
          expect(dict[key].trim().length, `${loc}.${key}`).toBeGreaterThan(0);
        }
      }
    });

    it('keeps {placeholder} tokens consistent across locales and interpolates params', async () => {
      const tokens = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      const enKeys = Object.keys(TRANSLATIONS.en) as TranslationKey[];
      for (const key of enKeys) {
        const enTokens = tokens(TRANSLATIONS.en[key]);
        expect(tokens(TRANSLATIONS.de[key]), `de.${key}`).toEqual(enTokens);
        expect(tokens(TRANSLATIONS.ar[key]), `ar.${key}`).toEqual(enTokens);
      }

      await setLocale('en');
      expect(t('windYear', { year: 2024 })).toBe('Year: 2024');
      await setLocale('de');
      expect(t('styleDeletePresetAria', { name: 'Test' })).toBe('Test löschen');
    });

    it('sets document lang and dir (rtl for Arabic) when switching locale', async () => {
      await setLocale('ar');
      expect(document.documentElement.lang).toBe('ar');
      expect(document.documentElement.dir).toBe('rtl');
      await setLocale('de');
      expect(document.documentElement.lang).toBe('de');
      expect(document.documentElement.dir).toBe('ltr');
      await setLocale('en');
      expect(document.documentElement.dir).toBe('ltr');
    });
  });

  describe('2. OpenSite Project File (.opensite.json) Export & Import', () => {
    it('round-trips a project with site boundary, height overrides, style preset, and solar date/time without embedding raw Overture building features', () => {
      // Configure custom site state
      projectName.value = 'Jabal Amman Studio Site';
      setViewport(35.93, 31.954, 16.5);
      setBasemapStyle('dark');
      setBoundary(SAMPLE_BOUNDARY);
      siteModel.value = SAMPLE_SITE_MODEL;
      buildingHeightOverrides.value = {
        'overture-buildings:b-amman-1': 22.5,
      };
      selectBuiltInPreset('figure-ground');
      applyColorPalette('concrete- brutal' in TRANSLATIONS ? 'limestone-sage' : 'limestone-sage');
      toggleDiagramMode(true);
      contourInterval.value = 5;
      sunDateIso.value = '2026-12-21';
      sunTimeMinutes.value = 900; // 15:00
      windSeason.value = 'DJF';

      const jsonText = exportCurrentProjectAsJsonString();
      const rawParsed = JSON.parse(jsonText) as Record<string, unknown>;

      // Verify license compliance (§6.13): raw Overture building features are NOT embedded
      expect(rawParsed.schema).toBe('opensite-project-v1');
      expect(rawParsed.layers).toBeUndefined();
      // The layer list holds only settings: order, names, colours and the map-tile sub-layers
      // that are on (v0.9.0), no features.
      expect(Object.keys(rawParsed.layerList as object).sort()).toEqual([
        'colors',
        'names',
        'order',
        'tiles',
      ]);
      expect(Object.keys((rawParsed.layerList as { tiles: object }).tiles).sort()).toEqual([
        'colors',
        'names',
        'order',
        'visible',
      ]);
      expect(jsonText).not.toContain('"height_source":"class_default"');
      expect(rawParsed.licenseNote).toContain('not redistributed');

      // Reset everything to defaults
      projectName.value = 'Reset Project';
      setViewport(6.64, 49.75, 12);
      setBasemapStyle('positron');
      setBoundary(null);
      buildingHeightOverrides.value = {};
      resetStyleToDefault();
      contourInterval.value = 1;
      sunDateIso.value = '2026-03-20';
      sunTimeMinutes.value = 540;
      windSeason.value = 'annual';

      // Re-import the exported .opensite.json string
      const restored = validateAndApplyOpenSiteProjectJson(jsonText);

      expect(restored.projectName).toBe('Jabal Amman Studio Site');
      expect(projectName.value).toBe('Jabal Amman Studio Site');
      expect(mapViewport.value.lon).toBeCloseTo(35.93, 4);
      expect(mapViewport.value.lat).toBeCloseTo(31.954, 4);
      expect(mapViewport.value.zoom).toBeCloseTo(16.5, 2);
      expect(basemapStyle.value).toBe('dark');
      expect(siteBoundary.value).not.toBeNull();
      expect(
        siteBoundary.value?.geometry.coordinates[0]?.[0],
      ).toEqual([35.928, 31.952]);
      expect(buildingHeightOverrides.value).toEqual({
        'overture-buildings:b-amman-1': 22.5,
      });
      expect(activeStylePreset.value.id).toBe('figure-ground');
      expect(activePaletteId.value).toBe('limestone-sage');
      expect(diagramMode.value).toBe(true);
      expect(contourInterval.value).toBe(5);
      expect(sunDateIso.value).toBe('2026-12-21');
      expect(sunTimeMinutes.value).toBe(900);
      expect(windSeason.value).toBe('DJF');

      // Also verify that the loaded siteModel building had its override applied
      const updatedBldg = siteModel.value?.layers.building[0];
      expect(updatedBldg?.properties?.height_m).toBe(22.5);
    });

    it('rejects malformed JSON or unsupported schema identifiers', () => {
      expect(() =>
        validateAndApplyOpenSiteProjectJson('not-valid-json{'),
      ).toThrow(/Invalid JSON/);
      expect(() =>
        validateAndApplyOpenSiteProjectJson(
          JSON.stringify({ schema: 'unknown-v99' }),
        ),
      ).toThrow(/Unsupported project schema/);
      expect(() =>
        serializeCurrentProjectToOpenSiteJson(),
      ).not.toThrow();
    });
  });

  describe('3. Cache Stats & Debug Diagnostics Report (Phase 8 §9)', () => {
    it('builds valid JSON diagnostics with layer counts, UTM/Jordan detection, and zero personal OS paths', async () => {
      await setLocale('ar');
      projectName.value = 'Amman Citadel Test';
      setBoundary(SAMPLE_BOUNDARY);
      siteModel.value = SAMPLE_SITE_MODEL;

      const reportJson = buildDebugDiagnosticsReport();
      const parsed = JSON.parse(reportJson) as {
        schema: string;
        locale: string;
        projectName: string;
        hasBoundary: boolean;
        siteLoaded: boolean;
        isInJordan: boolean;
        origin: { utmEpsg: string; easting: number; northing: number } | null;
        layerCounts: Record<string, number>;
      };

      expect(parsed.schema).toBe('opensite-diagnostics-v1');
      expect(parsed.locale).toBe('ar');
      expect(parsed.projectName).toBe('Amman Citadel Test');
      expect(parsed.hasBoundary).toBe(true);
      expect(parsed.siteLoaded).toBe(true);
      expect(parsed.isInJordan).toBe(true);
      expect(parsed.origin?.utmEpsg).toBe('EPSG:32636');
      expect(parsed.layerCounts.building).toBe(1);
      expect(reportJson).not.toContain('/Users/');

      const stats = await estimateAppCacheStats();
      expect(stats.entryCount).toBeGreaterThanOrEqual(0);
      expect(typeof stats.formattedSize).toBe('string');

      const clearedCount = await clearAllCachedTilesAndClimate();
      expect(clearedCount).toBeGreaterThanOrEqual(0);
    });
  });
});
