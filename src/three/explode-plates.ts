// src/three/explode-plates.ts
// Three.js pieces for the Explode tab (Phase 11): solid square plates with a visible edge, flat
// diagram content cut to the plate, low building blocks, relief, contours and dashed guides.
// Coordinates are the CAD world group's: +X east, +Y north, +Z up, in local metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { wgs84ToLocalMeters } from '../geo/projection';
import type { SiteModel } from '../model/types';

type SiteOrigin = SiteModel['origin'];

export interface LocalRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Colours of the plates, after the redesign's exploded axonometric. */
export interface PlatePalette {
  terrainTop: string;
  terrainSide: string;
  contour: string;
  groundTop: string;
  groundSide: string;
  green: string;
  water: string;
  road: string;
  rail: string;
  buildingsTop: string;
  buildingsSide: string;
  context: string;
  site: string;
  siteOutline: string;
  sunTop: string;
  sunSide: string;
  clay: string;
  sunOutline: string;
  shadow: string;
  guide: string;
}

export function platePalette(dark: boolean): PlatePalette {
  return dark
    ? {
        terrainTop: '#3a3833',
        terrainSide: '#24221f',
        contour: '#7a7265',
        groundTop: '#33312d',
        groundSide: '#24221f',
        green: '#4b5a3f',
        water: '#3e5563',
        road: '#5c5850',
        rail: '#8e8578',
        buildingsTop: '#35332f',
        buildingsSide: '#24221f',
        context: '#57524a',
        site: '#a1988a',
        siteOutline: '#e07a4f',
        sunTop: '#3a2e27',
        sunSide: '#2a201b',
        clay: '#e07a4f',
        sunOutline: '#f0b49a',
        shadow: '#000000',
        guide: '#8e8578',
      }
    : {
        terrainTop: '#e7e2d8',
        terrainSide: '#cfc7b8',
        contour: '#a89f90',
        groundTop: '#efece6',
        groundSide: '#d6d0c4',
        green: '#cbd8bd',
        water: '#b9cfdb',
        road: '#ffffff',
        rail: '#a89f90',
        buildingsTop: '#f3f1ec',
        buildingsSide: '#d6d0c4',
        context: '#cfc8bb',
        site: '#8e8578',
        siteOutline: '#c9572e',
        sunTop: '#fbf3ec',
        sunSide: '#e2c9b8',
        clay: '#c9572e',
        sunOutline: '#6b2a17',
        shadow: '#3f3a34',
        guide: '#b9b2a5',
      };
}

/** Building height ramp, the same stops as the Heights map style. */
const HEIGHT_STOPS: Array<[number, string]> = [
  [0, '#fef08a'],
  [8, '#fde047'],
  [12, '#facc15'],
  [18, '#f59e0b'],
  [28, '#ea580c'],
  [45, '#dc2626'],
  [70, '#991b1b'],
];

export function heightColor(heightM: number): string {
  let out = HEIGHT_STOPS[0]![1];
  for (const [h, c] of HEIGHT_STOPS) if (heightM >= h) out = c;
  return out;
}

/** Opacity of the clay wash for a sunlight-hours band: more sun, stronger colour. */
export function sunHoursOpacity(minHours: number, maxHoursOfDay: number): number {
  const f = maxHoursOfDay > 0 ? Math.max(0, Math.min(1, minHours / maxHoursOfDay)) : 0;
  return Math.round((0.08 + f * 0.5) * 100) / 100;
}

/**
 * World-space planes that cut everything to the plate square. The world group is turned −90°
 * about X, so local +Y (north) is world −Z.
 */
export function plateClipPlanes(rect: LocalRect): THREE.Plane[] {
  return [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -rect.minX),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), rect.maxX),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), -rect.minY),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), rect.maxY),
  ];
}

/** Applies the clip planes to every material under `root`. */
export function clipTo(root: THREE.Object3D, planes: THREE.Plane[]): void {
  root.traverse((o) => {
    // Plate edges, terrain walls and corner guides sit on the planes themselves: cutting them
    // there would make them flicker.
    if (o.userData.noClip) return;
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) mat.clippingPlanes = planes;
  });
}

function flatMaterial(color: string, opacity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: opacity >= 1,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

/** A solid plate: the top face in one colour, its edge in a darker one. */
export function buildSlab(
  rect: LocalRect,
  topZ: number,
  thickness: number,
  top: string,
  side: string,
): THREE.Mesh {
  const w = rect.maxX - rect.minX;
  const h = rect.maxY - rect.minY;
  const t = Math.max(0.5, thickness);
  const sideMat = new THREE.MeshBasicMaterial({ color: side, toneMapped: false });
  const topMat = new THREE.MeshBasicMaterial({ color: top, toneMapped: false });
  // Box faces: +x, −x, +y, −y, +z (top), −z.
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, t), [
    sideMat,
    sideMat,
    sideMat,
    sideMat,
    topMat,
    sideMat,
  ]);
  mesh.position.set(rect.minX + w / 2, rect.minY + h / 2, topZ - t / 2);
  mesh.name = 'plate-slab';
  mesh.userData.noClip = true;
  return mesh;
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

