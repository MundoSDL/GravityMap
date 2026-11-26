// src/style/solar-lighting.ts
import type * as maplibregl from 'maplibre-gl';

export const SOLAR_ATMOSPHERE_LAYER_ID = 'gravitymap-layer-solar-atmosphere';

/**
 * Checks whether the MapLibre style specification itself is loaded and ready for layer/source mutations,
 * without blocking on in-flight background tile downloads or pending GeoJSON worker updates.
 */
export function isMapStyleReady(map: maplibregl.Map): boolean {
  const internalStyle = (map as unknown as { style?: { _loaded?: boolean } })
    .style;
  if (internalStyle && typeof internalStyle._loaded === 'boolean') {
    return internalStyle._loaded;
  }
  return typeof map.isStyleLoaded === 'function'
    ? Boolean(map.isStyleLoaded())
    : false;
}

export interface SolarAtmosphereState {
  kelvin: number;
  phaseLabel:
    | 'Night'
    | 'Twilight / Dawn'
    | 'Golden Hour'
    | 'Morning / Afternoon'
    | 'Midday Daylight';
  lightColorHex: string; // for map.setLight({ color })
  lightIntensity: number; // 0.15 to 0.65
  ambientTintHex: string; // tint color for ground/background
  ambientTintOpacity: number; // 0.0 to 0.32
  shadowColorHex: string; // cooler/deeper shadow tone contrasting with warm sunlight
  shadowOpacity2D: number;
  shadowOpacity3D: number;
  buildingRoofTintHex: string; // subtle warm/cool shift for building roofs
}

/**
 * Computes the dynamic white-balance color temperature (Kelvin), 3D directional sun light,
 * ambient viewport tint, and complementary cast-shadow tone from solar altitude and bearing.
 */
export function computeSolarAtmosphere(
  altitude_deg: number,
  _bearing_deg = 180,
): SolarAtmosphereState {
  // 1. Night (altitude_deg <= -6°)
  if (altitude_deg <= -6) {
    return {
      kelvin: 9500,
      phaseLabel: 'Night',
      lightColorHex: '#38bdf8',
      lightIntensity: 0.2,
      ambientTintHex: '#090d16',
      ambientTintOpacity: 0.32,
      shadowColorHex: '#020617',
      shadowOpacity2D: 0.24,
      shadowOpacity3D: 0.34,
      buildingRoofTintHex: '#1e293b',
    };
  }

  // 2. Civil Twilight (-6° < altitude_deg <= 0°)
  if (altitude_deg <= 0) {
    return {
      kelvin: 7800,
      phaseLabel: 'Twilight / Dawn',
      lightColorHex: '#818cf8',
      lightIntensity: 0.3,
      ambientTintHex: '#1e1b4b',
      ambientTintOpacity: 0.2,
      shadowColorHex: '#0f172a',
      shadowOpacity2D: 0.28,
      shadowOpacity3D: 0.38,
      buildingRoofTintHex: '#475569',
    };
  }

  // 3. Golden Hour (0° < altitude_deg <= 15°)
  if (altitude_deg <= 15) {
    const kelvin = Math.round(2800 + (altitude_deg / 15) * 1000);
    return {
      kelvin,
      phaseLabel: 'Golden Hour',
      lightColorHex: '#ffb454',
      lightIntensity: 0.62,
      ambientTintHex: '#f59e0b',
      ambientTintOpacity: 0.14,
      shadowColorHex: '#1e1b4b',
      shadowOpacity2D: 0.38,
      shadowOpacity3D: 0.48,
      buildingRoofTintHex: '#fde68a',
    };
  }

  // 4. Morning / Late Afternoon (15° < altitude_deg <= 38°)
  if (altitude_deg <= 38) {
    const kelvin = Math.round(3800 + ((altitude_deg - 15) / 23) * 1600);
    return {
      kelvin,
      phaseLabel: 'Morning / Afternoon',
      lightColorHex: '#fff1d6',
      lightIntensity: 0.52,
      ambientTintHex: '#fef3c7',
      ambientTintOpacity: 0.06,
      shadowColorHex: '#0f172a',
      shadowOpacity2D: 0.32,
      shadowOpacity3D: 0.42,
      buildingRoofTintHex: '#fef9c3',
    };
  }

  // 5. Midday Daylight (altitude_deg > 38°)
  const kelvin = Math.round(
    5400 + Math.min(1, (altitude_deg - 38) / 30) * 1100,
  );
  return {
    kelvin,
    phaseLabel: 'Midday Daylight',
    lightColorHex: '#ffffff',
    lightIntensity: 0.45,
    ambientTintHex: '#ffffff',
    ambientTintOpacity: 0.0,
    shadowColorHex: '#0f172a',
    shadowOpacity2D: 0.28,
    shadowOpacity3D: 0.38,
    buildingRoofTintHex: '#ffffff',
  };
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt((clean[0] ?? '0') + (clean[0] ?? '0'), 16);
    const g = parseInt((clean[1] ?? '0') + (clean[1] ?? '0'), 16);
    const b = parseInt((clean[2] ?? '0') + (clean[2] ?? '0'), 16);
    return [r, g, b];
  }
  const r = parseInt(clean.slice(0, 2) || '00', 16);
  const g = parseInt(clean.slice(2, 4) || '00', 16);
  const b = parseInt(clean.slice(4, 6) || '00', 16);
  return [
    Number.isFinite(r) ? r : 214,
    Number.isFinite(g) ? g : 209,
    Number.isFinite(b) ? b : 199,
  ];
}

