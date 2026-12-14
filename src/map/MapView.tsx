// src/map/MapView.tsx
import { useEffect, useRef, useState } from 'preact/hooks';
import { effect } from '@preact/signals';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  TerraDraw,
  TerraDrawPolygonMode,
  TerraDrawRectangleMode,
  TerraDrawCircleMode,
  TerraDrawSelectMode,
  TerraDrawRenderMode,
  type GeoJSONStoreFeatures,
} from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { getBasemapStyleSpec, is3DBasemapStyle } from './basemaps';
import { layerOrder } from '../state/layers';
import { tileLooks, tileOrder } from '../state/tile-layers';
import { syncPlacesSource, syncTileLayers } from './tile-layers';
import { ensurePlaceIcons } from './place-icons';
import { attachPlaceInteractions } from './place-interactions';
import { buildingDraw } from '../state/building-edits';
import { attachBuildingDraw } from './building-draw-layers';
import { attachSectionLayers } from './section-layers';
import { attachSketchLayers } from './sketch-layers';
import { sketchTool } from '../state/sketches';
import { attachModelMarkers } from './model-markers';
import { attachMapTerrain } from './map-terrain';
import { cursorElevation, mapTerrainExaggeration, trueElevation } from '../state/map-terrain';
import { placesData, watchPlaces } from '../data/places-loader';
import { setActiveMap } from './active-map';
import {
  compareShadowsMapVisible,
  facadeSunData,
  landCoverData,
  landCoverVisible,
  ndviData,
  ndviVisible,
  surfaceTempData,
  surfaceTempVisible,
  thermalComfortData,
  thermalComfortVisible,
  facadeSunVisible,
  noiseMapData,
  noiseMapVisible,
  trafficData,
  trafficVisible,
  zoningData,
  zoningVisible,
  skyViewMapData,
  skyViewMapVisible,
  walkshedMapVisible,
  windPetalData,
} from '../data/overlay-loader';
import { t } from '../i18n/index';
import { isMapStyleReady } from '../style/solar-lighting';
import {
  attachBuildingInteractions,
  syncSiteModelLayers,
  enforceGravityMapLayerOrder,
} from './site-layers';
import { syncTerrainMapLayers } from './terrain-layers';
import { ensureMapLibreWorkerUrl } from './maplibre-worker';
import { ensureRtlTextPlugin } from './rtl-text';
import { syncAnalysisMapLayers } from './analysis-layers';
import { syncRasterOverlay } from './raster-layers';
import {
  satelliteProvider,
  satelliteVisible,
  syncSatelliteMapLayer,
} from './satellite-layers';
import { registerSatelliteTileProtocol } from './satellite-tile-cache';
import {
  layerVisibility,
  selectedBuildingId,
  siteModel,
} from '../data/site-loader';
import {
  hillshadeVisible,
  contoursVisible,
  slopeOverlayVisible,
  terrainResult,
} from '../data/terrain-loader';
import {
  shadowsVisible,
  sunHoursVisible,
  sunPathOverlayVisible,
  sunAnalysisResult,
  compareShadows,
  walkshedLines,
  sunHoursBands,
  sunPathDiagram,
  windMapOverlayVisible,
} from '../data/analysis-loader';
import { BuildingHoverTooltip } from '../ui/BuildingInspector';
import { CanvasOverlays } from '../ui/CanvasOverlays';
import type { BasemapStyleId } from '../storage/projects';
import {
  siteBoundary,
  drawMode,
  basemapStyle,
  mapViewport,
  cursorCoords,
  scaleBarInfo,
  flyToTarget,
  setBoundary,
  clearBoundary,
  setDrawMode,
  setViewport,
} from '../state/project';

const SCALE_CANDIDATES_M = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COORD_PRECISION = 9;

const BOUNDARY_FALLBACK_SOURCE = 'gravitymap-site-boundary';
const BOUNDARY_FALLBACK_FILL_LAYER = 'gravitymap-site-boundary-fill';
const BOUNDARY_FALLBACK_LINE_LAYER = 'gravitymap-site-boundary-line';

type NavGestureAction = 'none' | 'pan' | 'orbit' | 'rotate' | 'tilt' | 'zoom';

function roundCoord(val: number): number {
  return Number(val.toFixed(COORD_PRECISION));
}

function sanitizePolygonCoordinates(
  coordinates: GeoJSON.Position[][],
): GeoJSON.Position[][] {
  return coordinates.map((ring) => {
    const rounded = ring.map((pos) => [
      roundCoord(pos[0] ?? 0),
      roundCoord(pos[1] ?? 0),
    ]);
    if (rounded.length >= 2) {
      const first = rounded[0];
      const last = rounded[rounded.length - 1];
      if (
        first &&
        last &&
        (first[0] !== last[0] || first[1] !== last[1])
      ) {
        rounded[rounded.length - 1] = [first[0] ?? 0, first[1] ?? 0];
      }
    }
    return rounded;
  });
}

/** Whether a drawn polygon and the site boundary are the same shape (after the usual rounding). */
function samePolygonShape(
  a: GeoJSON.Position[][],
  b: GeoJSON.Position[][],
): boolean {
  const x = sanitizePolygonCoordinates(a);
  const y = sanitizePolygonCoordinates(b);
  return (
    x.length === y.length &&
    x.every(
      (ring, i) =>
        ring.length === y[i]?.length &&
        ring.every((p, j) => p[0] === y[i]?.[j]?.[0] && p[1] === y[i]?.[j]?.[1]),
    )
  );
}

