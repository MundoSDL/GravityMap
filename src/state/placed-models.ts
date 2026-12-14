// src/state/placed-models.ts
// The 3D models the user placed on the site (v0.20.0). This file stays small and loads at start-up;
// reading a model file, cutting it into footprints and the panel load the first time they are needed.
//
// What it keeps:
//  - `placedModels`: where each model stands (saved in this browser and in the project file);
//  - the file's bytes, saved beside it in IndexedDB so the model is back on the next visit;
//  - the parsed triangles, in memory.
// What it does: whenever a model, or the loaded site, changes, it adds the model's stepped
// footprints to `siteModel.layers.building` (so shadows, analysis and the 2D map see it) and its real
// mesh to `siteModel.userModels` (for the 3D view and the 3D exports).
import { effect, signal } from '@preact/signals';
import { del, get, set } from 'idb-keyval';
import { siteModel } from '../data/site-loader';
import { wgs84ToLocalMeters } from '../geo/projection';
import {
  defaultUpAxis,
  formatOfFileName,
  guessUnit,
  MAX_MODEL_BYTES,
  MAX_PLACED_MODELS,
  modelMatrix,
  newModelId,
  normalizeModelMeta,
  transformPositions,
  withUserModels,
  type PlacedModelMeta,
  type RawBounds,
  type UserModelContribution,
} from '../model/placed-model';
import type { SiteModel, UserModelMesh } from '../model/types';
import type { ImportedModel, ModelImportErrorCode } from '../three/model-import';
import { resetHistory, withoutHistory } from './history';
import { mapViewport, siteBoundary } from './project';

/** IndexedDB keys: the list of models, and one entry per model file. */
export const MODEL_LIST_KEY = 'gravitymap:model:list';
export const MODEL_FILE_KEY_PREFIX = 'gravitymap:model:file:';

export const placedModels = signal<PlacedModelMeta[]>([]);
/** The model open in the panel and shown with a handle on the map. */
export const selectedModelId = signal<string | null>(null);
/** Bumped when a model's triangles finish loading or are dropped. */
export const modelsRevision = signal(0);

export type ModelProblem = ModelImportErrorCode | 'format' | 'too-many-models';
export interface ModelStatus {
  kind: 'idle' | 'loading' | 'error';
  problem?: ModelProblem;
  fileName?: string;
}
export const modelStatus = signal<ModelStatus>({ kind: 'idle' });

interface Runtime {
  bytes: ArrayBuffer;
  imported: ImportedModel;
}
const runtime = new Map<string, Runtime>();

/** The loaded triangles of a model, or null while the file is still being read. */
export function getRuntimeModel(id: string): ImportedModel | null {
  return runtime.get(id)?.imported ?? null;
}

export function getModelBounds(id: string): RawBounds | null {
  return runtime.get(id)?.imported.bounds ?? null;
}

const hasIndexedDb = (): boolean => typeof indexedDB !== 'undefined';

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

let saveTimer: ReturnType<typeof setTimeout> | null = null;
const savedFiles = new Set<string>();

async function saveNow(): Promise<void> {
  if (!hasIndexedDb()) return;
  try {
    const list = placedModels.peek();
    for (const meta of list) {
      const rt = runtime.get(meta.id);
      if (rt && !savedFiles.has(meta.id)) {
        await set(MODEL_FILE_KEY_PREFIX + meta.id, rt.bytes);
        savedFiles.add(meta.id);
      }
    }
    for (const id of [...savedFiles]) {
      if (!list.some((m) => m.id === id)) {
        await del(MODEL_FILE_KEY_PREFIX + id);
        savedFiles.delete(id);
      }
    }
    if (list.length === 0) await del(MODEL_LIST_KEY);
    else await set(MODEL_LIST_KEY, JSON.parse(JSON.stringify(list)));
  } catch {
    // Storage blocked or full: the models still work until the tab is closed.
  }
}

function scheduleSave(): void {
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void saveNow();
  }, 400);
}

// ---------------------------------------------------------------------------
// Adding, moving and removing
// ---------------------------------------------------------------------------

