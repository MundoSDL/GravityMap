// src/state/building-edits.ts
// Demolish or replace a building (v0.20.0). The edits are kept as data so they survive a reload of
// the site, are saved with the project, and are applied to the loaded site by `site-loader.ts`.
// Nothing here touches the loaded site; this file is signals and checks only.
import { computed, signal } from '@preact/signals';
import type { BuildingUse } from '../model/types';

export type LonLat = [number, number];

/** A building taken off the site. Enough is kept to name it in the list and to put it back. */
export interface DemolishedBuilding {
  id: string;
  name?: string;
  use?: BuildingUse;
  height_m: number;
}

/** A building drawn by the user, as one outer ring in WGS84 (not closed; the first point is not repeated). */
export interface NewBuilding {
  id: string;
  ring: LonLat[];
  height_m: number;
  use: BuildingUse;
  name?: string;
  /** The loaded building this one replaced, if any. */
  replaces?: string;
}

export interface BuildingEditsRecord {
  demolished: DemolishedBuilding[];
  added: NewBuilding[];
}

/** Name of the building edits in the undo history (see `history-domains.ts`). */
export const BUILDINGS_HISTORY_ID = 'buildings';

export const MAX_DEMOLISHED = 500;
export const MAX_NEW_BUILDINGS = 100;
export const MAX_RING_POINTS = 200;
export const MAX_NEW_HEIGHT_M = 1000;
/** Smallest footprint worth keeping, square metres. */
export const MIN_NEW_AREA_M2 = 4;
/** Prefix of the id of every building drawn by the user. */
export const USER_BUILDING_SOURCE = 'user-drawn';

export const demolishedBuildings = signal<DemolishedBuilding[]>([]);
export const newBuildings = signal<NewBuilding[]>([]);

/**
 * Set while the next clicks on the 2D map draw the footprint of a new building. `replaces` is the
 * loaded building that goes away when the footprint is finished, or null for a building added alone.
 */
export interface BuildingDrawRequest {
  replaces: string | null;
  height_m: number;
  use: BuildingUse;
  name?: string;
}
export const buildingDraw = signal<BuildingDrawRequest | null>(null);
/** Why the last finished footprint was refused; a translation key, cleared on the next try. */
export const buildingDrawError = signal<
  'editsErrTooFew' | 'editsErrTooSmall' | 'editsErrCrossing' | null
>(null);

/** Changes whenever a building is demolished, restored, added or removed; keeps analyses fresh. */
export const buildingEditsSignature = computed(
  () =>
    `${demolishedBuildings.value.map((d) => d.id).join(',')}|${newBuildings.value
      .map((n) => `${n.id}:${n.height_m}`)
      .join(',')}`,
);

export const hasBuildingEdits = computed(
  () => demolishedBuildings.value.length > 0 || newBuildings.value.length > 0,
);

const USES: ReadonlySet<string> = new Set<BuildingUse>([
  'residential',
  'commercial',
  'industrial',
  'public',
  'religious',
  'education',
  'transport',
  'agricultural',
  'other',
  'unknown',
]);

function isLonLat(v: unknown): v is LonLat {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    Math.abs(v[0]) <= 180 &&
    Math.abs(v[1]) <= 90
  );
}

/** Reads edits from a saved project or project file, dropping anything that is not valid. */
export function normalizeBuildingEdits(raw: unknown): BuildingEditsRecord {
  const out: BuildingEditsRecord = { demolished: [], added: [] };
  if (!raw || typeof raw !== 'object') return out;
  const rec = raw as { demolished?: unknown; added?: unknown };

  const seen = new Set<string>();
  if (Array.isArray(rec.demolished)) {
    for (const d of rec.demolished) {
      if (out.demolished.length >= MAX_DEMOLISHED) break;
      if (!d || typeof d !== 'object') continue;
      const o = d as Record<string, unknown>;
      if (typeof o.id !== 'string' || !o.id || seen.has(o.id)) continue;
      seen.add(o.id);
      const height = typeof o.height_m === 'number' && Number.isFinite(o.height_m) ? o.height_m : 0;
      out.demolished.push({
        id: o.id,
        ...(typeof o.name === 'string' && o.name ? { name: o.name.slice(0, 120) } : {}),
        ...(typeof o.use === 'string' && USES.has(o.use) ? { use: o.use as BuildingUse } : {}),
        height_m: height,
      });
    }
  }

  const ids = new Set<string>();
  if (Array.isArray(rec.added)) {
    for (const a of rec.added) {
      if (out.added.length >= MAX_NEW_BUILDINGS) break;
      if (!a || typeof a !== 'object') continue;
      const o = a as Record<string, unknown>;
      if (typeof o.id !== 'string' || !o.id || ids.has(o.id)) continue;
      if (!Array.isArray(o.ring) || o.ring.length < 3 || o.ring.length > MAX_RING_POINTS) continue;
      if (!o.ring.every(isLonLat)) continue;
      const height = o.height_m;
      if (typeof height !== 'number' || !Number.isFinite(height) || height <= 0 || height > MAX_NEW_HEIGHT_M) {
        continue;
      }
      ids.add(o.id);
      out.added.push({
        id: o.id,
        ring: (o.ring as LonLat[]).map((p): LonLat => [p[0], p[1]]),
        height_m: Math.round(height * 10) / 10,
        use: typeof o.use === 'string' && USES.has(o.use) ? (o.use as BuildingUse) : 'unknown',
        ...(typeof o.name === 'string' && o.name ? { name: o.name.slice(0, 120) } : {}),
        ...(typeof o.replaces === 'string' && o.replaces ? { replaces: o.replaces } : {}),
      });
    }
  }
  return out;
}

export function snapshotBuildingEdits(): BuildingEditsRecord {
  return {
    demolished: demolishedBuildings.value.map((d) => ({ ...d })),
    added: newBuildings.value.map((n) => ({ ...n, ring: n.ring.map((p): LonLat => [p[0], p[1]]) })),
  };
}

/** Puts saved edits into the signals. The site itself is changed by `reapplyBuildingEdits`. */
export function applyBuildingEditsRecord(raw: unknown): void {
  const rec = normalizeBuildingEdits(raw);
  demolishedBuildings.value = rec.demolished;
  newBuildings.value = rec.added;
}

let idCounter = 0;
/** A fresh id for a building drawn by the user. */
export function newUserBuildingId(): string {
  idCounter += 1;
  return `${USER_BUILDING_SOURCE}:${Date.now().toString(36)}${idCounter}`;
}

export function isUserBuildingId(id: string): boolean {
  return id.startsWith(`${USER_BUILDING_SOURCE}:`);
}
