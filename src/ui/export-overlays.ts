// src/ui/export-overlays.ts
// Collects the analysis overlays that are on right now for the 2D exports (v0.8.0), bottom
// first in layer-list order, each coloured as the map draws it.
import { generateSunPathMapFeatures } from '../analysis/sun';
import {
  compareShadows,
  sunPathDiagram,
  sunPathOverlayVisible,
  walkshedLines,
  windMapOverlayVisible,
} from '../data/analysis-loader';
import {
  compareShadowsMapVisible,
  facadeSunData,
  facadeSunVisible,
  landCoverData,
  landCoverVisible,
  ndviData,
  ndviVisible,
  surfaceTempData,
  surfaceTempVisible,
  noiseMapData,
  noiseMapVisible,
  trafficData,
  trafficVisible,
  zoningData,
  zoningVisible,
  thermalComfortData,
  thermalComfortVisible,
  skyViewMapData,
  skyViewMapVisible,
  walkshedMapVisible,
  windPetalData,
} from '../data/overlay-loader';
import { siteModel } from '../data/site-loader';
import { TRAFFIC_BANDS } from '../analysis/traffic';
import { ZONE_COLOR } from '../analysis/zoning';
import { rampColor, type ExportOverlay, type OverlayGeometry } from '../export/overlays';
import { t } from '../i18n/index';
import {
  FACADE_SUN_STOPS,
  NOISE_STOPS,
  SKY_VIEW_STOPS,
  THERMAL_STOPS,
  WALKSHED_COLORS,
} from '../map/analysis-layers';
import { layerNames, layerOrder, type OverlayLayerId } from '../state/layers';
import { DEFAULT_NAME, LAYER_ABOUT, OVERLAY_LEGEND } from './LayerList';
import { getActiveMap } from '../map/active-map';
import { currentTileExportOverlays } from './export-tiles';
import {
  buildingDiagramColor,
  DIAGRAM_CLASSES,
  NO_DATA_COLOR,
  type BuildingDiagramId,
} from '../analysis/building-diagrams';
import { buildingDiagram, DIAGRAM_OF_LAYER, isBuildingDiagramLayer } from '../state/building-diagram';
import { diagramClassLabel } from './BuildingDiagramLegend';
import type { SiteModel } from '../model/types';
import { sketchExportOverlays } from '../export/sketch-overlays';
import { sketches, sketchesVisible } from '../state/sketches';

/** The site plus its context buffer as a lon/lat box: what the exports can show. */
export function exportArea(model: SiteModel | null): [number, number, number, number] | null {
  const ring = model?.boundary.geometry.coordinates[0];
  if (!model || !ring || ring.length === 0) return null;
  const lons = ring.map((p) => p[0]!);
  const lats = ring.map((p) => p[1]!);
  const pad = model.contextBuffer_m + 20;
  const dLat = pad / 111_320;
  const dLon = pad / (111_320 * Math.max(0.05, Math.cos((model.origin.lat * Math.PI) / 180)));
  return [
    Math.min(...lons) - dLon,
    Math.min(...lats) - dLat,
    Math.max(...lons) + dLon,
    Math.max(...lats) + dLat,
  ];
}

const CLAY = '#c9572e';
const WIND_GREY = '#7a8fa6';
const SUN_PATH = '#eab308';

/** How each satellite layer exports: an image at the map's opacity, named for DXF/SVG groups. */
const RASTER_EXPORT = {
  'land-cover': { dxfLayer: 'LAND_COVER', opacity: 0.6 },
  ndvi: { dxfLayer: 'NDVI', opacity: 0.78 },
  'surface-temp': { dxfLayer: 'SURFACE_TEMP', opacity: 0.72 },
} as const;

type Feat = GeoJSON.Feature<OverlayGeometry, { color: string }>;

function feature(geometry: GeoJSON.Geometry | null | undefined, color: string): Feat | null {
  if (!geometry) return null;
  const ok =
    geometry.type === 'Polygon' ||
    geometry.type === 'MultiPolygon' ||
    geometry.type === 'LineString' ||
    geometry.type === 'MultiLineString';
  return ok ? { type: 'Feature', properties: { color }, geometry } : null;
}

