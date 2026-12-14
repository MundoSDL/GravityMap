// src/three/sketch-scene.ts
// The 3D view's copy of the user's sketch notes (v1.0.0): arrows, sightlines, freehand lines and
// zones laid on the terrain, in the colours they were drawn with. Everything is draped: each
// piece follows the ground, so a sketch never sinks into a hill or floats over a valley.
import * as THREE from 'three';
import earcut from 'earcut';
import { sketchLines, type LonLat, type SketchItem } from '../model/sketch';
import type { SiteModel } from '../model/types';
import { wgs84ToLocalMeters } from '../geo/projection';
import { sampleTerrainElevationAtLocalXY } from './meshes';

type XY = [number, number];

/** Height above the ground, so lines and fills do not fight with the terrain surface. */
const LIFT_M = 0.35;
/** Longest piece of a line before it is cut in two, so it can follow the ground. */
const DRAPE_STEP_M = 4;
const DASH_M = 5;
const GAP_M = 4;
/** Most triangles one zone may get when it is cut up to follow the ground. */
const MAX_ZONE_TRIANGLES = 1200;

export interface SketchSceneOptions {
  /** Terrain height that the scene's z = 0 stands for (the lowest point of the loaded ground). */
  baseReferenceZ: number;
}

/** Width of a drawn line, in metres: wide enough to read on a large site, thin on a small one. */
export function sketchLineWidthM(spanM: number): number {
  return Math.min(3, Math.max(0.8, spanM / 350));
}

