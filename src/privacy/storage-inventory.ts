// src/privacy/storage-inventory.ts
/**
 * Everything GravityMap stores on the visitor's device (Phase 9, "Privacy and legal").
 *
 * - The "What we store" pages in `public/legal/` are generated from this list
 *   (`npm run legal`).
 * - "Clear my data" (`clear-data.ts`) deletes exactly these keys.
 * - `tests/unit/privacy.test.ts` fails if code uses a storage key that is not listed here.
 *
 * IndexedDB entries live in the `idb-keyval` default database (`keyval-store`, object store
 * `keyval`). On a shared origin such as github.io other sites may use that database too, so
 * GravityMap only ever deletes its own `gravitymap:` keys.
 */

export type StorageKind = 'localStorage' | 'indexedDB';

/** How long an entry is kept: until the user clears it, or a cache that refreshes after N days. */
export type Retention = { kind: 'until-cleared' } | { kind: 'cache'; refreshDays: number };

export interface StorageItem {
  /** Translation id for the pages' purpose text (see `scripts/legal-content.ts`). */
  id: string;
  kind: StorageKind;
  /** The exact key, or the key prefix when `prefix` is true. */
  key: string;
  prefix: boolean;
  retention: Retention;
}

export const IDB_DATABASE = 'keyval-store';
export const IDB_STORE = 'keyval';
/** Every IndexedDB key GravityMap writes starts with this. */
export const IDB_KEY_PREFIX = 'gravitymap:';
/** Every localStorage key GravityMap writes starts with this. */
export const LOCAL_KEY_PREFIX = 'gm.';

export const STORAGE_ITEMS: readonly StorageItem[] = [
  {
    id: 'welcome',
    kind: 'localStorage',
    key: 'gm.welcome',
    prefix: false,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'locale',
    kind: 'localStorage',
    key: 'gm.locale',
    prefix: false,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'theme',
    kind: 'localStorage',
    key: 'gm.theme',
    prefix: false,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'roofColors',
    kind: 'localStorage',
    key: 'gm.roofColors',
    prefix: false,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'mapTerrain',
    kind: 'localStorage',
    key: 'gm.mapTerrain',
    prefix: false,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'tour',
    kind: 'localStorage',
    key: 'gm.tour',
    prefix: false,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'project',
    kind: 'indexedDB',
    key: 'gravitymap:active-project',
    prefix: false,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'projectLegacy',
    kind: 'indexedDB',
    key: 'gravitymap:active-project:v1',
    prefix: false,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'presets',
    kind: 'indexedDB',
    key: 'gravitymap:custom-style-presets',
    prefix: false,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'models',
    kind: 'indexedDB',
    key: 'gravitymap:model:',
    prefix: true,
    retention: { kind: 'until-cleared' },
  },
  {
    id: 'tiles',
    kind: 'indexedDB',
    key: 'gravitymap:tile:',
    prefix: true,
    retention: { kind: 'cache', refreshDays: 30 },
  },
  {
    id: 'parcels',
    kind: 'indexedDB',
    key: 'gravitymap:parcels:v1:',
    prefix: true,
    retention: { kind: 'cache', refreshDays: 7 },
  },
  {
    id: 'wind',
    kind: 'indexedDB',
    key: 'gravitymap:wind-v1:',
    prefix: true,
    retention: { kind: 'cache', refreshDays: 365 },
  },
  {
    id: 'climate',
    kind: 'indexedDB',
    key: 'gravitymap:climate-v1:',
    prefix: true,
    retention: { kind: 'cache', refreshDays: 365 },
  },
  {
    id: 'climate-normals',
    kind: 'indexedDB',
    key: 'gravitymap:climate-normals-v1:',
    prefix: true,
    retention: { kind: 'cache', refreshDays: 365 },
  },
];