function each<P>(
  features: ReadonlyArray<GeoJSON.Feature<GeoJSON.Geometry | null, P>> | undefined,
  colorOf: (p: P) => string,
): Feat[] {
  const out: Feat[] = [];
  for (const f of features ?? []) {
    const g = feature(f.geometry, colorOf(f.properties));
    if (g) out.push(g);
  }
  return out;
}

/** A diagram's key in one line, e.g. "under 6 m #f6ead6; 6–10 m #ecc89c; …; No data #e7e5e4". */
export function diagramLegendText(d: BuildingDiagramId): string {
  const parts = DIAGRAM_CLASSES[d].map((c) => `${diagramClassLabel(d, c)} ${c.color}`);
  parts.push(`${t('diagramNoData')} ${NO_DATA_COLOR}`);
  return parts.join('; ');
}

/** Features and look for one overlay, or null when it is off or has nothing to draw. */
function overlayFeatures(
  id: OverlayLayerId,
): Omit<ExportOverlay, 'id' | 'label' | 'legend'> | null {
  switch (id) {
    case 'noise': {
      const data = noiseMapVisible.value ? noiseMapData.value : null;
      if (!data) return null;
      return {
        dxfLayer: 'NOISE',
        features: each(data.features, (p) => rampColor(p.value, NOISE_STOPS)),
        fillOpacity: 0.62,
        strokeWidth_mm: 0.05,
      };
    }
    case 'traffic': {
      const data = trafficVisible.value ? trafficData.value : null;
      if (!data) return null;
      return {
        dxfLayer: 'TRAFFIC',
        features: each(data.features, (p) => TRAFFIC_BANDS[p.band]?.color ?? '#9aa39a'),
        fillOpacity: 1,
        strokeWidth_mm: 0.5,
      };
    }
    case 'zoning': {
      const data = zoningVisible.value ? zoningData.value : null;
      if (!data) return null;
      return {
        dxfLayer: 'ZONING',
        features: each(data.features, (p) => ZONE_COLOR[p.zone]),
        fillOpacity: 0.5,
        strokeWidth_mm: 0.1,
      };
    }
    case 'thermal-comfort': {
      const data = thermalComfortVisible.value ? thermalComfortData.value?.cells : null;
      if (!data) return null;
      return {
        dxfLayer: 'THERMAL_COMFORT',
        features: each(data.features, (p) => rampColor(p.value, THERMAL_STOPS)),
        fillOpacity: 0.62,
        strokeWidth_mm: 0.05,
      };
    }
    case 'sky-view': {
      const data = skyViewMapVisible.value ? skyViewMapData.value : null;
      if (!data) return null;
      return {
        dxfLayer: 'SKY_VIEW',
        features: each(data.features, (p) => rampColor(p.value, SKY_VIEW_STOPS)),
        fillOpacity: 0.62,
        strokeWidth_mm: 0.05,
      };
    }
    case 'facade-sun': {
      const data = facadeSunVisible.value ? facadeSunData.value : null;
      if (!data) return null;
      return {
        dxfLayer: 'FACADE_SUN',
        features: each(data.features, (p) => rampColor(p.kwh, FACADE_SUN_STOPS)),
        fillOpacity: 1,
        strokeWidth_mm: 0.6,
      };
    }
    case 'wind': {
      const data = windMapOverlayVisible.value ? windPetalData.value : null;
      if (!data) return null;
      return {
        dxfLayer: 'WIND',
        features: each(
          data.features.filter((f) => f.geometry.type === 'Polygon'),
          (p) => ((p as { prevailing?: boolean } | null)?.prevailing ? CLAY : WIND_GREY),
        ),
        fillOpacity: 0.28,
        strokeWidth_mm: 0.2,
      };
    }
    case 'walkshed': {
      const data = walkshedMapVisible.value ? walkshedLines.value : null;
      if (!data) return null;
      return {
        dxfLayer: 'WALKSHED',
        features: each(data.features, (p) => WALKSHED_COLORS[p.band] ?? WALKSHED_COLORS[2]),
        fillOpacity: 1,
        strokeWidth_mm: 0.5,
      };
    }
    case 'shadow-compare': {
      const data = compareShadowsMapVisible.value ? compareShadows.value : null;
      if (!data || data.length === 0) return null;
      return {
        dxfLayer: 'SHADOWS_COMPARE',
        features: each(data, () => CLAY),
        fillOpacity: 0.16,
        strokeWidth_mm: 0.25,
        dashed: true,
      };
    }
    case 'sun-path': {
      const diagram = sunPathOverlayVisible.value ? sunPathDiagram.value : null;
      const m = siteModel.value;
      if (!diagram || !m) return null;
      const { lines } = generateSunPathMapFeatures(diagram, m.origin, 180);
      return {
        dxfLayer: 'SUN_PATH',
        features: each(lines.features, () => SUN_PATH),
        fillOpacity: 1,
        strokeWidth_mm: 0.3,
      };
    }
    case 'building-height':
    case 'building-floors':
    case 'building-use':
    case 'building-age': {
      const d = DIAGRAM_OF_LAYER[id];
      const m = siteModel.value;
      if (buildingDiagram.value !== d || !m) return null;
      return {
        dxfLayer: `BUILDING_${d.toUpperCase()}`,
        features: each(m.layers.building, (p) => buildingDiagramColor(d, p ?? {})),
        fillOpacity: 0.95,
        strokeWidth_mm: 0.1,
      };
    }
    case 'land-cover':
    case 'ndvi':
    case 'surface-temp': {
      const data =
        id === 'land-cover'
          ? (landCoverVisible.value ? landCoverData.value : null)
          : id === 'ndvi'
            ? (ndviVisible.value ? ndviData.value : null)
            : (surfaceTempVisible.value ? surfaceTempData.value : null);
      if (!data?.url) return null;
      const look = RASTER_EXPORT[id];
      return {
        dxfLayer: look.dxfLayer,
        features: [],
        fillOpacity: 1,
        strokeWidth_mm: 0,
        image: { url: data.url, corners: data.image.corners, opacity: look.opacity },
      };
    }
    // Shadows, sun hours, slope and contours export as styled layers; relief is a raster.
    default:
      return null;
  }
}

