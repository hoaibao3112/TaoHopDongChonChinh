import type { RiceQueryRow } from './types';

export interface CachedRiceDataset {
  freshRows: RiceQueryRow[];
  dryRows: RiceQueryRow[];
  freshFileName: string;
  dryFileName: string;
  latestFreshDate: string;
  latestDryDate: string;
  savedAt: string;
}

const DB_NAME = 'chonchinh_rice_query_v1';
const DB_VERSION = 1;
const STORE_NAME = 'datasets';
const RECORD_KEY = 'active_session';

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveRiceQueryCache(payload: CachedRiceDataset): Promise<boolean> {
  const db = await openCacheDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload, RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadRiceQueryCache(): Promise<CachedRiceDataset | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => {
        db.close();
        const val = req.result as Partial<CachedRiceDataset> | undefined;
        if (val && (Array.isArray(val.freshRows) || Array.isArray(val.dryRows))) {
          resolve({
            freshRows: Array.isArray(val.freshRows) ? val.freshRows : [],
            dryRows: Array.isArray(val.dryRows) ? val.dryRows : [],
            freshFileName: val.freshFileName || '',
            dryFileName: val.dryFileName || '',
            latestFreshDate: val.latestFreshDate || '',
            latestDryDate: val.latestDryDate || '',
            savedAt: val.savedAt || '',
          });
          return;
        }
        resolve(null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function clearRiceQueryCache(): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(RECORD_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
