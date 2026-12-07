// src/three/explode-scene.ts
// Builds the Explode tab's stack (Phase 11) from the loaded site: in "Explode layers" mode the
// terrain, roads and green, buildings and sunlight plates; in "Stack diagrams" mode one plate
// per chosen diagram. Each plate is a solid square with its content cut to it. Returns the group
// and, for the labels beside the stack, each plate's number, name, data line and corners.
import * as THREE from 'three';
import { windPetals } from '../analysis/map-overlays';
import type { ContourProps } from '../analysis/terrain';
import type { SunHoursBandProps } from '../analysis/sun';
import { wgs84ToLocalMeters } from '../geo/projection';
import { t, type TranslationKey } from '../i18n/index';
import type { BuildingProps, SiteModel, WindRose } from '../model/types';
import {
  placePlates,
  type ExplodeMode,
  type PlateId,
  type StackDiagramId,
} from '../state/explode';
import {
  blockMaterial,
  buildFlatFills,
  buildGuides,
  buildOutline,
  buildPolylines,
  buildSlab,
  buildShapeFill,
  clipTo,
  heightColor,
  localShapes,
  mergedMesh,
  plateClipPlanes,
  plateCorners,
  platePalette,
  squareRect,
  sunHoursOpacity,
  type LocalRect,
  type MeshData,
} from './explode-plates';
import {
  buildAllSiteBuildingMeshes,
  buildDrapedRoadRibbonMeshes,
  sampleTerrainElevationAtLocalXY,
  type TerrainMeshData,
} from './meshes';

export interface StackInput {
  model: SiteModel;
  /** The loaded area in local metres. */
  loaded: LocalRect;
  terrain: TerrainMeshData | null;
  mode: ExplodeMode;
  gap: number;
  order: readonly PlateId[];
  hidden: ReadonlySet<PlateId>;
  relief: number;
  stack: readonly StackDiagramId[];
  dark: boolean;
  bands: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>;
  shadows: GeoJSON.Feature[] | null;
  wind: WindRose | null;
  /** "21 Jun" in the UI language. */
  dateLabel: string;
  /** "14:00". */
  timeLabel: string;
  windSeasonLabel: string;
  contourInterval: number;
}

export interface PlateAnchor {
  number: number;
  name: string;
  sub: string;
  /** The plate's top corners in local metres. */
  corners: Array<[number, number, number]>;
}

export interface BuiltStack {
  group: THREE.Group;
  anchors: PlateAnchor[];
  rect: LocalRect;
  /** Height of the top plate. */
  top: number;
  /** Highest point of the stack's content (buildings on the top plate). */
  ceiling: number;
}

interface PlateContent {
  name: string;
  sub: string;
  /** Objects with z measured from the plate's top face. */
  objects: THREE.Object3D[];
  top: string;
  side: string;
  /** How far content rises above the plate. */
  height: number;
}

type BuildingFeature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, BuildingProps>;

const PLATE_NAME: Record<Exclude<PlateId, 'sun'>, TranslationKey> = {
  buildings: 'plateBuildings',
  ground: 'plateRoadsGreen',
  terrain: 'plateTerrain',
};

function localRing(ring: GeoJSON.Position[], origin: SiteModel['origin']): Array<[number, number]> {
  return ring.map((c) => wgs84ToLocalMeters(c[0] ?? 0, c[1] ?? 0, origin));
}

function lineCoords(f: GeoJSON.Feature): GeoJSON.Position[][] {
  const g = f.geometry;
  if (!g) return [];
  if (g.type === 'LineString') return [g.coordinates];
  if (g.type === 'MultiLineString') return g.coordinates;
  return [];
}

function siteRing(model: SiteModel): Array<[number, number]> {
  return localRing(model.boundary.geometry.coordinates[0] ?? [], model.origin);
}

