// src/model/placed-model.ts
// Place your own 3D model on the site (v0.20.0): the maths, with no Three.js and no browser.
//
// A model is read once into raw triangles (any units, Y-up or Z-up). One 4×4 matrix then takes
// it to the site: units, up axis, centred on its footprint and standing on z = 0, scaled,
// turned to a compass heading, and moved to the chosen spot. The same matrix places the mesh in
// the 3D view and in the 3D exports. For shadows and analysis the placed mesh is cut into a few
// stacked footprints ("slabs", `src/analysis/model-slabs.ts`), which the rest of GravityMap already
// knows how to read as buildings with a base and a top. This file stays small: it loads at start-up.
import type { BuildingProps, SiteModel, UserModelMesh } from './types';

// ---------------------------------------------------------------------------
// What a placed model is
// ---------------------------------------------------------------------------

export type ModelFormat = 'glb' | 'gltf' | 'obj' | 'stl';
export type ModelUnit = 'm' | 'cm' | 'mm' | 'ft' | 'in';
export type ModelUpAxis = 'y' | 'z';

export const MODEL_FORMATS: readonly ModelFormat[] = ['glb', 'gltf', 'obj', 'stl'];
export const MODEL_UNITS: readonly ModelUnit[] = ['m', 'cm', 'mm', 'ft', 'in'];
export const UNIT_TO_METRES: Record<ModelUnit, number> = {
  m: 1,
  cm: 0.01,
  mm: 0.001,
  ft: 0.3048,
  in: 0.0254,
};

/** The most models on one site, and the largest file read (bytes). */
export const MAX_PLACED_MODELS = 8;
export const MAX_MODEL_BYTES = 50 * 1024 * 1024;
export const MAX_MODEL_TRIANGLES = 500_000;

/** What is saved for a placed model; the file itself is kept beside it. */
export interface PlacedModelMeta {
  id: string;
  /** Shown in the list, on the map and in exports. */
  name: string;
  format: ModelFormat;
  fileName: string;
  bytes: number;
  /** The unit the file is drawn in, and which axis points up in it. */
  unit: ModelUnit;
  upAxis: ModelUpAxis;
  /** Where the middle of its footprint stands. */
  lon: number;
  lat: number;
  /** Degrees clockwise from north that the model's +Y axis (its "front") points. */
  heading_deg: number;
  /** Extra scale on top of the unit, for example 0.5 for half size. */
  scale: number;
  /** Lifts it off the ground, in metres. */
  raise_m: number;
}

export function formatOfFileName(name: string): ModelFormat | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();
  return MODEL_FORMATS.find((f) => f === ext) ?? null;
}

/** Y is up in glTF; CAD-made OBJ and STL files are usually Z-up. */
export function defaultUpAxis(format: ModelFormat): ModelUpAxis {
  return format === 'glb' || format === 'gltf' ? 'y' : format === 'obj' ? 'y' : 'z';
}

/** glTF is always metres; for other formats a very large model is probably in millimetres. */
export function guessUnit(format: ModelFormat, maxExtent: number): ModelUnit {
  if (format === 'glb' || format === 'gltf') return 'm';
  if (maxExtent > 3000) return 'mm';
  if (maxExtent > 400) return 'cm';
  return 'm';
}

