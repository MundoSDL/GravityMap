// src/three/ThreeView.tsx
import { effect, untracked } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Camera, Compass, Eye, Layers, Sparkles } from 'lucide-preact';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ContourProps } from '../analysis/terrain';
import {
  shadowsVisible,
  solarPosition,
  sunAnalysisResult,
  sunDateIso,
  sunHoursBands,
  sunTimeMinutes,
  windRoseResult,
  windSeason,
} from '../data/analysis-loader';
import {
  hoveredBuilding,
  layerVisibility,
  selectedBuildingId,
  siteModel,
} from '../data/site-loader';
import { contourInterval, contoursVisible } from '../data/terrain-loader';
import { RoofColorsToggle } from '../ui/RoofColorsToggle';
import { mixHex, ROOF_TINT_WEIGHT } from '../analysis/roof-color';
import { roofColors, roofColorsOn } from '../state/roof-colors';
import { currentLocale, t, type TranslationKey } from '../i18n/index';
import { formatJtmCoords, isLocationInJordan } from '../geo/jordan';
import { wgs84ToLocalMeters } from '../geo/projection';
import type { BuildingProps, SiteModel } from '../model/types';
import {
  applyExplodeSnapshot,
  explodeActive,
  explodeGap,
  explodeMode,
  hiddenPlates,
  plateLabels,
  plateOrder,
  reliefFactor,
  snapshotExplode,
  stackDiagrams,
} from '../state/explode';
import { projectName } from '../state/project';
import {
  activeViewPreset,
  cameraReadable,
  cameraReader,
  cameraRequest,
  cameraThumbnail,
  requestPreset,
  viewsPngExporter,
  type SavedView,
} from '../state/views';

import { computeSolarAtmosphere } from '../style/solar-lighting';
import { activeStylePreset, solarAtmosphereEnabled } from '../style/state';
import { isoCutFrame } from '../analysis/section-profile';
import { crossingPair, isoCutOn, isoCutQuarter, sectionLines } from '../state/sections';
import { sectionScene } from '../ui/section-tab';
import { studyTab } from '../ui/workspace-state';
import { buildSketchesGroup } from './sketch-scene';
import { sketches, sketchesVisible } from '../state/sketches';
import { buildIsoCutFaces, isoClipPlanes, quarterOf } from './iso-cut';
import { BuildingHoverTooltip } from '../ui/BuildingInspector';
import { buildUserModelsGroup } from './user-models-scene';
import {
  buildAllSiteBuildingMeshes,
  buildDrapedRoadRibbonMeshes,
  buildTerrainMeshData,
  sampleTerrainElevationAtLocalXY,
  type ExtractedBuildingMeshData,
  type TerrainMeshData,
} from './meshes';
import { presetPose, type CameraPose, type SceneFrame } from './camera-presets';
import type { LocalRect } from './explode-plates';
import { buildExplodeStack, type PlateAnchor } from './explode-scene';
import {
  active3DFacadeMode,
  getOrCreateProceduralTextures,
  setActive3DFacadeMode,
  type FacadeStyleMode,
} from './textures';

const SEASON_LABEL: Record<string, TranslationKey> = {
  annual: 'seasonAnnual',
  DJF: 'seasonDjf',
  MAM: 'seasonMam',
  JJA: 'seasonJja',
  SON: 'seasonSon',
};

interface PickableBuildingEntry {
  mesh: THREE.Mesh;
  outline: THREE.LineSegments;
  data: ExtractedBuildingMeshData;
}

const FACADE_MODE_OPTIONS: Array<{
  id: FacadeStyleMode;
  label: TranslationKey;
  shortLabel: TranslationKey;
}> = [
  {
    id: 'textured-limestone',
    label: 'facadeLimestone',
    shortLabel: 'facadeLimestoneShort',
  },
  {
    id: 'textured-modern',
    label: 'facadeModern',
    shortLabel: 'facadeModernShort',
  },
  {
    id: 'clay',
    label: 'facadeClay',
    shortLabel: 'facadeClayShort',
  },
  {
    id: 'wireframe',
    label: 'facadeWireframe',
    shortLabel: 'facadeWireframe',
  },
];

function createBufferGeometryFromMeshData(data: {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
  geom.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const maybeMesh = obj as THREE.Mesh;
    if (maybeMesh.geometry) {
      maybeMesh.geometry.dispose();
    }
    if (maybeMesh.material) {
      if (Array.isArray(maybeMesh.material)) {
        for (const m of maybeMesh.material) {
          m.dispose();
        }
      } else {
        maybeMesh.material.dispose();
      }
    }
  });
}

/**
 * Interactive Three.js 3D Architectural Site Model Viewport.
 *
 * Features:
 * - Extruded 3D buildings sitting on the 3D Terrarium DEM terrain mesh (`worldGroup.rotation.x = -Math.PI / 2`
 *   so metric CAD coordinates `(+X East, +Y North, +Z Up)` match Rhino, AutoCAD, SketchUp, and STL directly).
 * - Context buildings in the +100 m buffer rendered in a lighter architectural tone than site buildings.
 * - Draped 3D road ribbons, site boundary outline, and 3D elevation contour lines.
 * - Material Mode Switcher HUD (`Jordanian Limestone`, `Modern Glass & Concrete`, `Architectural Clay`, `Wireframe`).
 * - Real-time `DirectionalLight` with `2048×2048` `PCFSoftShadowMap` driven by `solarPosition` and tinted with
 *   `computeSolarAtmosphere(altitude_deg, bearing_deg)`.
 * - Raycast hover tooltip and click selection synced with `selectedBuildingId` (`BuildingInspectorCard`).
 * - `2×` and `4×` high-resolution architectural PNG screenshot export.
 */