/** Where a new model first stands: the middle of the site, else the middle of the map. */
function defaultSpot(): { lon: number; lat: number } {
  const model = siteModel.peek();
  if (model) return { lon: model.origin.lon, lat: model.origin.lat };
  const boundary = siteBoundary.peek();
  const ring = boundary?.geometry.coordinates[0];
  if (ring && ring.length > 0) {
    let lon = 0;
    let lat = 0;
    for (const [x, y] of ring) {
      lon += x ?? 0;
      lat += y ?? 0;
    }
    return { lon: lon / ring.length, lat: lat / ring.length };
  }
  const v = mapViewport.peek();
  return { lon: v.lon, lat: v.lat };
}

function extentOf(bounds: RawBounds): number {
  return Math.max(
    bounds.max[0] - bounds.min[0],
    bounds.max[1] - bounds.min[1],
    bounds.max[2] - bounds.min[2],
  );
}

function stripExtension(name: string): string {
  return name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60) || 'Model';
}

/** Reads a model file and stands it in the middle of the site. */
export async function addModelFromFile(
  file: File,
): Promise<{ ok: true; id: string } | { ok: false; problem: ModelProblem }> {
  const fail = (problem: ModelProblem): { ok: false; problem: ModelProblem } => {
    modelStatus.value = { kind: 'error', problem, fileName: file.name };
    return { ok: false, problem };
  };
  if (placedModels.peek().length >= MAX_PLACED_MODELS) return fail('too-many-models');
  const format = formatOfFileName(file.name);
  if (!format) return fail('format');
  if (file.size > MAX_MODEL_BYTES) return fail('too-large');
  modelStatus.value = { kind: 'loading', fileName: file.name };
  try {
    const bytes = await file.arrayBuffer();
    const { importModel } = await import('../three/model-import');
    const imported = await importModel(bytes, format);
    const id = newModelId();
    const spot = defaultSpot();
    const meta: PlacedModelMeta = {
      id,
      name: stripExtension(file.name),
      format,
      fileName: file.name.slice(0, 120),
      bytes: bytes.byteLength,
      unit: guessUnit(format, extentOf(imported.bounds)),
      upAxis: defaultUpAxis(format),
      lon: spot.lon,
      lat: spot.lat,
      heading_deg: 0,
      scale: 1,
      raise_m: 0,
    };
    runtime.set(id, { bytes, imported });
    placedModels.value = [...placedModels.peek(), meta];
    selectedModelId.value = id;
    modelsRevision.value += 1;
    modelStatus.value = { kind: 'idle' };
    scheduleSave();
    return { ok: true, id };
  } catch (err) {
    const code = (err as { code?: ModelImportErrorCode } | null)?.code;
    return fail(code ?? 'unreadable');
  }
}

export type ModelEdit = Partial<
  Pick<
    PlacedModelMeta,
    'name' | 'unit' | 'upAxis' | 'lon' | 'lat' | 'heading_deg' | 'scale' | 'raise_m'
  >
>;

/** Changes a model's name, units, position, heading, scale or height off the ground. */
export function updatePlacedModel(id: string, edit: ModelEdit): void {
  const current = placedModels.peek();
  const index = current.findIndex((m) => m.id === id);
  if (index < 0) return;
  const merged = normalizeModelMeta({ ...current[index], ...edit });
  if (!merged) return;
  const next = current.slice();
  next[index] = merged;
  placedModels.value = next;
  scheduleSave();
}

/**
 * Removed models whose triangles are still held, so Undo can bring them back, oldest first. Past
 * this many bytes the oldest are let go and can no longer be undone.
 */
const kept: string[] = [];
const MAX_KEPT_BYTES = 120 * 1024 * 1024;

function keepRemoved(id: string): void {
  const at = kept.indexOf(id);
  if (at >= 0) kept.splice(at, 1);
  kept.push(id);
  let total = 0;
  for (const k of kept) total += runtime.get(k)?.bytes.byteLength ?? 0;
  while (total > MAX_KEPT_BYTES && kept.length > 1) {
    const oldest = kept.shift()!;
    total -= runtime.get(oldest)?.bytes.byteLength ?? 0;
    if (!placedModels.peek().some((m) => m.id === oldest)) runtime.delete(oldest);
  }
}

export function removePlacedModel(id: string): void {
  // The file stays in memory (not in the browser store) so that Undo can put the model back.
  if (runtime.has(id)) keepRemoved(id);
  placedModels.value = placedModels.peek().filter((m) => m.id !== id);
  if (selectedModelId.peek() === id) selectedModelId.value = null;
  modelsRevision.value += 1;
  scheduleSave();
}