/** Shapes from rings already in local metres. */
export function localShapes(rings: Array<Array<[number, number]>>): THREE.Shape[] {
  return rings
    .filter((r) => r.length >= 4)
    .map((r) => new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y))));
}

export interface FlatLayer {
  features: Array<GeoJSON.Feature<GeoJSON.Geometry | null>>;
  color: string | ((f: GeoJSON.Feature<GeoJSON.Geometry | null>) => string);
  opacity?: number | ((f: GeoJSON.Feature<GeoJSON.Geometry | null>) => number);
}

/** Filled polygons lying flat at `z`; layers later in the list draw on top. */
export function buildFlatFills(layers: FlatLayer[], origin: SiteOrigin, z: number): THREE.Group {
  const group = new THREE.Group();
  layers.forEach((layer, i) => {
    const byStyle = new Map<string, { color: string; opacity: number; shapes: THREE.Shape[] }>();
    for (const f of layer.features) {
      const g = f.geometry;
      if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
      const color = typeof layer.color === 'string' ? layer.color : layer.color(f);
      const opacity =
        typeof layer.opacity === 'function' ? layer.opacity(f) : (layer.opacity ?? 1);
      const key = `${color}|${opacity}`;
      const entry = byStyle.get(key) ?? { color, opacity, shapes: [] };
      entry.shapes.push(...polygonShapes(g, origin));
      byStyle.set(key, entry);
    }
    for (const { color, opacity, shapes } of byStyle.values()) {
      if (shapes.length === 0) continue;
      const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shapes), flatMaterial(color, opacity));
      // Later layers a little higher, so they never fight for depth.
      mesh.position.z = z + 0.08 * (i + 1);
      mesh.renderOrder = i + 1;
      group.add(mesh);
    }
  });
  return group;
}

/** Filled local-metre shapes lying flat at `z`. */
export function buildShapeFill(
  shapes: THREE.Shape[],
  color: string,
  z: number,
  opacity = 1,
): THREE.Mesh | null {
  if (shapes.length === 0) return null;
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shapes), flatMaterial(color, opacity));
  mesh.position.z = z;
  return mesh;
}

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

function geometryOf(d: MeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.normals, 3));
  g.setIndex(new THREE.BufferAttribute(d.indices, 1));
  return g;
}

/** Merges mesh data into one mesh (null when there is none). */
export function mergedMesh(
  parts: MeshData[],
  material: THREE.Material,
  name: string,
): THREE.Mesh | null {
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts.map(geometryOf), false);
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  return mesh;
}

/** A shaded but untextured material for building blocks and relief. */
export function blockMaterial(color: string): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color, toneMapped: false });
}

/** A closed outline lying at `z`, dashed or solid. */
export function buildOutline(
  ring: Array<[number, number]>,
  z: number,
  color: string,
  dash: number | null,
): THREE.Line {
  const pts = ring.map(([x, y]) => new THREE.Vector3(x, y, z));
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = dash
    ? new THREE.LineDashedMaterial({ color, dashSize: dash, gapSize: dash * 0.7 })
    : new THREE.LineBasicMaterial({ color });
  const line = new THREE.Line(geom, mat);
  if (dash) line.computeLineDistances();
  return line;
}

/** Lines (local metres) lying at `z`. */
export function buildPolylines(
  lines: Array<Array<[number, number, number]>>,
  color: string,
  opacity = 1,
): THREE.LineSegments | null {
  const pts: THREE.Vector3[] = [];
  for (const l of lines) {
    for (let i = 0; i + 1 < l.length; i++) {
      pts.push(new THREE.Vector3(...l[i]!), new THREE.Vector3(...l[i + 1]!));
    }
  }
  if (pts.length === 0) return null;
  return new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }),
  );
}

/** Dashed vertical lines at the four plate corners, from `z0` to `z1`. */
export function buildGuides(
  rect: LocalRect,
  z0: number,
  z1: number,
  color: string,
  dash: number,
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
  const lines = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineDashedMaterial({ color, dashSize: dash, gapSize: dash * 2 }),
  );
  lines.computeLineDistances();
  lines.name = 'explode-guides';
  lines.userData.noClip = true;
  return lines;
}

/** The four top corners of a plate at height `z`, in local metres. */
export function plateCorners(rect: LocalRect, z: number): Array<[number, number, number]> {
  return [
    [rect.minX, rect.minY, z],
    [rect.maxX, rect.minY, z],
    [rect.maxX, rect.maxY, z],
    [rect.minX, rect.maxY, z],
  ];
}

/** A square around the site centre that fits inside the loaded area. */
export function squareRect(loaded: LocalRect, centre: [number, number]): LocalRect {
  const half = Math.min(
    centre[0] - loaded.minX,
    loaded.maxX - centre[0],
    centre[1] - loaded.minY,
    loaded.maxY - centre[1],
  );
  if (!(half > 10)) return loaded;
  return {
    minX: centre[0] - half,
    maxX: centre[0] + half,
    minY: centre[1] - half,
    maxY: centre[1] + half,
  };
}