/**
 * The overlays that are on, bottom first, ready for the SVG and DXF exporters: map-tile context
 * (v0.9.0, drawn under the site layers), the analysis overlays, then the map-tile labels.
 */
export function currentExportOverlays(): ExportOverlay[] {
  const tiles = currentTileExportOverlays(getActiveMap(), exportArea(siteModel.value));
  const out: ExportOverlay[] = tiles.filter((o) => o.placement === 'below');
  for (const id of [...layerOrder.value].reverse()) {
    const overlayId = id as OverlayLayerId;
    const look = overlayFeatures(overlayId);
    if (!look || (look.features.length === 0 && !look.image)) continue;
    const legendKey = OVERLAY_LEGEND[overlayId];
    out.push({
      id,
      label: layerNames.value[id] ?? t(DEFAULT_NAME[id]),
      legend: isBuildingDiagramLayer(id)
        ? diagramLegendText(DIAGRAM_OF_LAYER[id])
        : t(legendKey ?? LAYER_ABOUT[id]),
      ...look,
    });
  }
  // Sketch notes go on top of everything else, as they do on the map.
  const sketchOverlays = sketchesVisible.value
    ? sketchExportOverlays(sketches.value, {
        zones: t('sketchOverlayZones'),
        access: t('sketchOverlayAccess'),
        sightlines: t('sketchOverlaySightlines'),
        freehand: t('sketchOverlayFreehand'),
        labels: t('sketchOverlayLabels'),
        legend: t('sketchOverlayLegend'),
      })
    : [];
  return [...out, ...tiles.filter((o) => o.placement !== 'below'), ...sketchOverlays];
}