let idCounter = 0;
export function newModelId(): string {
  idCounter += 1;
  return `m${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function finite(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** Reads a stored or file entry, dropping what is not valid. */
export function normalizeModelMeta(raw: unknown): PlacedModelMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !/^[\w-]{1,40}$/.test(r.id)) return null;
  const format = MODEL_FORMATS.find((f) => f === r.format);
  if (!format) return null;
  const lon = finite(r.lon, NaN);
  const lat = finite(r.lat, NaN);
  if (!(Math.abs(lon) <= 180) || !(Math.abs(lat) <= 90)) return null;
  const unit = MODEL_UNITS.find((u) => u === r.unit) ?? 'm';
  const upAxis: ModelUpAxis =
    r.upAxis === 'z' ? 'z' : r.upAxis === 'y' ? 'y' : defaultUpAxis(format);
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : 'Model';
  const fileName = typeof r.fileName === 'string' ? r.fileName.slice(0, 120) : name;
  return {
    id: r.id,
    name,
    format,
    fileName,
    bytes: Math.max(0, finite(r.bytes, 0)),
    unit,
    upAxis,
    lon,
    lat,
    heading_deg: ((finite(r.heading_deg, 0) % 360) + 360) % 360,
    scale: clamp(finite(r.scale, 1), 0.001, 1000),
    raise_m: clamp(finite(r.raise_m, 0), -100, 500),
  };
}

// ---------------------------------------------------------------------------
// Matrices (column-major, like Three.js)
// ---------------------------------------------------------------------------

export type Mat4 = number[];

function identity(): Mat4 {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + r]! * b[c * 4 + k]!;
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

function translation(x: number, y: number, z: number): Mat4 {
  const m = identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

function uniformScale(s: number): Mat4 {
  const m = identity();
  m[0] = s;
  m[5] = s;
  m[10] = s;
  return m;
}

/** Turns a point clockwise (seen from above) by `deg`: north becomes east at 90°. */
function clockwiseAboutZ(deg: number): Mat4 {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const m = identity();
  m[0] = c;
  m[1] = -s;
  m[4] = s;
  m[5] = c;
  return m;
}

/** Y-up to Z-up: (x, y, z) becomes (x, -z, y), so glTF's forward (-z) is north. */
function yUpToZUp(): Mat4 {
  const m = identity();
  m[5] = 0;
  m[6] = 1; // y → z
  m[9] = -1; // z → -y
  m[10] = 0;
  return m;
}

export function applyMat4(m: Mat4, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ];
}

export interface RawBounds {
  min: [number, number, number];
  max: [number, number, number];
}

export function rawBoundsOf(positions: ArrayLike<number>): RawBounds | null {
  const n = Math.floor(positions.length / 3);
  if (n === 0) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i * 3 + k]!;
      if (v < min[k]!) min[k] = v;
      if (v > max[k]!) max[k] = v;
    }
  }
  if (!min.every(Number.isFinite) || !max.every(Number.isFinite)) return null;
  return { min, max };
}

/** Units and up axis only: the model in metres, Z up, not yet centred. */
function unitsAndUp(meta: Pick<PlacedModelMeta, 'unit' | 'upAxis'>): Mat4 {
  const s = uniformScale(UNIT_TO_METRES[meta.unit]);
  return meta.upAxis === 'y' ? multiply(yUpToZUp(), s) : s;
}

/** The model's size in metres once units, up axis and scale are applied: width (x), depth (y), height (z). */
export function modelSize(
  bounds: RawBounds,
  meta: Pick<PlacedModelMeta, 'unit' | 'upAxis' | 'scale'>,
): { width: number; depth: number; height: number } {
  const m = unitsAndUp(meta);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    const p = applyMat4(
      m,
      i & 1 ? bounds.max[0] : bounds.min[0],
      i & 2 ? bounds.max[1] : bounds.min[1],
      i & 4 ? bounds.max[2] : bounds.min[2],
    );
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, p[k]!);
      hi[k] = Math.max(hi[k]!, p[k]!);
    }
  }
  return {
    width: (hi[0]! - lo[0]!) * meta.scale,
    depth: (hi[1]! - lo[1]!) * meta.scale,
    height: (hi[2]! - lo[2]!) * meta.scale,
  };
}

/**
 * The matrix that takes raw model coordinates to the site: units and up axis, middle of the
 * footprint on the anchor, lowest point at `baseZ + raise_m`, scaled and turned to the heading.
 * `anchor` is in site-local metres; `baseZ` is the ground height (0 for the footprints, whose
 * heights are measured up from the ground).
 */
export function modelMatrix(
  bounds: RawBounds,
  meta: Pick<PlacedModelMeta, 'unit' | 'upAxis' | 'scale' | 'heading_deg' | 'raise_m'>,
  anchor: readonly [number, number],
  baseZ = 0,
): Mat4 {
  const toMetres = unitsAndUp(meta);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    const p = applyMat4(
      toMetres,
      i & 1 ? bounds.max[0] : bounds.min[0],
      i & 2 ? bounds.max[1] : bounds.min[1],
      i & 4 ? bounds.max[2] : bounds.min[2],
    );
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, p[k]!);
      hi[k] = Math.max(hi[k]!, p[k]!);
    }
  }
  const cx = (lo[0]! + hi[0]!) / 2;
  const cy = (lo[1]! + hi[1]!) / 2;
  const centred = multiply(translation(-cx, -cy, -lo[2]!), toMetres);
  const placed = multiply(
    clockwiseAboutZ(meta.heading_deg),
    multiply(uniformScale(meta.scale), centred),
  );
  return multiply(translation(anchor[0], anchor[1], baseZ + meta.raise_m), placed);
}

export function transformPositions(raw: ArrayLike<number>, m: Mat4): Float32Array {
  const n = Math.floor(raw.length / 3);
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = applyMat4(m, raw[i * 3]!, raw[i * 3 + 1]!, raw[i * 3 + 2]!);
    out[i * 3] = x;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = z;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Into the site model
// ---------------------------------------------------------------------------

export const USER_MODEL_SOURCE = 'user-model';

/** A site feature that stands for part of a placed model rather than a mapped building. */
export function isUserModelFeature(f: GeoJSON.Feature | null | undefined): boolean {
  const src = (f?.properties as { source?: { sourceId?: string } } | null | undefined)?.source;
  return src?.sourceId === USER_MODEL_SOURCE;
}

/** The id of the placed model a footprint slab belongs to, or null for any other feature. */
export function userModelIdOf(f: GeoJSON.Feature | null | undefined): string | null {
  if (!isUserModelFeature(f)) return null;
  const orig = (f!.properties as BuildingProps).source.originalId ?? '';
  return orig.split(':')[0] || null;
}

/** Number of real buildings in a layer: placed-model slabs are not counted. */
export function countMappedBuildings(features: readonly GeoJSON.Feature[]): number {
  let n = 0;
  for (const f of features) if (!isUserModelFeature(f)) n++;
  return n;
}

/** Everything a placed model adds to a site: stepped footprints and the real mesh. */
export interface UserModelContribution {
  features: Array<GeoJSON.Feature<GeoJSON.Polygon, BuildingProps>>;
  meshes: UserModelMesh[];
}

/**
 * Removes any placed-model footprints and meshes from a site model, then adds `contribution`.
 * Returns the same object when nothing changes.
 */
export function withUserModels(model: SiteModel, contribution: UserModelContribution): SiteModel {
  const kept = model.layers.building.filter((f) => !isUserModelFeature(f));
  const hadAny =
    kept.length !== model.layers.building.length || (model.userModels?.length ?? 0) > 0;
  if (!hadAny && contribution.features.length === 0 && contribution.meshes.length === 0) {
    return model;
  }
  const next: SiteModel = {
    ...model,
    layers: { ...model.layers, building: [...kept, ...contribution.features] },
  };
  if (contribution.meshes.length > 0) next.userModels = contribution.meshes;
  else delete next.userModels;
  return next;
}