function computeScaleBar(lat: number, zoom: number): {
  meters: number;
  label: string;
  widthPx: number;
} {
  const metersPerPixel =
    (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);

  if (metersPerPixel <= 0 || !Number.isFinite(metersPerPixel)) {
    return { meters: 100, label: '100 m', widthPx: 100 };
  }

  let chosenMeters = 100;
  for (const candidate of SCALE_CANDIDATES_M) {
    const px = candidate / metersPerPixel;
    if (px >= 60 && px <= 160) {
      chosenMeters = candidate;
      break;
    }
    if (px < 60) {
      chosenMeters = candidate;
    }
  }

  const rawWidthPx = Math.round(chosenMeters / metersPerPixel);
  const widthPx = Math.max(40, Math.min(180, rawWidthPx));
  const label =
    chosenMeters >= 1000 ? `${chosenMeters / 1000} km` : `${chosenMeters} m`;

  return { meters: chosenMeters, label, widthPx };
}

function isValidPolygonFeature(
  feature: GeoJSONStoreFeatures | GeoJSON.Feature,
): feature is GeoJSON.Feature<GeoJSON.Polygon> {
  if (feature.geometry.type !== 'Polygon') return false;
  const coords = feature.geometry.coordinates;
  if (!Array.isArray(coords) || coords.length === 0) return false;
  const outerRing = coords[0];
  return Array.isArray(outerRing) && outerRing.length >= 4;
}

function toCleanPolygonFeature(
  feature: GeoJSONStoreFeatures,
): GeoJSON.Feature<GeoJSON.Polygon> {
  const geometry = feature.geometry as GeoJSON.Polygon;
  const modeProp =
    typeof feature.properties?.mode === 'string' &&
    ['polygon', 'rectangle', 'circle'].includes(feature.properties.mode)
      ? feature.properties.mode
      : 'polygon';
  return {
    type: 'Feature',
    id: feature.id,
    properties: {
      ...feature.properties,
      mode: modeProp,
    },
    geometry: {
      type: 'Polygon',
      coordinates: sanitizePolygonCoordinates(geometry.coordinates),
    },
  };
}

/**
 * Standard ray-casting point-in-polygon check for [lon, lat] against a GeoJSON Polygon.
 */