function ringCentre(ring: Array<[number, number]>): [number, number] {
  if (ring.length === 0) return [0, 0];
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  return [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
}

function bandRange(
  bands: Array<GeoJSON.Feature<GeoJSON.MultiPolygon, SunHoursBandProps>>,
): [number, number] {
  const lo = Math.min(...bands.map((b) => b.properties.minHours));
  const hi = Math.max(...bands.map((b) => b.properties.maxHours));
  return [Math.max(0, Math.round(lo)), Math.round(hi)];
}

export function buildExplodeStack(input: StackInput): BuiltStack {
  const { model } = input;
  const pal = platePalette(input.dark);
  const ring = siteRing(model);
  const rect = squareRect(input.loaded, ringCentre(ring));
  const side = Math.max(rect.maxX - rect.minX, rect.maxY - rect.minY);
  const thickness = Math.max(1, side * 0.018);
  const buildings = (model.layers.building ?? []) as BuildingFeature[];

  // Shared pieces, made once.
  let blocks: { site: MeshData[]; context: MeshData[]; siteCount: number; tallest: number } | null =
    null;
  const getBlocks = () => {
    if (blocks) return blocks;
    const meshes = buildAllSiteBuildingMeshes(model, { flattenZ: true });
    blocks = { site: [], context: [], siteCount: 0, tallest: 0 };
    for (const m of meshes) {
      (m.isInsideBoundary ? blocks.site : blocks.context).push(m);
      if (m.isInsideBoundary) blocks.siteCount += 1;
      blocks.tallest = Math.max(blocks.tallest, m.topZ_m);
    }
    return blocks;
  };
  const outline = (color: string, dashed: boolean, z = 0.3) =>
    buildOutline(ring, z, color, dashed ? Math.max(1.5, side * 0.008) : null);
  const footprints = (color: string, opacity: number) =>
    buildFlatFills([{ features: buildings, color, opacity }], model.origin, 0.05);

  function sunPlate(kind: 'auto' | 'sunhours' | 'shadows'): PlateContent {
    const objects: THREE.Object3D[] = [];
    const bands = input.bands;
    const useBands = kind === 'sunhours' || (kind === 'auto' && bands.length > 0);
    let name: string;
    let sub: string;
    if (useBands) {
      name = t('plateSunHours');
      if (bands.length > 0) {
        const [lo, hi] = bandRange(bands);
        sub = t('subSunHours', { date: input.dateLabel, a: lo, b: hi });
        objects.push(
          buildFlatFills(
            [
              {
                features: bands,
                color: pal.clay,
                opacity: (f) =>
                  sunHoursOpacity(Number(f.properties?.minHours ?? 0), Math.max(1, hi)),
              },
            ],
            model.origin,
            0.05,
          ),
        );
      } else {
        sub = t('subSunNone');
      }
    } else {
      name = t('plateShadowsAt', { time: input.timeLabel });
      const shadows = input.shadows ?? [];
      objects.push(footprints(pal.clay, 0.5));
      if (shadows.length > 0) {
        sub = t('subShadows', { date: input.dateLabel });
        objects.push(
          buildFlatFills(
            [{ features: shadows, color: pal.shadow, opacity: input.dark ? 0.4 : 0.18 }],
            model.origin,
            0.1,
          ),
        );
      } else {
        sub = t('subShadowsNone');
      }
    }
    objects.push(outline(pal.sunOutline, false));
    return { name, sub, objects, top: pal.sunTop, side: pal.sunSide, height: 1 };
  }

  function buildingsPlate(): PlateContent {
    const b = getBlocks();
    const objects: THREE.Object3D[] = [];
    const ctx = mergedMesh(b.context, blockMaterial(pal.context), 'explode-context');
    const site = mergedMesh(b.site, blockMaterial(pal.site), 'explode-site-buildings');
    if (ctx) objects.push(ctx);
    if (site) objects.push(site);
    objects.push(outline(pal.siteOutline, true));
    return {
      name: t(PLATE_NAME.buildings),
      sub: t('subBuildings', { n: b.siteCount }),
      objects,
      top: pal.buildingsTop,
      side: pal.buildingsSide,
      height: b.tallest,
    };
  }

  function groundPlate(): PlateContent {
    const L = model.layers;
    const objects: THREE.Object3D[] = [
      buildFlatFills(
        [
          { features: L.green ?? [], color: pal.green },
          { features: L.water ?? [], color: pal.water },
        ],
        model.origin,
        0.05,
      ),
    ];
    const ribbons = buildDrapedRoadRibbonMeshes(model, { flattenZ: true });
    const roads = mergedMesh(
      ribbons,
      new THREE.MeshBasicMaterial({ color: pal.road, toneMapped: false, side: THREE.DoubleSide }),
      'explode-roads',
    );
    if (roads) {
      roads.position.z = 0.2;
      objects.push(roads);
    }
    const toLines = (feats: GeoJSON.Feature[], z: number) =>
      feats.flatMap((f) =>
        lineCoords(f).map((l) =>
          localRing(l, model.origin).map(([x, y]) => [x, y, z] as [number, number, number]),
        ),
      );
    const rail = buildPolylines(toLines(L.rail ?? [], 0.45), pal.rail);
    if (rail) objects.push(rail);
    const waterway = buildPolylines(toLines(L.waterway ?? [], 0.4), pal.water);
    if (waterway) objects.push(waterway);
    const parts: string[] = [];
    if ((L.water?.length ?? 0) + (L.waterway?.length ?? 0) > 0) parts.push(t('subWater'));
    if ((L.rail?.length ?? 0) > 0) parts.push(t('subRail'));
    return {
      name: t(PLATE_NAME.ground),
      sub: parts.length > 0 ? parts.join(' · ') : t('subStreets', { n: L.road?.length ?? 0 }),
      objects,
      top: pal.groundTop,
      side: pal.groundSide,
      height: 1,
    };
  }

  function terrainPlate(): PlateContent {
    const objects: THREE.Object3D[] = [];
    const data = input.terrain;
    let height = 1;
    const base = model.terrain?.minElevation_m ?? 0;
    if (data) {
      // The ground surface only: the mesh's perimeter skirt would fight the plate's edge.
      const top = data.width * data.height;
      const tris: number[] = [];
      for (let i = 0; i + 2 < data.indices.length; i += 3) {
        const a = data.indices[i]!;
        const b = data.indices[i + 1]!;
        const c = data.indices[i + 2]!;
        if (a < top && b < top && c < top) tris.push(a, b, c);
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(data.positions.slice(), 3));
      geom.setIndex(tris);
      geom.scale(1, 1, input.relief);
      geom.computeVertexNormals();
      const relief = new THREE.Mesh(geom, blockMaterial(pal.terrainTop));
      relief.name = 'explode-relief';
      objects.push(relief);
      height = (data.maxZ_m - data.minZ_m) * input.relief;
    }
    if (model.terrain) {
      // Walls round the plate square, from the plate up to the ground, so the cut reads solid.
      const terrain = model.terrain;
      const zAt = (x: number, y: number) =>
        Math.max(0, (sampleTerrainElevationAtLocalXY(x, y, terrain, model.origin) - base) * input.relief);
      const corners: Array<[number, number]> = [
        [rect.minX, rect.minY],
        [rect.maxX, rect.minY],
        [rect.maxX, rect.maxY],
        [rect.minX, rect.maxY],
      ];
      const pos: number[] = [];
      const steps = 64;
      for (let e = 0; e < 4; e++) {
        const [x0, y0] = corners[e]!;
        const [x1, y1] = corners[(e + 1) % 4]!;
        for (let k = 0; k < steps; k++) {
          const ax = x0 + ((x1 - x0) * k) / steps;
          const ay = y0 + ((y1 - y0) * k) / steps;
          const bx = x0 + ((x1 - x0) * (k + 1)) / steps;
          const by = y0 + ((y1 - y0) * (k + 1)) / steps;
          const az = zAt(ax, ay);
          const bz = zAt(bx, by);
          pos.push(ax, ay, 0, bx, by, 0, bx, by, bz, ax, ay, 0, bx, by, bz, ax, ay, az);
        }
      }
      const wallGeom = new THREE.BufferGeometry();
      wallGeom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const walls = new THREE.Mesh(
        wallGeom,
        new THREE.MeshBasicMaterial({ color: pal.terrainSide, side: THREE.DoubleSide, toneMapped: false }),
      );
      walls.name = 'explode-terrain-walls';
      walls.userData.noClip = true;
      objects.push(walls);
    }
    const lines = (model.layers.contour ?? []).flatMap((f) => {
      const p = f.properties as ContourProps | undefined;
      const z = ((p?.elevation_m ?? base) - base) * input.relief + 0.25;
      return lineCoords(f).map((l) =>
        localRing(l, model.origin).map(([x, y]) => [x, y, z] as [number, number, number]),
      );
    });
    const contours = buildPolylines(lines, pal.contour, 0.9);
    if (contours) objects.push(contours);
    return {
      name: t(PLATE_NAME.terrain),
      sub: t('subContours', { m: input.contourInterval }),
      objects,
      top: pal.terrainTop,
      side: pal.terrainSide,
      height,
    };
  }

  function heightsPlate(): PlateContent {
    const hs = buildings.map((f) => Number(f.properties?.height_m) || 0).filter((h) => h > 0);
    const objects: THREE.Object3D[] = [
      buildFlatFills(
        [
          {
            features: buildings,
            color: (f) => heightColor(Number(f.properties?.height_m) || 0),
          },
        ],
        model.origin,
        0.05,
      ),
      outline(pal.siteOutline, true),
    ];
    return {
      name: t('diagHeights'),
      sub:
        hs.length > 0
          ? t('subHeights', {
              a: Math.round(Math.min(...hs)),
              b: Math.round(Math.max(...hs)),
            })
          : t('subBuildings', { n: 0 }),
      objects,
      top: pal.buildingsTop,
      side: pal.buildingsSide,
      height: 1,
    };
  }

  function windPlate(): PlateContent {
    const objects: THREE.Object3D[] = [footprints(pal.context, 0.8)];
    const rose = input.wind;
    let sub = t('subWindNone');
    if (rose && rose.sectors.length > 0) {
      const centre = ringCentre(ring);
      const petals = windPetals(rose, centre, side * 0.42);
      const strong = buildShapeFill(
        localShapes(petals.filter((p) => p.prevailing).map((p) => p.ring)),
        pal.clay,
        0.2,
        0.8,
      );
      const rest = buildShapeFill(
        localShapes(petals.filter((p) => !p.prevailing).map((p) => p.ring)),
        pal.clay,
        0.15,
        0.35,
      );
      if (rest) objects.push(rest);
      if (strong) objects.push(strong);
      sub = t('subWindFrom', { dir: rose.prevailingDirection, calm: Math.round(rose.calmPercent) });
    }
    objects.push(outline(pal.sunOutline, false));
    return {
      name: t('diagWindSeason', { season: input.windSeasonLabel }),
      sub,
      objects,
      top: pal.groundTop,
      side: pal.groundSide,
      height: 1,
    };
  }

  // The plates to show, top first.
  const plates: Array<{ key: string; make: () => PlateContent }> =
    input.mode === 'layers'
      ? input.order
          .filter((id) => !input.hidden.has(id))
          .map((id) => ({
            key: id,
            make:
              id === 'sun'
                ? () => sunPlate('auto')
                : id === 'buildings'
                  ? buildingsPlate
                  : id === 'ground'
                    ? groundPlate
                    : terrainPlate,
          }))
      : input.stack.map((id) => ({
          key: id,
          make:
            id === 'heights'
              ? heightsPlate
              : id === 'shadows'
                ? () => sunPlate('shadows')
                : id === 'sunhours'
                  ? () => sunPlate('sunhours')
                  : windPlate,
        }));

  const group = new THREE.Group();
  group.name = 'explode-stack';
  const placed = placePlates(
    plates.map((p) => p.key),
    new Set<string>(),
    input.gap,
  );
  const anchors: PlateAnchor[] = [];
  let top = 0;
  let ceiling = 0;
  for (const p of plates) {
    const place = placed.get(p.key);
    if (!place) continue;
    const content = p.make();
    const plate = new THREE.Group();
    plate.name = `plate-${p.key}`;
    plate.position.z = place.lift;
    plate.add(buildSlab(rect, 0, thickness, content.top, content.side));
    for (const o of content.objects) plate.add(o);
    group.add(plate);
    anchors.push({
      number: place.number,
      name: content.name,
      sub: content.sub,
      corners: plateCorners(rect, place.lift),
    });
    top = Math.max(top, place.lift);
    ceiling = Math.max(ceiling, place.lift + content.height);
  }
  if (top > 0) {
    group.add(buildGuides(rect, -thickness, top, pal.guide, Math.max(1, side * 0.006)));
  }
  clipTo(group, plateClipPlanes(rect));
  // Top first, as the labels read.
  anchors.sort((a, b) => b.number - a.number);
  return { group, anchors, rect, top, ceiling };
}
