// src/state/views.ts
// Camera presets and saved views for the 3D view (Phase 11). The Views tab writes requests here;
// ThreeView applies them and registers how to read the current camera. No Three.js import.
import { signal } from '@preact/signals';
import { normalizePose, type CameraPose, type ViewPresetId } from '../three/camera-presets';

export const MAX_SAVED_VIEWS = 6;

export interface SavedView {
  id: string;
  name: string;
  /** The preset the view was taken from, or 'free' after orbiting. */
  preset: ViewPresetId;
  pose: CameraPose;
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

export function requestSavedView(view: SavedView): void {
  activeViewPreset.value = view.preset;
  cameraRequest.value = { kind: 'view', view, n: ++requestCount };
}

/** Set by ThreeView while it is open: reads the camera as it is now. */
export const cameraReader: { current: (() => CameraPose | null) | null } = { current: null };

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
    { id: newId(), name: name.slice(0, 60), preset: activeViewPreset.value, pose },
  ];
  return true;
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
    out.push({ id, name, preset, pose });
  }
  return out;
}

/** A copy of the saved views for storage and project files. */
export function snapshotSavedViews(): SavedView[] {
  return JSON.parse(JSON.stringify(savedViews.value)) as SavedView[];
}