function isPointInsidePolygon(
  lon: number,
  lat: number,
  polygon: GeoJSON.Polygon,
): boolean {
  const outerRing = polygon.coordinates[0];
  if (!outerRing || outerRing.length < 4) return false;

  let inside = false;
  for (let i = 0, j = outerRing.length - 1; i < outerRing.length; j = i++) {
    const xi = outerRing[i]?.[0] ?? 0;
    const yi = outerRing[i]?.[1] ?? 0;
    const xj = outerRing[j]?.[0] ?? 0;
    const yj = outerRing[j]?.[1] ?? 0;

    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Ensures a dedicated MapLibre GeoJSON source & layers exist for the site boundary
 * so that the boundary is always visible even during or after basemap style switches.
 */
function syncFallbackBoundaryLayer(
  map: maplibregl.Map,
  boundary: GeoJSON.Feature<GeoJSON.Polygon> | null,
  isContextLoaded: boolean = siteModel.value !== null,
): void {
  if (!isMapStyleReady(map)) return;

  const collection: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: boundary ? [boundary] : [],
  };

  // Once site context is loaded (and not actively editing vertices in 'select' mode),
  // drop boundary selection opacity to 10% (0.10 outline, 0.02 fill) so the map is unobstructed.
  const isSubtleMode = isContextLoaded && drawMode.value !== 'select';
  const targetFillOpacity = isSubtleMode ? 0.02 : 0.12;
  const targetLineOpacity = isSubtleMode ? 0.1 : 0.85;

  const existingSource = map.getSource(BOUNDARY_FALLBACK_SOURCE) as
    | maplibregl.GeoJSONSource
    | undefined;

  if (existingSource) {
    existingSource.setData(collection);
    if (map.getLayer(BOUNDARY_FALLBACK_FILL_LAYER)) {
      map.setPaintProperty(
        BOUNDARY_FALLBACK_FILL_LAYER,
        'fill-opacity',
        targetFillOpacity,
      );
    }
    if (map.getLayer(BOUNDARY_FALLBACK_LINE_LAYER)) {
      map.setPaintProperty(
        BOUNDARY_FALLBACK_LINE_LAYER,
        'line-opacity',
        targetLineOpacity,
      );
    }
    return;
  }

  try {
    map.addSource(BOUNDARY_FALLBACK_SOURCE, {
      type: 'geojson',
      data: collection,
    });

    map.addLayer({
      id: BOUNDARY_FALLBACK_FILL_LAYER,
      type: 'fill',
      source: BOUNDARY_FALLBACK_SOURCE,
      paint: {
        'fill-color': '#c9572e',
        'fill-opacity': targetFillOpacity,
      },
    });

    map.addLayer({
      id: BOUNDARY_FALLBACK_LINE_LAYER,
      type: 'line',
      source: BOUNDARY_FALLBACK_SOURCE,
      paint: {
        'line-color': '#c9572e',
        'line-width': 2.0,
        'line-opacity': targetLineOpacity,
      },
    });
  } catch {
    // Ignore if style is mid-transition
  }
}

/**
 * Applies either 3D CAD navigation (Liberty 3D) or standard flat Google Maps 2D navigation.
 */
function applyStyleNavigationCamera(
  map: maplibregl.Map,
  styleId: BasemapStyleId,
  animate: boolean,
): void {
  const is3D = is3DBasemapStyle(styleId);
  if (is3D) {
    map.setMaxPitch(80);
    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();
    map.keyboard.enableRotation();
    if (map.getPitch() < 15) {
      map.easeTo({
        pitch: 50,
        bearing: map.getBearing() === 0 ? -20 : map.getBearing(),
        duration: animate ? 650 : 0,
      });
    }
  } else {
    // Standard Google Maps 2D mode: lock north-up & flat top-down
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    if (map.getPitch() !== 0 || map.getBearing() !== 0) {
      map.easeTo({
        pitch: 0,
        bearing: 0,
        duration: animate ? 450 : 0,
      });
    }
    map.setMaxPitch(0);
  }
}

/** The v0.8.0 overlays as the map sync wants them: data when shown, null when hidden. */
function overlayLayerOptions() {
  return {
    compareShadows: compareShadowsMapVisible.value ? compareShadows.value : null,
    walkshed: walkshedMapVisible.value ? walkshedLines.value : null,
    facadeSun: facadeSunVisible.value ? facadeSunData.value : null,
    skyView: skyViewMapVisible.value ? skyViewMapData.value : null,
    noise: noiseMapVisible.value ? noiseMapData.value : null,
    traffic: trafficVisible.value ? trafficData.value : null,
    zoning: zoningVisible.value ? zoningData.value : null,
    thermalComfort: thermalComfortVisible.value ? (thermalComfortData.value?.cells ?? null) : null,
    wind: windMapOverlayVisible.value ? windPetalData.value : null,
  };
}

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const isSyncingRef = useRef<boolean>(false);
  const appliedStyleRef = useRef<BasemapStyleId>(basemapStyle.value);
  const lastFlyTimestampRef = useRef<number>(0);

  const [is3DMode, setIs3DMode] = useState<boolean>(() =>
    is3DBasemapStyle(basemapStyle.value),
  );
  const [activeGestureLabel, setActiveGestureLabel] = useState<string | null>(
    null,
  );
  const [cameraHud, setCameraHud] = useState<{ pitch: number; bearing: number }>({
    pitch: 0,
    bearing: 0,
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initialViewport = mapViewport.value;
    const initialStyleId = basemapStyle.value;
    const initialIs3D = is3DBasemapStyle(initialStyleId);
    appliedStyleRef.current = initialStyleId;
    setIs3DMode(initialIs3D);

    // Must be registered before the first tiles are parsed (QA B1).
    ensureMapLibreWorkerUrl();
    ensureRtlTextPlugin();
    // Satellite tiles go through an on-device cache, registered before the first satellite source.
    registerSatelliteTileProtocol(maplibregl.addProtocol);

    const map = new maplibregl.Map({
      container,
      style: getBasemapStyleSpec(initialStyleId),
      center: [initialViewport.lon, initialViewport.lat],
      zoom: initialViewport.zoom,
      pitch: initialIs3D ? 50 : 0,
      bearing: initialIs3D ? -20 : 0,
      maxPitch: initialIs3D ? 80 : 0,
      dragRotate: initialIs3D,
      pitchWithRotate: initialIs3D,
      attributionControl: false,
    });
    mapRef.current = map;
    setActiveMap(map);

    map.addControl(
      // Zoom only: the north arrow in the sun card (CanvasOverlays) resets the bearing.
      new maplibregl.NavigationControl({
        showCompass: false,
        showZoom: true,
      }),
      'top-left',
    );
    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      'bottom-right',
    );

    const updateScaleAndHud = () => {
      const center = map.getCenter();
      const zoom = map.getZoom();
      scaleBarInfo.value = computeScaleBar(center.lat, zoom);
      setCameraHud({
        pitch: Math.round(map.getPitch()),
        bearing: Math.round(((map.getBearing() % 360) + 360) % 360),
      });
    };

    const restoreBoundaryToTerraDraw = (
      draw: TerraDraw,
      boundary: GeoJSON.Feature<GeoJSON.Polygon>,
    ) => {
      if (!draw.enabled) return;
      const existingPolygons = draw
        .getSnapshot()
        .filter((f) => f.geometry.type === 'Polygon');
      if (existingPolygons.length > 0) return;

      const rawId = boundary.id;
      const featureId =
        typeof rawId === 'string' && UUID_V4_REGEX.test(rawId)
          ? rawId
          : draw.getFeatureId();

      const sanitizedCoords = sanitizePolygonCoordinates(
        boundary.geometry.coordinates,
      );

      const featureToAdd: GeoJSONStoreFeatures = {
        type: 'Feature',
        id: featureId,
        properties: {
          mode: 'polygon',
        },
        geometry: {
          type: 'Polygon',
          coordinates: sanitizedCoords,
        },
      };

      isSyncingRef.current = true;
      try {
        draw.addFeatures([featureToAdd]);
        if (drawMode.value === 'select') {
          try {
            draw.selectFeature(featureId);
          } catch {
            // Optional selection
          }
        }
      } catch {
        // Fallback layer still displays the boundary
      } finally {
        isSyncingRef.current = false;
      }
    };

    const initTerraDraw = (targetMap: maplibregl.Map) => {
      if (drawRef.current) {
        try {
          if (drawRef.current.enabled) {
            drawRef.current.stop();
          }
        } catch {
          // Ignore stop errors during style transition
        }
        drawRef.current = null;
      }

      syncFallbackBoundaryLayer(targetMap, siteBoundary.value);
      syncPlacesSource(targetMap, placesData.value);
      syncTileLayers(targetMap, tileLooks.value);
      void ensurePlaceIcons(targetMap).then((added) => {
        if (added && syncTileLayers(targetMap, tileLooks.value)) {
          enforceGravityMapLayerOrder(targetMap);
        }
      });
      syncSatelliteMapLayer(
        targetMap,
        satelliteVisible.value,
        satelliteProvider.value,
      );
      syncSiteModelLayers(
        targetMap,
        siteModel.value,
        layerVisibility.value,
        selectedBuildingId.value,
      );
      syncRasterOverlay(
        targetMap,
        'land-cover',
        landCoverVisible.value ? landCoverData.value : null,
      );
      syncRasterOverlay(targetMap, 'ndvi', ndviVisible.value ? ndviData.value : null);
      syncRasterOverlay(
        targetMap,
        'surface-temp',
        surfaceTempVisible.value ? surfaceTempData.value : null,
      );
      syncTerrainMapLayers(targetMap, {
        hillshadeVisible: hillshadeVisible.value,
        contoursVisible: contoursVisible.value,
        slopeOverlayVisible: slopeOverlayVisible.value,
        terrainResult: terrainResult.value,
      });
      syncAnalysisMapLayers(targetMap, {
        shadowsVisible: shadowsVisible.value,
        sunHoursVisible: sunHoursVisible.value,
        sunPathOverlayVisible: sunPathOverlayVisible.value,
        sunAnalysis: sunAnalysisResult.value,
        sunHoursBands: sunHoursBands.value,
        sunPathDiagram: sunPathDiagram.value,
        origin: siteModel.value?.origin ?? null,
        ...overlayLayerOptions(),
      });

      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({
          map: targetMap,
          coordinatePrecision: COORD_PRECISION,
        }),
        modes: [
          new TerraDrawPolygonMode({
            editable: true,
            styles: {
              fillColor: '#c9572e',
              fillOpacity: 0.15,
              outlineColor: '#c9572e',
              outlineWidth: 2,
              closingPointColor: '#ffffff',
              closingPointOutlineColor: '#c9572e',
              closingPointWidth: 5,
              closingPointOutlineWidth: 2,
            },
          }),
          new TerraDrawRectangleMode({
            styles: {
              fillColor: '#c9572e',
              fillOpacity: 0.15,
              outlineColor: '#c9572e',
              outlineWidth: 2,
            },
          }),
          new TerraDrawCircleMode({
            styles: {
              fillColor: '#c9572e',
              fillOpacity: 0.15,
              outlineColor: '#c9572e',
              outlineWidth: 2,
            },
          }),
          new TerraDrawSelectMode({
            flags: {
              polygon: {
                feature: {
                  draggable: true,
                  coordinates: {
                    midpoints: true,
                    draggable: true,
                    deletable: true,
                  },
                },
              },
              rectangle: {
                feature: {
                  draggable: true,
                  coordinates: {
                    midpoints: true,
                    draggable: true,
                    deletable: true,
                  },
                },
              },
              circle: {
                feature: {
                  draggable: true,
                  coordinates: {
                    midpoints: true,
                    draggable: true,
                    deletable: true,
                  },
                },
              },
            },
          }),
          new TerraDrawRenderMode({
            modeName: 'static',
            styles: {
              polygonFillColor: '#c9572e',
              polygonFillOpacity: 0,
              polygonOutlineColor: '#c9572e',
              polygonOutlineWidth: 0,
            },
          }),
        ],
      });

      draw.start();
      draw.setMode(drawMode.value);
      drawRef.current = draw;

      if (siteBoundary.value) {
        restoreBoundaryToTerraDraw(draw, siteBoundary.value);
      }

      draw.on('change', (ids) => {
        if (isSyncingRef.current) return;
        const snapshot = draw.getSnapshot();
        const polygons = snapshot.filter(isValidPolygonFeature);
        if (polygons.length === 0) return;

        const changedIdSet = new Set(ids.map((id) => String(id)));
        const activePolygon =
          polygons.find((p) => changedIdSet.has(String(p.id))) ??
          polygons[polygons.length - 1];
        if (!activePolygon) return;

        const stalePolygons = polygons.filter((p) => p.id !== activePolygon.id);
        if (stalePolygons.length > 0) {
          isSyncingRef.current = true;
          try {
            draw.removeFeatures(
              stalePolygons
                .map((p) => p.id)
                .filter((id): id is string | number => id !== undefined),
            );
          } finally {
            isSyncingRef.current = false;
          }
        }

        const cleanFeature = toCleanPolygonFeature(activePolygon);
        isSyncingRef.current = true;
        try {
          setBoundary(cleanFeature);
          syncFallbackBoundaryLayer(targetMap, cleanFeature);
        } finally {
          isSyncingRef.current = false;
        }
      });

      draw.on('finish', (finishedId, context) => {
        if (isSyncingRef.current) return;
        const snapshot = draw.getSnapshot();
        const polygons = snapshot.filter(isValidPolygonFeature);
        const finishedPolygon =
          polygons.find((p) => String(p.id) === String(finishedId)) ??
          polygons[polygons.length - 1];

        if (!finishedPolygon) return;

        const stalePolygons = polygons.filter(
          (p) => p.id !== finishedPolygon.id,
        );
        const cleanFeature = toCleanPolygonFeature(finishedPolygon);
        isSyncingRef.current = true;
        try {
          if (stalePolygons.length > 0) {
            draw.removeFeatures(
              stalePolygons
                .map((p) => p.id)
                .filter((id): id is string | number => id !== undefined),
            );
          }
          setBoundary(cleanFeature);
          syncFallbackBoundaryLayer(targetMap, cleanFeature);

          // IMPORTANT: TerraDraw ALSO fires 'finish' when dragging a vertex/feature
          // inside 'select' mode (with context.action = 'dragCoordinate' | 'dragFeature' | 'insertMidpoint' | 'deleteCoordinate').
          // Only lock to 'static' when finishing a brand-new shape ('draw' action), NOT while editing in 'select' mode!
          if (context?.action === 'draw' && context?.mode !== 'select') {
            setDrawMode('static');
            if (draw.getMode() !== 'static') {
              draw.setMode('static');
            }
          }
        } finally {
          isSyncingRef.current = false;
        }
      });
    };

    // Set while a basemap `setStyle` is waiting for its `style.load`.
    let pendingStyleHandler: (() => void) | null = null;

    map.on('load', () => {
      applyStyleNavigationCamera(map, basemapStyle.value, false);
      updateScaleAndHud();
      // The saved basemap is hydrated asynchronously, so a style swap can already be
      // pending here. Starting TerraDraw now would add its sources to the outgoing
      // style; they get wiped when the new style lands and TerraDraw's queued render
      // then calls setData on a missing source. The pending handler inits it instead.
      if (!pendingStyleHandler) {
        initTerraDraw(map);
      }
    });

    map.on('move', updateScaleAndHud);
    map.on('zoom', updateScaleAndHud);
    map.on('pitch', updateScaleAndHud);
    map.on('rotate', updateScaleAndHud);

    map.on('moveend', () => {
      const center = map.getCenter();
      setViewport(
        Number(center.lng.toFixed(6)),
        Number(center.lat.toFixed(6)),
        Number(map.getZoom().toFixed(2)),
      );
    });

    map.on('mousemove', (e) => {
      cursorCoords.value = {
        lon: e.lngLat.lng,
        lat: e.lngLat.lat,
      };
      let height: number | null = null;
      if (map.getTerrain()) {
        try {
          height = trueElevation(map.queryTerrainElevation(e.lngLat), mapTerrainExaggeration.peek());
        } catch {
          height = null;
        }
      }
      cursorElevation.value = height;
    });

    const handleMouseLeave = () => {
      cursorCoords.value = null;
      cursorElevation.value = null;
    };
    container.addEventListener('mouseleave', handleMouseLeave);

    // =========================================================================
    // 3D CAD & Google Maps Navigation Controller
    // =========================================================================
    let isSpaceHeld = false;
    let activeGesture: NavGestureAction = 'none';
    let lastMouseX = 0;
    let lastMouseY = 0;

    const resolveGestureFromPointerEvent = (
      e: MouseEvent,
      styleIs3D: boolean,
    ): { action: NavGestureAction; label: string | null } => {
      // Space + Left Drag OR Middle Mouse Button (button === 1): Pan in both 2D and 3D
      if (
        (isSpaceHeld && e.button === 0) ||
        (e.button === 1 && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey)
      ) {
        return { action: 'pan', label: t('gesturePan') };
      }

      // 3D-only CAD camera shortcuts (disabled when in 2D Google Maps styles)
      if (!styleIs3D) {
        return { action: 'none', label: null };
      }

      // Zoom In / Out: Z + Drag OR Ctrl/Cmd + Alt + Drag OR Shift + Right Drag
      if (
        (heldKeys.has('z') && e.button === 0) ||
        ((e.ctrlKey || e.metaKey) && e.altKey && e.button === 0) ||
        (e.shiftKey && e.button === 2)
      ) {
        return { action: 'zoom', label: t('gestureZoom') };
      }

      // Pure Tilt (Pitch): T + Drag OR Shift + Alt + Drag OR Shift + Middle Drag
      if (
        (heldKeys.has('t') && e.button === 0) ||
        (e.shiftKey && e.altKey && e.button === 0) ||
        (e.shiftKey && e.button === 1)
      ) {
        return { action: 'tilt', label: t('gestureTilt') };
      }

      // Pure Rotate (Bearing): Ctrl/Cmd + Left Drag
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.button === 0) {
        return { action: 'rotate', label: t('gestureRotate') };
      }

      // 3D Orbit (Rotate + Tilt together): Alt/Option + Left Drag OR Right Drag (button === 2)
      if ((e.altKey && !e.shiftKey && !e.ctrlKey && e.button === 0) || e.button === 2) {
        return { action: 'orbit', label: t('gestureOrbit') };
      }

      // Shift + Left Drag in 3D static/navigate mode: Orbit (Tilt + Rotate) like SketchUp/Rhino
      if (e.shiftKey && !e.altKey && !e.ctrlKey && e.button === 0 && drawMode.value === 'static') {
        return { action: 'orbit', label: t('gestureOrbitShift') };
      }

      return { action: 'none', label: null };
    };

    const heldKeys = new Set<string>();

    const handleCaptureMouseDown = (e: MouseEvent) => {
      const styleIs3D = is3DBasemapStyle(basemapStyle.value);
      const { action, label } = resolveGestureFromPointerEvent(e, styleIs3D);
      if (action === 'none') return;

      // Intercept before TerraDraw or MapLibre boxZoom consumes the event
      e.stopPropagation();
      e.preventDefault();

      activeGesture = action;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      setActiveGestureLabel(label);

      const canvas = map.getCanvas();
      canvas.style.cursor =
        action === 'zoom'
          ? 'ns-resize'
          : action === 'tilt'
            ? 'ns-resize'
            : action === 'rotate'
              ? 'ew-resize'
              : 'grabbing';
    };

    const handleWindowMouseMove = (e: MouseEvent) => {
      if (activeGesture === 'none') return;
      e.preventDefault();

      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;

      if (dx === 0 && dy === 0) return;

      switch (activeGesture) {
        case 'pan': {
          map.panBy([-dx, -dy], { animate: false });
          break;
        }
        case 'orbit': {
          const nextBearing = map.getBearing() + dx * 0.45;
          const nextPitch = Math.max(
            0,
            Math.min(80, map.getPitch() - dy * 0.45),
          );
          map.jumpTo({ bearing: nextBearing, pitch: nextPitch });
          break;
        }
        case 'rotate': {
          const nextBearing = map.getBearing() + dx * 0.5;
          map.jumpTo({ bearing: nextBearing });
          break;
        }
        case 'tilt': {
          const nextPitch = Math.max(
            0,
            Math.min(80, map.getPitch() - dy * 0.5),
          );
          map.jumpTo({ pitch: nextPitch });
          break;
        }
        case 'zoom': {
          const nextZoom = Math.max(
            1,
            Math.min(22, map.getZoom() - dy * 0.015),
          );
          map.jumpTo({ zoom: nextZoom });
          break;
        }
      }
    };

    const handleWindowMouseUp = () => {
      if (activeGesture === 'none') return;
      activeGesture = 'none';
      setActiveGestureLabel(null);
      const canvas = map.getCanvas();
      canvas.style.cursor = isSpaceHeld ? 'grab' : '';
    };

    const handleContextMenu = (e: MouseEvent) => {
      // Prevent browser context menu when right-dragging in 3D mode
      if (is3DBasemapStyle(basemapStyle.value)) {
        e.preventDefault();
      }
    };

    container.addEventListener('mousedown', handleCaptureMouseDown, {
      capture: true,
    });
    container.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);

    // Keyboard shortcuts (Section 7.3 + 3D navigation modifiers)
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }

      const lowerKey = e.key.toLowerCase();
      heldKeys.add(lowerKey);

      if (e.code === 'Space') {
        if (!isSpaceHeld) {
          isSpaceHeld = true;
          map.getCanvas().style.cursor = 'grab';
          setActiveGestureLabel('Pan Mode (Hold Space + Drag)');
        }
        e.preventDefault();
        return;
      }

      if (is3DBasemapStyle(basemapStyle.value)) {
        if (lowerKey === 't' && !e.metaKey && !e.ctrlKey) {
          setActiveGestureLabel('3D Tilt Mode (Hold T + Drag Up/Down)');
          return;
        }
        if (lowerKey === 'z' && !e.metaKey && !e.ctrlKey) {
          setActiveGestureLabel('3D Zoom Mode (Hold Z + Drag Up/Down)');
          return;
        }
        if (e.key === 'Alt') {
          setActiveGestureLabel('3D Orbit Mode (Hold Alt + Drag)');
          return;
        }
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      switch (e.key) {
        case 'r':
        case 'R':
          e.preventDefault();
          setDrawMode('rectangle');
          break;
        case 'c':
        case 'C':
          e.preventDefault();
          setDrawMode('circle');
          break;
        case 'p':
        case 'P':
          e.preventDefault();
          setDrawMode('polygon');
          break;
        case 's':
        case 'S':
          e.preventDefault();
          setDrawMode('select');
          break;
        case 'n':
        case 'N':
          // Reset camera North-up / flat (or default 3D angle)
          e.preventDefault();
          map.easeTo({
            bearing: 0,
            pitch: is3DBasemapStyle(basemapStyle.value) ? 45 : 0,
            duration: 450,
          });
          break;
        case 'Escape':
          e.preventDefault();
          setDrawMode('static');
          break;
        case 'Delete':
        case 'Backspace':
          e.preventDefault();
          clearBoundary();
          break;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const lowerKey = e.key.toLowerCase();
      heldKeys.delete(lowerKey);

      if (e.code === 'Space') {
        isSpaceHeld = false;
        if (activeGesture === 'none') {
          map.getCanvas().style.cursor = '';
          setActiveGestureLabel(null);
        }
      } else if (
        (lowerKey === 't' || lowerKey === 'z' || e.key === 'Alt') &&
        activeGesture === 'none'
      ) {
        setActiveGestureLabel(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    // Double-click inside the site boundary unlocks Select/Edit mode.
    // Single-click clearly outside the site boundary (> 18 px away from any vertex) locks it back to 'static'.
    let pointerDownPos: { x: number; y: number } | null = null;
    const handlePointerDownForLock = (e: maplibregl.MapMouseEvent) => {
      pointerDownPos = { x: e.point.x, y: e.point.y };
    };

    const handleDblClick = (e: maplibregl.MapMouseEvent) => {
      const currentBoundary = siteBoundary.value;
      if (!currentBoundary || drawMode.value !== 'static') return;
      // A double-click ends a sketch note; it does not unlock the site outline.
      if (sketchTool.peek() !== 'none') return;
      // A double-click finishes the footprint of a new building; it does not unlock the site outline.
      if (buildingDraw.peek()) return;

      const { lng, lat } = e.lngLat;
      if (isPointInsidePolygon(lng, lat, currentBoundary.geometry)) {
        // Prevent MapLibre's default double-click zoom when unlocking the boundary
        e.preventDefault();
        setDrawMode('select');
        const draw = drawRef.current;
        if (draw && draw.enabled) {
          if (draw.getMode() !== 'select') {
            draw.setMode('select');
          }
          const poly = draw
            .getSnapshot()
            .find((f) => f.geometry.type === 'Polygon');
          if (poly?.id !== undefined) {
            try {
              draw.selectFeature(poly.id);
            } catch {
              // Optional
            }
          }
        }
      }
    };

    const handleMapClick = (e: maplibregl.MapMouseEvent) => {
      const currentBoundary = siteBoundary.value;
      if (!currentBoundary || drawMode.value !== 'select') return;

      // Ignore if the user was dragging a vertex or panning (> 5 px movement)
      if (pointerDownPos) {
        const moveDist = Math.hypot(
          e.point.x - pointerDownPos.x,
          e.point.y - pointerDownPos.y,
        );
        if (moveDist > 5) return;
      }

      const { lng, lat } = e.lngLat;
      if (isPointInsidePolygon(lng, lat, currentBoundary.geometry)) {
        return;
      }

      // Also check if the click was near any boundary vertex (within 20 px) so clicking a vertex never locks
      const outerRing = currentBoundary.geometry.coordinates[0] ?? [];
      for (const coord of outerRing) {
        const pt = map.project([coord[0] ?? 0, coord[1] ?? 0]);
        if (Math.hypot(pt.x - e.point.x, pt.y - e.point.y) <= 20) {
          return;
        }
      }

      // Genuine click outside the boundary -> lock back to 'static'
      setDrawMode('static');
    };

    map.on('mousedown', handlePointerDownForLock);
    map.on('dblclick', handleDblClick);
    map.on('click', handleMapClick);

    const detachBuildingInteractions = attachBuildingInteractions(map);
    const detachPlaceInteractions = attachPlaceInteractions(map);
    const detachSectionLayers = attachSectionLayers(map);
    const detachSketchLayers = attachSketchLayers(map);
    const detachModelMarkers = attachModelMarkers(map);
    const detachBuildingDraw = attachBuildingDraw(map);
    const detachMapTerrain = attachMapTerrain(map);

    // Reactive signal effects
    const disposeSatelliteLayerEffect = effect(() => {
      syncSatelliteMapLayer(
        map,
        satelliteVisible.value,
        satelliteProvider.value,
      );
    });

    const disposeSiteLayersEffect = effect(() => {
      const currentModel = siteModel.value;
      const currentVisibility = layerVisibility.value;
      const currentSelectedId = selectedBuildingId.value;
      syncSiteModelLayers(
        map,
        currentModel,
        currentVisibility,
        currentSelectedId,
      );
    });

    // The layer list's order is the draw order: re-sort the map whenever it changes.
    const disposeLayerOrderEffect = effect(() => {
      void layerOrder.value;
      void tileOrder.value;
      enforceGravityMapLayerOrder(map);
    });

    // Map-tile sub-layers (v0.9.0): added the first time they are switched on.
    const disposeTileLayersEffect = effect(() => {
      if (syncTileLayers(map, tileLooks.value)) enforceGravityMapLayerOrder(map);
    });

    // Facilities, businesses and utilities (v0.10.0): fetched for the site once a row is on.
    const disposePlacesWatch = watchPlaces();
    const disposePlacesEffect = effect(() => {
      const data = placesData.value;
      const looks = tileLooks.value;
      syncPlacesSource(map, data);
      if (syncTileLayers(map, looks)) enforceGravityMapLayerOrder(map);
      void ensurePlaceIcons(map).then((added) => {
        if (added && syncTileLayers(map, tileLooks.peek())) enforceGravityMapLayerOrder(map);
      });
    });

    // Satellite layers (v0.13.0, v0.15.0): image layers, read in the data worker when their row is on.
    const disposeRasterLayersEffect = effect(() => {
      syncRasterOverlay(map, 'land-cover', landCoverVisible.value ? landCoverData.value : null);
      syncRasterOverlay(map, 'ndvi', ndviVisible.value ? ndviData.value : null);
      syncRasterOverlay(
        map,
        'surface-temp',
        surfaceTempVisible.value ? surfaceTempData.value : null,
      );
      enforceGravityMapLayerOrder(map);
    });

    const disposeTerrainLayersEffect = effect(() => {
      syncTerrainMapLayers(map, {
        hillshadeVisible: hillshadeVisible.value,
        contoursVisible: contoursVisible.value,
        slopeOverlayVisible: slopeOverlayVisible.value,
        terrainResult: terrainResult.value,
      });
    });

    const disposeAnalysisLayersEffect = effect(() => {
      syncAnalysisMapLayers(map, {
        shadowsVisible: shadowsVisible.value,
        sunHoursVisible: sunHoursVisible.value,
        sunPathOverlayVisible: sunPathOverlayVisible.value,
        sunAnalysis: sunAnalysisResult.value,
        sunHoursBands: sunHoursBands.value,
        sunPathDiagram: sunPathDiagram.value,
        origin: siteModel.value?.origin ?? null,
        ...overlayLayerOptions(),
      });
    });

    const disposeDrawModeEffect = effect(() => {
      const mode = drawMode.value;
      const draw = drawRef.current;
      if (draw && draw.enabled && draw.getMode() !== mode) {
        try {
          draw.setMode(mode);
          if (mode === 'select') {
            const poly = draw
              .getSnapshot()
              .find((f) => f.geometry.type === 'Polygon');
            if (poly?.id !== undefined) {
              try {
                draw.selectFeature(poly.id);
              } catch {
                // Optional
              }
            }
          }
        } catch {
          // Ignore mode transition errors while initializing
        }
      }
    });

    const disposeBoundaryEffect = effect(() => {
      const currentBoundary = siteBoundary.value;
      const hasLoadedContext = siteModel.value !== null;
      const currentMode = drawMode.value;
      void currentMode;
      syncFallbackBoundaryLayer(map, currentBoundary, hasLoadedContext);

      const draw = drawRef.current;
      if (!draw || !draw.enabled || isSyncingRef.current) return;

      const polygons = draw
        .getSnapshot()
        .filter((f) => f.geometry.type === 'Polygon');

      if (currentBoundary === null) {
        if (polygons.length > 0) {
          isSyncingRef.current = true;
          try {
            draw.clear();
          } finally {
            isSyncingRef.current = false;
          }
        }
      } else if (polygons.length === 0) {
        restoreBoundaryToTerraDraw(draw, currentBoundary);
      } else {
        // The boundary was changed from outside the drawing tools (Undo, Redo or an opened
        // project): draw the new shape. Edits made with the tools set the same shape, so skip.
        const drawn = polygons[0]?.geometry as GeoJSON.Polygon | undefined;
        if (
          drawn &&
          !samePolygonShape(drawn.coordinates, currentBoundary.geometry.coordinates)
        ) {
          isSyncingRef.current = true;
          try {
            draw.clear();
          } finally {
            isSyncingRef.current = false;
          }
          restoreBoundaryToTerraDraw(draw, currentBoundary);
        }
      }
    });

    const disposeFlyToEffect = effect(() => {
      const target = flyToTarget.value;
      if (!target || target.timestamp === lastFlyTimestampRef.current) return;
      lastFlyTimestampRef.current = target.timestamp;

      if (target.bbox) {
        map.fitBounds(target.bbox, {
          padding: 60,
          maxZoom: 17,
          duration: 1200,
        });
      } else {
        map.flyTo({
          center: [target.lon, target.lat],
          zoom: target.zoom ?? 16,
          duration: 1200,
        });
      }
    });

    const disposeBasemapEffect = effect(() => {
      const nextStyle = basemapStyle.value;
      const nextIs3D = is3DBasemapStyle(nextStyle);
      setIs3DMode(nextIs3D);

      if (nextStyle === appliedStyleRef.current) return;
      appliedStyleRef.current = nextStyle;

      if (pendingStyleHandler) {
        map.off('style.load', pendingStyleHandler);
        pendingStyleHandler = null;
      }

      if (drawRef.current) {
        try {
          if (drawRef.current.enabled) {
            drawRef.current.stop();
          }
        } catch {
          // Ignore stop errors before setStyle
        }
        drawRef.current = null;
      }

      map.setStyle(getBasemapStyleSpec(nextStyle));
      applyStyleNavigationCamera(map, nextStyle, true);

      const onNewStyleLoad = () => {
        pendingStyleHandler = null;
        initTerraDraw(map);
      };

      if (map.isStyleLoaded() && nextStyle === 'none') {
        initTerraDraw(map);
      } else {
        pendingStyleHandler = onNewStyleLoad;
        map.once('style.load', onNewStyleLoad);
      }
    });

    return () => {
      map.off('mousedown', handlePointerDownForLock);
      map.off('dblclick', handleDblClick);
      map.off('click', handleMapClick);
      detachBuildingInteractions();
      disposeSatelliteLayerEffect();
      disposeSiteLayersEffect();
      disposeLayerOrderEffect();
      disposeTileLayersEffect();
      disposePlacesEffect();
      disposePlacesWatch();
      detachPlaceInteractions();
      detachSectionLayers();
      detachSketchLayers();
      detachModelMarkers();
      detachBuildingDraw();
      detachMapTerrain();
      setActiveMap(null);
      disposeTerrainLayersEffect();
      disposeRasterLayersEffect();
      disposeAnalysisLayersEffect();
      disposeDrawModeEffect();
      disposeBoundaryEffect();
      disposeFlyToEffect();
      disposeBasemapEffect();
      if (pendingStyleHandler) {
        map.off('style.load', pendingStyleHandler);
      }
      container.removeEventListener('mousedown', handleCaptureMouseDown, {
        capture: true,
      });
      container.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      container.removeEventListener('mouseleave', handleMouseLeave);

      if (drawRef.current) {
        try {
          if (drawRef.current.enabled) {
            drawRef.current.stop();
          }
        } catch {
          // Ignore cleanup errors
        }
        drawRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
  }, []);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        position: 'relative',
      }}
    >
      <div
        ref={containerRef}
        class="map-canvas"
        data-testid="map-canvas"
        aria-label={t('mapRegionLabel')}
        style={{ width: '100%', height: '100%', position: 'relative' }}
      />

      <BuildingHoverTooltip />
      <CanvasOverlays
        cameraBearing={cameraHud.bearing}
        onResetNorth={() => {
          const map = mapRef.current;
          if (!map) return;
          map.easeTo({
            bearing: 0,
            pitch: is3DBasemapStyle(basemapStyle.value) ? 45 : 0,
            duration: 450,
          });
        }}
      />

      {/* Navigation Mode Pill & 3D Camera Shortcuts HUD */}
      <div
        data-testid="nav-shortcuts-hud"
        style={{
          position: 'absolute',
          left: '12px',
          // Sits on the row above MapLibre's attribution (which spans most of
          // the bottom edge at 1280px) and left of the canvas scale bar (QA A4).
          bottom: '52px',
          zIndex: 10,
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          pointerEvents: 'none',
          maxWidth: 'min(520px, calc(100% - 300px))',
        }}
      >
        {activeGestureLabel && (
          <div
            style={{
              alignSelf: 'flex-start',
              padding: '5px 10px',
              borderRadius: '6px',
              background: 'var(--map-card-fg)',
              color: 'var(--map-card)',
              fontSize: '12px',
              fontWeight: 500,
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.18)',
            }}
          >
            {activeGestureLabel}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            // Single line so its height is fixed and the mini wind rose can sit
            // directly above it (QA A4); overflow is clipped, not wrapped.
            flexWrap: 'nowrap',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            gap: '8px',
            padding: '4px 8px',
            borderRadius: '6px',
            background: 'var(--map-card)',
            boxShadow: 'var(--shadow-page)',
            fontSize: '11px',
            color: 'var(--map-card-fg)',
            backdropFilter: 'blur(6px)',
          }}
        >
          <span
            style={{
              fontWeight: 500,
              color: 'var(--map-card-fg)',
            }}
          >
            {is3DMode ? t('nav3DTitle') : t('nav2DTitle')}
          </span>

          <span style={{ color: 'var(--map-card-muted)' }}>|</span>

          {is3DMode ? (
            <>
              <span>
                <kbd class="mono">Alt+Drag</kbd> / <kbd class="mono">Right-Drag</kbd> {t('navOrbit')}
              </span>
              <span>
                <kbd class="mono">T+Drag</kbd> {t('navTilt')} ({cameraHud.pitch}°)
              </span>
              <span>
                <kbd class="mono">Ctrl+Drag</kbd> {t('navRotate')} ({cameraHud.bearing}°)
              </span>
              <span>
                <kbd class="mono">Z+Drag</kbd> {t('navZoom')}
              </span>
              <span>
                <kbd class="mono">Space+Drag</kbd> {t('navPan')}
              </span>
              <span>
                <kbd class="mono">N</kbd> {t('resetNorth')}
              </span>
            </>
          ) : (
            <>
              <span>
                <kbd class="mono">Left-Drag</kbd> / <kbd class="mono">Space+Drag</kbd> {t('navPan')}
              </span>
              <span>
                <kbd class="mono">{t('kbdScroll')}</kbd> / <kbd class="mono">{t('kbdDoubleClick')}</kbd> {t('navZoom')}
              </span>
              <span style={{ color: 'var(--map-card-muted)' }}>
                {t('nav3DHint')}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
