// src/three/explode-plates.ts
// Three.js pieces for the exploded view (Phase 11): flat plates for ground cover and sunlight,
// a thin base under each lifted plate, numbered labels and dashed corner guides.
// Coordinates are the CAD world group's: +X east, +Y north, +Z up, in local metres.
import * as THREE from 'three';
import { wgs84ToLocalMeters } from '../geo/projection';
import type { SiteModel } from '../model/types';

type SiteOrigin = SiteModel['origin'];
import type { PlateId } from '../state/explode';

/** Scene groups (by name) that make up each plate. */
export const PLATE_GROUPS: Record<PlateId, readonly string[]> = {
  terrain: ['terrain', 'contours', 'site-boundary'],
  ground: ['explode-ground'],
  streets: ['roads'],
  buildings: ['buildings'],
  sun: ['explode-sun'],
};

export interface LocalRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

type AnyPolygon = GeoJSON.Polygon | GeoJSON.MultiPolygon;

function ringToPoints(ring: GeoJSON.Position[], origin: SiteOrigin): THREE.Vector2[] {
  return ring.map((c) => {
    const [x, y] = wgs84ToLocalMeters(c[0] ?? 0, c[1] ?? 0, origin);
    return new THREE.Vector2(x, y);
  });
}

/** Shapes (with holes) for a polygon feature, in local metres. */
export function polygonShapes(geometry: AnyPolygon, origin: SiteOrigin): THREE.Shape[] {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const shapes: THREE.Shape[] = [];
  for (const poly of polys) {
    const [outer, ...holes] = poly;
    if (!outer || outer.length < 4) continue;
    const shape = new THREE.Shape(ringToPoints(outer, origin));
    for (const h of holes) {
      if (h.length >= 4) shape.holes.push(new THREE.Path(ringToPoints(h, origin)));
    }
    shapes.push(shape);
  }
  return shapes;
}

export interface FlatLayer {
  features: Array<GeoJSON.Feature<GeoJSON.Geometry | null>>;
  color: string | ((f: GeoJSON.Feature<GeoJSON.Geometry | null>) => string);
  opacity?: number;
}

/** A flat plate of filled polygons; layers later in the list draw on top. */
export function buildFlatPlate(name: string, layers: FlatLayer[], origin: SiteOrigin): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  layers.forEach((layer, i) => {
    const byColor = new Map<string, THREE.Shape[]>();
    for (const f of layer.features) {
      const g = f.geometry;
      if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
      const color = typeof layer.color === 'string' ? layer.color : layer.color(f);
      const list = byColor.get(color) ?? [];
      list.push(...polygonShapes(g, origin));
      byColor.set(color, list);
    }
    for (const [color, shapes] of byColor) {
      if (shapes.length === 0) continue;
      const mesh = new THREE.Mesh(
        new THREE.ShapeGeometry(shapes),
        new THREE.MeshBasicMaterial({
          color,
          transparent: (layer.opacity ?? 1) < 1,
          opacity: layer.opacity ?? 1,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      // Later layers a few centimetres higher, so they never fight for depth.
      mesh.position.z = 0.05 * (i + 1);
      mesh.renderOrder = i + 1;
      group.add(mesh);
    }
  });
  return group;
}

/** A thin base board under a lifted plate. */
export function buildPlateBase(rect: LocalRect, z: number, color: string): THREE.Mesh {
  const w = rect.maxX - rect.minX;
  const h = rect.maxY - rect.minY;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  mesh.position.set(rect.minX + w / 2, rect.minY + h / 2, z);
  mesh.renderOrder = 0;
  const edge = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, h)),
    new THREE.LineBasicMaterial({ color: '#8e8578', transparent: true, opacity: 0.7 }),
  );
  mesh.add(edge);
  return mesh;
}

/** Dashed vertical lines at the four corners, from `z0` to `z1`. */
export function buildGuides(
  rect: LocalRect,
  z0: number,
  z1: number,
  color: string,
): THREE.LineSegments {
  const pts: THREE.Vector3[] = [];
  for (const [x, y] of [
    [rect.minX, rect.minY],
    [rect.maxX, rect.minY],
    [rect.maxX, rect.maxY],
    [rect.minX, rect.maxY],
  ] as const) {
    pts.push(new THREE.Vector3(x, y, z0), new THREE.Vector3(x, y, z1));
  }
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const lines = new THREE.LineSegments(
    geom,
    new THREE.LineDashedMaterial({
      color,
      dashSize: 4,
      gapSize: 6,
      transparent: true,
      opacity: 0.8,
    }),
  );
  lines.computeLineDistances();
  lines.name = 'explode-guides';
  return lines;
}

/** A label that always faces the camera: "01  Terrain". */
export function buildLabel(
  number: number,
  text: string,
  heightM: number,
  dark: boolean,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const px = 48;
  const label = `${String(number).padStart(2, '0')}  ${text}`;
  const font = `500 ${px}px Montserrat, system-ui, sans-serif`;
  let width = 512;
  if (ctx) {
    ctx.font = font;
    width = Math.ceil(ctx.measureText(label).width) + px;
  }
  canvas.width = width;
  canvas.height = Math.round(px * 1.6);
  if (ctx) {
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = dark ? 'rgba(24,24,27,0.85)' : 'rgba(255,255,255,0.88)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = dark ? '#f4f4f5' : '#1e1e1e';
    ctx.fillText(label, px / 2, canvas.height / 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      depthTest: false,
      transparent: true,
      toneMapped: false,
      fog: false,
    }),
  );
  sprite.scale.set((heightM * canvas.width) / canvas.height, heightM, 1);
  sprite.center.set(1, 0.5);
  sprite.renderOrder = 10;
  return sprite;
}

/** Sunlight-hours band colour, matching the map's ramp. */
export function sunHoursColor(minHours: number): string {
  const steps: Array<[number, string]> = [
    [10, '#ea580c'],
    [8, '#f59e0b'],
    [6, '#facc15'],
    [4, '#14b8a6'],
    [2, '#0284c7'],
    [0.5, '#1d4ed8'],
  ];
  return steps.find(([h]) => minHours >= h)?.[1] ?? '#312e81';
}