/**
 * Puts the list of placed models back as it was (Undo and Redo). Models whose file is no longer
 * held, because too many were removed since, are left out.
 */
export function setPlacedModelsFromHistory(list: readonly PlacedModelMeta[]): void {
  const next = list.filter((m) => runtime.has(m.id));
  const before = placedModels.peek();
  const sameSet = before.length === next.length && before.every((m, i) => m.id === next[i]?.id);
  placedModels.value = next;
  if (!sameSet) modelsRevision.value += 1;
  const sel = selectedModelId.peek();
  if (sel && !next.some((m) => m.id === sel)) selectedModelId.value = null;
  scheduleSave();
}

// ---------------------------------------------------------------------------
// Back from this browser, and in and out of the project file
// ---------------------------------------------------------------------------

async function loadRuntime(meta: PlacedModelMeta, bytes: ArrayBuffer): Promise<boolean> {
  try {
    const { importModel } = await import('../three/model-import');
    const imported = await importModel(bytes, meta.format);
    runtime.set(meta.id, { bytes, imported });
    return true;
  } catch {
    return false;
  }
}

/** Puts back the models saved in this browser. Called once at start-up. */
export async function hydratePlacedModels(): Promise<void> {
  if (!hasIndexedDb()) return;
  let list: unknown;
  try {
    list = await get(MODEL_LIST_KEY);
  } catch {
    return;
  }
  if (!Array.isArray(list) || list.length === 0) return;
  const metas: PlacedModelMeta[] = [];
  for (const raw of list.slice(0, MAX_PLACED_MODELS)) {
    const meta = normalizeModelMeta(raw);
    if (!meta) continue;
    try {
      const bytes = (await get(MODEL_FILE_KEY_PREFIX + meta.id)) as ArrayBuffer | undefined;
      if (!(bytes instanceof ArrayBuffer)) continue;
      if (!(await loadRuntime(meta, bytes))) continue;
      savedFiles.add(meta.id);
      metas.push(meta);
    } catch {
      // That model's file is gone; the others still come back.
    }
  }
  if (metas.length > 0) {
    // Reading saved work back is not something to undo.
    withoutHistory(() => {
      placedModels.value = metas;
      modelsRevision.value += 1;
    });
  }
}

function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < view.length; i += chunk) {
    out += String.fromCharCode(...view.subarray(i, i + chunk));
  }
  return btoa(out);
}

function fromBase64(text: string): ArrayBuffer | null {
  try {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  } catch {
    return null;
  }
}

export type StoredModelEntry = PlacedModelMeta & { data: string };

/** The models with their files, for the `.opensite.json` project file. */
export function snapshotModelsForFile(): StoredModelEntry[] {
  const out: StoredModelEntry[] = [];
  for (const meta of placedModels.peek()) {
    const rt = runtime.get(meta.id);
    if (!rt) continue;
    out.push({ ...meta, data: toBase64(rt.bytes) });
  }
  return out;
}

/** Replaces the placed models with those of a project file. Entries that cannot be read are skipped. */
export async function restoreModelsFromFile(raw: unknown): Promise<number> {
  runtime.clear();
  kept.length = 0;
  const metas: PlacedModelMeta[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw.slice(0, MAX_PLACED_MODELS)) {
      const meta = normalizeModelMeta(item);
      const data = (item as { data?: unknown } | null)?.data;
      if (!meta || typeof data !== 'string') continue;
      const bytes = fromBase64(data);
      if (!bytes || bytes.byteLength > MAX_MODEL_BYTES) continue;
      if (!(await loadRuntime(meta, bytes))) continue;
      metas.push(meta);
    }
  }
  savedFiles.clear();
  // Another project replaces this one, so there is nothing to undo back to.
  withoutHistory(() => {
    placedModels.value = metas;
    selectedModelId.value = null;
    modelsRevision.value += 1;
  });
  resetHistory();
  scheduleSave();
  return metas.length;
}

// ---------------------------------------------------------------------------
// Into the site model
// ---------------------------------------------------------------------------

interface CachedContribution {
  key: string;
  contribution: UserModelContribution;
}
let cached: CachedContribution | null = null;
let applyRun = 0;
let applyTimer: ReturnType<typeof setTimeout> | null = null;

