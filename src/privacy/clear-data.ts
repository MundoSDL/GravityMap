// src/privacy/clear-data.ts
import { delMany, keys } from 'idb-keyval';
import { IDB_KEY_PREFIX, LOCAL_KEY_PREFIX } from './storage-inventory';

/**
 * "Clear my data" (GDPR right to erasure, for data held on the user's own device): deletes every
 * IndexedDB entry and localStorage key GravityMap uses (see `storage-inventory.ts`), and nothing
 * that belongs to other sites on the same origin. Returns how many entries were removed.
 * The caller reloads the page afterwards so no in-memory state writes anything back.
 */
export async function clearMyData(): Promise<number> {
  let removed = 0;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(LOCAL_KEY_PREFIX)) {
        localStorage.removeItem(key);
        removed += 1;
      }
    }
  } catch {
    // Storage blocked: nothing was stored there either.
  }
  if (typeof indexedDB !== 'undefined') {
    try {
      const ours = (await keys()).filter(
        (k): k is string => typeof k === 'string' && k.startsWith(IDB_KEY_PREFIX),
      );
      await delMany(ours);
      removed += ours.length;
    } catch {
      // IndexedDB unavailable (private mode in some browsers): nothing was stored there.
    }
  }
  return removed;
}
