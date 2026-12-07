// src/state/views.ts
// Camera presets and saved views for the 3D view (Phase 11). The Views tab writes requests here;
// ThreeView applies them and registers how to read the current camera. No Three.js import.
import { signal } from '@preact/signals';
import { normalizePose, type CameraPose, type ViewPresetId } from '../three/camera-presets';
import {
  applyExplodeSnapshot,
  explodeActive,
  normalizeExplodeSnapshot,
  snapshotExplode,
  type ExplodeSnapshot,
} from './explode';

export const MAX_SAVED_VIEWS = 6;

export interface SavedView {
  id: string;
  name: string;
  /** The preset the view was taken from, or 'free' after orbiting. */
  preset: ViewPresetId;
  pose: CameraPose;
  /** A small picture of the view (JPEG data URL), when one could be taken. */
  thumb?: string;
  /** The Explode tab's plates, for a view taken while they were open. */
  explode?: ExplodeSnapshot;
}

/** The preset the camera is in now; orbiting by hand keeps it, Reset returns to 'free'. */
export const activeViewPreset = signal<ViewPresetId>('free');

/** Up to six named views; saved with the project. */
export const savedViews = signal<SavedView[]>([]);

export type CameraRequest =
  | { kind: 'preset'; preset: ViewPresetId; n: number }
  | { kind: 'view'; view: SavedView; n: number };

/** The latest camera change asked for; the 3D view applies it when it is open and loaded. */
export const cameraRequest = signal<CameraRequest | null>(null);

let requestCount = 0;

export function requestPreset(preset: ViewPresetId): void {
  activeViewPreset.value = preset;
  cameraRequest.value = { kind: 'preset', preset, n: ++requestCount };
}

/** Set by the Explode tab: opens it (with the given plates) or closes it for a saved view. */
export const explodeOpener: { current: ((open: boolean) => void) | null } = { current: null };

export function requestSavedView(view: SavedView): void {
  // The plates first, so the camera pose lands on the stack as it was saved.
  if (view.explode) applyExplodeSnapshot(view.explode);
  explodeOpener.current?.(Boolean(view.explode));
  activeViewPreset.value = view.preset;
  cameraRequest.value = { kind: 'view', view, n: ++requestCount };
}

/** Set by ThreeView while it is open: reads the camera as it is now. */
export const cameraReader: { current: (() => CameraPose | null) | null } = { current: null };

/** Set by ThreeView while it is open: a small JPEG of the view as it is now. */
export const cameraThumbnail: { current: (() => string | null) | null } = { current: null };

/** Set by ThreeView while it is open: renders each view to a PNG and downloads it. */
export const viewsPngExporter: {
  current: ((views: SavedView[]) => Promise<number>) | null;
} = { current: null };

/** Whether the 3D view is open and can be read (drives the Save button). */
export const cameraReadable = signal(false);

function newId(): string {
  return `view-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Saves the current 3D camera under a name. Returns false if there is no room or no 3D view. */
export function saveCurrentView(name: string): boolean {
  if (savedViews.value.length >= MAX_SAVED_VIEWS) return false;
  const pose = cameraReader.current?.();
  if (!pose) return false;
  savedViews.value = [
    ...savedViews.value,
    {
      id: newId(),
      name: name.slice(0, 60),
      preset: activeViewPreset.value,
      pose,
      ...thumbAndExplode(),
    },
  ];
  return true;
}

function thumbAndExplode(): Pick<SavedView, 'thumb' | 'explode'> {
  const out: Pick<SavedView, 'thumb' | 'explode'> = {};
  const thumb = cameraThumbnail.current?.();
  if (thumb) out.thumb = thumb;
  if (explodeActive.value) out.explode = snapshotExplode();
  return out;
}

export function deleteSavedView(id: string): void {
  savedViews.value = savedViews.value.filter((v) => v.id !== id);
}

const PRESET_IDS: readonly ViewPresetId[] = ['free', 'axonometric', 'one-point', 'two-point'];

/** Reads saved views from storage or a project file, dropping anything invalid; at most six. */
export function normalizeSavedViews(raw: unknown): SavedView[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedView[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_SAVED_VIEWS) break;
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const pose = normalizePose(r.pose);
    if (!pose) continue;
    const id = typeof r.id === 'string' && r.id && !seen.has(r.id) ? r.id : newId();
    seen.add(id);
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : '';
    const preset = PRESET_IDS.includes(r.preset as ViewPresetId)
      ? (r.preset as ViewPresetId)
      : 'free';
    const view: SavedView = { id, name, preset, pose };
    if (typeof r.thumb === 'string' && /^data:image\/(jpeg|png);base64,/.test(r.thumb) && r.thumb.length < 200_000) {
      view.thumb = r.thumb;
    }
    const explode = normalizeExplodeSnapshot(r.explode);
    if (explode) view.explode = explode;
    out.push(view);
  }
  return out;
}

/** A copy of the saved views for storage and project files. */
export function snapshotSavedViews(): SavedView[] {
  return JSON.parse(JSON.stringify(savedViews.value)) as SavedView[];
}
