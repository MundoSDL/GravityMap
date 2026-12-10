// src/ui/TrafficZoningLegend.tsx
// Keys for the traffic and zoning layers (v0.24.0), under their rows while they are on and loaded.
// Each says where its data came from, because that is what an architect has to know before using
// it: an official count or plan, or the global estimate.
import { TRAFFIC_BANDS, countedShare } from '../analysis/traffic';
import { ZONES, zonesPresent, type ZoneId } from '../analysis/zoning';
import { overlayBasis, trafficData, zoningData } from '../data/overlay-loader';
import { t, type TranslationKey } from '../i18n/index';

export const ZONE_LABEL: Record<ZoneId, TranslationKey> = {
  residential: 'zoneResidential',
  mixed: 'zoneMixed',
  commercial: 'zoneCommercial',
  industrial: 'zoneIndustrial',
  civic: 'zoneCivic',
  green: 'zoneGreen',
  agricultural: 'zoneAgricultural',
  transport: 'zoneTransport',
  other: 'zoneOther',
};

export const TRAFFIC_SWATCH = `linear-gradient(90deg, ${[...TRAFFIC_BANDS]
  .reverse()
  .map((b) => b.color)
  .join(', ')})`;

export const ZONING_SWATCH = `conic-gradient(${ZONES.slice(0, 6)
  .map((z, i) => `${z.color} ${i * 60}deg ${(i + 1) * 60}deg`)
  .join(', ')})`;

const BAND_LABEL: TranslationKey[] = [
  'trafficBand0',
  'trafficBand1',
  'trafficBand2',
  'trafficBand3',
  'trafficBand4',
];

const names = (list: ReadonlyArray<{ name: string }>) => list.map((s) => s.name).join(', ');

export function TrafficLegend() {
  const data = trafficData.value;
  if (!data) return null;
  const basis = overlayBasis.value.traffic;
  const counted = (basis?.official.length ?? 0) > 0 && countedShare(data) > 0;
  return (
    <div class="layer-note building-legend" data-testid="traffic-legend">
      <span class="building-legend-coverage">{t('trafficBandsTitle')}</span>
      <ul>
        {TRAFFIC_BANDS.map((b) => (
          <li key={b.band}>
            <span class="building-legend-swatch" style={{ background: b.color }} aria-hidden="true" />
            <span class="building-legend-label">{t(BAND_LABEL[b.band]!)}</span>
          </li>
        ))}
      </ul>
      <span class="building-legend-coverage" data-testid="traffic-basis">
        {counted && basis
          ? t('trafficCountedNote', { names: names(basis.official) })
          : t('trafficEstimatedNote')}
      </span>
      {basis && basis.failed.length > 0 && (
        <span class="building-legend-coverage" role="status" data-testid="traffic-failed">
          {t('officialFeedFailed', { names: names(basis.failed) })}
        </span>
      )}
    </div>
  );
}

export function ZoningLegend() {
  const data = zoningData.value;
  if (!data) return null;
  const basis = overlayBasis.value.zoning;
  const official = data.features.some((f) => f.properties.official);
  return (
    <div class="layer-note building-legend" data-testid="zoning-legend">
      <ul>
        {zonesPresent(data).map((id) => (
          <li key={id}>
            <span
              class="building-legend-swatch"
              style={{ background: ZONES.find((z) => z.id === id)!.color }}
              aria-hidden="true"
            />
            <span class="building-legend-label">{t(ZONE_LABEL[id])}</span>
          </li>
        ))}
      </ul>
      <span class="building-legend-coverage" data-testid="zoning-basis">
        {official && basis
          ? t('zoningOfficialNote', { names: names(basis.official) })
          : t('zoningMappedNote')}
      </span>
      {basis && basis.failed.length > 0 && (
        <span class="building-legend-coverage" role="status" data-testid="zoning-failed">
          {t('officialFeedFailed', { names: names(basis.failed) })}
        </span>
      )}
    </div>
  );
}
