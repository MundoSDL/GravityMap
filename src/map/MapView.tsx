// src/map/MapView.tsx
import { useEffect, useRef } from 'preact/hooks';
import { effect } from '@preact/signals';
import maplibregl from 'maplibre-gl';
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
import { getBasemapStyleSpec } from './basemaps';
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

  let chosenMeters = 100; // default 100 m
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
  feature: GeoJSONStoreFeatures | GeoJSON.Feature
): feature is GeoJSON.Feature<GeoJSON.Polygon> {
  if (feature.geometry.type !== 'Polygon') return false;
  const coords = feature.geometry.coordinates;
  if (!Array.isArray(coords) || coords.length === 0) return false;
  const outerRing = coords[0];
  return Array.isArray(outerRing) && outerRing.length >= 4;
}

function toCleanPolygonFeature(
  feature: GeoJSONStoreFeatures
): GeoJSON.Feature<GeoJSON.Polygon> {
  const geometry = feature.geometry as GeoJSON.Polygon;
  const modeProp =
    typeof feature.properties?.mode === 'string'
      ? feature.properties.mode
      : 'polygon';
  return {
    type: 'Feature',
    id: feature.id,
    properties: {
      mode: modeProp,
    },
    geometry: {
      type: 'Polygon',
      coordinates: geometry.coordinates.map((ring) =>
        ring.map((pos) => [pos[0] ?? 0, pos[1] ?? 0])
      ),
    },
  };
}

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const isSyncingRef = useRef<boolean>(false);
  const appliedStyleRef = useRef<BasemapStyleId>(basemapStyle.value);
  const lastFlyTimestampRef = useRef<number>(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initialViewport = mapViewport.value;
    const initialStyleId = basemapStyle.value;
    appliedStyleRef.current = initialStyleId;

    const map = new maplibregl.Map({
      container,
      style: getBasemapStyleSpec(initialStyleId),
      center: [initialViewport.lon, initialViewport.lat],
      zoom: initialViewport.zoom,
      attributionControl: false,
    });
    mapRef.current = map;

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: true, showZoom: true }),
      'top-right'
    );
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const updateScale = () => {
      const center = map.getCenter();
      const zoom = map.getZoom();
      scaleBarInfo.value = computeScaleBar(center.lat, zoom);
    };

    const restoreBoundaryToTerraDraw = (
      draw: TerraDraw,
      boundary: GeoJSON.Feature<GeoJSON.Polygon>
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

      const featureToAdd: GeoJSONStoreFeatures = {
        type: 'Feature',
        id: featureId,
        properties: {
          mode: 'polygon',
        },
        geometry: {
          type: 'Polygon',
          coordinates: boundary.geometry.coordinates,
        },
      };

      isSyncingRef.current = true;
      try {
        draw.addFeatures([featureToAdd]);
      } catch {
        // Ignore validation error if geometry is degenerate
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

      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map: targetMap }),
        modes: [
          new TerraDrawPolygonMode({
            editable: true,
            styles: {
              fillColor: '#1d4ed8',
              fillOpacity: 0.15,
              outlineColor: '#1d4ed8',
              outlineWidth: 2,
              closingPointColor: '#ffffff',
              closingPointOutlineColor: '#1d4ed8',
              closingPointWidth: 5,
              closingPointOutlineWidth: 2,
            },
          }),
          new TerraDrawRectangleMode({
            styles: {
              fillColor: '#1d4ed8',
              fillOpacity: 0.15,
              outlineColor: '#1d4ed8',
              outlineWidth: 2,
            },
          }),
          new TerraDrawCircleMode({
            styles: {
              fillColor: '#1d4ed8',
              fillOpacity: 0.15,
              outlineColor: '#1d4ed8',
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
              polygonFillColor: '#1d4ed8',
              polygonFillOpacity: 0.15,
              polygonOutlineColor: '#1d4ed8',
              polygonOutlineWidth: 2,
            },
          }),
        ],
      });

      draw.start();
      draw.setMode(drawMode.value);
      drawRef.current = draw;

      // Restore existing site boundary if already present in store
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

        // Enforce single site boundary semantics: remove older boundary polygons
        const stalePolygons = polygons.filter((p) => p.id !== activePolygon.id);
        if (stalePolygons.length > 0) {
          isSyncingRef.current = true;
          try {
            draw.removeFeatures(
              stalePolygons
                .map((p) => p.id)
                .filter((id): id is string | number => id !== undefined)
            );
          } finally {
            isSyncingRef.current = false;
          }
        }

        isSyncingRef.current = true;
        try {
          setBoundary(toCleanPolygonFeature(activePolygon));
        } finally {
          isSyncingRef.current = false;
        }
      });

      draw.on('finish', (finishedId) => {
        if (isSyncingRef.current) return;
        const snapshot = draw.getSnapshot();
        const polygons = snapshot.filter(isValidPolygonFeature);
        const finishedPolygon =
          polygons.find((p) => String(p.id) === String(finishedId)) ??
          polygons[polygons.length - 1];

        if (!finishedPolygon) return;

        const stalePolygons = polygons.filter((p) => p.id !== finishedPolygon.id);
        isSyncingRef.current = true;
        try {
          if (stalePolygons.length > 0) {
            draw.removeFeatures(
              stalePolygons
                .map((p) => p.id)
                .filter((id): id is string | number => id !== undefined)
            );
          }
          setBoundary(toCleanPolygonFeature(finishedPolygon));
          setDrawMode('select');
          if (draw.getMode() !== 'select') {
            draw.setMode('select');
          }
          if (finishedPolygon.id !== undefined) {
            try {
              draw.selectFeature(finishedPolygon.id);
            } catch {
              // Selecting feature is optional if mode does not support it
            }
          }
        } finally {
          isSyncingRef.current = false;
        }
      });
    };

    map.on('load', () => {
      updateScale();
      initTerraDraw(map);
    });

    map.on('move', updateScale);
    map.on('zoom', updateScale);

    map.on('moveend', () => {
      const center = map.getCenter();
      setViewport(
        Number(center.lng.toFixed(6)),
        Number(center.lat.toFixed(6)),
        Number(map.getZoom().toFixed(2))
      );
    });

    map.on('mousemove', (e) => {
      cursorCoords.value = {
        lon: e.lngLat.lng,
        lat: e.lngLat.lat,
      };
    });

    const handleMouseLeave = () => {
      cursorCoords.value = null;
    };
    container.addEventListener('mouseleave', handleMouseLeave);

    // Keyboard shortcuts (Section 7.3)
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
    window.addEventListener('keydown', handleKeyDown);

    // Reactive signal effects
    const disposeDrawModeEffect = effect(() => {
      const mode = drawMode.value;
      const draw = drawRef.current;
      if (draw && draw.enabled && draw.getMode() !== mode) {
        try {
          draw.setMode(mode);
        } catch {
          // Ignore mode transition errors while initializing
        }
      }
    });

    const disposeBoundaryEffect = effect(() => {
      const currentBoundary = siteBoundary.value;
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
      if (nextStyle === appliedStyleRef.current) return;
      appliedStyleRef.current = nextStyle;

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

      const onStyleReady = () => {
        if (!drawRef.current && map.isStyleLoaded()) {
          map.off('styledata', onStyleReady);
          initTerraDraw(map);
        }
      };

      map.once('style.load', () => {
        map.off('styledata', onStyleReady);
        if (!drawRef.current) {
          initTerraDraw(map);
        }
      });
      map.on('styledata', onStyleReady);

      map.setStyle(getBasemapStyleSpec(nextStyle));
    });

    return () => {
      disposeDrawModeEffect();
      disposeBoundaryEffect();
      disposeFlyToEffect();
      disposeBasemapEffect();
      window.removeEventListener('keydown', handleKeyDown);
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
      ref={containerRef}
      class="map-canvas"
      data-testid="map-canvas"
      aria-label="Interactive 2D Site Map"
      style={{ width: '100%', height: '100%', position: 'relative' }}
    />
  );
}