/**
 * Blends a base hex color with the active solar roof tint when dynamic color temperature is enabled.
 */
export function blendColorWithSolarTint(
  baseHex: string,
  atm: SolarAtmosphereState,
  enabled: boolean,
): string {
  if (!enabled || atm.phaseLabel === 'Midday Daylight') {
    return baseHex;
  }
  if (!baseHex.startsWith('#')) {
    return baseHex;
  }

  const mixWeight =
    atm.phaseLabel === 'Golden Hour'
      ? 0.22
      : atm.phaseLabel === 'Morning / Afternoon'
        ? 0.1
        : atm.phaseLabel === 'Twilight / Dawn'
          ? 0.25
          : 0.35;

  const [r1, g1, b1] = parseHexRgb(baseHex);
  const [r2, g2, b2] = parseHexRgb(atm.buildingRoofTintHex);

  const r = Math.round(r1 * (1 - mixWeight) + r2 * mixWeight);
  const g = Math.round(g1 * (1 - mixWeight) + g2 * mixWeight);
  const b = Math.round(b1 * (1 - mixWeight) + b2 * mixWeight);

  return (
    '#' +
    [r, g, b]
      .map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Applies dynamic 3D directional sun lighting (`map.setLight`), cast-shadow color temperature,
 * and full-viewport atmospheric white-balance tint to the MapLibre map instance in real time.
 */
export function applySolarLightingToMap(
  map: maplibregl.Map,
  altitude_deg: number,
  bearing_deg: number,
  enabled: boolean,
): void {
  if (!isMapStyleReady(map)) {
    return;
  }

  const atm = computeSolarAtmosphere(altitude_deg, bearing_deg);
  const azimuthNormalized = ((bearing_deg % 360) + 360) % 360;
  const polarAngle = Math.max(5, Math.min(88, 90 - Math.max(0, altitude_deg)));

  try {
    if (typeof map.setLight === 'function') {
      map.setLight({
        anchor: 'map',
        position: [1.6, azimuthNormalized, polarAngle],
        color: enabled ? atm.lightColorHex : '#ffffff',
        intensity: enabled ? atm.lightIntensity : 0.4,
      });
    }
  } catch {
    // Ignore if map style does not support setLight mid-transition
  }

  try {
    // Ensure or update full-viewport solar atmosphere tint layer
    if (!map.getLayer(SOLAR_ATMOSPHERE_LAYER_ID)) {
      map.addLayer({
        id: SOLAR_ATMOSPHERE_LAYER_ID,
        type: 'background',
        layout: {
          visibility:
            enabled && atm.ambientTintOpacity > 0 ? 'visible' : 'none',
        },
        paint: {
          'background-color': enabled ? atm.ambientTintHex : '#ffffff',
          'background-opacity': enabled ? atm.ambientTintOpacity : 0,
        },
      });
    } else {
      map.setLayoutProperty(
        SOLAR_ATMOSPHERE_LAYER_ID,
        'visibility',
        enabled && atm.ambientTintOpacity > 0 ? 'visible' : 'none',
      );
      map.setPaintProperty(
        SOLAR_ATMOSPHERE_LAYER_ID,
        'background-color',
        enabled ? atm.ambientTintHex : '#ffffff',
      );
      map.setPaintProperty(
        SOLAR_ATMOSPHERE_LAYER_ID,
        'background-opacity',
        enabled ? atm.ambientTintOpacity : 0,
      );
    }

    // Update cast shadow layer color temperature & opacity if present
    const is3DPitched = typeof map.getPitch === 'function' && map.getPitch() > 10;
    const shadowFillLayerId = 'gravitymap-layer-shadows-fill';
    if (map.getLayer(shadowFillLayerId)) {
      const targetShadowColor = enabled ? atm.shadowColorHex : '#0f172a';
      const targetShadowOpacity = enabled
        ? is3DPitched
          ? atm.shadowOpacity3D
          : atm.shadowOpacity2D
        : is3DPitched
          ? 0.42
          : 0.32;

      map.setPaintProperty(shadowFillLayerId, 'fill-color', targetShadowColor);
      map.setPaintProperty(
        shadowFillLayerId,
        'fill-opacity',
        targetShadowOpacity,
      );
    }

    const shadowLineLayerId = 'gravitymap-layer-shadows-line';
    if (map.getLayer(shadowLineLayerId)) {
      const targetShadowColor = enabled ? atm.shadowColorHex : '#0f172a';
      map.setPaintProperty(shadowLineLayerId, 'line-color', targetShadowColor);
    }
  } catch {
    // Ignore transient style update errors
  }
}