export function ThreeView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  /** The camera being rendered: the perspective one, or the orthographic one for axonometric. */
  const cameraRef = useRef<THREE.PerspectiveCamera | THREE.OrthographicCamera | null>(null);
  const perspCameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const orthoCameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const orthoHalfHeightRef = useRef(300);
  const sceneFrameRef = useRef<SceneFrame | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const sunLightRef = useRef<THREE.DirectionalLight | null>(null);
  const ambientLightRef = useRef<THREE.HemisphereLight | null>(null);
  const worldGroupRef = useRef<THREE.Group | null>(null);
  const pickableBuildingsRef = useRef<Map<string, PickableBuildingEntry>>(
    new Map(),
  );
  const pickableMeshesArrayRef = useRef<THREE.Object3D[]>([]);
  const lastCenteredModelIdRef = useRef<string | null>(null);
  /** The loaded area's extent in local metres (for the exploded plates). */
  const terrainRectRef = useRef<LocalRect | null>(null);
  const terrainDataRef = useRef<TerrainMeshData | null>(null);
  /** The exploded stack's plates, for the labels beside it. */
  const anchorsRef = useRef<PlateAnchor[]>([]);
  const stackBoundsRef = useRef<THREE.Box3 | null>(null);
  /** The camera before the plates opened, to go back to when they close. */
  const prePoseRef = useRef<CameraPose | null>(null);
  const fitKeyRef = useRef('');
  const labelSvgRef = useRef<SVGSVGElement | null>(null);

  const [isExportingPng, setIsExportingPng] = useState<2 | 4 | null>(null);
  const [buildingStats, setBuildingStats] = useState<{
    siteCount: number;
    contextCount: number;
    reliefM: number;
  }>({ siteCount: 0, contextCount: 0, reliefM: 0 });

  const model = siteModel.value;
  const currentFacadeMode = active3DFacadeMode.value;
  const solPos = solarPosition.value;
  const sunAnalysis = sunAnalysisResult.value;
  const isJordanSite = model
    ? isLocationInJordan(model.origin.lat, model.origin.lon)
    : false;
  const jtmLabel =
    model && isJordanSite
      ? formatJtmCoords(model.origin.lon, model.origin.lat)
      : null;

  /** Sets the aspect ratio on both cameras (the orthographic one keeps its visible height). */
  function setCameraAspect(aspect: number): void {
    const persp = perspCameraRef.current;
    if (persp) {
      persp.aspect = aspect;
      persp.updateProjectionMatrix();
    }
    const ortho = orthoCameraRef.current;
    if (ortho) {
      const hh = orthoHalfHeightRef.current;
      ortho.left = -hh * aspect;
      ortho.right = hh * aspect;
      ortho.top = hh;
      ortho.bottom = -hh;
      ortho.updateProjectionMatrix();
    }
  }

  /** Moves the camera to a pose, switching between perspective and orthographic as needed. */
  function applyCameraPose(pose: CameraPose): void {
    const controls = controlsRef.current;
    const container = containerRef.current;
    const cam =
      pose.projection === 'orthographic' ? orthoCameraRef.current : perspCameraRef.current;
    if (!controls || !cam) return;
    if (pose.projection === 'orthographic') {
      orthoHalfHeightRef.current = Math.max(10, pose.halfHeight);
      (cam as THREE.OrthographicCamera).zoom = pose.zoom;
    } else {
      (cam as THREE.PerspectiveCamera).fov = pose.fovDeg;
    }
    cameraRef.current = cam;
    controls.object = cam;
    cam.position.set(...pose.position);
    controls.target.set(...pose.target);
    const w = Math.max(320, container?.clientWidth || 800);
    const h = Math.max(240, container?.clientHeight || 600);
    setCameraAspect(w / h);
    controls.update();
  }

  /** The camera as it is now, for saving a view. */
  function readCameraPose(): CameraPose | null {
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    if (!cam || !controls) return null;
    const round = (v: number) => Math.round(v * 100) / 100;
    const ortho = cam instanceof THREE.OrthographicCamera;
    return {
      projection: ortho ? 'orthographic' : 'perspective',
      position: [round(cam.position.x), round(cam.position.y), round(cam.position.z)],
      target: [round(controls.target.x), round(controls.target.y), round(controls.target.z)],
      fovDeg: ortho ? 42 : (cam as THREE.PerspectiveCamera).fov,
      halfHeight: ortho ? round(orthoHalfHeightRef.current) : 0,
      zoom: ortho ? round((cam as THREE.OrthographicCamera).zoom) : 1,
    };
  }

  const appliedRequestRef = useRef(0);

  /** Applies the latest preset or saved view asked for in the Views tab, once a site is framed. */
  function applyPendingCameraRequest(): void {
    const req = cameraRequest.peek();
    const frame = sceneFrameRef.current;
    if (!req || req.n === appliedRequestRef.current || !frame || !controlsRef.current) return;
    appliedRequestRef.current = req.n;
    if (req.kind === 'preset' && explodeActive.peek() && stackBoundsRef.current) {
      // A preset while the plates are open: its direction, framed on the stack.
      applyCameraPose(presetPose(req.preset, frame));
      fitStack();
      return;
    }
    applyCameraPose(req.kind === 'preset' ? presetPose(req.preset, frame) : req.view.pose);
  }

  /**
   * Frames the exploded stack: centres it in the free space right of the labels and zooms so
   * every plate fits, keeping the camera's direction.
   */
  function fitStack(): void {
    const cam = cameraRef.current;
    const controls = controlsRef.current;
    const container = containerRef.current;
    const box = stackBoundsRef.current;
    if (!cam || !controls || !container || !box) return;
    const W = Math.max(320, container.clientWidth || 800);
    const H = Math.max(240, container.clientHeight || 600);
    const labelPx = plateLabels.peek() ? 190 : 32;
    const pad = 28;
    // Room for the buttons along the top and the hint at the bottom.
    const topPx = 72;
    const bottomPx = 56;
    const availW = Math.max(120, W - labelPx - pad);
    const availH = Math.max(120, H - topPx - bottomPx);

    cam.updateMatrixWorld();
    const inv = cam.matrixWorldInverse;
    const corners: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
    const view = corners.map((c) => c.clone().applyMatrix4(inv));
    const xs = view.map((v) => v.x);
    const ys = view.map((v) => v.y);
    const extX = Math.max(1, Math.max(...xs) - Math.min(...xs));
    const extY = Math.max(1, Math.max(...ys) - Math.min(...ys));
    const midX = (Math.max(...xs) + Math.min(...xs)) / 2;
    const midY = (Math.max(...ys) + Math.min(...ys)) / 2;
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);

    // World units per pixel that make the stack fit the free space.
    const perPx = Math.max(extX / availW, extY / availH);
    // Put the stack's middle at the middle of the free space, not of the whole view.
    const shiftPx = (labelPx - pad) / 2;
    const shiftUpPx = (bottomPx - topPx) / 2;
    const move = right
      .clone()
      .multiplyScalar(midX - shiftPx * perPx)
      .add(up.clone().multiplyScalar(midY - shiftUpPx * perPx));
    cam.position.add(move);
    controls.target.add(move);

    if (cam instanceof THREE.OrthographicCamera) {
      cam.zoom = (2 * orthoHalfHeightRef.current) / H / perPx;
      cam.updateProjectionMatrix();
    } else {
      // At the target's distance one pixel covers 2·d·tan(fov/2)/H.
      const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      const want = (perPx * H) / (2 * tan);
      const offset = cam.position.clone().sub(controls.target);
      // The stack is deep: step back a little more than the flat estimate.
      offset.setLength(Math.max(20, want * 1.15));
      cam.position.copy(controls.target).add(offset);
    }
    controls.update();
  }

  /** Keeps the plate labels beside the stack: each one led to its plate's left corner. */
  function updatePlateLabels(): void {
    const svg = labelSvgRef.current;
    const cam = cameraRef.current;
    const world = worldGroupRef.current;
    const container = containerRef.current;
    if (!svg || !cam || !world || !container) return;
    const anchors = anchorsRef.current;
    const groups = svg.children;
    if (anchors.length === 0 || !explodeActive.peek() || !plateLabels.peek()) {
      if (svg.style.display !== 'none') svg.style.display = 'none';
      return;
    }
    svg.style.display = '';
    const W = container.clientWidth || 800;
    const H = container.clientHeight || 600;
    const v = new THREE.Vector3();
    anchors.forEach((a, i) => {
      const g = groups[i] as SVGGElement | undefined;
      if (!g) return;
      let best: [number, number] | null = null;
      for (const c of a.corners) {
        v.set(c[0], c[1], c[2]);
        world.localToWorld(v);
        v.project(cam);
        const px = ((v.x + 1) / 2) * W;
        const py = ((1 - v.y) / 2) * H;
        if (!best || px < best[0]) best = [px, py];
      }
      if (!best) return;
      const [cx, cy] = best;
      g.setAttribute('transform', `translate(0 ${cy.toFixed(1)})`);
      const line = g.querySelector('line');
      line?.setAttribute('x2', Math.max(100, cx).toFixed(1));
    });
  }

  /** Rebuilds the label overlay's elements for the current plates. */
  function renderPlateLabelElements(dark: boolean): void {
    const svg = labelSvgRef.current;
    if (!svg) return;
    const ns = 'http://www.w3.org/2000/svg';
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const fg = dark ? '#f4f4f5' : '#1e1e1e';
    const muted = dark ? '#a1a1aa' : '#5e5e5e';
    for (const a of anchorsRef.current) {
      const g = document.createElementNS(ns, 'g');
      g.setAttribute('data-testid', `plate-label-${a.number}`);
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', '36');
      line.setAttribute('x2', '100');
      line.setAttribute('y1', '0');
      line.setAttribute('y2', '0');
      line.setAttribute('stroke', fg);
      line.setAttribute('stroke-width', '0.8');
      const num = document.createElementNS(ns, 'text');
      num.setAttribute('x', '36');
      num.setAttribute('y', '-8');
      num.setAttribute('class', 'plate-label-name');
      num.setAttribute('fill', fg);
      num.textContent = String(a.number).padStart(2, '0');
      const name = document.createElementNS(ns, 'text');
      name.setAttribute('x', '58');
      name.setAttribute('y', '-8');
      name.setAttribute('class', 'plate-label-name');
      name.setAttribute('fill', fg);
      name.textContent = a.name;
      const sub = document.createElementNS(ns, 'text');
      sub.setAttribute('x', '58');
      sub.setAttribute('y', '16');
      sub.setAttribute('class', 'plate-label-sub');
      sub.setAttribute('fill', muted);
      sub.textContent = a.sub;
      g.append(line, num, name, sub);
      svg.appendChild(g);
    }
  }

  /**
   * Shows the Explode tab's plates in place of the model, or puts the model back.
   * `track` reads the signals so an effect re-runs when they change; the model rebuild calls it
   * with `track = false` so it does not subscribe to them.
   */
  function syncExplode(track: boolean): void {
    const worldGroup = worldGroupRef.current;
    const read = <T,>(sig: { value: T; peek(): T }): T => (track ? sig.value : sig.peek());
    const model = read(siteModel);
    const active = read(explodeActive);
    const mode = read(explodeMode);
    const gap = read(explodeGap);
    const order = read(plateOrder);
    const hidden = read(hiddenPlates);
    const relief = read(reliefFactor);
    const stack = read(stackDiagrams);
    const labels = read(plateLabels);
    const bands = read(sunHoursBands);
    const analysis = read(sunAnalysisResult);
    const wind = read(windRoseResult);
    const dateIso = read(sunDateIso);
    const minutes = read(sunTimeMinutes);
    const season = read(windSeason);
    const interval = read(contourInterval);
    const preset = read(activeStylePreset);
    const locale = read(currentLocale);
    if (!worldGroup) return;

    const old = worldGroup.getObjectByName('explode-stack');
    if (old) {
      worldGroup.remove(old);
      disposeObject3D(old);
    }
    const loaded = terrainRectRef.current;
    if (!active || !model || !loaded) {
      for (const child of worldGroup.children) child.visible = true;
      anchorsRef.current = [];
      stackBoundsRef.current = null;
      renderPlateLabelElements(false);
      if (prePoseRef.current) {
        const pose = prePoseRef.current;
        prePoseRef.current = null;
        fitKeyRef.current = '';
        applyCameraPose(pose);
      }
      return;
    }

    for (const child of worldGroup.children) child.visible = false;
    const date = new Date(`${dateIso}T12:00:00Z`);
    const dateLabel = Number.isNaN(date.getTime())
      ? dateIso
      : date.toLocaleDateString(locale === 'en' ? 'en-GB' : locale, {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        });
    const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
    const mm = String(Math.round(minutes % 60)).padStart(2, '0');
    const built = buildExplodeStack({
      model,
      loaded,
      terrain: terrainDataRef.current,
      mode,
      gap,
      order,
      hidden,
      relief,
      stack,
      dark: Boolean(preset.isDark),
      bands,
      shadows: analysis?.shadows ?? null,
      wind,
      dateLabel,
      timeLabel: `${hh}:${mm}`,
      windSeasonLabel: t(SEASON_LABEL[season] ?? 'seasonAnnual'),
      contourInterval: interval,
    });
    worldGroup.add(built.group);
    anchorsRef.current = built.anchors;
    renderPlateLabelElements(Boolean(preset.isDark));

    // The stack's bounds in world space, for framing.
    const box = new THREE.Box3();
    const { rect } = built;
    for (const [x, y, z] of [
      [rect.minX, rect.minY, -2],
      [rect.maxX, rect.maxY, Math.max(built.top + 2, built.ceiling)],
    ] as const) {
      box.expandByPoint(worldGroup.localToWorld(new THREE.Vector3(x, y, z)));
    }
    stackBoundsRef.current = box;

    if (!prePoseRef.current) prePoseRef.current = readCameraPose();
    // Re-frame only when the stack's shape changes, not for a new colour or language.
    const key = JSON.stringify([model.id, mode, gap, order, [...hidden], relief, stack, labels]);
    if (key !== fitKeyRef.current) {
      fitKeyRef.current = key;
      fitStack();
    }
  }

  /**
   * The Section tab's isometric cut: takes away the quarter in front of two crossing section
   * lines and fills the cut faces. Off while the Explode tab shows its plates.
   */
  function syncIsoCut(track: boolean): void {
    const worldGroup = worldGroupRef.current;
    const read = <T,>(sig: { value: T; peek(): T }): T => (track ? sig.value : sig.peek());
    // Shown only while the Section tab is open.
    const on = read(isoCutOn) && read(studyTab) === 'section';
    const quarter = read(isoCutQuarter);
    const lines = read(sectionLines);
    const exploded = read(explodeActive);
    const scene = read(sectionScene);
    const model = read(siteModel);
    const dark = read(activeStylePreset).isDark ?? false;
    if (!worldGroup) return;

    const old = worldGroup.getObjectByName('iso-cut');
    if (old) {
      worldGroup.remove(old);
      disposeObject3D(old);
    }
    const setPlanes = (planes: THREE.Plane[] | null) => {
      worldGroup.traverse((obj) => {
        const mats = (obj as THREE.Mesh).material;
        if (!mats) return;
        for (const m of Array.isArray(mats) ? mats : [mats]) {
          if (planes) {
            m.clippingPlanes = planes;
            m.clipIntersection = true;
            m.userData.isoClip = true;
            m.needsUpdate = true;
          } else if (m.userData.isoClip) {
            m.clippingPlanes = null;
            m.clipIntersection = false;
            delete m.userData.isoClip;
            m.needsUpdate = true;
          }
        }
      });
    };
    setPlanes(null);

    const pair = crossingPair(lines);
    const bounds = terrainRectRef.current;
    if (!on || exploded || !pair || !scene || !model || !bounds) return;

    const toLocal = (p: [number, number]) => wgs84ToLocalMeters(p[0], p[1], model.origin);
    const [l1, l2] = pair;
    const frameFor = (q: [1 | -1, 1 | -1]) =>
      isoCutFrame(toLocal(l1.a), toLocal(l1.b), toLocal(l2.a), toLocal(l2.b), q, bounds);
    let q = quarter;
    if (!q) {
      // Take away the quarter nearest the camera, so the cut faces the viewer.
      const probe = frameFor([1, 1]);
      const camera = cameraRef.current;
      if (!probe || !camera) return;
      worldGroup.updateMatrixWorld(true);
      const c = worldGroup.worldToLocal(camera.position.clone());
      q = quarterOf(probe, c.x, c.y);
      untracked(() => {
        isoCutQuarter.value = q;
      });
    }
    const frame = frameFor(q);
    if (!frame) return;

    worldGroup.updateMatrixWorld(true);
    setPlanes(isoClipPlanes(frame, q, worldGroup.matrixWorld));
    const refZ =
      model.terrain && Number.isFinite(model.terrain.minElevation_m) ? model.terrain.minElevation_m : 0;
    worldGroup.add(buildIsoCutFaces(scene, frame, refZ, dark));
  }

  useEffect(
    () =>
      effect(() => {
        syncExplode(true);
      }),
    [],
  );

  useEffect(
    () =>
      effect(() => {
        syncIsoCut(true);
      }),
    [],
  );

  /**
   * The user's sketch notes, laid on the ground. Rebuilt on its own when a sketch changes, so
   * drawing does not rebuild the whole scene; the model rebuild calls it with `track = false`.
   */
  function syncSketches(track: boolean): void {
    const worldGroup = worldGroupRef.current;
    const read = <T,>(sig: { value: T; peek(): T }): T => (track ? sig.value : sig.peek());
    const model = read(siteModel);
    const items = read(sketches);
    const visible = read(sketchesVisible);
    const exploded = read(explodeActive);
    if (!worldGroup) return;
    const old = worldGroup.getObjectByName('sketches');
    if (old) {
      worldGroup.remove(old);
      disposeObject3D(old);
    }
    if (!model || !visible || items.length === 0 || !terrainRectRef.current) return;
    const baseReferenceZ =
      model.terrain && Number.isFinite(model.terrain.minElevation_m) ? model.terrain.minElevation_m : 0;
    const built = buildSketchesGroup(model, items, { baseReferenceZ });
    if (!built) return;
    built.visible = !exploded;
    worldGroup.add(built);
    // Keep the Section tab's isometric cut in step: the new lines must be clipped like the rest.
    if (track) untracked(() => syncIsoCut(false));
  }

  useEffect(
    () =>
      effect(() => {
        syncSketches(true);
      }),
    [],
  );

  useEffect(
    () =>
      effect(() => {
        void cameraRequest.value;
        applyPendingCameraRequest();
      }),
    [],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(320, container.clientWidth || 800);
    const height = Math.max(240, container.clientHeight || 600);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f3f1ec');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(42, width / height, 1, 15000);
    camera.position.set(0, 340, 420);
    cameraRef.current = camera;
    perspCameraRef.current = camera;
    const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 20000);
    orthoCameraRef.current = orthoCamera;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.shadowMap.enabled = true;
      // The Explode tab cuts each plate's content to the plate square.
      renderer.localClippingEnabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      container.appendChild(renderer.domElement);
      rendererRef.current = renderer;
    } catch (err) {
      console.warn('WebGLRenderer unavailable in this environment:', err);
      return;
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    // Up to the horizon, so one- and two-point views can look level.
    controls.maxPolarAngle = Math.PI / 2;
    controls.minDistance = 20;
    controls.maxDistance = 6000;
    controls.target.set(0, 0, 0);
    controls.update();
    controlsRef.current = controls;

    // Hemisphere ambient light (sky + warm limestone ground bounce)
    const hemiLight = new THREE.HemisphereLight('#ffffff', '#d6cfc2', 0.58);
    hemiLight.position.set(0, 500, 0);
    scene.add(hemiLight);
    ambientLightRef.current = hemiLight;

    // Real-time Solar DirectionalLight with 2048x2048 PCFSoftShadowMap
    const sunLight = new THREE.DirectionalLight('#fff8eb', 1.35);
    sunLight.position.set(220, 420, 260);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 3500;
    const shadowHalfExtent = 550;
    sunLight.shadow.camera.left = -shadowHalfExtent;
    sunLight.shadow.camera.right = shadowHalfExtent;
    sunLight.shadow.camera.top = shadowHalfExtent;
    sunLight.shadow.camera.bottom = -shadowHalfExtent;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);
    sunLightRef.current = sunLight;

    // World group rotated -90° around X so CAD (+X East, +Y North, +Z Up) maps directly to Three.js (+X East, +Y Up, -Z North)
    const worldGroup = new THREE.Group();
    worldGroup.name = 'gravitymap-cad-world';
    worldGroup.rotation.x = -Math.PI / 2;
    scene.add(worldGroup);
    worldGroupRef.current = worldGroup;

    // Raycaster for interactive 3D building hover & selection
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointerRay = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, cameraRef.current ?? camera);
    };

    const handlePointerMove = (e: MouseEvent) => {
      if (pickableMeshesArrayRef.current.length === 0 || explodeActive.peek()) {
        hoveredBuilding.value = null;
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      updatePointerRay(e);
      const hits = raycaster.intersectObjects(
        pickableMeshesArrayRef.current,
        false,
      );
      const firstHit = hits[0];
      if (firstHit && firstHit.object.userData?.buildingProps) {
        const props = firstHit.object.userData.buildingProps as BuildingProps;
        renderer.domElement.style.cursor = 'pointer';
        hoveredBuilding.value = {
          props,
          x: e.clientX - rect.left,
          y: e.clientY - rect.top,
        };
      } else {
        renderer.domElement.style.cursor = 'grab';
        hoveredBuilding.value = null;
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: MouseEvent) => {
      if (e.button !== 0 || explodeActive.peek()) return;
      const moveDist = Math.hypot(
        e.clientX - pointerDownPos.x,
        e.clientY - pointerDownPos.y,
      );
      if (moveDist > 5) return; // Was an orbit drag, not a click

      updatePointerRay(e);
      const hits = raycaster.intersectObjects(
        pickableMeshesArrayRef.current,
        false,
      );
      const firstHit = hits[0];
      if (firstHit && firstHit.object.userData?.buildingId) {
        selectedBuildingId.value = String(firstHit.object.userData.buildingId);
      } else {
        selectedBuildingId.value = null;
      }
    };

    const handlePointerLeave = () => {
      hoveredBuilding.value = null;
    };

    renderer.domElement.addEventListener('mousemove', handlePointerMove);
    renderer.domElement.addEventListener('mousedown', handlePointerDown);
    renderer.domElement.addEventListener('mouseup', handlePointerUp);
    renderer.domElement.addEventListener('mouseleave', handlePointerLeave);

    const handleResize = () => {
      if (!containerRef.current || !rendererRef.current || !cameraRef.current) {
        return;
      }
      const w = Math.max(320, containerRef.current.clientWidth || 800);
      const h = Math.max(240, containerRef.current.clientHeight || 600);
      setCameraAspect(w / h);
      rendererRef.current.setSize(w, h);
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(handleResize)
        : null;
    if (resizeObserver) {
      resizeObserver.observe(container);
    }
    window.addEventListener('resize', handleResize);

    let animFrameId = 0;
    const animate = () => {
      animFrameId = window.requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, cameraRef.current ?? camera);
      updatePlateLabels();
    };
    animate();

    cameraReader.current = readCameraPose;
    cameraThumbnail.current = () => takeThumbnail(renderer, scene);
    viewsPngExporter.current = (views) => exportViewsAsPng(views);
    cameraReadable.value = true;

    return () => {
      cameraReader.current = null;
      cameraThumbnail.current = null;
      viewsPngExporter.current = null;
      cameraReadable.value = false;
      window.cancelAnimationFrame(animFrameId);
      window.removeEventListener('resize', handleResize);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      renderer.domElement.removeEventListener('mousemove', handlePointerMove);
      renderer.domElement.removeEventListener('mousedown', handlePointerDown);
      renderer.domElement.removeEventListener('mouseup', handlePointerUp);
      renderer.domElement.removeEventListener('mouseleave', handlePointerLeave);
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Reactive effect: rebuild 3D meshes when SiteModel, terrain, layer visibility, or facade mode changes
  useEffect(() => {
    const disposeRebuildEffect = effect(() => {
      const currentModel: SiteModel | null = siteModel.value;
      const vis = layerVisibility.value;
      const showContours = contoursVisible.value;
      const facadeMode = active3DFacadeMode.value;
      const roofTintOn = roofColorsOn.value;
      const roofColorById = roofColors.value;
      const preset = activeStylePreset.value;
      const worldGroup = worldGroupRef.current;

      if (!worldGroup) return;

      // Clear previous world objects
      while (worldGroup.children.length > 0) {
        const child = worldGroup.children[0]!;
        worldGroup.remove(child);
        disposeObject3D(child);
      }
      pickableBuildingsRef.current.clear();
      pickableMeshesArrayRef.current = [];

      if (!currentModel) {
        setBuildingStats({ siteCount: 0, contextCount: 0, reliefM: 0 });
        return;
      }

      const textures = getOrCreateProceduralTextures();
      const isWireframe = facadeMode === 'wireframe';

      // 1. Build 3D Terrain Mesh
      const terrainData = buildTerrainMeshData(
        currentModel.terrain,
        currentModel.boundary,
        currentModel.origin,
        currentModel.contextBuffer_m,
        false,
      );
      const terrainGeom = createBufferGeometryFromMeshData(terrainData);
      const terrainMat = new THREE.MeshStandardMaterial({
        color: preset.isDark ? '#27272a' : '#e7e2d8',
        roughness: 0.92,
        metalness: 0.02,
        wireframe: isWireframe,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      const terrainMesh = new THREE.Mesh(terrainGeom, terrainMat);
      terrainMesh.name = 'terrain';
      terrainMesh.receiveShadow = true;
      terrainMesh.castShadow = true;
      worldGroup.add(terrainMesh);

      const baseReferenceZ =
        currentModel.terrain &&
        Number.isFinite(currentModel.terrain.minElevation_m)
          ? currentModel.terrain.minElevation_m
          : 0;

      // 2. Draped Road Ribbons
      if (vis.road) {
        const roadRibbons = buildDrapedRoadRibbonMeshes(currentModel, {
          flattenZ: false,
        });
        const roadGroup = new THREE.Group();
        roadGroup.name = 'roads';
        const roadMat = new THREE.MeshStandardMaterial({
          color: preset.isDark ? '#3f3f46' : '#d4cfc4',
          roughness: 0.88,
          metalness: 0.04,
          wireframe: isWireframe,
          side: THREE.DoubleSide,
        });

        for (const ribbon of roadRibbons) {
          const rGeom = createBufferGeometryFromMeshData(ribbon);
          const rMesh = new THREE.Mesh(rGeom, roadMat);
          rMesh.receiveShadow = true;
          roadGroup.add(rMesh);
        }
        worldGroup.add(roadGroup);
      }

      // 3. 3D Elevation Contour Lines draped on terrain
      if (showContours && vis.contour && currentModel.layers.contour.length > 0) {
        const contourGroup = new THREE.Group();
        contourGroup.name = 'contours';

        const minorMat = new THREE.LineBasicMaterial({
          color: '#8c6d46',
          transparent: true,
          opacity: 0.52,
        });
        const indexMat = new THREE.LineBasicMaterial({
          color: '#5c4020',
          transparent: true,
          opacity: 0.88,
        });

        for (const feat of currentModel.layers.contour) {
          const props = feat.properties as ContourProps | undefined;
          const elevM = props?.elevation_m ?? baseReferenceZ;
          const z = elevM - baseReferenceZ + 0.14;
          const isIndex = Boolean(props?.isIndex);

          const lines: GeoJSON.Position[][] =
            feat.geometry.type === 'LineString'
              ? [feat.geometry.coordinates]
              : feat.geometry.type === 'MultiLineString'
                ? feat.geometry.coordinates
                : [];

          for (const ring of lines) {
            if (ring.length < 2) continue;
            const pts: THREE.Vector3[] = [];
            for (const coord of ring) {
              const [lx, ly] = wgs84ToLocalMeters(
                coord[0] ?? 0,
                coord[1] ?? 0,
                currentModel.origin,
              );
              pts.push(new THREE.Vector3(lx, ly, z));
            }
            const lineGeom = new THREE.BufferGeometry().setFromPoints(pts);
            const lineObj = new THREE.Line(
              lineGeom,
              isIndex ? indexMat : minorMat,
            );
            contourGroup.add(lineObj);
          }
        }
        worldGroup.add(contourGroup);
      }

      // 4. Site Boundary Perimeter Line draped on terrain
      const boundaryOuter = currentModel.boundary.geometry.coordinates[0];
      if (boundaryOuter && boundaryOuter.length >= 4) {
        const boundaryPts: THREE.Vector3[] = [];
        for (const coord of boundaryOuter) {
          const [lx, ly] = wgs84ToLocalMeters(
            coord[0] ?? 0,
            coord[1] ?? 0,
            currentModel.origin,
          );
          const tz =
            sampleTerrainElevationAtLocalXY(
              lx,
              ly,
              currentModel.terrain,
              currentModel.origin,
            ) -
            baseReferenceZ +
            0.45;
          boundaryPts.push(new THREE.Vector3(lx, ly, tz));
        }
        const boundaryGeom = new THREE.BufferGeometry().setFromPoints(
          boundaryPts,
        );
        const boundaryLine = new THREE.Line(
          boundaryGeom,
          new THREE.LineBasicMaterial({ color: '#1d4ed8' }),
        );
        boundaryLine.name = 'site-boundary';
        worldGroup.add(boundaryLine);
      }

      // 5. Extruded 3D Buildings (Site vs Context Buffer)
      let siteBuildingCount = 0;
      let contextBuildingCount = 0;

      if (vis.building) {
        const buildingMeshes = buildAllSiteBuildingMeshes(currentModel, {
          flattenZ: false,
          skipUserModels: true,
        });
        const buildingsGroup = new THREE.Group();
        buildingsGroup.name = 'buildings';

        const siteWallMap =
          facadeMode === 'textured-limestone'
            ? textures.limestoneSiteWall
            : facadeMode === 'textured-modern'
              ? textures.modernSiteWall
              : null;

        const contextWallMap =
          facadeMode === 'textured-limestone'
            ? textures.limestoneContextWall
            : facadeMode === 'textured-modern'
              ? textures.modernContextWall
              : null;

        for (const bData of buildingMeshes) {
          if (bData.isInsideBoundary) {
            siteBuildingCount += 1;
          } else {
            contextBuildingCount += 1;
          }

          const bGeom = createBufferGeometryFromMeshData(bData);
          const isSite = bData.isInsideBoundary;

          const baseColor =
            facadeMode === 'clay'
              ? isSite
                ? '#f7f4ed'
                : '#dedad0'
              : facadeMode === 'textured-modern'
                ? isSite
                  ? '#e2e8f0'
                  : '#cbd5e1'
                : isSite
                  ? '#fbf7ee'
                  : '#e7e2d5';

          // Roof colours (v0.19.0): the building takes part of the colour read from its roof.
          const roofHex = roofTintOn ? roofColorById[bData.buildingId] : undefined;
          const tintedColor =
            roofHex && facadeMode !== 'wireframe'
              ? mixHex(baseColor, roofHex, ROOF_TINT_WEIGHT)
              : baseColor;

          const mat = new THREE.MeshStandardMaterial({
            color: tintedColor,
            map: isSite ? siteWallMap : contextWallMap,
            roughness: facadeMode === 'textured-modern' ? 0.38 : 0.78,
            metalness: facadeMode === 'textured-modern' ? 0.22 : 0.04,
            wireframe: isWireframe,
             transparent: !isSite && facadeMode === 'clay',
            opacity: !isSite && facadeMode === 'clay' ? 0.86 : 1.0,
          });

          const mesh = new THREE.Mesh(bGeom, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.userData = {
            buildingId: bData.buildingId,
            buildingProps: bData.props,
            isInsideBoundary: bData.isInsideBoundary,
          };

          // Crisp architectural EdgesGeometry outline
          const edgesGeom = new THREE.EdgesGeometry(bGeom, 24);
          const edgesMat = new THREE.LineBasicMaterial({
            color: isSite ? '#3f3a34' : '#78716c',
            transparent: true,
            opacity: isSite ? 0.55 : 0.3,
          });
          const outline = new THREE.LineSegments(edgesGeom, edgesMat);
          mesh.add(outline);

          buildingsGroup.add(mesh);
          pickableBuildingsRef.current.set(bData.buildingId, {
            mesh,
            outline,
            data: bData,
          });
          pickableMeshesArrayRef.current.push(mesh);
        }

        worldGroup.add(buildingsGroup);

        // Models the user placed on the site: the real mesh, not the stepped footprints.
        const modelsGroup = buildUserModelsGroup(currentModel, {
          baseReferenceZ,
          wireframe: isWireframe,
          clay: facadeMode === 'clay',
        });
        if (modelsGroup) worldGroup.add(modelsGroup);
      }

      terrainRectRef.current = terrainData.localBounds;
      terrainDataRef.current = terrainData;

      const reliefM = Math.max(
        0,
        Math.round((terrainData.maxZ_m - terrainData.minZ_m) * 10) / 10,
      );
      setBuildingStats({
        siteCount: siteBuildingCount,
        contextCount: contextBuildingCount,
        reliefM,
      });

      // Frame camera on newly loaded site model
      if (
        lastCenteredModelIdRef.current !== currentModel.id &&
        cameraRef.current &&
        controlsRef.current
      ) {
        lastCenteredModelIdRef.current = currentModel.id;
        const { minX, minY, maxX, maxY } = terrainData.localBounds;
        const span = Math.max(180, Math.hypot(maxX - minX, maxY - minY));
        sceneFrameRef.current = {
          span,
          groundY: Math.max(
            0,
            sampleTerrainElevationAtLocalXY(0, 0, currentModel.terrain, currentModel.origin) -
              baseReferenceZ,
          ),
          topY: terrainData.maxZ_m,
        };
        // A new site opens in the preset chosen last (free orbit by default).
        applyCameraPose(presetPose(activeViewPreset.peek(), sceneFrameRef.current));
        // A saved view chosen while the 3D view was closed or loading.
        applyPendingCameraRequest();

        if (sunLightRef.current) {
          const shadowHalf = Math.max(350, span * 0.65);
          sunLightRef.current.shadow.camera.left = -shadowHalf;
          sunLightRef.current.shadow.camera.right = shadowHalf;
          sunLightRef.current.shadow.camera.top = shadowHalf;
          sunLightRef.current.shadow.camera.bottom = -shadowHalf;
          sunLightRef.current.shadow.camera.updateProjectionMatrix();
        }
      }

      untracked(() => syncSketches(false));
      // Lift the new groups apart again if the Explode tab has them exploded.
      untracked(() => syncExplode(false));
      untracked(() => syncIsoCut(false));
    });

    return () => {
      disposeRebuildEffect();
    };
  }, []);

  // Reactive effect: highlight selected building in 3D when `selectedBuildingId` changes
  useEffect(() => {
    const disposeSelectionEffect = effect(() => {
      const selId = selectedBuildingId.value;
      const facadeMode = active3DFacadeMode.value;

      for (const [id, entry] of pickableBuildingsRef.current.entries()) {
        const mat = entry.mesh.material as THREE.MeshStandardMaterial;
        const lineMat = entry.outline.material as THREE.LineBasicMaterial;
        const isSelected = id === selId;

        if (isSelected) {
          mat.emissive.setHex(0x1d4ed8);
          mat.emissiveIntensity = 0.35;
          lineMat.color.setHex(0x1d4ed8);
          lineMat.opacity = 1.0;
        } else {
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
          lineMat.color.set(
            entry.data.isInsideBoundary ? '#3f3a34' : '#78716c',
          );
          lineMat.opacity =
            facadeMode === 'wireframe'
              ? 0.9
              : entry.data.isInsideBoundary
                ? 0.55
                : 0.3;
        }
      }
    });

    return () => {
      disposeSelectionEffect();
    };
  }, []);

  // Reactive effect: sync 3D Sun DirectionalLight position, shadow casting, and Kelvin color temperature
  useEffect(() => {
    const disposeSunEffect = effect(() => {
      const pos = solarPosition.value;
      const analysis = sunAnalysisResult.value;
      const castShadows = shadowsVisible.value;
      const atmEnabled = solarAtmosphereEnabled.value;
      const preset = activeStylePreset.value;

      const sunLight = sunLightRef.current;
      const hemiLight = ambientLightRef.current;
      const scene = sceneRef.current;
      if (!sunLight || !hemiLight || !scene) return;

      const altitudeDeg = pos?.altitude_deg ?? analysis?.altitude_deg ?? 52;
      const bearingDeg = pos?.bearing_deg ?? analysis?.bearing_deg ?? 180;
      const atm = computeSolarAtmosphere(altitudeDeg, bearingDeg);

      // Convert solar altitude & compass bearing (0° = North/+Y_cad = -Z_three, 90° = East/+X_three, 180° = South/+Z_three)
      const clampedAltDeg = Math.max(4, altitudeDeg);
      const altRad = (clampedAltDeg * Math.PI) / 180;
      const bearingRad = (bearingDeg * Math.PI) / 180;
      const sunDist = 900;

      const horizontalRadius = sunDist * Math.cos(altRad);
      // In CAD space: sun vector is (sin(bearing) * cos(alt), cos(bearing) * cos(alt), sin(alt))
      // Since worldGroup is rotated -90° around X, Three.js world space has:
      // X_three = X_cad = horizontalRadius * sin(bearing)
      // Y_three = Z_cad = sunDist * sin(alt)
      // Z_three = -Y_cad = -horizontalRadius * cos(bearing)
      const sx = horizontalRadius * Math.sin(bearingRad);
      const sy = sunDist * Math.sin(altRad);
      const sz = -horizontalRadius * Math.cos(bearingRad);

      sunLight.position.set(sx, sy, sz);
      sunLight.target.position.set(0, 0, 0);
      sunLight.target.updateMatrixWorld();

      const isDaylight = altitudeDeg > 0;
      sunLight.castShadow = castShadows && isDaylight;

      if (atmEnabled) {
        sunLight.color.set(atm.lightColorHex);
        sunLight.intensity = isDaylight ? 0.85 + atm.lightIntensity * 1.15 : 0.22;
        hemiLight.color.set(atm.phaseLabel === 'Night' ? '#38bdf8' : '#ffffff');
        hemiLight.groundColor.set(
          atm.phaseLabel === 'Golden Hour' ? '#f5d0a9' : '#d6cfc2',
        );
        hemiLight.intensity = isDaylight ? 0.56 : 0.28;

        if (preset.isDark || atm.phaseLabel === 'Night') {
          scene.background = new THREE.Color('#0f172a');
        } else if (atm.phaseLabel === 'Golden Hour') {
          scene.background = new THREE.Color('#f7efe2');
        } else {
          scene.background = new THREE.Color('#f3f1ec');
        }
      } else {
        sunLight.color.set('#ffffff');
        sunLight.intensity = isDaylight ? 1.35 : 0.3;
        hemiLight.color.set('#ffffff');
        hemiLight.groundColor.set('#d6cfc2');
        hemiLight.intensity = 0.58;
        scene.background = new THREE.Color(
          preset.isDark ? '#0f172a' : '#f3f1ec',
        );
      }
    });

    return () => {
      disposeSunEffect();
    };
  }, []);

  /** A small JPEG of the view as it is drawn now, for a saved view's tile. */
  function takeThumbnail(renderer: THREE.WebGLRenderer, scene: THREE.Scene): string | null {
    const cam = cameraRef.current;
    if (!cam) return null;
    try {
      renderer.render(scene, cam);
      const src = renderer.domElement;
      const out = document.createElement('canvas');
      out.width = 192;
      out.height = 120;
      const ctx = out.getContext('2d');
      if (!ctx || src.width === 0 || src.height === 0) return null;
      // Cover: crop the middle of the view to the tile's shape.
      const scale = Math.max(out.width / src.width, out.height / src.height);
      const w = out.width / scale;
      const h = out.height / scale;
      ctx.drawImage(src, (src.width - w) / 2, (src.height - h) / 2, w, h, 0, 0, out.width, out.height);
      return out.toDataURL('image/jpeg', 0.72);
    } catch {
      return null;
    }
  }

  /** Renders each saved view at twice the screen size and downloads it as a PNG. */
  async function exportViewsAsPng(views: SavedView[]): Promise<number> {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const container = containerRef.current;
    if (!renderer || !scene || !container || views.length === 0) return 0;
    const before = readCameraPose();
    const beforeExplode = snapshotExplode();
    const wasActive = explodeActive.peek();
    const beforePrePose = prePoseRef.current;
    const slug =
      (projectName.value || 'site-model')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'gravitymap';
    const baseW = Math.max(640, container.clientWidth || 1280);
    const baseH = Math.max(480, container.clientHeight || 800);
    const prevRatio = renderer.getPixelRatio();
    let done = 0;
    try {
      for (const [i, v] of views.entries()) {
        if (v.explode) applyExplodeSnapshot(v.explode);
        explodeActive.value = Boolean(v.explode);
        applyCameraPose(v.pose);
        renderer.setPixelRatio(2);
        renderer.setSize(baseW, baseH, false);
        setCameraAspect(baseW / baseH);
        const cam = cameraRef.current;
        if (!cam) continue;
        renderer.render(scene, cam);
        const url = renderer.domElement.toDataURL('image/png');
        const name = (v.name || `view-${i + 1}`)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const link = document.createElement('a');
        link.download = `${slug}-${String(i + 1).padStart(2, '0')}-${name || 'view'}.png`;
        link.href = url;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        done += 1;
        // Give the browser a moment between downloads.
        await new Promise((r) => setTimeout(r, 250));
      }
    } finally {
      renderer.setPixelRatio(prevRatio);
      renderer.setSize(baseW, baseH);
      applyExplodeSnapshot(beforeExplode);
      explodeActive.value = wasActive;
      prePoseRef.current = beforePrePose;
      if (before) applyCameraPose(before);
    }
    return done;
  }

  /**
   * Renders the Three.js scene at `2×` or `4×` resolution and triggers a PNG download.
   */
  const handleExportScreenshot = (scaleMultiplier: 2 | 4) => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const container = containerRef.current;
    if (!renderer || !scene || !camera || !container) return;

    setIsExportingPng(scaleMultiplier);

    try {
      const baseW = Math.max(640, container.clientWidth || 1280);
      const baseH = Math.max(480, container.clientHeight || 800);
      const prevPixelRatio = renderer.getPixelRatio();

      renderer.setPixelRatio(scaleMultiplier);
      renderer.setSize(baseW, baseH, false);
      setCameraAspect(baseW / baseH);
      renderer.render(scene, camera);

      const dataUrl = renderer.domElement.toDataURL('image/png');

      // Restore viewport pixel ratio
      renderer.setPixelRatio(prevPixelRatio);
      renderer.setSize(baseW, baseH);
      renderer.render(scene, camera);

      const slug = (projectName.value || 'site-model')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const link = document.createElement('a');
      link.download = `${slug || 'gravitymap'}-3d-${scaleMultiplier}x.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Failed to capture high-res 3D screenshot:', err);
    } finally {
      setIsExportingPng(null);
    }
  };

  const handleResetCamera = () => requestPreset('free');

  /** The Explode tab's plates are showing in place of the model. */
  const exploded = explodeActive.value && model !== null;

  const activeAlt =
    solPos?.altitude_deg ?? sunAnalysis?.altitude_deg ?? 52;
  const activeBearing =
    solPos?.bearing_deg ?? sunAnalysis?.bearing_deg ?? 180;
  const activeAtm = computeSolarAtmosphere(activeAlt, activeBearing);

  return (
    <div
      data-testid="three-view-container"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: '#f3f1ec',
      }}
    >
      {/* WebGL Canvas Host */}
      <div
        ref={containerRef}
        data-testid="three-canvas-host"
        style={{
          width: '100%',
          height: '100%',
        }}
      />

      {/* Explode tab: each plate's number, name and data line, led to its left corner. */}
      <svg
        ref={labelSvgRef}
        class="plate-labels"
        data-testid="plate-labels"
        aria-hidden="true"
        style={{ display: 'none' }}
      />
      {exploded && explodeMode.value === 'stack' && stackDiagrams.value.length === 0 && (
        <div class="explode-empty-hint" data-testid="stack-empty-hint">
          {t('stackEmptyHint')}
        </div>
      )}

      {/* Top HUD row: one wrapping flex row so the left and right groups never
          overlap in narrow viewports (QA A1) — they wrap onto a second line instead. */}
      <div
        data-testid="three-top-hud"
        style={{
          position: 'absolute',
          top: '12px',
          left: '12px',
          right: '12px',
          zIndex: 15,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '8px',
          pointerEvents: 'none',
        }}
      >
        {/* Top-Left HUD: Material Mode Switcher & Jordan Regional Badge */}
        <div
          data-testid="three-material-hud"
          style={{
            visibility: exploded ? 'hidden' : 'visible',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            pointerEvents: 'auto',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px',
              borderRadius: '8px',
              background: 'rgba(255, 255, 255, 0.92)',
              backdropFilter: 'blur(8px)',
              border: '1px solid var(--border-subtle, #e0e0dc)',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.08)',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '0 8px',
                fontSize: '11px',
                fontWeight: 500,
                color: 'var(--text-secondary)',
              }}
            >
              <Layers size={13} />
              <span>{t('facadeHeading')}</span>
            </span>
            {FACADE_MODE_OPTIONS.map((opt) => {
              const isActive = currentFacadeMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`three-facade-mode-${opt.id}`}
                  title={t(opt.label)}
                  onClick={() => setActive3DFacadeMode(opt.id)}
                  style={{
                    padding: '5px 9px',
                    borderRadius: '5px',
                    border: isActive
                      ? '1px solid var(--accent, #1d4ed8)'
                      : '1px solid transparent',
                    background: isActive
                      ? 'var(--accent, #1d4ed8)'
                      : 'transparent',
                    color: isActive ? '#ffffff' : 'var(--text-primary, #18181b)',
                    fontSize: '11px',
                    fontWeight: isActive ? 500 : 500,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {t(opt.shortLabel)}
                </button>
              );
            })}
            <span style={{ padding: '0 8px', fontSize: '11px' }}>
              <RoofColorsToggle compact />
            </span>
          </div>
  
          {/* Jordan / JTM Regional Architectural Badge */}
          {isJordanSite && jtmLabel && (
            <div
              data-testid="jordan-jtm-badge"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 10px',
                borderRadius: '6px',
                background: 'rgba(254, 243, 199, 0.95)',
                border: '1px solid #f59e0b',
                color: '#92400e',
                fontSize: '11px',
                fontWeight: 500,
                width: 'fit-content',
              }}
            >
              <Sparkles size={13} />
              <span>Jordan Regional Mode (Amman Hajar Limestone) · {jtmLabel}</span>
            </div>
          )}
        </div>
  
        {/* Top-Right HUD: Solar Telemetry, Reset Orbit & 2x / 4x Screenshot Export */}
        <div
          data-testid="three-camera-hud"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '8px',
            marginLeft: 'auto',
            pointerEvents: 'auto',
          }}
        >
          <div
            data-testid="three-solar-pill"
            class="mono"
            hidden={exploded}
            style={{
              padding: '5px 10px',
              borderRadius: '9999px',
              background: 'rgba(255, 255, 255, 0.92)',
              backdropFilter: 'blur(8px)',
              border: '1px solid var(--border-subtle, #e0e0dc)',
              fontSize: '11px',
              fontWeight: 500,
              color: 'var(--text-secondary)',
            }}
          >
            Sun {activeAlt.toFixed(1)}° · {Math.round(activeBearing)}° ·{' '}
            {activeAtm.kelvin}K
          </div>
  
          <button
            type="button"
            data-testid="three-reset-camera-btn"
            onClick={handleResetCamera}
            title={t('resetCameraTitle')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid var(--border-subtle, #e0e0dc)',
              background: 'rgba(255, 255, 255, 0.92)',
              color: 'var(--text-primary)',
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Compass size={13} />
            <span>{t('resetCamera')}</span>
          </button>
  
          <button
            type="button"
            data-testid="three-screenshot-2x-btn"
            disabled={isExportingPng !== null}
            onClick={() => handleExportScreenshot(2)}
            title={t('png2xTitle')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid var(--border-subtle, #e0e0dc)',
              background: 'rgba(255, 255, 255, 0.92)',
              color: 'var(--text-primary)',
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Camera size={13} />
            <span>{isExportingPng === 2 ? t('pngRendering', { n: 2 }) : '2× PNG'}</span>
          </button>
  
          <button
            type="button"
            data-testid="three-screenshot-4x-btn"
            disabled={isExportingPng !== null}
            onClick={() => handleExportScreenshot(4)}
            title={t('png4xTitle')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '6px 10px',
              borderRadius: '6px',
              border: '1px solid var(--accent, #1d4ed8)',
              background: 'var(--accent, #1d4ed8)',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <Camera size={13} />
            <span>{isExportingPng === 4 ? t('pngRendering', { n: 4 }) : '4× PNG'}</span>
          </button>
        </div>
      </div>

      {exploded && (
        <div class="explode-controls-hint" data-testid="explode-controls-hint">
          {t('explodeControlsHint')}
        </div>
      )}

      {/* Bottom-Left HUD: 3D Massing & Terrain Summary */}
      <div
        data-testid="three-stats-hud"
        hidden={exploded}
        style={{
          position: 'absolute',
          bottom: '14px',
          left: '12px',
          zIndex: 15,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '4px 12px',
          maxWidth: 'calc(100% - 24px)',
          padding: '6px 12px',
          borderRadius: '6px',
          background: 'rgba(15, 23, 42, 0.92)',
          backdropFilter: 'blur(8px)',
          color: '#f4f4f5',
          fontSize: '11px',
          pointerEvents: 'none',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <Eye size={13} />
          <span>
            {t('hudSiteBuildings')} <strong class="mono">{buildingStats.siteCount}</strong>
          </span>
        </span>
        <span>·</span>
        <span>
          {t('hudContext')} <strong class="mono">{buildingStats.contextCount}</strong>
        </span>
        <span>·</span>
        <span>
          {t('hudRelief')} <strong class="mono">{buildingStats.reliefM} m</strong>
        </span>
        <span>·</span>
        <span style={{ color: '#e4e4e7' }}>
          {t('hud3DControls')}
        </span>
      </div>

      {/* Empty state overlay if no site model is loaded */}
      {!model && (
        <div
          data-testid="three-empty-notice"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 12,
          }}
        >
          <div
            style={{
              padding: '18px 24px',
              borderRadius: '10px',
              background: 'rgba(255, 255, 255, 0.94)',
              border: '1px solid var(--border-strong)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.1)',
              textAlign: 'center',
              maxWidth: '380px',
            }}
          >
            <div
              style={{
                fontWeight: 500,
                fontSize: '13px',
                marginBottom: '6px',
                color: 'var(--text-primary)',
              }}
            >
              {t('threeEmptyTitle')}
            </div>
            <div
              style={{
                fontSize: '11px',
                color: 'var(--text-secondary)',
                lineHeight: 1.5,
              }}
            >
              {t('threeEmptyText')}
            </div>
          </div>
        </div>
      )}

      {/* Shared Hover Tooltip */}
      <BuildingHoverTooltip />
    </div>
  );
}