/** A path cut into pieces no longer than `step`, ends included. */
export function densify(path: readonly XY[], step: number): XY[] {
  const out: XY[] = [];
  for (let i = 0; i < path.length; i += 1) {
    const b = path[i]!;
    if (i === 0) {
      out.push([b[0], b[1]]);
      continue;
    }
    const a = path[i - 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k += 1) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/**
 * The on/off pieces of a dashed line: each is a short path. Works along the path length, so the
 * rhythm stays the same around corners.
 */
export function dashPieces(path: readonly XY[], dash: number, gap: number): XY[][] {
  const pieces: XY[][] = [];
  let cur: XY[] | null = null;
  let phase = 0; // distance into the current dash+gap cycle
  const cycle = dash + gap;
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    let walked = 0;
    while (walked < len) {
      const inDash = phase < dash;
      const left = (inDash ? dash : cycle) - phase;
      const take = Math.min(left, len - walked);
      const p0: XY = [a[0] + ((b[0] - a[0]) * walked) / len, a[1] + ((b[1] - a[1]) * walked) / len];
      const p1: XY = [
        a[0] + ((b[0] - a[0]) * (walked + take)) / len,
        a[1] + ((b[1] - a[1]) * (walked + take)) / len,
      ];
      if (inDash) {
        if (!cur) cur = [p0];
        cur.push(p1);
      } else if (cur) {
        pieces.push(cur);
        cur = null;
      }
      walked += take;
      phase = (phase + take) % cycle;
      if (phase === 0 && cur) {
        pieces.push(cur);
        cur = null;
      }
    }
  }
  if (cur) pieces.push(cur);
  return pieces;
}

/** Flat ribbon along a path, as triangles; `z` gives the height at each point. */
export function ribbonGeometry(
  path: readonly XY[],
  width: number,
  z: (x: number, y: number) => number,
): THREE.BufferGeometry | null {
  if (path.length < 2) return null;
  const half = width / 2;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < path.length; i += 1) {
    const p = path[i]!;
    const prev = path[Math.max(0, i - 1)]!;
    const next = path[Math.min(path.length - 1, i + 1)]!;
    let dx = next[0] - prev[0];
    let dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const h = z(p[0], p[1]);
    pos.push(p[0] - dy * half, p[1] + dx * half, h, p[0] + dy * half, p[1] - dx * half, h);
    if (i > 0) {
      const o = (i - 1) * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** A zone's triangles, cut small enough to follow the ground. */
export function zoneGeometry(
  ring: readonly XY[],
  z: (x: number, y: number) => number,
): THREE.BufferGeometry | null {
  const corners = ring.slice(0, ring.length > 1 && same(ring[0]!, ring[ring.length - 1]!) ? -1 : undefined);
  if (corners.length < 3) return null;
  const flat = corners.flatMap((p) => [p[0], p[1]]);
  const tri = earcut(flat);
  if (tri.length < 3) return null;

  // Cut every triangle in four until its longest side is short (or the cap is reached).
  type T = [XY, XY, XY];
  let work: T[] = [];
  for (let i = 0; i < tri.length; i += 3) work.push([corners[tri[i]!]!, corners[tri[i + 1]!]!, corners[tri[i + 2]!]!]);
  const longest = (t: T) => Math.max(dist(t[0], t[1]), dist(t[1], t[2]), dist(t[2], t[0]));
  for (let round = 0; round < 6; round += 1) {
    if (work.length * 4 > MAX_ZONE_TRIANGLES) break;
    if (!work.some((t) => longest(t) > DRAPE_STEP_M * 2)) break;
    const next: T[] = [];
    for (const t of work) {
      if (longest(t) <= DRAPE_STEP_M * 2) {
        next.push(t);
        continue;
      }
      const ab = mid(t[0], t[1]);
      const bc = mid(t[1], t[2]);
      const ca = mid(t[2], t[0]);
      next.push([t[0], ab, ca], [ab, t[1], bc], [ca, bc, t[2]], [ab, bc, ca]);
    }
    work = next;
  }
  const pos: number[] = [];
  for (const t of work) for (const p of t) pos.push(p[0], p[1], z(p[0], p[1]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

function same(a: XY, b: XY): boolean {
  return a[0] === b[0] && a[1] === b[1];
}
function dist(a: XY, b: XY): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
function mid(a: XY, b: XY): XY {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** One group with every visible sketch, or null when there is nothing to draw. */
export function buildSketchesGroup(
  model: SiteModel,
  items: readonly SketchItem[],
  options: SketchSceneOptions,
): THREE.Group | null {
  if (items.length === 0) return null;
  const toLocal = (p: LonLat): XY => {
    const [x, y] = wgs84ToLocalMeters(p[0], p[1], model.origin);
    return [x, y];
  };
  const z = (x: number, y: number) =>
    sampleTerrainElevationAtLocalXY(x, y, model.terrain, model.origin) - options.baseReferenceZ + LIFT_M;

  // Line width follows the size of the loaded ground.
  const t = model.terrain;
  const spanM = t ? Math.hypot(t.width, t.height) * t.cellSize_m : 0;
  const width = sketchLineWidthM(spanM || 400);

  const group = new THREE.Group();
  group.name = 'sketches';
  const add = (geometry: THREE.BufferGeometry | null, material: THREE.Material, order: number) => {
    if (!geometry) {
      material.dispose();
      return;
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  };
  const lineMaterial = (color: string) =>
    new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

  for (const item of items) {
    const { main, head } = sketchLines(item);
    const local = main.map(toLocal);
    if (item.kind === 'zone') {
      add(
        zoneGeometry(local, z),
        new THREE.MeshBasicMaterial({
          color: item.color,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
        1,
      );
      add(ribbonGeometry(densify(local, DRAPE_STEP_M), width, z), lineMaterial(item.color), 2);
      continue;
    }
    const path = densify(local, DRAPE_STEP_M);
    if (item.kind === 'sightline') {
      for (const piece of dashPieces(path, DASH_M, GAP_M)) {
        add(ribbonGeometry(densify(piece, DRAPE_STEP_M), width, z), lineMaterial(item.color), 2);
      }
    } else {
      add(ribbonGeometry(path, width, z), lineMaterial(item.color), 2);
    }
    if (head) {
      // The two wings of the arrow head, each a short ribbon from the tip.
      const [w1, tip, w2] = head.map(toLocal) as [XY, XY, XY];
      add(ribbonGeometry(densify([w1, tip], DRAPE_STEP_M), width, z), lineMaterial(item.color), 2);
      add(ribbonGeometry(densify([w2, tip], DRAPE_STEP_M), width, z), lineMaterial(item.color), 2);
    }
  }
  return group.children.length > 0 ? group : null;
}