function placementKey(m: PlacedModelMeta): string {
  return [m.id, m.unit, m.upAxis, m.lon, m.lat, m.heading_deg, m.scale, m.raise_m, m.name].join(
    ',',
  );
}

/** Whether a spot lies inside the loaded area (the boundary plus its context buffer). */
function insideLoadedArea(model: SiteModel, lon: number, lat: number): boolean {
  const ring = model.boundary.geometry.coordinates[0] ?? [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    const [lx, ly] = wgs84ToLocalMeters(x ?? 0, y ?? 0, model.origin);
    minX = Math.min(minX, lx);
    maxX = Math.max(maxX, lx);
    minY = Math.min(minY, ly);
    maxY = Math.max(maxY, ly);
  }
  const [x, y] = wgs84ToLocalMeters(lon, lat, model.origin);
  const margin = model.contextBuffer_m + 25;
  return x >= minX - margin && x <= maxX + margin && y >= minY - margin && y <= maxY + margin;
}

async function buildContribution(
  model: SiteModel,
  metas: PlacedModelMeta[],
): Promise<UserModelContribution> {
  const active = metas.filter((m) => runtime.has(m.id) && insideLoadedArea(model, m.lon, m.lat));
  const key = [
    model.id,
    model.origin.utmEpsg,
    model.origin.easting,
    model.origin.northing,
    ...active.map(placementKey),
  ].join('|');
  if (cached?.key === key) return cached.contribution;
  if (active.length === 0) {
    const empty: UserModelContribution = { features: [], meshes: [] };
    cached = { key, contribution: empty };
    return empty;
  }

  const slabs = await import('../analysis/model-slabs');
  const features: UserModelContribution['features'] = [];
  const meshes: UserModelMesh[] = [];
  for (const meta of active) {
    const imported = runtime.get(meta.id)!.imported;
    const anchor = wgs84ToLocalMeters(meta.lon, meta.lat, model.origin);
    // Footprints and heights are measured up from the ground, with the raise added later.
    const flat = transformPositions(
      imported.positions,
      modelMatrix(imported.bounds, { ...meta, raise_m: 0 }, anchor),
    );
    const result = slabs.deriveSlabs(flat, imported.indices);
    if (!result) continue;
    features.push(...slabs.slabsToFeatures(meta, result, model.origin));
    const lifted =
      meta.raise_m === 0
        ? flat
        : transformPositions(imported.positions, modelMatrix(imported.bounds, meta, anchor));
    meshes.push({
      id: meta.id,
      name: meta.name,
      positions: lifted,
      indices: imported.indices,
      groundSamples: slabs.groundSamplesOf(result),
    });
  }
  const contribution: UserModelContribution = { features, meshes };
  cached = { key, contribution };
  return contribution;
}

async function applyToSite(): Promise<void> {
  const run = ++applyRun;
  const model = siteModel.peek();
  if (!model) return;
  const hasFootprints = model.layers.building.some((f) => {
    const src = (f.properties as { source?: { sourceId?: string } } | null)?.source;
    return src?.sourceId === 'user-model';
  });
  if (placedModels.peek().length === 0 && !hasFootprints && !model.userModels) return;
  const contribution = await buildContribution(model, placedModels.peek());
  if (run !== applyRun) return;
  const current = siteModel.peek();
  if (!current) return;
  // Already in: a height change or similar copied the model with our parts in it.
  if (contribution.meshes.length > 0 && current.userModels === contribution.meshes) return;
  const next = withUserModels(current, contribution);
  if (next !== current) siteModel.value = next;
}

function scheduleApply(): void {
  if (applyTimer !== null) clearTimeout(applyTimer);
  applyTimer = setTimeout(() => {
    applyTimer = null;
    void applyToSite();
  }, 160);
}

let syncStarted = false;

/** Starts keeping the site model in step with the placed models. Called once from the app. */
export function startPlacedModelSync(): void {
  if (syncStarted) return;
  syncStarted = true;
  effect(() => {
    void placedModels.value;
    void modelsRevision.value;
    void siteModel.value;
    scheduleApply();
  });
  void hydratePlacedModels();
}

/** For tests: forget everything held in memory. */
export function resetPlacedModelsForTests(): void {
  runtime.clear();
  kept.length = 0;
  savedFiles.clear();
  cached = null;
  placedModels.value = [];
  selectedModelId.value = null;
  modelStatus.value = { kind: 'idle' };
}
