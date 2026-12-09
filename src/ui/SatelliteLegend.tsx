// src/ui/SatelliteLegend.tsx
// Keys for the satellite layers (v0.13.0, v0.15.0), under their rows while they are on and loaded.
import {
  LAND_COVER_CLASSES,
  NDVI_STOPS,
  SURFACE_TEMP_STOPS,
  type LandCoverKey,
} from '../analysis/rasters';
import { landCoverData, ndviData, surfaceTempData } from '../data/overlay-loader';
import { currentLocale, t, type TranslationKey } from '../i18n/index';

export const LAND_COVER_LABEL: Record<LandCoverKey, TranslationKey> = {
  tree: 'lcTree',
  shrub: 'lcShrub',
  grass: 'lcGrass',
  crop: 'lcCrop',
  built: 'lcBuilt',
  bare: 'lcBare',
  snow: 'lcSnow',
  water: 'lcWater',
  wetland: 'lcWetland',
  mangrove: 'lcMangrove',
  moss: 'lcMoss',
};

export const LAND_COVER_SWATCH = `conic-gradient(${LAND_COVER_CLASSES.slice(0, 6)
  .map((c, i) => `${c.color} ${i * 60}deg ${(i + 1) * 60}deg`)
  .join(', ')})`;

export const NDVI_SWATCH = `linear-gradient(90deg, ${NDVI_STOPS.map((s) => s[1]).join(', ')})`;

export const SURFACE_TEMP_SWATCH = `linear-gradient(90deg, ${SURFACE_TEMP_STOPS.map((s) => s[1]).join(', ')})`;

const pct = (v: number) => Math.round(v * 100);

export function LandCoverLegend() {
  const data = landCoverData.value;
  if (!data) return null;
  return (
    <div class="layer-note building-legend" data-testid="land-cover-legend">
      <ul>
        {data.shares
          .filter((s) => s.share >= 0.005)
          .map((s) => (
            <li key={s.key}>
              <span class="building-legend-swatch" style={{ background: s.color }} aria-hidden="true" />
              <span class="building-legend-label">{t(LAND_COVER_LABEL[s.key])}</span>
              <span class="building-legend-count mono">{pct(s.share)}%</span>
            </li>
          ))}
      </ul>
      <span class="building-legend-coverage">{t('landCoverSource')}</span>
    </div>
  );
}

/** "27 Nov 2026" in the active language. */
function sceneDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(currentLocale.value, { dateStyle: 'medium' });
}

export function NdviLegend() {
  const data = ndviData.value;
  if (!data) return null;
  const { stats } = data;
  return (
    <div class="layer-note building-legend" data-testid="ndvi-legend">
      <span class="layer-legend">
        <span class="layer-legend-ramp" aria-hidden="true" style={{ background: NDVI_SWATCH }} />
        {t('ndviRamp')}
      </span>
      <span class="building-legend-coverage" data-testid="ndvi-scene">
        {t('ndviScene', { date: sceneDate(data.date) })}
      </span>
      <span class="building-legend-coverage">
        {t('ndviSummary', { mean: stats.mean.toFixed(2), green: pct(stats.greenShare) })}
        {stats.maskedShare >= 0.01 ? ` · ${t('ndviMasked', { share: pct(stats.maskedShare) })}` : ''}
      </span>
    </div>
  );
}

/** "14 Jul 2026, 10:28" in the active language and the site's own time zone is unknown, so UTC. */
function sceneDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(currentLocale.value, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
}

const deg = (v: number) => `${Math.round(v)} °C`;

export function SurfaceTempLegend() {
  const data = surfaceTempData.value;
  if (!data) return null;
  const { stats } = data;
  return (
    <div class="layer-note building-legend" data-testid="surface-temp-legend">
      <span class="layer-legend">
        <span class="layer-legend-ramp" aria-hidden="true" style={{ background: SURFACE_TEMP_SWATCH }} />
        {t('surfaceTempRamp', { low: deg(stats.low), high: deg(stats.high) })}
      </span>
      <span class="building-legend-coverage" data-testid="surface-temp-scene">
        {t('surfaceTempScene', { date: sceneDateTime(data.date) })}
      </span>
      <span class="building-legend-coverage">
        {t('surfaceTempSummary', { mean: deg(stats.mean) })}
        {stats.maskedShare >= 0.01 ? ` · ${t('ndviMasked', { share: pct(stats.maskedShare) })}` : ''}
      </span>
      <span class="building-legend-coverage">{t('surfaceTempNote')}</span>
    </div>
  );
}
